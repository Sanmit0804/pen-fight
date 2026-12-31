import { applyArenaToDesk } from '@/data/arenas';
import type { ArenaId, DeskSpec, SpawnSlot } from './types';

/** Strict fixed physics step (120 Hz) for cross-device determinism */
export const FIXED_DT = 1 / 120;

/** Clamp incoming frame delta so background tab resumes never explode simulation */
export const MAX_ACCUM_DT = 0.05;

/** Settle criteria: surviving pens stay quiet continuously for 480 ms (allows overhang teeters to resolve!) */
export const SETTLE_LINEAR_SPEED = 0.006;
export const SETTLE_ANGULAR_SPEED = 0.065;
export const SETTLE_REQUIRED_STEPS = Math.round(0.48 / FIXED_DT); // 58 steps = 480ms
export const MAX_SHOT_STEPS = Math.round(6.5 / FIXED_DT); // 780 steps = 6.5s cap

/** Fall Rule threshold below desk top (y = 0) — clearly past the 36mm plank */
export const FALL_RULE_DROP_Y = -0.08;

/**
 * Calibrated flick impulse envelope (fixes easy 1-shot knockouts!).
 * - Weak flick (power ~0.24): controlled ~3–7 cm positioning nudge
 * - Medium flick (power ~0.50): ~16–26 cm approach & bump (keeps opponent safely on desk)
 * - Strong flick (power ~0.85): ~35–48 cm strike (pushes near edge, sets up overhang drama)
 * - Max-power clean direct hit (power = 1.0): CAN score a 1-hit knockout with clean alignment
 */
export const REF_PEN_MASS = 0.0138;
export const BASE_MAX_IMPULSE = 0.0255;
export const MASS_IMPULSE_EXPONENT = 0.48;
export const MIN_POWER_THRESHOLD = 0.07;

/** Absolute physical safety ceilings preventing unnatural launches or tunneling */
export const MAX_PEN_LINEAR_SPEED = 2.05;
export const MAX_PEN_ANGULAR_SPEED = 24.0;

/** Drag distance (m in desk space) and release speed (m/s in desk space) for flick blending */
export const MAX_DRAG_WORLD_DIST = 0.23;
export const MAX_RELEASE_SPEED_WORLD = 1.6;
export const DRAG_POWER_WEIGHT = 0.78;
export const RELEASE_SPEED_WEIGHT = 0.22;

/** Standard 2–3 player school desk (smooth worn varnished wood, crisp 2.8mm bevel for real overhang teeters) */
export const STANDARD_DESK: DeskSpec = {
  id: 'standard',
  arenaId: 'classic-wood',
  width: 1.0,
  depth: 0.62,
  thickness: 0.036,
  edgeBevel: 0.0028,
  friction: 0.20,
  staticFrictionFactor: 1.24,
  restitution: 0.16,
  penFrictionMult: 1.0,
  penRestitutionMult: 1.0,
  linearDampingAdd: 0,
  angularDampingAdd: 0,
  rollingResistanceMult: 1.0,
  tiltDeg: 0,
  slopeAccelX: 0,
  slopeAccelZ: 0,
  soundSurface: 'wood',
  floorY: -0.74,
};

/** Wider 4–6 player party desk */
export const PARTY_DESK: DeskSpec = {
  id: 'party',
  arenaId: 'classic-wood',
  width: 1.35,
  depth: 0.80,
  thickness: 0.038,
  edgeBevel: 0.0028,
  friction: 0.20,
  staticFrictionFactor: 1.24,
  restitution: 0.16,
  penFrictionMult: 1.0,
  penRestitutionMult: 1.0,
  linearDampingAdd: 0,
  angularDampingAdd: 0,
  rollingResistanceMult: 1.0,
  tiltDeg: 0,
  slopeAccelX: 0,
  slopeAccelZ: 0,
  soundSurface: 'wood',
  floorY: -0.74,
};

/** Grand 7–10 player online/party desk */
export const GRAND_DESK: DeskSpec = {
  id: 'grand',
  arenaId: 'classic-wood',
  width: 1.72,
  depth: 1.02,
  thickness: 0.04,
  edgeBevel: 0.0028,
  friction: 0.20,
  staticFrictionFactor: 1.24,
  restitution: 0.16,
  penFrictionMult: 1.0,
  penRestitutionMult: 1.0,
  linearDampingAdd: 0,
  angularDampingAdd: 0,
  rollingResistanceMult: 1.0,
  tiltDeg: 0,
  slopeAccelX: 0,
  slopeAccelZ: 0,
  soundSurface: 'wood',
  floorY: -0.74,
};

export function getDeskForPlayerCount(playerCount: number, arenaId?: ArenaId): DeskSpec {
  const base = playerCount >= 7 ? GRAND_DESK : playerCount >= 4 ? PARTY_DESK : STANDARD_DESK;
  if (!arenaId || arenaId === 'classic-wood') return base;
  return applyArenaToDesk(base, arenaId);
}

/**
 * Compute fair, well-spaced starting positions inside safe desk margins.
 * Positions rotate by `roundOffset` every round so no player stays near the same edge.
 */
export function computeRoundSpawnSlots(
  playerCount: number,
  desk: DeskSpec,
  roundIndex: number,
): SpawnSlot[] {
  const baseSlots: SpawnSlot[] = [];

  if (playerCount === 2) {
    // Classic school-desk face-off: 26.6cm apart with 17.7cm margin behind each pen
    // so medium shots reach & clack cleanly while ordinary hits don't 1-shot knockout!
    const zOffset = desk.depth * 0.215;
    baseSlots.push(
      { x: 0, z: zOffset, yaw: Math.PI * 0.5, roll: 0 },
      { x: 0, z: -zOffset, yaw: -Math.PI * 0.5, roll: 0 },
    );
  } else if (playerCount === 3) {
    const rx = desk.width * 0.27;
    const rz = desk.depth * 0.24;
    for (let i = 0; i < 3; i++) {
      const angle = Math.PI / 2 + (i * 2 * Math.PI) / 3;
      const x = Math.cos(angle) * rx;
      const z = Math.sin(angle) * rz;
      baseSlots.push({ x, z, yaw: -angle, roll: 0 });
    }
  } else if (playerCount <= 6) {
    const rx = desk.width * 0.30;
    const rz = desk.depth * 0.255;
    for (let i = 0; i < playerCount; i++) {
      const angle = Math.PI / 2 + (i * 2 * Math.PI) / playerCount;
      const x = Math.cos(angle) * rx;
      const z = Math.sin(angle) * rz;
      baseSlots.push({ x, z, yaw: -angle, roll: 0 });
    }
  } else {
    // 7–10 players: wider oval with generous tangential spacing (~30cm center-to-center) so zero pens touch
    const rx = desk.width * 0.37;
    const rz = desk.depth * 0.34;
    for (let i = 0; i < playerCount; i++) {
      const angle = Math.PI / 2 + (i * 2 * Math.PI) / playerCount;
      const x = Math.cos(angle) * rx;
      const z = Math.sin(angle) * rz;
      baseSlots.push({ x, z, yaw: -angle, roll: 0 });
    }
  }

  const rot = ((roundIndex % playerCount) + playerCount) % playerCount;
  return baseSlots.map((_, seatIdx) => baseSlots[(seatIdx + rot) % playerCount]!);
}
