import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { getPenById, type PenId } from '@/data/pens';
import {
  FIXED_DT,
  MAX_ACCUM_DT,
  MAX_DRAG_WORLD_DIST,
  MAX_RELEASE_SPEED_WORLD,
  MIN_POWER_THRESHOLD,
} from '@/engine/physics/constants';
import type {
  DeskSpec,
  PenBodyTransform,
  PhysicsCollisionEvent,
  ShotInput,
} from '@/engine/physics/types';
import { blendFlickPower, PenPhysicsWorld } from '@/engine/physics/physicsWorld';
import { triggerHaptic } from '@/utils/browser';
import { AimVisualizer } from './aimVisualizer';
import { buildClassroomEnvironment, type ClassroomEnvironment } from './classroomScene';
import { FxManager } from './fxManager';
import { buildPenMesh, type BuiltPenMesh } from './penMesh';

export interface ViewportCallbacks {
  onShotReleased: (shot: ShotInput) => void;
  onCollisionEvent: (event: PhysicsCollisionEvent) => void;
  onSlideSpeed: (speed: number) => void;
  onSimulationSettled: (transforms: PenBodyTransform[], droppedOrder: number[]) => void;
  onFlickLaunch: (penId: PenId, power: number) => void;
  onExitWalkMode?: () => void;
}

const DRAG_SAMPLE_WINDOW_MS = 95;

/**
 * Coordinates the Three.js classroom renderer, responsive framing, Walk Round the Desk
 * clamped orbit controls, touch-safe pull-and-release raycasting, and fixed-timestep
 * Rapier3D physics accumulator.
 */
export class GameViewport {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private classroom: ClassroomEnvironment;
  private aimVis: AimVisualizer;
  private fx: FxManager;
  private physics: PenPhysicsWorld;
  private callbacks: ViewportCallbacks;

  private penMeshes = new Map<number, BuiltPenMesh>();
  private penHitMeshes: THREE.Mesh[] = [];
  private penIds = new Map<number, PenId>();

  private rafId: number | null = null;
  private lastTimeMs = 0;
  private accumulator = 0;
  private disposed = false;

  private activeSeatIndex = 0;
  private canAimNow = false;
  private isSimulating = false;
  private walkMode = false;
  private isReturningCamera = false;

  private defaultCamPos = new THREE.Vector3(0, 0.96, 0.72);
  private defaultTarget = new THREE.Vector3(0, 0, -0.04);

  // Pointer slingshot state (enforces strictly single pointer — no multi-touch cheats!)
  private activePointerId: number | null = null;
  private aimSeatIndex: number | null = null;
  private aimContactOffset = 0;
  private aimContactWorld = new THREE.Vector3();
  private aimStartWorld = new THREE.Vector3();
  private aimPointerWorld = new THREE.Vector3();
  private dragSamples: Array<{ x: number; z: number; t: number }> = [];
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private deskPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private resizeObserver: ResizeObserver;
  private currentDesk: DeskSpec;

  constructor(
    container: HTMLElement,
    initialDesk: DeskSpec,
    physics: PenPhysicsWorld,
    callbacks: ViewportCallbacks,
  ) {
    this.container = container;
    this.currentDesk = initialDesk;
    this.physics = physics;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#2c3a32');
    this.scene.fog = new THREE.Fog('#2c3a32', 2.6, 5.8);

    const rect = container.getBoundingClientRect();
    const width = Math.max(1, rect.width || window.innerWidth);
    const height = Math.max(1, rect.height || window.innerHeight);

    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 16);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 0.48;
    this.controls.maxDistance = 2.6;
    this.controls.minPolarAngle = 0.24; // ~14° from top
    this.controls.maxPolarAngle = 1.24; // ~71° from top
    this.controls.enabled = false; // Enabled strictly in Walk Round the Desk mode

    this.classroom = buildClassroomEnvironment(initialDesk);
    this.scene.add(this.classroom.group);

    this.aimVis = new AimVisualizer();
    this.scene.add(this.aimVis.group);

    this.fx = new FxManager();
    this.scene.add(this.fx.group);

    this.computeDefaultCamera(width, height, initialDesk);
    this.camera.position.copy(this.defaultCamPos);
    this.controls.target.copy(this.defaultTarget);
    this.controls.update();

    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.lastTimeMs = performance.now();
    this.loop(this.lastTimeMs);
  }

  private computeDefaultCamera(width: number, height: number, desk: DeskSpec): void {
    const aspect = width / Math.max(1, height);
    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov * 0.5) * aspect);

    // Reserve visual margin for top blackboard HUD (~16% height) & drop-off edges
    const isPortrait = aspect < 0.85;
    const fitW = desk.width * (isPortrait ? 1.14 : 1.18);
    const fitD = desk.depth * (isPortrait ? 1.48 : 1.42);

    const distForW = (fitW * 0.5) / Math.tan(hFov * 0.5);
    const distForD = (fitD * 0.5) / Math.tan(vFov * 0.5);
    const dist = Math.max(distForW, distForD, 0.88);

    // Classic high-3/4 classroom look slightly from student bench side
    const polarAngle = isPortrait ? 0.42 : 0.62;
    const targetZ = isPortrait ? -0.09 : -0.065;
    this.defaultTarget.set(0, 0, targetZ);
    this.defaultCamPos.set(
      0,
      Math.cos(polarAngle) * dist,
      targetZ + Math.sin(polarAngle) * dist,
    );
  }

  handleResize(): void {
    if (this.disposed) return;
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.computeDefaultCamera(width, height, this.currentDesk);
    if (!this.walkMode) {
      this.camera.position.copy(this.defaultCamPos);
      this.controls.target.copy(this.defaultTarget);
      this.controls.update();
    }
  }

  syncDeskAndPens(desk: DeskSpec, seats: Array<{ seatIndex: number; penId: PenId }>): void {
    this.currentDesk = desk;
    this.classroom.updateDesk(desk);
    const rect = this.container.getBoundingClientRect();
    this.computeDefaultCamera(Math.max(1, rect.width), Math.max(1, rect.height), desk);
    if (!this.walkMode) {
      this.camera.position.copy(this.defaultCamPos);
      this.controls.target.copy(this.defaultTarget);
      this.controls.update();
    }

    // Check whether existing pen meshes match seat count & IDs
    let matches = this.penMeshes.size === seats.length;
    if (matches) {
      for (const s of seats) {
        if (this.penIds.get(s.seatIndex) !== s.penId) {
          matches = false;
          break;
        }
      }
    }
    if (!matches) {
      this.clearPenMeshes();
      for (const s of seats) {
        const pen = getPenById(s.penId);
        const built = buildPenMesh(pen, s.seatIndex);
        this.scene.add(built.group);
        this.penMeshes.set(s.seatIndex, built);
        this.penHitMeshes.push(built.hitMesh);
        this.penIds.set(s.seatIndex, s.penId);
      }
    }
    this.applyTransformsToMeshes(this.physics.getTransforms());
  }

  private clearPenMeshes(): void {
    for (const built of this.penMeshes.values()) {
      this.scene.remove(built.group);
      built.dispose();
    }
    this.penMeshes.clear();
    this.penHitMeshes = [];
    this.penIds.clear();
  }

  setTurnState(activeSeatIndex: number, canAimNow: boolean, isSimulating: boolean): void {
    this.activeSeatIndex = activeSeatIndex;
    this.canAimNow = canAimNow;
    this.isSimulating = isSimulating;
    if (!canAimNow || isSimulating) {
      this.cancelActiveAim();
    }
  }

  setWalkMode(enabled: boolean): void {
    this.walkMode = enabled;
    this.controls.enabled = enabled;
    this.isReturningCamera = false;
    if (enabled) {
      this.cancelActiveAim();
    } else {
      this.resetCamera();
    }
  }

  resetCamera(): void {
    this.isReturningCamera = true;
  }

  snapMeshesToTransforms(transforms: PenBodyTransform[]): void {
    this.applyTransformsToMeshes(transforms);
  }

  triggerKnockoutEffect(): void {
    this.fx.triggerKnockoutShake();
  }

  private applyTransformsToMeshes(transforms: PenBodyTransform[]): void {
    for (const t of transforms) {
      const built = this.penMeshes.get(t.seatIndex);
      if (!built) continue;
      built.group.position.set(t.position.x, t.position.y, t.position.z);
      built.group.quaternion.set(t.rotation.x, t.rotation.y, t.rotation.z, t.rotation.w);
      built.group.visible = t.position.y > -1.5;
    }
  }

  private bindEvents(): void {
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('pointercancel', this.onPointerCancel);
  }

  private unbindEvents(): void {
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.onPointerDown);
    el.removeEventListener('pointermove', this.onPointerMove);
    el.removeEventListener('pointerup', this.onPointerUp);
    el.removeEventListener('pointercancel', this.onPointerCancel);
  }

  private updatePointerNdc(ev: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private intersectDesk(ev: PointerEvent, out: THREE.Vector3): boolean {
    this.updatePointerNdc(ev);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    return this.raycaster.ray.intersectPlane(this.deskPlane, out) !== null;
  }

  private onPointerDown = (ev: PointerEvent): void => {
    if (!this.canAimNow || this.isSimulating) return;
    if (this.activePointerId !== null) return; // Ignore multi-touch second finger!

    this.updatePointerNdc(ev);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    const activeBuilt = this.penMeshes.get(this.activeSeatIndex);
    if (!activeBuilt) return;

    // Strictly allow flicking ONLY the active player's own pen
    const hits = this.raycaster.intersectObject(activeBuilt.hitMesh, false);
    if (hits.length === 0) return;

    // Auto snap-back from Walk Round the Desk when player grabs their pen!
    if (this.walkMode) {
      this.walkMode = false;
      this.controls.enabled = false;
      this.isReturningCamera = true;
      this.callbacks.onExitWalkMode?.();
    }

    const hit = hits[0]!;
    const localPt = activeBuilt.group.worldToLocal(hit.point.clone());
    const penId = this.penIds.get(this.activeSeatIndex) ?? '045';
    const pen = getPenById(penId);
    const contactOffset = THREE.MathUtils.clamp(localPt.z / pen.physics.length, -0.5, 0.5);

    // Exact world hit point along barrel centerline
    const exactLocal = new THREE.Vector3(0, 0, contactOffset * pen.physics.length);
    const contactWorld = activeBuilt.group.localToWorld(exactLocal);
    contactWorld.y = 0;

    if (!this.intersectDesk(ev, this.aimStartWorld)) {
      this.aimStartWorld.copy(contactWorld);
    }

    this.activePointerId = ev.pointerId;
    this.aimSeatIndex = this.activeSeatIndex;
    this.aimContactOffset = contactOffset;
    this.aimContactWorld.copy(contactWorld);
    this.aimPointerWorld.copy(this.aimStartWorld);
    this.dragSamples = [{ x: this.aimStartWorld.x, z: this.aimStartWorld.z, t: performance.now() }];
    this.renderer.domElement.setPointerCapture(ev.pointerId);

    this.aimVis.updateAim({
      active: true,
      isCancelled: true,
      contactWorld: this.aimContactWorld,
      aimDirX: 0,
      aimDirZ: 0,
      power: 0,
      pointerWorld: this.aimPointerWorld,
    });
  };

  private computeReleaseSpeedNormalized(aimDirX: number, aimDirZ: number): number {
    if (this.dragSamples.length < 2) return 0;
    const now = performance.now();
    const cutoff = now - DRAG_SAMPLE_WINDOW_MS;
    const recent = this.dragSamples.filter((s) => s.t >= cutoff);
    if (recent.length < 2) return 0;

    const first = recent[0]!;
    const last = recent[recent.length - 1]!;
    const dtSec = (last.t - first.t) / 1000;
    if (dtSec < 0.008) return 0;

    const vx = (last.x - first.x) / dtSec;
    const vz = (last.z - first.z) / dtSec;
    const pullBackComponent = Math.max(0, -(vx * aimDirX + vz * aimDirZ));
    const speedMag = Math.min(Math.hypot(vx, vz), pullBackComponent * 1.25 + Math.hypot(vx, vz) * 0.25);
    return THREE.MathUtils.clamp(speedMag / MAX_RELEASE_SPEED_WORLD, 0, 1);
  }

  private computeAimVector(includeReleaseSpeed = false): {
    dx: number;
    dz: number;
    power: number;
    releaseSpeed: number;
    isCancelled: boolean;
  } {
    // Slingshot: pulling back from start point shoots in opposite direction!
    const pullX = this.aimStartWorld.x - this.aimPointerWorld.x;
    const pullZ = this.aimStartWorld.z - this.aimPointerWorld.z;
    const dist = Math.hypot(pullX, pullZ);
    const dragPower = THREE.MathUtils.clamp(dist / MAX_DRAG_WORLD_DIST, 0, 1);
    const isCancelled = dragPower < MIN_POWER_THRESHOLD || dist < 1e-4;
    if (isCancelled) {
      return { dx: 0, dz: 0, power: 0, releaseSpeed: 0, isCancelled: true };
    }
    const dx = pullX / dist;
    const dz = pullZ / dist;
    const releaseSpeed = includeReleaseSpeed ? this.computeReleaseSpeedNormalized(dx, dz) : 0;
    const power = includeReleaseSpeed ? blendFlickPower(dragPower, releaseSpeed) : dragPower;
    return { dx, dz, power, releaseSpeed, isCancelled: false };
  }

  private onPointerMove = (ev: PointerEvent): void => {
    if (this.activePointerId !== ev.pointerId) return;
    if (!this.intersectDesk(ev, this.aimPointerWorld)) return;

    const now = performance.now();
    this.dragSamples.push({ x: this.aimPointerWorld.x, z: this.aimPointerWorld.z, t: now });
    const cutoff = now - DRAG_SAMPLE_WINDOW_MS * 1.5;
    while (this.dragSamples.length > 2 && (this.dragSamples[0]?.t ?? now) < cutoff) {
      this.dragSamples.shift();
    }

    const aim = this.computeAimVector(false);
    this.aimVis.updateAim({
      active: true,
      isCancelled: aim.isCancelled,
      contactWorld: this.aimContactWorld,
      aimDirX: aim.dx,
      aimDirZ: aim.dz,
      power: aim.power,
      pointerWorld: this.aimPointerWorld,
    });
  };

  private onPointerUp = (ev: PointerEvent): void => {
    if (this.activePointerId !== ev.pointerId) return;
    const seatIndex = this.aimSeatIndex;
    const contactOffset = this.aimContactOffset;
    const aim = this.computeAimVector(true);

    this.cancelActiveAim();

    if (seatIndex === null || aim.isCancelled || !this.canAimNow || this.isSimulating) {
      return;
    }

    const penId = this.penIds.get(seatIndex) ?? '045';
    triggerHaptic(10);
    this.callbacks.onFlickLaunch(penId, aim.power);
    this.callbacks.onShotReleased({
      seatIndex,
      contactOffset,
      aimDirX: aim.dx,
      aimDirZ: aim.dz,
      power: aim.power,
    });
  };

  private onPointerCancel = (ev: PointerEvent): void => {
    if (this.activePointerId !== ev.pointerId) return;
    this.cancelActiveAim();
  };

  private cancelActiveAim(): void {
    if (this.activePointerId !== null) {
      try {
        this.renderer.domElement.releasePointerCapture(this.activePointerId);
      } catch {
        // already released
      }
    }
    this.activePointerId = null;
    this.aimSeatIndex = null;
    this.dragSamples = [];
    this.aimVis.updateAim(null);
  }

  private loop = (nowMs: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = Math.max(0, (nowMs - this.lastTimeMs) / 1000);
    this.lastTimeMs = nowMs;
    const dt = Math.min(rawDt, MAX_ACCUM_DT);
    const timeSec = nowMs * 0.001;

    // Step Rapier3D strictly at fixed 1/120 s when simulating
    if (this.isSimulating) {
      this.accumulator += dt;
      while (this.accumulator >= FIXED_DT) {
        const events = this.physics.stepOnce();
        for (const ev of events) {
          this.callbacks.onCollisionEvent(ev);
          if (ev.kind === 'pen-pen') {
            this.fx.spawnImpact(ev.position.x, ev.position.y, ev.position.z, ev.intensity);
          }
        }
        this.accumulator -= FIXED_DT;

        const status = this.physics.isSettled();
        if (status.settled) {
          this.isSimulating = false;
          this.accumulator = 0;
          this.callbacks.onSlideSpeed(0);
          const snap = this.physics.getTransforms();
          this.applyTransformsToMeshes(snap);
          // Collect droppedOrder cleanly by checking fallen transforms
          const fallenSeats = snap
            .filter((t) => t.hasFallen)
            .sort((a, b) => (a.droppedAtStep ?? 999999) - (b.droppedAtStep ?? 999999))
            .map((t) => t.seatIndex);
          this.callbacks.onSimulationSettled(snap, fallenSeats);
          break;
        }
      }
      if (this.isSimulating) {
        this.applyTransformsToMeshes(this.physics.getTransforms());
        this.callbacks.onSlideSpeed(this.physics.getMaxSlideSpeed());
      }
    } else {
      this.accumulator = 0;
      this.callbacks.onSlideSpeed(0);
    }

    // Active turn chalk highlight
    const activeMesh = this.penMeshes.get(this.activeSeatIndex);
    const activePenId = this.penIds.get(this.activeSeatIndex);
    if (activeMesh && activePenId && !this.isSimulating && activeMesh.group.visible) {
      const pen = getPenById(activePenId);
      const q = activeMesh.group.quaternion;
      const fwdX = 2 * (q.x * q.z + q.w * q.y);
      const fwdZ = 1 - 2 * (q.x * q.x + q.y * q.y);
      const yaw = Math.atan2(fwdX, fwdZ);
      this.aimVis.updateTurnHighlight(
        true,
        activeMesh.group.position.x,
        activeMesh.group.position.z,
        yaw,
        pen.physics.length,
        timeSec,
        this.canAimNow,
      );
    } else {
      this.aimVis.updateTurnHighlight(false, 0, 0, 0, 0.16, timeSec, false);
    }

    // Smooth camera return from Walk Round the Desk
    if (this.isReturningCamera && !this.walkMode) {
      const alpha = 1 - Math.exp(-8 * dt);
      this.camera.position.lerp(this.defaultCamPos, alpha);
      this.controls.target.lerp(this.defaultTarget, alpha);
      if (
        this.camera.position.distanceTo(this.defaultCamPos) < 0.005 &&
        this.controls.target.distanceTo(this.defaultTarget) < 0.005
      ) {
        this.camera.position.copy(this.defaultCamPos);
        this.controls.target.copy(this.defaultTarget);
        this.isReturningCamera = false;
      }
    }

    this.controls.update();
    this.classroom.updateDust(timeSec);

    const shake = this.fx.update(dt);
    if (shake.shakeX !== 0 || shake.shakeY !== 0) {
      this.camera.position.x += shake.shakeX;
      this.camera.position.y += shake.shakeY;
      this.renderer.render(this.scene, this.camera);
      this.camera.position.x -= shake.shakeX;
      this.camera.position.y -= shake.shakeY;
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  };

  dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.unbindEvents();
    this.resizeObserver.disconnect();
    this.clearPenMeshes();
    this.aimVis.dispose();
    this.fx.dispose();
    this.classroom.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
