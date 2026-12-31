import type { PenId } from '@/data/pens';
import { getTargetWinsForPlayerCount, type HouseRules } from '@/data/rules';
import { computeRoundSpawnSlots, getDeskForPlayerCount } from '@/engine/physics/constants';
import { PenPhysicsWorld } from '@/engine/physics/physicsWorld';
import type { ArenaId, PenBodyTransform, ShotInput } from '@/engine/physics/types';
import {
  getMatchWinnerSeatIndex,
  getNextOpeningSeatIndex,
  getNextTurnSeatIndex,
  resolveShotOutcome,
} from '@/modes/matchRules';
import type { GameModeController, MatchSeat, MatchStateSnapshot } from '@/modes/types';
import { saveLocalNames, saveLocalParty, type SavedLocalParty } from '@/utils/storage';

export interface LocalSetupSeat {
  name: string;
  penId: PenId;
  seriesWins?: number;
}

export interface LocalMatchConfig {
  seats: LocalSetupSeat[];
  rules: HouseRules;
  arenaId?: ArenaId;
  matchesPlayed?: number;
}

/**
 * Local Pass-and-Play controller supporting 2–6 players on one device:
 * - 2P Duel: standard arena desk, first to 3, alternating opener & rotated spawns
 * - 3P Desk: standard arena desk, Last Pen Standing, first to 3
 * - 4–6P Party: wider arena desk, Last Pen Standing, first to 2, series standings + save/resume
 */
export class LocalMatchController implements GameModeController {
  readonly mode = 'local' as const;
  private physics: PenPhysicsWorld;
  private listeners = new Set<(snap: MatchStateSnapshot) => void>();
  private snap: MatchStateSnapshot;
  private roundAdvanceTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingAdvanceIsReplay: boolean | null = null;
  private roundAdvancePaused = false;
  private lastShotShooterSeat = 0;
  private onRoundWinnerCallback?: (winnerName: string, isMatchWin: boolean, isDoubleOut: boolean) => void;

  constructor(
    physics: PenPhysicsWorld,
    config: LocalMatchConfig,
    callbacks?: { onRoundWinner?: (winnerName: string, isMatchWin: boolean, isDoubleOut: boolean) => void },
  ) {
    this.physics = physics;
    this.onRoundWinnerCallback = callbacks?.onRoundWinner;

    const count = config.seats.length;
    const desk = getDeskForPlayerCount(count, config.arenaId ?? 'classic-wood');
    const targetWins = getTargetWinsForPlayerCount(count);

    saveLocalNames(config.seats.map((s) => s.name));

    const seats: MatchSeat[] = config.seats.map((s, idx) => ({
      seatIndex: idx,
      playerId: `local-${idx}`,
      name: s.name,
      penId: s.penId,
      wins: 0,
      seriesWins: s.seriesWins ?? 0,
      eliminated: false,
      connected: true,
      ready: true,
      idleStrikes: 0,
    }));

    this.snap = {
      mode: 'local',
      phase: 'aiming',
      desk,
      rules: { ...config.rules },
      targetWins,
      roundNumber: 1,
      turnNumber: 1,
      openingSeatIndex: 0,
      activeSeatIndex: 0,
      seats,
      transforms: [],
      lastOutcome: null,
      matchWinnerSeatIndex: null,
      matchesPlayed: config.matchesPlayed ?? 0,
      thoughtSeed: Math.floor(Math.random() * 100),
    };

    this.spawnRoundPens();
  }

  private emit(): void {
    const cloned: MatchStateSnapshot = {
      ...this.snap,
      seats: this.snap.seats.map((s) => ({ ...s })),
      transforms: this.snap.transforms.map((t) => ({ ...t })),
    };
    for (const l of this.listeners) l(cloned);
  }

  private spawnRoundPens(): void {
    const slots = computeRoundSpawnSlots(
      this.snap.seats.length,
      this.snap.desk,
      this.snap.roundNumber - 1,
    );
    const spawns = this.snap.seats.map((s, idx) => ({
      seatIndex: s.seatIndex,
      penId: s.penId,
      x: slots[idx]!.x,
      z: slots[idx]!.z,
      yaw: slots[idx]!.yaw,
    }));
    this.physics.resetWorld(this.snap.desk, spawns);
    this.snap.seats = this.snap.seats.map((s) => ({ ...s, eliminated: false }));
    this.snap.transforms = this.physics.getTransforms();
  }

  getSnapshot(): MatchStateSnapshot {
    return this.snap;
  }

  subscribe(listener: (snap: MatchStateSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snap);
    return () => {
      this.listeners.delete(listener);
    };
  }

  submitShot(shot: ShotInput): void {
    if (this.snap.phase !== 'aiming') return;
    if (shot.seatIndex !== this.snap.activeSeatIndex) return;
    const applied = this.physics.applyShot(shot);
    if (!applied) return;
    this.lastShotShooterSeat = shot.seatIndex;
    this.snap.phase = 'simulating';
    this.snap.lastOutcome = null;
    this.emit();
  }

  getLastShotShooterSeat(): number {
    return this.lastShotShooterSeat;
  }

  pauseRoundAdvance(): void {
    this.roundAdvancePaused = true;
    this.clearTimer();
  }

  resumeRoundAdvance(): void {
    this.roundAdvancePaused = false;
    if (this.pendingAdvanceIsReplay !== null && this.snap.phase === 'round-over') {
      const isReplay = this.pendingAdvanceIsReplay;
      this.pendingAdvanceIsReplay = null;
      this.executeRoundAdvance(isReplay);
    }
  }

  onSimulationSettled(transforms: PenBodyTransform[], droppedOrder: number[]): void {
    if (this.snap.phase !== 'simulating') return;
    this.snap.transforms = transforms;

    const outcome = resolveShotOutcome(
      this.snap.seats,
      this.snap.activeSeatIndex,
      transforms,
      droppedOrder,
      this.snap.desk,
      this.snap.rules,
    );

    this.snap.lastOutcome = outcome;

    // Eliminate newly knocked-out pens in Last Pen Standing rounds
    if (outcome.newlyEliminated.length > 0) {
      const elimSet = new Set(outcome.newlyEliminated);
      this.snap.seats = this.snap.seats.map((s) =>
        elimSet.has(s.seatIndex) ? { ...s, eliminated: true } : s,
      );
      for (const seatIdx of outcome.newlyEliminated) {
        this.physics.setPenRemoved(seatIdx);
      }
      this.snap.transforms = this.physics.getTransforms();
    }

    if (outcome.kind === 'continue') {
      this.snap.activeSeatIndex = getNextTurnSeatIndex(this.snap.seats, this.snap.activeSeatIndex);
      this.snap.turnNumber += 1;
      this.snap.phase = 'aiming';
      this.emit();
      return;
    }

    if (outcome.kind === 'double-out-replay') {
      this.snap.phase = 'round-over';
      this.onRoundWinnerCallback?.('', false, true);
      this.emit();
      this.scheduleNextRound(true);
      return;
    }

    // Round winner!
    const winnerIdx = outcome.winnerSeatIndex;
    if (winnerIdx !== null) {
      this.snap.seats = this.snap.seats.map((s) =>
        s.seatIndex === winnerIdx ? { ...s, wins: s.wins + 1 } : s,
      );
    }

    const matchWinner = getMatchWinnerSeatIndex(this.snap.seats, this.snap.targetWins);
    if (matchWinner !== null) {
      this.snap.matchWinnerSeatIndex = matchWinner;
      this.snap.matchesPlayed += 1;
      this.snap.seats = this.snap.seats.map((s) =>
        s.seatIndex === matchWinner ? { ...s, seriesWins: s.seriesWins + 1 } : s,
      );
      this.snap.phase = 'match-over';
      const wName = this.snap.seats.find((s) => s.seatIndex === matchWinner)?.name ?? '';
      this.onRoundWinnerCallback?.(wName, true, false);
      if (this.snap.seats.length >= 4) {
        this.persistPartyState();
      }
      this.emit();
      return;
    }

    this.snap.phase = 'round-over';
    const wName = this.snap.seats.find((s) => s.seatIndex === winnerIdx)?.name ?? '';
    this.onRoundWinnerCallback?.(wName, false, false);
    this.emit();
    this.scheduleNextRound(false);
  }

  private scheduleNextRound(isReplay: boolean): void {
    this.clearTimer();
    this.pendingAdvanceIsReplay = isReplay;
    if (this.roundAdvancePaused) return;
    this.roundAdvanceTimer = setTimeout(() => {
      this.executeRoundAdvance(isReplay);
    }, 1550);
  }

  private executeRoundAdvance(isReplay: boolean): void {
    this.clearTimer();
    this.pendingAdvanceIsReplay = null;
    if (isReplay) {
      // Keep same opening shooter on replay, fresh safe spawn positions
      this.snap.activeSeatIndex = this.snap.openingSeatIndex;
    } else {
      this.snap.roundNumber += 1;
      this.snap.openingSeatIndex = getNextOpeningSeatIndex(
        this.snap.seats.length,
        this.snap.openingSeatIndex,
      );
      this.snap.activeSeatIndex = this.snap.openingSeatIndex;
      this.snap.thoughtSeed += 1;
    }
    this.snap.turnNumber += 1;
    this.snap.lastOutcome = null;
    this.spawnRoundPens();
    this.snap.phase = 'aiming';
    this.emit();
  }

  playAgain(): void {
    this.clearTimer();
    this.pendingAdvanceIsReplay = null;
    this.roundAdvancePaused = false;
    this.snap.seats = this.snap.seats.map((s) => ({ ...s, wins: 0, eliminated: false }));
    this.snap.roundNumber = 1;
    this.snap.turnNumber = 1;
    this.snap.openingSeatIndex = this.snap.matchesPlayed % this.snap.seats.length;
    this.snap.activeSeatIndex = this.snap.openingSeatIndex;
    this.snap.matchWinnerSeatIndex = null;
    this.snap.lastOutcome = null;
    this.snap.thoughtSeed += 1;
    this.spawnRoundPens();
    this.snap.phase = 'aiming';
    this.emit();
  }

  persistPartyState(): SavedLocalParty {
    const saved: SavedLocalParty = {
      playerCount: this.snap.seats.length,
      seats: this.snap.seats.map((s) => ({
        name: s.name,
        penId: s.penId,
        seriesWins: s.seriesWins,
      })),
      matchesPlayed: this.snap.matchesPlayed,
      rules: { ...this.snap.rules },
      arenaId: this.snap.desk.arenaId ?? 'classic-wood',
      updatedAt: Date.now(),
    };
    saveLocalParty(saved);
    return saved;
  }

  private clearTimer(): void {
    if (this.roundAdvanceTimer) {
      clearTimeout(this.roundAdvanceTimer);
      this.roundAdvanceTimer = null;
    }
  }

  dispose(): void {
    this.clearTimer();
    this.listeners.clear();
  }
}
