import type { PenId } from '@/data/pens';
import type { HouseRules } from '@/data/rules';
import type { DeskSpec, PenBodyTransform, ShotInput } from '@/engine/physics/types';

export type GameModeKind = 'local' | 'friend' | 'solo'; // 'solo' reserved for v2 AI Championship

export type MatchPhase =
  | 'lobby'
  | 'countdown'
  | 'aiming'
  | 'simulating'
  | 'round-over'
  | 'match-over';

export interface MatchSeat {
  seatIndex: number;
  playerId: string;
  name: string;
  penId: PenId;
  wins: number;
  seriesWins: number;
  eliminated: boolean;
  connected: boolean;
  ready: boolean;
  idleStrikes: number;
  isBot?: boolean;
}

export interface RoundOutcome {
  kind: 'winner' | 'double-out-replay' | 'self-out' | 'forfeit' | 'continue';
  winnerSeatIndex: number | null;
  loserSeatIndex: number | null;
  newlyEliminated: number[];
  message: string;
}

export interface MatchStateSnapshot {
  mode: GameModeKind;
  phase: MatchPhase;
  desk: DeskSpec;
  rules: HouseRules;
  targetWins: number;
  roundNumber: number;
  turnNumber: number;
  openingSeatIndex: number;
  activeSeatIndex: number;
  seats: MatchSeat[];
  transforms: PenBodyTransform[];
  lastOutcome: RoundOutcome | null;
  matchWinnerSeatIndex: number | null;
  matchesPlayed: number;
  thoughtSeed: number;
  /** Optional room metadata when mode === 'friend' */
  roomCode?: string;
  isHost?: boolean;
  isSpectator?: boolean;
  /** Disconnect grace notice (seconds left) */
  pausedForDisconnect?: {
    playerName: string;
    secondsLeft: number;
  } | null;
  /** Online turn countdown (seconds left out of 30) */
  turnSecondsLeft?: number | null;
  countdownValue?: number | null;
}

/**
 * Shared interface enabling future v2 modes (Solo AI Championship, Corridor Labs)
 * without refactoring physics, rendering, or stationery UI shells.
 */
export interface GameModeController {
  readonly mode: GameModeKind;
  getSnapshot(): MatchStateSnapshot;
  subscribe(listener: (snap: MatchStateSnapshot) => void): () => void;
  submitShot(shot: ShotInput): void;
  onSimulationSettled(transforms: PenBodyTransform[], droppedOrder: number[]): void;
  dispose(): void;
}
