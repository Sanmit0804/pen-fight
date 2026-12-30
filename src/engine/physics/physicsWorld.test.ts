import { describe, expect, it, beforeAll } from 'vitest';
import { getPenById, PEN_ROSTER } from '@/data/pens';
import { blendFlickPower, ensureRapierReady, PenPhysicsWorld } from './physicsWorld';
import { computeRoundSpawnSlots, FIXED_DT, STANDARD_DESK } from './constants';

function wrapYawAbs(q: { x: number; y: number; z: number; w: number }): number {
  const fwdX = 2 * (q.x * q.z + q.w * q.y);
  const fwdZ = 1 - 2 * (q.x * q.x + q.y * q.y);
  return Math.abs(Math.atan2(fwdX, fwdZ));
}

function runWithFrameRate(fps: number, penId: '045' | 'vector' | 'trimax' | 'v5' | 'megatop', power: number) {
  const world = new PenPhysicsWorld(STANDARD_DESK);
  world.resetWorld(STANDARD_DESK, [
    { seatIndex: 0, penId, x: -0.25, z: 0.08, yaw: 0.2 },
    { seatIndex: 1, penId: 'v5', x: 0.08, z: 0.02, yaw: Math.PI * 0.5 },
  ]);
  world.applyShot({
    seatIndex: 0,
    contactOffset: 0.12,
    aimDirX: 0.98,
    aimDirZ: -0.2,
    power,
  });

  const frameDt = 1 / fps;
  let accum = 0;
  let steps = 0;
  while (steps < 780) {
    accum += frameDt;
    while (accum >= FIXED_DT) {
      world.stepOnce();
      accum -= FIXED_DT;
      steps += 1;
      if (world.isSettled().settled) {
        const res = world.getTransforms();
        world.dispose();
        return res;
      }
    }
  }
  const res = world.getTransforms();
  world.dispose();
  return res;
}

describe('Sleek Capped Pen Physics, Material Density & Clip Colliders', () => {
  beforeAll(async () => {
    await ensureRapierReady();
  });

  it('constructs every pen as a compound capped rigid body with barrel, cap, closed tail, button, collar, and 3-piece clip', () => {
    const world = new PenPhysicsWorld(STANDARD_DESK);
    world.resetWorld(STANDARD_DESK, [
      { seatIndex: 0, penId: '045', x: -0.2, z: 0, yaw: 0 },
      { seatIndex: 1, penId: 'vector', x: 0, z: 0, yaw: 0 },
      { seatIndex: 2, penId: 'trimax', x: 0.2, z: 0, yaw: 0 },
    ]);

    for (const seat of [0, 1, 2]) {
      const parts = world.getPartCounts(seat);
      expect(parts.barrel).toBe(1);
      expect(parts.cap).toBe(1);
      expect(parts.tail).toBe(1);
      expect(parts.button).toBe(1);
      expect(parts.collar).toBe(1);
      expect(parts.clip).toBe(3);
    }
    expect(world.getPartCounts(2).grip).toBe(1);
    world.dispose();
  });

  it('computes real per-material masses from density × volume (stainless P-Vector >> Tri-Max > R-045 > Octane)', () => {
    const masses: Record<string, number> = {};
    for (const pen of PEN_ROSTER) {
      const w = new PenPhysicsWorld(STANDARD_DESK);
      w.resetWorld(STANDARD_DESK, [{ seatIndex: 0, penId: pen.id, x: 0, z: 0, yaw: 0 }]);
      masses[pen.id] = w.getBodyMass(0);
      w.dispose();
    }
    console.info(
      '[Material Masses (g)]',
      Object.fromEntries(Object.entries(masses).map(([k, v]) => [k, `${(v * 1000).toFixed(2)}g`])),
    );

    // Steel Parker Vector must be significantly denser & heavier than plastic & composite pens
    expect(masses.vector!).toBeGreaterThan(masses.trimax! * 1.45);
    expect(masses.trimax!).toBeGreaterThan(masses['045']! * 1.2);
    expect(masses['045']!).toBeGreaterThan(masses.octane!);
  });

  it('Scenario 1: resting pens stay stationary on wood without floating or drifting', () => {
    const world = new PenPhysicsWorld(STANDARD_DESK);
    world.resetWorld(STANDARD_DESK, [
      { seatIndex: 0, penId: '045', x: -0.2, z: 0, yaw: 0, roll: 0 },
      { seatIndex: 1, penId: 'trimax', x: 0, z: 0, yaw: 0.4, roll: 0 },
      { seatIndex: 2, penId: 'vector', x: 0.2, z: 0, yaw: 0, roll: Math.PI },
    ]);

    const initial = world.getTransforms();
    for (let i = 0; i < 240; i++) {
      world.stepOnce();
    }
    const after = world.getTransforms();

    for (let i = 0; i < 3; i++) {
      const drift = Math.hypot(
        after[i]!.position.x - initial[i]!.position.x,
        after[i]!.position.z - initial[i]!.position.z,
      );
      expect(drift).toBeLessThan(0.005);
      expect(after[i]!.hasFallen).toBe(false);
    }
    expect(world.getPenSupportState(2)?.clipTouchingDesk).toBe(true);
    world.dispose();
  });

  it('Scenarios 2 & 3: gentle flick moves short distance; strong flick travels further without unnatural boost', () => {
    const measure = (power: number) => {
      const w = new PenPhysicsWorld(STANDARD_DESK);
      w.resetWorld(STANDARD_DESK, [{ seatIndex: 0, penId: '045', x: -0.32, z: 0, yaw: Math.PI * 0.5 }]);
      w.applyShot({ seatIndex: 0, contactOffset: 0, aimDirX: 1, aimDirZ: 0, power });
      const end = w.runUntilSettled();
      const dist = end.transforms[0]!.position.x - -0.32;
      const fallen = end.transforms[0]!.hasFallen;
      w.dispose();
      return { dist, fallen };
    };

    const deadzone = measure(0.04);
    const gentle = measure(0.24);
    const medium = measure(0.50);
    const strong = measure(0.85);

    console.info(
      `[Calibration] R-045 lengthwise slide: dead=${deadzone.dist.toFixed(3)}m | gentle(0.24)=${gentle.dist.toFixed(3)}m | med(0.50)=${medium.dist.toFixed(3)}m | strong(0.85)=${strong.dist.toFixed(3)}m`,
    );

    expect(deadzone.dist).toBeLessThan(0.005);
    expect(gentle.dist).toBeGreaterThan(0.015);
    expect(gentle.dist).toBeLessThan(0.16);
    expect(medium.dist).toBeGreaterThan(gentle.dist * 1.6);
    expect(strong.dist).toBeGreaterThan(medium.dist * 1.4);
    expect(strong.fallen).toBe(false);
  });

  it('Scenario 4: colliding at direct vs glancing angles yields distinctly different outcomes', () => {
    const collideAt = (targetZ: number) => {
      const w = new PenPhysicsWorld(STANDARD_DESK);
      w.resetWorld(STANDARD_DESK, [
        { seatIndex: 0, penId: '045', x: -0.18, z: 0, yaw: Math.PI * 0.5 },
        { seatIndex: 1, penId: '045', x: 0.08, z: targetZ, yaw: 0 },
      ]);
      w.applyShot({ seatIndex: 0, contactOffset: 0, aimDirX: 1, aimDirZ: 0, power: 0.72 });
      const end = w.runUntilSettled();
      const target = end.transforms[1]!;
      const dx = target.position.x - 0.08;
      const yaw = wrapYawAbs(target.rotation);
      w.dispose();
      return { dx, yaw };
    };

    const direct = collideAt(0);
    const glancing = collideAt(0.068);
    console.info(
      `[Angles] direct=(dx=${direct.dx.toFixed(3)}, yaw=${direct.yaw.toFixed(2)}) | glancing=(dx=${glancing.dx.toFixed(3)}, yaw=${glancing.yaw.toFixed(2)})`,
    );
    expect(direct.dx).toBeGreaterThan(glancing.dx + 0.02);
    expect(glancing.yaw).toBeGreaterThan(0.15);
  });

  it('Scenario 5: pocket clip affects desk sliding resistance and collision response', () => {
    const testRoll = (roll: number) => {
      const w = new PenPhysicsWorld(STANDARD_DESK);
      w.resetWorld(STANDARD_DESK, [{ seatIndex: 0, penId: 'vector', x: -0.35, z: 0, yaw: 0, roll }]);
      w.applyShot({ seatIndex: 0, contactOffset: 0, aimDirX: 1, aimDirZ: 0, power: 0.45 });
      const end = w.runUntilSettled();
      const dist = end.transforms[0]!.position.x - -0.35;
      w.dispose();
      return dist;
    };

    const clipUpDist = testRoll(0);
    const clipDownDist = testRoll(Math.PI);
    console.info(
      `[Clip-vs-Desk] P-Vector lateral flick: clipUp=${clipUpDist.toFixed(3)}m vs clipDown=${clipDownDist.toFixed(3)}m`,
    );
    expect(clipUpDist).toBeGreaterThan(clipDownDist * 1.15);

    const collideCapSide = (roll: number) => {
      const wClip = new PenPhysicsWorld(STANDARD_DESK);
      wClip.resetWorld(STANDARD_DESK, [
        { seatIndex: 0, penId: 'vector', x: -0.105, z: 0.048, yaw: Math.PI * 0.5, roll: 0 },
        { seatIndex: 1, penId: 'v5', x: 0.05, z: 0, yaw: 0, roll },
      ]);
      wClip.applyShot({ seatIndex: 0, contactOffset: 0, aimDirX: 1, aimDirZ: 0, power: 0.68 });
      const partsHit: string[] = [];
      for (let i = 0; i < 420; i++) {
        const evs = wClip.stepOnce();
        for (const e of evs) {
          if (e.kind === 'pen-pen') {
            if (e.partA) partsHit.push(e.partA);
            if (e.partB) partsHit.push(e.partB);
          }
        }
        if (wClip.isSettled().settled) break;
      }
      const end = wClip.getTransforms();
      wClip.dispose();
      return { partsHit: [...new Set(partsHit)], targetX: end[1]!.position.x, yaw: wrapYawAbs(end[1]!.rotation) };
    };

    const hitClip = collideCapSide(-Math.PI * 0.5);
    const hitSmooth = collideCapSide(Math.PI * 0.5);
    console.info(
      `[Clip-Hit] clipFacing=(parts=${hitClip.partsHit.join(',')}, x=${hitClip.targetX.toFixed(3)}, yaw=${hitClip.yaw.toFixed(2)}) | smoothFacing=(parts=${hitSmooth.partsHit.join(',')}, x=${hitSmooth.targetX.toFixed(3)}, yaw=${hitSmooth.yaw.toFixed(2)})`,
    );
    expect(hitClip.partsHit.length).toBeGreaterThan(0);
    expect(hitClip.targetX).toBeGreaterThan(0.055);
  });

  it('Scenario 6: ordinary shots do not guarantee a one-shot knockout', () => {
    const slots = computeRoundSpawnSlots(2, STANDARD_DESK, 0);
    const shotOutcomes: Array<{ power: number; targetFallen: boolean; shooterFallen: boolean; targetDist: number }> = [];

    for (const power of [0.45, 0.62, 0.78, 1.0]) {
      const w = new PenPhysicsWorld(STANDARD_DESK);
      w.resetWorld(STANDARD_DESK, [
        { seatIndex: 0, penId: '045', x: slots[0]!.x, z: slots[0]!.z, yaw: slots[0]!.yaw },
        { seatIndex: 1, penId: '045', x: slots[1]!.x, z: slots[1]!.z, yaw: slots[1]!.yaw },
      ]);
      w.applyShot({ seatIndex: 0, contactOffset: 0, aimDirX: 0, aimDirZ: -1, power });
      const end = w.runUntilSettled();
      const target = end.transforms[1]!;
      const shooter = end.transforms[0]!;
      shotOutcomes.push({
        power,
        targetFallen: target.hasFallen,
        shooterFallen: shooter.hasFallen,
        targetDist: Math.abs(target.position.z - slots[1]!.z),
      });
      w.dispose();
    }

    console.info('[One-Shot Balance]', shotOutcomes);
    expect(shotOutcomes[0]!.targetFallen).toBe(false);
    expect(shotOutcomes[1]!.targetFallen).toBe(false);
  });

  it('Scenarios 7 & 8: a weighted pen can overhang past the desk edge without falling until CoM leaves support', () => {
    const halfD = STANDARD_DESK.depth * 0.5;
    const w = new PenPhysicsWorld(STANDARD_DESK);
    w.resetWorld(STANDARD_DESK, [
      { seatIndex: 0, penId: 'megatop', x: 0, z: halfD - 0.004, yaw: Math.PI },
    ]);
    for (let i = 0; i < 240; i++) {
      w.stepOnce();
    }
    const support = w.getPenSupportState(0)!;
    expect(support.isOverhanging).toBe(true);
    expect(support.hasFallen).toBe(false);

    w.applyShot({ seatIndex: 0, contactOffset: 0, aimDirX: 0, aimDirZ: 1, power: 0.42 });
    const afterPush = w.runUntilSettled();
    expect(afterPush.transforms[0]!.hasFallen).toBe(true);
    w.dispose();
  });

  it('Scenario 9 & 10: multi-shot rallies behave consistently and stay deterministic across 30fps and 120fps (< 2mm)', () => {
    const t30 = runWithFrameRate(30, '045', 0.65);
    const t120 = runWithFrameRate(120, '045', 0.65);
    for (let i = 0; i < t30.length; i++) {
      const a = t30[i]!;
      const b = t120[i]!;
      const dist = Math.hypot(
        a.position.x - b.position.x,
        a.position.y - b.position.y,
        a.position.z - b.position.z,
      );
      expect(dist).toBeLessThan(0.002);
    }

    const triWorld = new PenPhysicsWorld(STANDARD_DESK);
    triWorld.resetWorld(STANDARD_DESK, [{ seatIndex: 0, penId: 'trimax', x: -0.35, z: 0, yaw: 0 }]);
    triWorld.applyShot({ seatIndex: 0, contactOffset: 0, aimDirX: 1, aimDirZ: 0, power: 0.48 });
    const triDist = triWorld.runUntilSettled().transforms[0]!.position.x - -0.35;
    triWorld.dispose();

    const v5World = new PenPhysicsWorld(STANDARD_DESK);
    v5World.resetWorld(STANDARD_DESK, [{ seatIndex: 0, penId: 'v5', x: -0.35, z: 0, yaw: 0 }]);
    v5World.applyShot({ seatIndex: 0, contactOffset: 0, aimDirX: 1, aimDirZ: 0, power: 0.48 });
    const v5Dist = v5World.runUntilSettled().transforms[0]!.position.x - -0.35;
    v5World.dispose();

    expect(v5Dist).toBeGreaterThan(triDist * 1.4);

    // MegaTop shifted CoM from heavy cap density!
    const megaWorld = new PenPhysicsWorld(STANDARD_DESK);
    megaWorld.resetWorld(STANDARD_DESK, [{ seatIndex: 0, penId: 'megatop', x: -0.3, z: 0, yaw: 0 }]);
    const megaComZ = megaWorld.getLocalComZ(0);
    megaWorld.dispose();
    expect(Math.abs(megaComZ)).toBeGreaterThan(0.01);

    expect(blendFlickPower(0.4, 0.9)).toBeGreaterThan(blendFlickPower(0.4, 0.0));
    expect(blendFlickPower(1.0, 1.0)).toBe(1.0);
    expect(blendFlickPower(0.03, 1.0)).toBe(0);
    expect(getPenById('vector').physics.density.barrel).toBeGreaterThan(getPenById('trimax').physics.density.barrel);
  });
});
