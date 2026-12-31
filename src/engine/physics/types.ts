import type { PenId } from '@/data/pens';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export type PenPartKind = 'barrel' | 'grip' | 'cap' | 'clip' | 'tail' | 'button' | 'collar';

export type ArenaId =
  | 'classic-wood'
  | 'glass-table'
  | 'rough-bench'
  | 'notebook-paper'
  | 'tilted-desk';

export type ArenaSoundSurface = 'wood' | 'glass' | 'rough-wood' | 'paper';

export interface DeskSpec {
  id: 'standard' | 'party' | 'grand';
  /** Active arena preset ID (defaults to 'classic-wood') */
  arenaId?: ArenaId;
  /** Total playable top width along X (meters) */
  width: number;
  /** Total playable top depth along Z (meters) */
  depth: number;
  /** Wooden plank thickness (meters) */
  thickness: number;
  /** Crisp worn wood edge bevel so overhanging pens can teeter before tipping */
  edgeBevel: number;
  /** Dynamic friction coefficient of playing surface */
  friction: number;
  /** Static breakaway multiplier relative to dynamic surface friction */
  staticFrictionFactor: number;
  /** Restitution of playing surface */
  restitution: number;
  /** Optional multiplier on pen collider friction for this surface (default 1.0) */
  penFrictionMult?: number;
  /** Optional multiplier on pen collider restitution for this surface (default 1.0) */
  penRestitutionMult?: number;
  /** Optional additional linear damping on this surface (default 0) */
  linearDampingAdd?: number;
  /** Optional additional angular damping on this surface (default 0) */
  angularDampingAdd?: number;
  /** Optional multiplier on dissipative rolling resistance (default 1.0) */
  rollingResistanceMult?: number;
  /** Optional visual & physical desk incline around Z axis in degrees (+ = left high, right low) */
  tiltDeg?: number;
  /** Optional local +X gravity acceleration component due to slope (m/s²) */
  slopeAccelX?: number;
  /** Optional local +Z gravity acceleration component due to slope (m/s²) */
  slopeAccelZ?: number;
  /** Surface acoustic material family */
  soundSurface?: ArenaSoundSurface;
  /** Floor Y position relative to desk top (y=0) */
  floorY: number;
}

export interface PenSpawnSpec {
  seatIndex: number;
  penId: PenId;
  x: number;
  z: number;
  /** Heading rotation around +Y axis (radians). 0 = pen length along Z axis (+Z cap, -Z nib). */
  yaw: number;
  /** Initial axial roll angle around local Z (radians). 0 = clip facing up (+Y), PI = clip resting on desk (-Y). */
  roll?: number;
}

export interface PenBodyTransform {
  seatIndex: number;
  penId: PenId;
  position: Vec3;
  rotation: Quat;
  linVel: Vec3;
  angVel: Vec3;
  hasFallen: boolean;
  droppedAtStep: number | null;
}

export interface ShotInput {
  seatIndex: number;
  /** Normalized longitudinal hit point along pen local Z: -0.5 (nib tip) to +0.5 (cap end) */
  contactOffset: number;
  /** Normalized horizontal aim direction X */
  aimDirX: number;
  /** Normalized horizontal aim direction Z */
  aimDirZ: number;
  /** Normalized drag-distance power in [0, 1] */
  power: number;
  /** Optional normalized pointer release velocity [0, 1] blended with drag distance */
  releaseSpeed?: number;
}

export interface PhysicsCollisionEvent {
  kind: 'pen-pen' | 'pen-desk' | 'pen-floor';
  seatA: number;
  seatB: number | null;
  penIdA: PenId;
  penIdB: PenId | null;
  partA?: PenPartKind;
  partB?: PenPartKind;
  /** Approximate relative impact speed in m/s */
  intensity: number;
  /** True estimated world contact point between colliders */
  position: Vec3;
}

export interface PenSupportState {
  isGroundedOnDesk: boolean;
  isOverhanging: boolean;
  clipTouchingDesk: boolean;
  comInsideDesk: boolean;
  tiltAngleRad: number;
  hasFallen: boolean;
}

export interface SettleSnapshot {
  stepCount: number;
  settled: boolean;
  timedOut: boolean;
  transforms: PenBodyTransform[];
  /** Seats whose pens dropped off the desk during this shot (in drop order) */
  droppedOrder: number[];
}

export interface SpawnSlot {
  x: number;
  z: number;
  yaw: number;
  roll?: number;
}
