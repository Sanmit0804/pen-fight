import type { PenId } from '@/data/pens';
import type { DeskSpec, PenPartKind, PhysicsCollisionEvent } from '@/engine/physics/types';

export type ReplaySpeed = 1 | 0.5 | 0.25 | 0.1;

export type ReplayTriggerKind = 'elimination' | 'double-out' | 'self-out' | 'impact';

export type ReplayCameraMode =
  | 'orbit'
  | 'free'
  | 'follow'
  | 'closeup'
  | 'top'
  | 'side';

export type ReplayPhase = 'impact' | 'slow-motion' | 'knockout' | 'final-shot';

export interface ReplayPenPose {
  seatIndex: number;
  penId: PenId;
  px: number;
  py: number;
  pz: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  vx: number;
  vy: number;
  vz: number;
  avx: number;
  avy: number;
  avz: number;
  hasFallen: boolean;
}

export interface ReplayRecordedEvent {
  frameIndex: number;
  timeSec: number;
  kind: PhysicsCollisionEvent['kind'] | 'fall';
  seatA: number;
  seatB: number | null;
  penIdA: PenId;
  penIdB: PenId | null;
  partA?: PenPartKind;
  partB?: PenPartKind;
  intensity: number;
  px: number;
  py: number;
  pz: number;
}

export interface ReplayFrame {
  frameIndex: number;
  timeSec: number;
  pens: ReplayPenPose[];
}

export interface ReplayClip {
  id: string;
  triggerKind: ReplayTriggerKind;
  label: string;
  /** Pen seat that triggered/caused the elimination or main hit */
  attackerSeatIndex: number | null;
  /** Eliminated pen seat(s) to highlight and track during knockout phase */
  eliminatedSeatIndices: number[];
  /** Desk specification active during the recorded shot (for exact 3D stage reconstruction) */
  desk?: DeskSpec;
  /** Total clip duration in seconds (relative to clip start = 0..durationSec) */
  durationSec: number;
  /** Exact relative timestamp (s) of the key pen-pen impact */
  impactTimeSec: number;
  /** Exact relative timestamp (s) when eliminated pen drops off the desk (or null) */
  knockoutTimeSec: number | null;
  /** Normalized [0..1] highlight marker for the key collision/elimination moment */
  keyMomentProgress: number;
  /** Normalized [0..1] marker for the fall/knockout moment (when applicable) */
  knockoutProgress: number | null;
  /** Primary collision focus world point in desk-local space */
  focusX: number;
  focusY: number;
  focusZ: number;
  /** Immutable snapshot sequence captured during live gameplay (zero physics re-simulation) */
  frames: ReplayFrame[];
  /** Recorded collision & fall events with relative timestamps [0..durationSec] */
  events: ReplayRecordedEvent[];
}

export interface ReplayPlaybackState {
  active: boolean;
  clipLabel: string;
  triggerKind: ReplayTriggerKind;
  phase: ReplayPhase;
  cameraMode: ReplayCameraMode;
  paused: boolean;
  speed: ReplaySpeed;
  progress: number; // 0..1
  currentTimeSec: number;
  durationSec: number;
  keyMomentProgress: number;
  knockoutProgress: number | null;
  /** Whether the dedicated high-quality 3D stage is active (false = lightweight fallback) */
  isDedicated3D: boolean;
  /** Whether subtle desktop depth-of-field pass is enabled */
  dofEnabled: boolean;
  /** Shows the subtle final-shot KNOCKOUT! beat during Phase 4 */
  showKnockoutBeat: boolean;
}

export const REPLAY_SPEED_OPTIONS: readonly ReplaySpeed[] = [1, 0.5, 0.25, 0.1];
export const REPLAY_DEFAULT_SPEED: ReplaySpeed = 0.25;

export const REPLAY_CAMERA_MODES: ReadonlyArray<{ id: ReplayCameraMode; label: string }> = [
  { id: 'orbit', label: 'Orbit' },
  { id: 'free', label: 'Free' },
  { id: 'follow', label: 'Follow Pen' },
  { id: 'closeup', label: 'Close-Up' },
  { id: 'top', label: 'Top' },
  { id: 'side', label: 'Side' },
];
