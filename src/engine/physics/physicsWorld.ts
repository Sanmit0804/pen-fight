import RAPIER from '@dimforge/rapier3d-compat';
import { getPenById, type PenDefinition, type PenId } from '@/data/pens';
import {
  BASE_MAX_IMPULSE,
  DRAG_POWER_WEIGHT,
  FALL_RULE_DROP_Y,
  FIXED_DT,
  MASS_IMPULSE_EXPONENT,
  MAX_PEN_ANGULAR_SPEED,
  MAX_PEN_LINEAR_SPEED,
  MAX_SHOT_STEPS,
  MIN_POWER_THRESHOLD,
  REF_PEN_MASS,
  RELEASE_SPEED_WEIGHT,
  SETTLE_ANGULAR_SPEED,
  SETTLE_LINEAR_SPEED,
  SETTLE_REQUIRED_STEPS,
  STANDARD_DESK,
} from './constants';
import { attachPenColliders, getPenRestY } from './penCollider';
import { getPenPartMetrics } from './penGeometry';
import type {
  DeskSpec,
  PenBodyTransform,
  PenPartKind,
  PenSpawnSpec,
  PenSupportState,
  PhysicsCollisionEvent,
  SettleSnapshot,
  ShotInput,
} from './types';

let rapierInitPromise: Promise<void> | null = null;

export async function ensureRapierReady(): Promise<void> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init();
  }
  await rapierInitPromise;
}

interface ManagedPen {
  seatIndex: number;
  pen: PenDefinition;
  body: RAPIER.RigidBody;
  colliderHandles: number[];
  hasFallen: boolean;
  droppedAtStep: number | null;
  floorSoundPlayed: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Compose heading yaw (around +Y) followed by axial roll (around pen local +Z) */
function yawRollToQuat(
  yaw: number,
  roll = 0,
): { x: number; y: number; z: number; w: number } {
  const hy = yaw * 0.5;
  const hr = roll * 0.5;
  const sy = Math.sin(hy);
  const cy = Math.cos(hy);
  const sr = Math.sin(hr);
  const cr = Math.cos(hr);
  // q = qYaw(0, sy, 0, cy) * qRoll(0, 0, sr, cr)
  return {
    x: sy * sr,
    y: sy * cr,
    z: cy * sr,
    w: cy * cr,
  };
}

/** Rotate a local vector (lx, ly, lz) by quaternion q */
function rotateVecByQuat(
  lx: number,
  ly: number,
  lz: number,
  q: { x: number; y: number; z: number; w: number },
): { x: number; y: number; z: number } {
  const tx = 2 * (q.y * lz - q.z * ly);
  const ty = 2 * (q.z * lx - q.x * lz);
  const tz = 2 * (q.x * ly - q.y * lx);
  return {
    x: lx + q.w * tx + (q.y * tz - q.z * ty),
    y: ly + q.w * ty + (q.z * tx - q.x * tz),
    z: lz + q.w * tz + (q.x * ty - q.y * tx),
  };
}

/**
 * Compute world endpoint positions along the pen's longitudinal axis.
 */
export function getPenWorldEndpoints(
  transform: PenBodyTransform,
  pen: PenDefinition,
): { nib: { x: number; y: number; z: number }; cap: { x: number; y: number; z: number } } {
  const half = pen.physics.length * 0.5;
  const off = rotateVecByQuat(0, 0, half, transform.rotation);
  return {
    nib: {
      x: transform.position.x - off.x,
      y: transform.position.y - off.y,
      z: transform.position.z - off.z,
    },
    cap: {
      x: transform.position.x + off.x,
      y: transform.position.y + off.y,
      z: transform.position.z + off.z,
    },
  };
}

/**
 * Blend slingshot drag distance [0..1] with optional pointer release velocity [0..1]
 * while keeping total normalized power strictly capped in [0..1].
 */
export function blendFlickPower(dragPower: number, releaseSpeed = 0): number {
  const d = clamp(dragPower, 0, 1);
  if (d < MIN_POWER_THRESHOLD) return 0;
  const s = clamp(releaseSpeed, 0, 1);
  return clamp(d * DRAG_POWER_WEIGHT + Math.max(d * 0.85, s) * RELEASE_SPEED_WEIGHT, 0, 1);
}

/**
 * Compute exact physical impulse magnitude for a given pen & normalized power [0..1].
 */
export function computeShotImpulseMagnitude(
  pen: PenDefinition,
  power: number,
  bodyMass = pen.physics.mass,
): number {
  const clamped = clamp(power, 0, 1);
  if (clamped < MIN_POWER_THRESHOLD) return 0;
  // Smooth slightly concave ramp: gentle flicks stay delicate; max pull reaches calibrated knockout punch
  const shaped = (clamped - MIN_POWER_THRESHOLD) / (1 - MIN_POWER_THRESHOLD);
  const curved = Math.pow(shaped, 1.10);
  const massFactor = Math.pow(bodyMass / REF_PEN_MASS, MASS_IMPULSE_EXPONENT);
  return BASE_MAX_IMPULSE * massFactor * curved;
}

/**
 * Minimum impulse required to break static friction against the desk for a stationary pen.
 * Very tiny impulses below this threshold are resisted cleanly by static friction.
 */
export function computeStaticBreakawayImpulse(pen: PenDefinition, desk: DeskSpec, bodyMass = pen.physics.mass): number {
  const muStatic =
    Math.min(1.0, pen.physics.friction * pen.physics.staticFrictionBoost) *
    desk.staticFrictionFactor;
  // Equivalent breakaway impulse corresponding to a brief ~0.018s finger push
  return muStatic * bodyMass * 9.81 * 0.018;
}

function computeGravityForDesk(desk: DeskSpec): { x: number; y: number; z: number } {
  const sx = desk.slopeAccelX ?? 0;
  const sz = desk.slopeAccelZ ?? 0;
  if (sx === 0 && sz === 0) {
    return { x: 0, y: -9.81, z: 0 };
  }
  const horizSq = sx * sx + sz * sz;
  const gy = -Math.sqrt(Math.max(1, 9.81 * 9.81 - horizSq));
  return { x: sx, y: gy, z: sz };
}

/**
 * Headless fixed-timestep Rapier3D simulation engine with:
 * - Compound multi-part pen rigid bodies (barrel, grip, collar, cap, rear button, metal tip, 3-piece pocket clip)
 * - Per-part friction & restitution modulated by arena surface physics
 * - Static breakaway friction & dissipative rolling/clip-desk resistance
 * - Optional slope gravity for tilted desk arenas
 * - Accurate contact points & collision part attribution
 * - Real desk-edge support & overhang wobble before falling
 */
export class PenPhysicsWorld {
  private world: RAPIER.World;
  private eventQueue: RAPIER.EventQueue;
  private desk: DeskSpec;
  private deskColliderHandle = -1;
  private floorColliderHandle = -1;
  private pens = new Map<number, ManagedPen>();
  private colliderToSeat = new Map<number, number>();
  private colliderToPart = new Map<number, PenPartKind>();
  private stepCount = 0;
  private quietSteps = 0;
  private shotStartStep = 0;
  private droppedOrder: number[] = [];

  constructor(desk: DeskSpec = STANDARD_DESK) {
    this.desk = desk;
    this.world = new RAPIER.World(computeGravityForDesk(desk));
    this.world.timestep = FIXED_DT;
    this.eventQueue = new RAPIER.EventQueue(true);
    this.buildStaticEnvironment(desk);
  }

  private buildStaticEnvironment(desk: DeskSpec): void {
    const bevel = desk.edgeBevel;
    const hx = desk.width * 0.5 - bevel;
    const hy = desk.thickness * 0.5 - bevel;
    const hz = desk.depth * 0.5 - bevel;

    // Sharp-beveled wooden plank top sits strictly at y = 0.0
    const deskDesc = RAPIER.ColliderDesc.roundCuboid(hx, hy, hz, bevel)
      .setTranslation(0, -desk.thickness * 0.5, 0)
      .setFriction(desk.friction)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Average)
      .setRestitution(desk.restitution)
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Average)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);

    const deskCol = this.world.createCollider(deskDesc);
    this.deskColliderHandle = deskCol.handle;

    // Classroom tiled floor below desk for realistic clatter & drop visual
    const floorDesc = RAPIER.ColliderDesc.cuboid(4, 0.05, 4)
      .setTranslation(0, desk.floorY - 0.05, 0)
      .setFriction(0.65)
      .setRestitution(0.24)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    const floorCol = this.world.createCollider(floorDesc);
    this.floorColliderHandle = floorCol.handle;
  }

  getDesk(): DeskSpec {
    return this.desk;
  }

  getStepCount(): number {
    return this.stepCount;
  }

  resetWorld(desk: DeskSpec, spawns: PenSpawnSpec[]): void {
    this.eventQueue.free();
    this.world.free();

    this.desk = desk;
    this.world = new RAPIER.World(computeGravityForDesk(desk));
    this.world.timestep = FIXED_DT;
    this.eventQueue = new RAPIER.EventQueue(true);
    this.pens.clear();
    this.colliderToSeat.clear();
    this.colliderToPart.clear();
    this.stepCount = 0;
    this.quietSteps = 0;
    this.shotStartStep = 0;
    this.droppedOrder = [];

    this.buildStaticEnvironment(desk);

    for (const spawn of spawns) {
      this.addPen(spawn);
    }

    // Gentle settle warm-up so resting contacts initialize cleanly without jitter
    for (let i = 0; i < 12; i++) {
      this.world.step(this.eventQueue);
    }
    this.eventQueue.drainCollisionEvents(() => {});
  }

  private addPen(spawn: PenSpawnSpec): void {
    const pen = getPenById(spawn.penId);
    const roll = spawn.roll ?? 0;
    const restY = getPenRestY(pen, roll);

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spawn.x, restY, spawn.z)
      .setRotation(yawRollToQuat(spawn.yaw, roll))
      .setLinearDamping(pen.physics.linearDamping + (this.desk.linearDampingAdd ?? 0))
      .setAngularDamping(pen.physics.angularDamping + (this.desk.angularDampingAdd ?? 0))
      .setCcdEnabled(true)
      .setCanSleep(false);

    const body = this.world.createRigidBody(bodyDesc);
    const attached = attachPenColliders(this.world, body, pen, {
      frictionMult: this.desk.penFrictionMult,
      restitutionMult: this.desk.penRestitutionMult,
    });
    const colliderHandles = attached.map((entry) => {
      this.colliderToSeat.set(entry.collider.handle, spawn.seatIndex);
      this.colliderToPart.set(entry.collider.handle, entry.part);
      return entry.collider.handle;
    });

    this.pens.set(spawn.seatIndex, {
      seatIndex: spawn.seatIndex,
      pen,
      body,
      colliderHandles,
      hasFallen: false,
      droppedAtStep: null,
      floorSoundPlayed: false,
    });
  }

  /**
   * Apply a calibrated horizontal flick impulse at the exact contact offset along the pen.
   * Respects deadzone, static breakaway friction, and strict speed limits — zero post-release boost!
   */
  applyShot(shot: ShotInput): boolean {
    const managed = this.pens.get(shot.seatIndex);
    if (!managed || managed.hasFallen) return false;

    const dirLen = Math.hypot(shot.aimDirX, shot.aimDirZ);
    if (dirLen < 1e-6) return false;

    const nx = shot.aimDirX / dirLen;
    const nz = shot.aimDirZ / dirLen;
    const effectivePower =
      shot.releaseSpeed !== undefined
        ? blendFlickPower(shot.power, shot.releaseSpeed)
        : clamp(shot.power, 0, 1);
    const actualMass = managed.body.mass() || managed.pen.physics.mass;
    const rawMag = computeShotImpulseMagnitude(managed.pen, effectivePower, actualMass);
    if (rawMag <= 0) return false;

    // Static breakaway friction resists extremely tiny accidental nudges using actual density-derived mass!
    const breakaway = computeStaticBreakawayImpulse(managed.pen, this.desk, actualMass);
    if (rawMag <= breakaway * 0.65) {
      return false;
    }
    // Smoothly subtract only a gentle static threshold so force curve remains continuous
    const mag = Math.max(rawMag * 0.35, rawMag - breakaway * 0.35);

    const clampedOffset = clamp(shot.contactOffset, -0.5, 0.5);
    const localZ = clampedOffset * managed.pen.physics.length;

    const pos = managed.body.translation();
    const rot = managed.body.rotation();
    const offsetWorld = rotateVecByQuat(0, 0, localZ, rot);
    const com = managed.body.worldCom();

    // Purely horizontal impulse applied at the pen's center-of-mass plane (zero upward hop!)
    const hitPoint = {
      x: pos.x + offsetWorld.x,
      y: com.y,
      z: pos.z + offsetWorld.z,
    };

    const impulse = {
      x: nx * mag,
      y: 0,
      z: nz * mag,
    };

    managed.body.wakeUp();
    managed.body.applyImpulseAtPoint(impulse, hitPoint, true);

    // Enforce realistic ceiling on immediate linear & angular speeds (prevents unnatural launches)
    this.clampBodySpeed(managed.body);

    this.quietSteps = 0;
    this.shotStartStep = this.stepCount;
    this.droppedOrder = [];
    return true;
  }

  private clampBodySpeed(body: RAPIER.RigidBody): void {
    const lv = body.linvel();
    const lSpeed = Math.hypot(lv.x, lv.y, lv.z);
    if (lSpeed > MAX_PEN_LINEAR_SPEED) {
      const s = MAX_PEN_LINEAR_SPEED / lSpeed;
      body.setLinvel({ x: lv.x * s, y: lv.y * s, z: lv.z * s }, true);
    }
    const av = body.angvel();
    const aSpeed = Math.hypot(av.x, av.y, av.z);
    if (aSpeed > MAX_PEN_ANGULAR_SPEED) {
      const s = MAX_PEN_ANGULAR_SPEED / aSpeed;
      body.setAngvel({ x: av.x * s, y: av.y * s, z: av.z * s }, true);
    }
  }

  /**
   * Apply physically dissipative rolling resistance & extra clip-on-desk friction
   * when a pen slides or rolls in contact with the wooden desk surface.
   * Never adds energy — strictly reduces velocity and spin realistically.
   */
  private applyDeskContactResistance(): void {
    const halfW = this.desk.width * 0.5;
    const halfD = this.desk.depth * 0.5;

    for (const managed of this.pens.values()) {
      if (managed.hasFallen) continue;
      const pos = managed.body.translation();
      // Only active when body sits near the wooden desk surface (not falling in mid-air)
      const onWoodRegion =
        pos.y > -0.015 &&
        pos.y < 0.045 &&
        Math.abs(pos.x) <= halfW + managed.pen.physics.length * 0.5 &&
        Math.abs(pos.z) <= halfD + managed.pen.physics.length * 0.5;
      if (!onWoodRegion) continue;

      const rot = managed.body.rotation();
      const clipUpWorld = rotateVecByQuat(0, 1, 0, rot);
      const axisWorld = rotateVecByQuat(0, 0, 1, rot);
      const clipDownness = clamp(-clipUpWorld.y, 0, 1); // 1.0 when clip touches wood straight down

      const lv = managed.body.linvel();
      const av = managed.body.angvel();
      const hSpeed = Math.hypot(lv.x, lv.z);
      const aSpeed = Math.hypot(av.x, av.y, av.z);

      // 1. Dissipative rolling resistance around the pen's longitudinal axis
      const rollSpin = av.x * axisWorld.x + av.y * axisWorld.y + av.z * axisWorld.z;
      if (Math.abs(rollSpin) > 0.005) {
        const rr = managed.pen.physics.rollingResistance * (this.desk.rollingResistanceMult ?? 1.0);
        // Protruding clip hitting the wood creates extra resistance against smooth rolling
        const clipBrake = clipDownness > 0.25 ? 1.0 + clipDownness * 2.4 : 1.0;
        const decay = Math.exp(-rr * 90 * clipBrake * FIXED_DT);
        const targetRoll = rollSpin * decay;
        const deltaRoll = targetRoll - rollSpin;
        managed.body.setAngvel(
          {
            x: av.x + axisWorld.x * deltaRoll,
            y: av.y + axisWorld.y * deltaRoll,
            z: av.z + axisWorld.z * deltaRoll,
          },
          true,
        );
      }

      // 2. Extra resistive drag when the protruding metal clip scrapes against the surface
      const fMult = this.desk.penFrictionMult ?? 1.0;
      if (clipDownness > 0.25 && hSpeed > 0.003) {
        const clipExtraDecel =
          (managed.pen.physics.clipFriction - managed.pen.physics.barrelFriction) *
          fMult *
          clipDownness *
          0.35 *
          9.81;
        const drop = Math.min(hSpeed, Math.max(0, clipExtraDecel) * FIXED_DT);
        const factor = (hSpeed - drop) / hSpeed;
        managed.body.setLinvel({ x: lv.x * factor, y: lv.y, z: lv.z * factor }, true);
      }

      // 3. Gentle smooth dry-friction stop at ultra-low creep speeds (prevents endless jitter/sliding)
      if (hSpeed > 0 && hSpeed < 0.012 && aSpeed < 0.14) {
        const effectiveDeskMu = Math.max(0.06, this.desk.friction);
        const mu = managed.pen.physics.friction * fMult * effectiveDeskMu * 18;
        const f = Math.max(0, 1 - mu * FIXED_DT);
        managed.body.setLinvel({ x: lv.x * f, y: lv.y, z: lv.z * f }, true);
        managed.body.setAngvel({ x: av.x * f, y: av.y * f, z: av.z * f }, true);
      }
    }
  }

  /**
   * Read the true estimated contact point between two Rapier colliders (falls back to midpoint).
   */
  private extractWorldContactPoint(
    h1: number,
    h2: number,
    fallbackPos1: { x: number; y: number; z: number },
    fallbackPos2: { x: number; y: number; z: number },
  ): { x: number; y: number; z: number } {
    const col1 = this.world.getCollider(h1);
    const col2 = this.world.getCollider(h2);
    if (col1 && col2) {
      let pt: { x: number; y: number; z: number } | null = null;
      this.world.contactPair(col1, col2, (manifold) => {
        const count = manifold.numContacts();
        if (count > 0) {
          const p1 = manifold.localContactPoint1(0);
          if (p1) {
            const t1 = col1.translation();
            const r1 = col1.rotation();
            const off = rotateVecByQuat(p1.x, p1.y, p1.z, r1);
            pt = { x: t1.x + off.x, y: t1.y + off.y, z: t1.z + off.z };
          }
        }
      });
      if (pt) return pt;
    }
    return {
      x: (fallbackPos1.x + fallbackPos2.x) * 0.5,
      y: (fallbackPos1.y + fallbackPos2.y) * 0.5,
      z: (fallbackPos1.z + fallbackPos2.z) * 0.5,
    };
  }

  /**
   * Advance the simulation by exactly one fixed 1/120 s step.
   */
  stepOnce(): PhysicsCollisionEvent[] {
    this.applyDeskContactResistance();
    this.world.step(this.eventQueue);
    this.stepCount += 1;

    const events: PhysicsCollisionEvent[] = [];

    this.eventQueue.drainCollisionEvents((h1, h2, started) => {
      if (!started) return;

      const s1 = this.colliderToSeat.get(h1);
      const s2 = this.colliderToSeat.get(h2);

      // Pen-to-pen contact (with true part attribution: clip/cap/barrel/grip/tip/button!)
      if (s1 !== undefined && s2 !== undefined && s1 !== s2) {
        const p1 = this.pens.get(s1);
        const p2 = this.pens.get(s2);
        if (!p1 || !p2) return;
        const v1 = p1.body.linvel();
        const v2 = p2.body.linvel();
        const relSpeed = Math.hypot(v1.x - v2.x, v1.y - v2.y, v1.z - v2.z);
        if (relSpeed > 0.01) {
          const pos = this.extractWorldContactPoint(
            h1,
            h2,
            p1.body.translation(),
            p2.body.translation(),
          );
          events.push({
            kind: 'pen-pen',
            seatA: s1,
            seatB: s2,
            penIdA: p1.pen.id,
            penIdB: p2.pen.id,
            partA: this.colliderToPart.get(h1),
            partB: this.colliderToPart.get(h2),
            intensity: Math.min(1, Math.max(0.08, relSpeed / 1.35)),
            position: pos,
          });
        }
        return;
      }

      // Pen hitting tiled floor after falling
      const seat = s1 ?? s2;
      const other = s1 !== undefined ? h2 : h1;
      const penHandle = s1 !== undefined ? h1 : h2;
      if (seat !== undefined && other === this.floorColliderHandle) {
        const managed = this.pens.get(seat);
        if (managed && !managed.floorSoundPlayed) {
          managed.floorSoundPlayed = true;
          const v = managed.body.linvel();
          const p = managed.body.translation();
          events.push({
            kind: 'pen-floor',
            seatA: seat,
            seatB: null,
            penIdA: managed.pen.id,
            penIdB: null,
            partA: this.colliderToPart.get(penHandle),
            intensity: Math.min(1, Math.hypot(v.x, v.y, v.z) / 3.2),
            position: { x: p.x, y: p.y, z: p.z },
          });
        }
        return;
      }

      // Pen tapping desk (clip slap or edge wobble impact)
      if (seat !== undefined && other === this.deskColliderHandle) {
        const managed = this.pens.get(seat);
        if (!managed) return;
        const v = managed.body.linvel();
        if (Math.abs(v.y) > 0.22) {
          const p = managed.body.translation();
          events.push({
            kind: 'pen-desk',
            seatA: seat,
            seatB: null,
            penIdA: managed.pen.id,
            penIdB: null,
            partA: this.colliderToPart.get(penHandle),
            intensity: Math.min(1, Math.abs(v.y) / 1.2),
            position: { x: p.x, y: p.y, z: p.z },
          });
        }
      }
    });

    // Update true fall detection & settle state
    let allSurvivingQuiet = true;
    for (const managed of this.pens.values()) {
      const pos = managed.body.translation();
      if (!managed.hasFallen && pos.y < FALL_RULE_DROP_Y) {
        managed.hasFallen = true;
        managed.droppedAtStep = this.stepCount;
        this.droppedOrder.push(managed.seatIndex);
      }

      if (!managed.hasFallen) {
        const lv = managed.body.linvel();
        const av = managed.body.angvel();
        const lSpeed = Math.hypot(lv.x, lv.y, lv.z);
        const aSpeed = Math.hypot(av.x, av.y, av.z);
        if (lSpeed > SETTLE_LINEAR_SPEED || aSpeed > SETTLE_ANGULAR_SPEED) {
          allSurvivingQuiet = false;
        }
      } else {
        const lv = managed.body.linvel();
        if (pos.y > this.desk.floorY + 0.08 && Math.hypot(lv.x, lv.y, lv.z) > 0.05) {
          allSurvivingQuiet = false;
        }
      }
    }

    if (allSurvivingQuiet) {
      this.quietSteps += 1;
    } else {
      this.quietSteps = 0;
    }

    return events;
  }

  /**
   * Inspect live physical support status of a pen on the desk (overhang, clip-down contact, tilt, fall).
   */
  getPenSupportState(seatIndex: number): PenSupportState | null {
    const managed = this.pens.get(seatIndex);
    if (!managed) return null;
    const pos = managed.body.translation();
    const rot = managed.body.rotation();
    const com = managed.body.worldCom();
    const halfW = this.desk.width * 0.5;
    const halfD = this.desk.depth * 0.5;

    const comInsideDesk = Math.abs(com.x) <= halfW && Math.abs(com.z) <= halfD;
    const m = getPenPartMetrics(managed.pen);
    const halfAxis = rotateVecByQuat(0, 0, m.halfLen, rot);
    const nibX = pos.x - halfAxis.x;
    const nibZ = pos.z - halfAxis.z;
    const capX = pos.x + halfAxis.x;
    const capZ = pos.z + halfAxis.z;
    const isOverhanging =
      Math.abs(nibX) > halfW ||
      Math.abs(nibZ) > halfD ||
      Math.abs(capX) > halfW ||
      Math.abs(capZ) > halfD;

    const clipUpWorld = rotateVecByQuat(0, 1, 0, rot);
    const clipTouchingDesk = !managed.hasFallen && clipUpWorld.y < -0.25 && pos.y < 0.04;

    const axisLen = Math.hypot(halfAxis.x, halfAxis.y, halfAxis.z) || 1;
    const tiltAngleRad = Math.asin(clamp(Math.abs(halfAxis.y) / axisLen, 0, 1));

    const isGroundedOnDesk = !managed.hasFallen && pos.y > -0.02 && pos.y < 0.045;

    return {
      isGroundedOnDesk,
      isOverhanging,
      clipTouchingDesk,
      comInsideDesk,
      tiltAngleRad,
      hasFallen: managed.hasFallen,
    };
  }

  isSettled(): { settled: boolean; timedOut: boolean } {
    const elapsedSteps = this.stepCount - this.shotStartStep;
    if (elapsedSteps >= MAX_SHOT_STEPS) {
      return { settled: true, timedOut: true };
    }
    return { settled: this.quietSteps >= SETTLE_REQUIRED_STEPS, timedOut: false };
  }

  runUntilSettled(): SettleSnapshot {
    while (true) {
      this.stepOnce();
      const status = this.isSettled();
      if (status.settled) {
        return {
          stepCount: this.stepCount,
          settled: true,
          timedOut: status.timedOut,
          transforms: this.getTransforms(),
          droppedOrder: [...this.droppedOrder],
        };
      }
    }
  }

  getTransforms(): PenBodyTransform[] {
    const out: PenBodyTransform[] = [];
    for (const managed of this.pens.values()) {
      const p = managed.body.translation();
      const r = managed.body.rotation();
      const lv = managed.body.linvel();
      const av = managed.body.angvel();
      out.push({
        seatIndex: managed.seatIndex,
        penId: managed.pen.id,
        position: { x: p.x, y: p.y, z: p.z },
        rotation: { x: r.x, y: r.y, z: r.z, w: r.w },
        linVel: { x: lv.x, y: lv.y, z: lv.z },
        angVel: { x: av.x, y: av.y, z: av.z },
        hasFallen: managed.hasFallen,
        droppedAtStep: managed.droppedAtStep,
      });
    }
    return out.sort((a, b) => a.seatIndex - b.seatIndex);
  }

  applyAuthoritativeTransforms(transforms: PenBodyTransform[]): void {
    for (const t of transforms) {
      const managed = this.pens.get(t.seatIndex);
      if (!managed) continue;
      managed.body.setTranslation(t.position, true);
      managed.body.setRotation(t.rotation, true);
      managed.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      managed.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      managed.hasFallen = t.hasFallen;
      managed.droppedAtStep = t.droppedAtStep;
      if (t.hasFallen && !this.droppedOrder.includes(t.seatIndex)) {
        this.droppedOrder.push(t.seatIndex);
      }
    }
    this.quietSteps = SETTLE_REQUIRED_STEPS;
  }

  setPenRemoved(seatIndex: number): void {
    const managed = this.pens.get(seatIndex);
    if (!managed) return;
    managed.hasFallen = true;
    managed.body.setTranslation({ x: 10 + seatIndex, y: this.desk.floorY - 2, z: 0 }, true);
    managed.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    managed.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  getMaxSlideSpeed(): number {
    let max = 0;
    for (const managed of this.pens.values()) {
      if (managed.hasFallen) continue;
      const p = managed.body.translation();
      if (p.y > 0.04) continue;
      const lv = managed.body.linvel();
      const s = Math.hypot(lv.x, lv.z);
      if (s > max) max = s;
    }
    return max;
  }

  getLocalComZ(seatIndex: number): number {
    const managed = this.pens.get(seatIndex);
    if (!managed) return 0;
    return managed.body.localCom().z;
  }

  /** Actual total mass (kg) computed by Rapier3D from every part's real density × volume */
  getBodyMass(seatIndex: number): number {
    const managed = this.pens.get(seatIndex);
    if (!managed) return 0;
    return managed.body.mass();
  }

  getColliderCount(seatIndex: number): number {
    return this.pens.get(seatIndex)?.colliderHandles.length ?? 0;
  }

  getPartCounts(seatIndex: number): Partial<Record<PenPartKind, number>> {
    const managed = this.pens.get(seatIndex);
    const counts: Partial<Record<PenPartKind, number>> = {};
    if (!managed) return counts;
    for (const handle of managed.colliderHandles) {
      const part = this.colliderToPart.get(handle);
      if (part) {
        counts[part] = (counts[part] ?? 0) + 1;
      }
    }
    return counts;
  }

  dispose(): void {
    this.eventQueue.free();
    this.world.free();
  }
}

export function getSpawnPenIds(seats: Array<{ penId: PenId }>): PenId[] {
  return seats.map((s) => s.penId);
}
