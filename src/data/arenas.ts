import type { ArenaId, ArenaSoundSurface, DeskSpec } from '@/engine/physics/types';

export type ArenaDifficulty = 'Easy' | 'Balanced' | 'Tactical' | 'Tricky' | 'Hard';

export interface ArenaPhysicsConfig {
  /** Dynamic friction coefficient of the playing surface */
  friction: number;
  /** Static breakaway multiplier relative to dynamic friction */
  staticFrictionFactor: number;
  /** Surface restitution (bounciness) */
  restitution: number;
  /** Multiplier applied to each pen collider's own material friction on this surface */
  penFrictionMult: number;
  /** Multiplier applied to each pen collider's own restitution on this surface */
  penRestitutionMult: number;
  /** Extra linear damping added on top of each pen's intrinsic linear damping */
  linearDampingAdd: number;
  /** Extra angular damping added on top of each pen's intrinsic angular damping */
  angularDampingAdd: number;
  /** Multiplier applied to dissipative rolling resistance while touching the surface */
  rollingResistanceMult: number;
  /** Desk incline angle around Z axis in degrees (+ = left high, right low along +X) */
  tiltDeg: number;
  /** Gravity acceleration along local +X caused by desk slope (m/s²) */
  slopeAccelX: number;
  /** Gravity acceleration along local +Z caused by desk slope (m/s²) */
  slopeAccelZ: number;
}

export interface ArenaDefinition {
  id: ArenaId;
  name: string;
  shortName: string;
  description: string;
  frictionLabel: string;
  frictionRating: number; // 1 (lowest) .. 5 (highest)
  difficulty: ArenaDifficulty;
  soundSurface: ArenaSoundSurface;
  physics: ArenaPhysicsConfig;
  accentColor: string;
}

const GRAVITY = 9.81;

function slopeFromTiltDeg(deg: number): number {
  return deg === 0 ? 0 : Number((GRAVITY * Math.sin((deg * Math.PI) / 180)).toFixed(4));
}

export const DEFAULT_ARENA_ID: ArenaId = 'classic-wood';

/**
 * Five physically distinct playable arenas.
 * Every arena modifies actual Rapier3D surface friction, breakaway resistance,
 * restitution, linear/angular damping, rolling resistance, or slope gravity —
 * never just a background swap.
 */
export const ARENA_ROSTER: readonly ArenaDefinition[] = [
  {
    id: 'classic-wood',
    name: 'Classic Wooden School Desk',
    shortName: 'Classic Desk',
    description: 'Worn honey-teak plank with balanced slide, spin, and bounce.',
    frictionLabel: 'Medium',
    frictionRating: 3,
    difficulty: 'Balanced',
    soundSurface: 'wood',
    accentColor: '#9c6c42',
    physics: {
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
    },
  },
  {
    id: 'glass-table',
    name: 'Smooth Glass Table',
    shortName: 'Glass Table',
    description: 'Ultra-slick tempered glass. Long slides, crisp rebounds, easy overshoots.',
    frictionLabel: 'Low',
    frictionRating: 1,
    difficulty: 'Hard',
    soundSurface: 'glass',
    accentColor: '#6eaab2',
    physics: {
      friction: 0.035,
      staticFrictionFactor: 0.72,
      restitution: 0.25,
      penFrictionMult: 0.46,
      penRestitutionMult: 1.12,
      linearDampingAdd: 0,
      angularDampingAdd: 0,
      rollingResistanceMult: 0.42,
      tiltDeg: 0,
      slopeAccelX: 0,
      slopeAccelZ: 0,
    },
  },
  {
    id: 'rough-bench',
    name: 'Rough Wooden Bench',
    shortName: 'Rough Bench',
    description: 'Aged, scratched timber that grips pens and kills spin fast.',
    frictionLabel: 'High',
    frictionRating: 5,
    difficulty: 'Tactical',
    soundSurface: 'rough-wood',
    accentColor: '#60432b',
    physics: {
      friction: 0.46,
      staticFrictionFactor: 1.44,
      restitution: 0.09,
      penFrictionMult: 1.42,
      penRestitutionMult: 0.85,
      linearDampingAdd: 0.52,
      angularDampingAdd: 1.35,
      rollingResistanceMult: 1.85,
      tiltDeg: 0,
      slopeAccelX: 0,
      slopeAccelZ: 0,
    },
  },
  {
    id: 'notebook-paper',
    name: 'Notebook Paper Surface',
    shortName: 'Notebook',
    description: 'Open ruled notebook sheets. Cushioned drops and controlled medium-high grip.',
    frictionLabel: 'Med-High',
    frictionRating: 4,
    difficulty: 'Easy',
    soundSurface: 'paper',
    accentColor: '#5d84b0',
    physics: {
      friction: 0.32,
      staticFrictionFactor: 1.32,
      restitution: 0.08,
      penFrictionMult: 1.16,
      penRestitutionMult: 0.84,
      linearDampingAdd: 0.24,
      angularDampingAdd: 0.65,
      rollingResistanceMult: 1.35,
      tiltDeg: 0,
      slopeAccelX: 0,
      slopeAccelZ: 0,
    },
  },
  {
    id: 'tilted-desk',
    name: 'Slightly Tilted Desk',
    shortName: 'Tilted Desk',
    description: 'Propped wooden desk slanting right. Gravity bends every moving shot downhill.',
    frictionLabel: 'Medium ↘',
    frictionRating: 2,
    difficulty: 'Tricky',
    soundSurface: 'wood',
    accentColor: '#c98838',
    physics: {
      friction: 0.16,
      staticFrictionFactor: 1.18,
      restitution: 0.16,
      penFrictionMult: 0.84,
      penRestitutionMult: 1.0,
      linearDampingAdd: 0,
      angularDampingAdd: 0,
      rollingResistanceMult: 0.92,
      tiltDeg: 4.2,
      slopeAccelX: slopeFromTiltDeg(4.2),
      slopeAccelZ: 0,
    },
  },
];

export function isArenaId(value: unknown): value is ArenaId {
  return (
    value === 'classic-wood' ||
    value === 'glass-table' ||
    value === 'rough-bench' ||
    value === 'notebook-paper' ||
    value === 'tilted-desk'
  );
}

export function getArenaById(id?: ArenaId | string | null): ArenaDefinition {
  if (id) {
    const found = ARENA_ROSTER.find((a) => a.id === id);
    if (found) return found;
  }
  return ARENA_ROSTER[0]!;
}

export function pickRandomArenaId(excludeId?: ArenaId): ArenaId {
  const candidates = excludeId ? ARENA_ROSTER.filter((a) => a.id !== excludeId) : ARENA_ROSTER;
  const pick = candidates[Math.floor(Math.random() * candidates.length)] ?? ARENA_ROSTER[0]!;
  return pick.id;
}

export function applyArenaToDesk(baseDesk: DeskSpec, arenaId?: ArenaId): DeskSpec {
  const arena = getArenaById(arenaId);
  const p = arena.physics;
  return {
    ...baseDesk,
    arenaId: arena.id,
    friction: p.friction,
    staticFrictionFactor: p.staticFrictionFactor,
    restitution: p.restitution,
    penFrictionMult: p.penFrictionMult,
    penRestitutionMult: p.penRestitutionMult,
    linearDampingAdd: p.linearDampingAdd,
    angularDampingAdd: p.angularDampingAdd,
    rollingResistanceMult: p.rollingResistanceMult,
    tiltDeg: p.tiltDeg,
    slopeAccelX: p.slopeAccelX,
    slopeAccelZ: p.slopeAccelZ,
    soundSurface: arena.soundSurface,
  };
}
