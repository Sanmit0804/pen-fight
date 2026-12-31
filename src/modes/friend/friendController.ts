import { isArenaId } from '@/data/arenas';
import { PEN_ROSTER, type PenId } from '@/data/pens';
import {
  clampFriendMaxPlayers,
  DEFAULT_HOUSE_RULES,
  getTargetWinsForPlayerCount,
  type HouseRules,
} from '@/data/rules';
import {
  computeRoundSpawnSlots,
  getDeskForPlayerCount,
  STANDARD_DESK,
} from '@/engine/physics/constants';
import { PenPhysicsWorld } from '@/engine/physics/physicsWorld';
import type { ArenaId, PenBodyTransform, ShotInput } from '@/engine/physics/types';
import {
  getMatchWinnerSeatIndex,
  getNextOpeningSeatIndex,
  getNextTurnSeatIndex,
  resolveShotOutcome,
} from '@/modes/matchRules';
import type { GameModeController, MatchStateSnapshot } from '@/modes/types';
import { sanitizeNameOrFallback } from '@/utils/sanitize';
import {
  seatToSync,
  type RoomFullState,
  type RoomTransport,
  type SeatUpdatePayload,
  type ShotAcceptedPayload,
  type ShotSubmitPayload,
  type SpectatorReactionPayload,
  type TurnSettledPayload,
} from './protocol';
import { createAutoTransport, createFallbackBroadcastTransport } from './transport';

const TURN_LIMIT_SECONDS = 30;
const DISCONNECT_GRACE_SECONDS = 45;

export interface FriendControllerCallbacks {
  onRoundWinner?: (winnerName: string, isMatchWin: boolean, isDoubleOut: boolean) => void;
  onStartCountdown?: (value: number) => void;
  onMatchStartBell?: () => void;
  onRemoteShotAccepted?: (shot: ShotInput) => void;
  onSpectatorReaction?: (emoji: string, fromName: string) => void;
  onError?: (message: string) => void;
}

/**
 * Online Private Friend Room controller (2–10 players + optional read-only watch spectators).
 * Combines:
 * - Deterministic fixed-timestep real-time playback on every client (`SHOT_ACCEPTED`)
 * - Host-authoritative turn validation, monotonic turnNumber, & settled transform reconciliation (`TURN_SETTLED`)
 * - Ready gating (switching pen resets Ready until confirmed)
 * - 30s turn countdown (skip after 1 idle timeout, forfeit/remove after 2 consecutive)
 * - 45s disconnect grace pause + seamless rejoin on same tab/device
 * - Synchronized instant Rematch without leaving the room
 */
export class FriendRoomController implements GameModeController {
  readonly mode = 'friend' as const;
  private physics: PenPhysicsWorld;
  private transport: RoomTransport;
  private playerId: string;
  private playerName: string;
  private isHost = false;
  private isSpectator = false;
  private roomCode = '';
  private maxPlayers = 2;
  private arenaId: ArenaId = 'classic-wood';
  private callbacks: FriendControllerCallbacks;
  private listeners = new Set<(snap: MatchStateSnapshot) => void>();
  private snap: MatchStateSnapshot;

  private turnTimer: ReturnType<typeof setInterval> | null = null;
  private disconnectTimer: ReturnType<typeof setInterval> | null = null;
  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  private roundAdvanceTimer: ReturnType<typeof setTimeout> | null = null;
  private disconnectedPlayerId: string | null = null;
  private rematchVotes = new Set<string>();
  private lastSubmittedShotTurn = -1;
  private transportKind: RoomTransport['kind'] = 'ws-relay';

  constructor(
    physics: PenPhysicsWorld,
    playerId: string,
    playerName: string,
    callbacks: FriendControllerCallbacks = {},
    transport?: RoomTransport,
  ) {
    this.physics = physics;
    this.playerId = playerId;
    this.playerName = sanitizeNameOrFallback(playerName, 'Player');
    this.callbacks = callbacks;
    this.transport = transport ?? createAutoTransport();
    this.transportKind = this.transport.kind;

    this.snap = {
      mode: 'friend',
      phase: 'lobby',
      desk: STANDARD_DESK,
      rules: { ...DEFAULT_HOUSE_RULES },
      targetWins: 3,
      roundNumber: 1,
      turnNumber: 1,
      openingSeatIndex: 0,
      activeSeatIndex: 0,
      seats: [],
      transforms: [],
      lastOutcome: null,
      matchWinnerSeatIndex: null,
      matchesPlayed: 0,
      thoughtSeed: 0,
      roomCode: '',
      isHost: false,
      isSpectator: false,
      pausedForDisconnect: null,
      turnSecondsLeft: null,
      countdownValue: null,
    };
  }

  getTransportKind(): RoomTransport['kind'] {
    return this.transportKind;
  }

  getMySeatIndex(): number | null {
    const seat = this.snap.seats.find((s) => s.playerId === this.playerId);
    return seat ? seat.seatIndex : null;
  }

  getRoomCode(): string {
    return this.roomCode;
  }

  getMaxPlayers(): number {
    return this.maxPlayers;
  }

  canHostStartEarly(): boolean {
    if (!this.isHost || this.snap.phase !== 'lobby') return false;
    return (
      this.snap.seats.length >= 2 &&
      this.snap.seats.length < this.maxPlayers &&
      this.snap.seats.every((s) => s.ready && s.connected)
    );
  }

  startNow(): void {
    if (!this.canHostStartEarly()) return;
    this.maxPlayers = clampFriendMaxPlayers(this.snap.seats.length);
    this.snap.targetWins = getTargetWinsForPlayerCount(this.maxPlayers);
    this.snap.desk = getDeskForPlayerCount(this.maxPlayers, this.arenaId);
    this.beginCountdownAndRound();
  }

  private emit(): void {
    const cloned: MatchStateSnapshot = {
      ...this.snap,
      seats: this.snap.seats.map((s) => ({ ...s })),
      transforms: this.snap.transforms.map((t) => ({ ...t })),
    };
    for (const l of this.listeners) l(cloned);
  }

  private buildTransportCallbacks() {
    return {
      onEvent: (fromId: string, event: string, payload: unknown) => {
        this.handleWireEvent(fromId, event, payload);
      },
      onPeerJoined: (peerId: string, role: 'player' | 'spectator', name: string) => {
        this.handlePeerJoined(peerId, role, name);
      },
      onPeerLeft: (peerId: string, role: 'player' | 'spectator') => {
        this.handlePeerLeft(peerId, role);
      },
      onError: (_reason: string, message: string) => {
        this.callbacks.onError?.(message);
      },
    };
  }

  async createRoom(opts: {
    maxPlayers: number;
    penId: PenId;
    name: string;
    rules: HouseRules;
    arenaId?: ArenaId;
  }): Promise<string> {
    this.playerName = sanitizeNameOrFallback(opts.name, 'Host');
    this.maxPlayers = clampFriendMaxPlayers(opts.maxPlayers);
    this.arenaId = isArenaId(opts.arenaId) ? opts.arenaId : 'classic-wood';
    this.isSpectator = false;

    let joined;
    try {
      joined = await this.transport.createRoom({
        maxPlayers: this.maxPlayers,
        peerId: this.playerId,
        name: this.playerName,
        callbacks: this.buildTransportCallbacks(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const isConnectFailure = /relay unavailable|timed out|failed to fetch/i.test(msg);
      // Fallback to BroadcastChannel ONLY if the WS relay itself is unreachable (e.g. pure static preview)
      if (this.transport.kind === 'ws-relay' && isConnectFailure) {
        this.transport = createFallbackBroadcastTransport();
        this.transportKind = this.transport.kind;
        joined = await this.transport.createRoom({
          maxPlayers: this.maxPlayers,
          peerId: this.playerId,
          name: this.playerName,
          callbacks: this.buildTransportCallbacks(),
        });
      } else {
        throw err instanceof Error ? err : new Error('Could not create room.');
      }
    }

    this.roomCode = joined.code;
    this.isHost = true;
    this.snap = {
      ...this.snap,
      roomCode: joined.code,
      isHost: true,
      isSpectator: false,
      phase: 'lobby',
      desk: getDeskForPlayerCount(this.maxPlayers, this.arenaId),
      rules: { ...opts.rules },
      targetWins: getTargetWinsForPlayerCount(this.maxPlayers),
      thoughtSeed: Math.floor(Math.random() * 100),
      seats: [
        {
          seatIndex: 0,
          playerId: this.playerId,
          name: this.playerName,
          penId: opts.penId,
          wins: 0,
          seriesWins: 0,
          eliminated: false,
          connected: true,
          ready: false,
          idleStrikes: 0,
        },
      ],
    };
    this.emit();
    return joined.code;
  }

  async joinRoom(opts: {
    code: string;
    name: string;
    penId: PenId;
    role: 'player' | 'spectator';
  }): Promise<void> {
    this.playerName = sanitizeNameOrFallback(opts.name, opts.role === 'spectator' ? 'Viewer' : 'Player');
    this.isSpectator = opts.role === 'spectator';

    let joined;
    try {
      joined = await this.transport.joinRoom({
        code: opts.code,
        peerId: this.playerId,
        name: this.playerName,
        role: opts.role,
        callbacks: this.buildTransportCallbacks(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const isConnectFailure = /relay unavailable|timed out|failed to fetch/i.test(msg);
      if (this.transport.kind === 'ws-relay' && isConnectFailure) {
        this.transport = createFallbackBroadcastTransport();
        this.transportKind = this.transport.kind;
        joined = await this.transport.joinRoom({
          code: opts.code,
          peerId: this.playerId,
          name: this.playerName,
          role: opts.role,
          callbacks: this.buildTransportCallbacks(),
        });
      } else {
        throw err;
      }
    }

    this.roomCode = joined.code;
    this.maxPlayers = clampFriendMaxPlayers(joined.maxPlayers);
    this.snap.desk = getDeskForPlayerCount(this.maxPlayers);
    this.snap.targetWins = getTargetWinsForPlayerCount(this.maxPlayers);
    this.isHost = joined.isHost;
    this.snap.roomCode = joined.code;
    this.snap.isHost = this.isHost;
    this.snap.isSpectator = this.isSpectator;
    this.emit();

    if (opts.role === 'player') {
      this.transport.broadcast('SEAT_UPDATE', {
        playerId: this.playerId,
        name: this.playerName,
        penId: opts.penId,
        ready: false,
      } satisfies SeatUpdatePayload);
    } else {
      this.transport.broadcast('REQUEST_STATE', { playerId: this.playerId });
    }
  }

  updateMyLobbyChoice(name: string, penId: PenId, ready: boolean): void {
    const cleanName = sanitizeNameOrFallback(name, this.playerName);
    this.playerName = cleanName;

    if (this.isHost) {
      const existing = this.snap.seats.find((s) => s.playerId === this.playerId);
      if (existing) {
        // Switching pens automatically clears Ready until player confirms again!
        const nextReady = existing.penId !== penId ? false : ready;
        this.snap.seats = this.snap.seats.map((s) =>
          s.playerId === this.playerId ? { ...s, name: cleanName, penId, ready: nextReady } : s,
        );
      }
      this.broadcastFullState();
      this.emit();
      this.checkReadyStart();
    } else {
      const mySeat = this.snap.seats.find((s) => s.playerId === this.playerId);
      const nextReady = mySeat && mySeat.penId !== penId ? false : ready;
      this.transport.broadcast('SEAT_UPDATE', {
        playerId: this.playerId,
        name: cleanName,
        penId,
        ready: nextReady,
      } satisfies SeatUpdatePayload);
    }
  }

  updateRules(rules: HouseRules): void {
    if (!this.isHost || this.snap.phase !== 'lobby') return;
    this.snap.rules = { ...rules };
    this.broadcastFullState();
    this.emit();
  }

  sendSpectatorReaction(emoji: string): void {
    if (!this.isSpectator) return;
    const payload: SpectatorReactionPayload = { emoji, fromName: this.playerName };
    this.transport.broadcast('SPECTATOR_REACTION', payload);
    this.callbacks.onSpectatorReaction?.(emoji, this.playerName);
  }

  requestRematch(): void {
    if (this.snap.phase !== 'match-over') return;
    if (this.isHost) {
      this.rematchVotes.add(this.playerId);
      if (this.rematchVotes.size >= this.snap.seats.filter((s) => s.connected).length) {
        this.startRematch();
      } else {
        this.broadcastFullState();
        this.emit();
      }
    } else {
      this.transport.broadcast('REMATCH_REQUEST', { playerId: this.playerId });
    }
  }

  private startRematch(): void {
    this.rematchVotes.clear();
    this.snap.seats = this.snap.seats.map((s) => ({
      ...s,
      wins: 0,
      eliminated: false,
      idleStrikes: 0,
    }));
    this.snap.roundNumber = 1;
    this.snap.turnNumber = 1;
    this.snap.openingSeatIndex = (this.snap.openingSeatIndex + 1) % Math.max(1, this.snap.seats.length);
    this.snap.activeSeatIndex = this.snap.openingSeatIndex;
    this.snap.matchWinnerSeatIndex = null;
    this.snap.lastOutcome = null;
    this.snap.thoughtSeed += 1;
    this.lastSubmittedShotTurn = -1;
    this.beginCountdownAndRound();
  }

  private toFullState(): RoomFullState {
    return {
      code: this.roomCode,
      hostId: this.playerId,
      maxPlayers: this.maxPlayers,
      phase: this.snap.phase,
      rules: this.snap.rules,
      arenaId: this.arenaId,
      targetWins: this.snap.targetWins,
      roundNumber: this.snap.roundNumber,
      turnNumber: this.snap.turnNumber,
      openingSeatIndex: this.snap.openingSeatIndex,
      activeSeatIndex: this.snap.activeSeatIndex,
      seats: this.snap.seats.map(seatToSync),
      transforms: this.snap.transforms,
      lastOutcome: this.snap.lastOutcome,
      matchWinnerSeatIndex: this.snap.matchWinnerSeatIndex,
      thoughtSeed: this.snap.thoughtSeed,
      countdownValue: this.snap.countdownValue ?? null,
      pausedForDisconnect: this.snap.pausedForDisconnect ?? null,
      turnSecondsLeft: this.snap.turnSecondsLeft ?? null,
    };
  }

  private applyFullState(state: RoomFullState): void {
    this.maxPlayers = clampFriendMaxPlayers(state.maxPlayers);
    this.arenaId = isArenaId(state.arenaId) ? state.arenaId : 'classic-wood';
    this.snap.desk = getDeskForPlayerCount(
      Math.max(this.maxPlayers, state.seats.length),
      this.arenaId,
    );
    this.snap.phase = state.phase;
    this.snap.rules = state.rules;
    this.snap.targetWins = state.targetWins;
    this.snap.roundNumber = state.roundNumber;
    this.snap.turnNumber = state.turnNumber;
    this.snap.openingSeatIndex = state.openingSeatIndex;
    this.snap.activeSeatIndex = state.activeSeatIndex;
    this.snap.seats = state.seats.map((s) => ({ ...s, seriesWins: 0 }));
    this.snap.lastOutcome = state.lastOutcome;
    this.snap.matchWinnerSeatIndex = state.matchWinnerSeatIndex;
    this.snap.thoughtSeed = state.thoughtSeed;
    this.snap.countdownValue = state.countdownValue;
    this.snap.pausedForDisconnect = state.pausedForDisconnect;
    this.snap.turnSecondsLeft = state.turnSecondsLeft;

    if (state.transforms.length > 0 && state.phase !== 'lobby') {
      const hasMatches =
        this.physics.getTransforms().length === state.transforms.length &&
        state.phase !== 'countdown';
      if (!hasMatches) {
        this.spawnLocalPhysicsFromSeats(state.roundNumber);
      }
      this.physics.applyAuthoritativeTransforms(state.transforms);
      this.snap.transforms = this.physics.getTransforms();
    }
    this.emit();
  }

  private broadcastFullState(): void {
    if (!this.isHost) return;
    this.transport.broadcast('STATE_SYNC', this.toFullState());
    this.transport.updateRoomMeta?.({
      phase: this.snap.phase,
      hostName: this.playerName,
      maxPlayers: this.maxPlayers,
    });
  }

  private handlePeerJoined(peerId: string, role: 'player' | 'spectator', name: string): void {
    if (!this.isHost) return;
    if (role === 'spectator') {
      this.broadcastFullState();
      return;
    }

    // Rejoin check during disconnect grace period!
    const existing = this.snap.seats.find((s) => s.playerId === peerId);
    if (existing) {
      this.snap.seats = this.snap.seats.map((s) =>
        s.playerId === peerId ? { ...s, connected: true } : s,
      );
      if (this.disconnectedPlayerId === peerId) {
        this.clearDisconnectTimer();
        this.disconnectedPlayerId = null;
        this.snap.pausedForDisconnect = null;
        if (this.snap.phase === 'aiming') {
          this.startTurnClock();
        }
      }
      this.broadcastFullState();
      this.emit();
      return;
    }

    if (this.snap.phase === 'lobby' && this.snap.seats.length < this.maxPlayers) {
      const seatIndex = this.snap.seats.length;
      const defaultPen: PenId = PEN_ROSTER[seatIndex % PEN_ROSTER.length]!.id;
      this.snap.seats = [
        ...this.snap.seats,
        {
          seatIndex,
          playerId: peerId,
          name: sanitizeNameOrFallback(name, `Player ${seatIndex + 1}`),
          penId: defaultPen,
          wins: 0,
          seriesWins: 0,
          eliminated: false,
          connected: true,
          ready: false,
          idleStrikes: 0,
        },
      ];
      this.broadcastFullState();
      this.emit();
    }
  }

  private handlePeerLeft(peerId: string, role: 'player' | 'spectator'): void {
    if (role === 'spectator' || !this.isHost) return;
    const seat = this.snap.seats.find((s) => s.playerId === peerId);
    if (!seat) return;

    if (this.snap.phase === 'lobby') {
      this.snap.seats = this.snap.seats
        .filter((s) => s.playerId !== peerId)
        .map((s, idx) => ({ ...s, seatIndex: idx }));
      this.broadcastFullState();
      this.emit();
      return;
    }

    // Mid-match disconnect -> pause turn clock for 45s grace window!
    if (this.snap.phase === 'aiming' || this.snap.phase === 'simulating' || this.snap.phase === 'round-over') {
      this.snap.seats = this.snap.seats.map((s) =>
        s.playerId === peerId ? { ...s, connected: false } : s,
      );
      this.clearTurnTimer();
      this.disconnectedPlayerId = peerId;
      let secondsLeft = DISCONNECT_GRACE_SECONDS;
      this.snap.pausedForDisconnect = { playerName: seat.name, secondsLeft };
      this.broadcastFullState();
      this.emit();

      this.clearDisconnectTimer();
      this.disconnectTimer = setInterval(() => {
        secondsLeft -= 1;
        if (secondsLeft <= 0) {
          this.clearDisconnectTimer();
          this.handleDisconnectForfeit(peerId);
          return;
        }
        this.snap.pausedForDisconnect = { playerName: seat.name, secondsLeft };
        this.broadcastFullState();
        this.emit();
      }, 1000);
    }
  }

  private handleDisconnectForfeit(peerId: string): void {
    this.disconnectedPlayerId = null;
    this.snap.pausedForDisconnect = null;
    const forfeitedSeat = this.snap.seats.find((s) => s.playerId === peerId);
    if (!forfeitedSeat) return;

    this.snap.seats = this.snap.seats.map((s) =>
      s.playerId === peerId ? { ...s, eliminated: true } : s,
    );
    const survivors = this.snap.seats.filter((s) => s.connected && !s.eliminated);
    if (survivors.length === 1) {
      const winner = survivors[0]!;
      this.snap.matchWinnerSeatIndex = winner.seatIndex;
      this.snap.lastOutcome = {
        kind: 'forfeit',
        winnerSeatIndex: winner.seatIndex,
        loserSeatIndex: forfeitedSeat.seatIndex,
        newlyEliminated: [forfeitedSeat.seatIndex],
        message: `${forfeitedSeat.name} left the desk — ${winner.name} wins!`,
      };
      this.snap.phase = 'match-over';
      this.callbacks.onRoundWinner?.(winner.name, true, false);
    } else if (survivors.length >= 2) {
      this.snap.activeSeatIndex = getNextTurnSeatIndex(this.snap.seats, this.snap.activeSeatIndex);
      this.snap.phase = 'aiming';
      this.startTurnClock();
    }
    this.broadcastFullState();
    this.emit();
  }

  private handleWireEvent(fromId: string, event: string, payload: unknown): void {
    switch (event) {
      case 'STATE_SYNC': {
        if (!this.isHost) {
          this.applyFullState(payload as RoomFullState);
        }
        break;
      }
      case 'REQUEST_STATE': {
        if (this.isHost) {
          this.broadcastFullState();
        }
        break;
      }
      case 'SEAT_UPDATE': {
        if (!this.isHost || this.snap.phase !== 'lobby') return;
        const p = payload as SeatUpdatePayload;
        const existing = this.snap.seats.find((s) => s.playerId === fromId);
        if (existing) {
          const cleanName = sanitizeNameOrFallback(p.name, existing.name);
          const nextReady = existing.penId !== p.penId ? false : Boolean(p.ready);
          this.snap.seats = this.snap.seats.map((s) =>
            s.playerId === fromId ? { ...s, name: cleanName, penId: p.penId, ready: nextReady } : s,
          );
        } else if (this.snap.seats.length < this.maxPlayers) {
          this.snap.seats = [
            ...this.snap.seats,
            {
              seatIndex: this.snap.seats.length,
              playerId: fromId,
              name: sanitizeNameOrFallback(p.name, `Player ${this.snap.seats.length + 1}`),
              penId: p.penId,
              wins: 0,
              seriesWins: 0,
              eliminated: false,
              connected: true,
              ready: Boolean(p.ready),
              idleStrikes: 0,
            },
          ];
        }
        this.broadcastFullState();
        this.emit();
        this.checkReadyStart();
        break;
      }
      case 'SHOT_SUBMIT': {
        if (!this.isHost) return;
        const p = payload as ShotSubmitPayload;
        this.validateAndAcceptShot(fromId, p);
        break;
      }
      case 'SHOT_ACCEPTED': {
        const p = payload as ShotAcceptedPayload;
        if (this.isHost) break; // host already applied it
        this.executeAcceptedShotLocally(p);
        break;
      }
      case 'TURN_SETTLED': {
        if (this.isHost) break;
        const p = payload as TurnSettledPayload;
        this.applyFullState(p.state);
        break;
      }
      case 'REMATCH_REQUEST': {
        if (!this.isHost || this.snap.phase !== 'match-over') return;
        this.rematchVotes.add(fromId);
        if (this.rematchVotes.size >= this.snap.seats.filter((s) => s.connected).length) {
          this.startRematch();
        }
        break;
      }
      case 'SPECTATOR_REACTION': {
        const p = payload as SpectatorReactionPayload;
        this.callbacks.onSpectatorReaction?.(p.emoji, p.fromName);
        break;
      }
      default:
        break;
    }
  }

  private checkReadyStart(): void {
    if (!this.isHost || this.snap.phase !== 'lobby') return;
    if (this.snap.seats.length !== this.maxPlayers) return;
    if (!this.snap.seats.every((s) => s.ready && s.connected)) return;
    this.beginCountdownAndRound();
  }

  private beginCountdownAndRound(): void {
    this.clearTurnTimer();
    this.clearCountdownTimer();
    this.spawnLocalPhysicsFromSeats(this.snap.roundNumber);
    this.snap.phase = 'countdown';
    this.snap.countdownValue = 3;
    this.broadcastFullState();
    this.emit();
    this.callbacks.onStartCountdown?.(3);

    let count = 3;
    this.countdownTimer = setInterval(() => {
      count -= 1;
      if (count <= 0) {
        this.clearCountdownTimer();
        this.snap.countdownValue = null;
        this.snap.phase = 'aiming';
        this.callbacks.onMatchStartBell?.();
        this.startTurnClock();
        this.broadcastFullState();
        this.emit();
        return;
      }
      this.snap.countdownValue = count;
      this.callbacks.onStartCountdown?.(count);
      this.broadcastFullState();
      this.emit();
    }, 850);
  }

  private spawnLocalPhysicsFromSeats(roundNumber: number): void {
    const desk = getDeskForPlayerCount(this.snap.seats.length, this.arenaId);
    this.snap.desk = desk;
    const slots = computeRoundSpawnSlots(this.snap.seats.length, desk, roundNumber - 1);
    const spawns = this.snap.seats.map((s, idx) => ({
      seatIndex: s.seatIndex,
      penId: s.penId,
      x: slots[idx]!.x,
      z: slots[idx]!.z,
      yaw: slots[idx]!.yaw,
    }));
    this.physics.resetWorld(desk, spawns);
    this.snap.seats = this.snap.seats.map((s) => ({ ...s, eliminated: false }));
    this.snap.transforms = this.physics.getTransforms();
  }

  private startTurnClock(): void {
    this.clearTurnTimer();
    if (!this.isHost) return;
    let left = TURN_LIMIT_SECONDS;
    this.snap.turnSecondsLeft = left;
    this.turnTimer = setInterval(() => {
      if (this.snap.phase !== 'aiming' || this.snap.pausedForDisconnect) return;
      left -= 1;
      this.snap.turnSecondsLeft = left;
      if (left <= 0) {
        this.clearTurnTimer();
        this.handleIdleTurnTimeout();
        return;
      }
      // Broadcast every second during final 10s (and every 5s otherwise) to stay crisp & light
      if (left <= 10 || left % 5 === 0) {
        this.broadcastFullState();
      }
      this.emit();
    }, 1000);
  }

  private handleIdleTurnTimeout(): void {
    const active = this.snap.seats.find((s) => s.seatIndex === this.snap.activeSeatIndex);
    if (!active) return;

    const strikes = active.idleStrikes + 1;
    this.snap.seats = this.snap.seats.map((s) =>
      s.seatIndex === active.seatIndex ? { ...s, idleStrikes: strikes } : s,
    );

    if (strikes >= 2) {
      this.handleDisconnectForfeit(active.playerId);
      return;
    }

    this.snap.activeSeatIndex = getNextTurnSeatIndex(this.snap.seats, this.snap.activeSeatIndex);
    this.snap.turnNumber += 1;
    this.snap.lastOutcome = {
      kind: 'continue',
      winnerSeatIndex: null,
      loserSeatIndex: null,
      newlyEliminated: [],
      message: `${active.name} timed out — turn skipped.`,
    };
    this.startTurnClock();
    this.broadcastFullState();
    this.emit();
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
    if (this.isSpectator || this.snap.phase !== 'aiming' || this.snap.pausedForDisconnect) return;
    const mySeat = this.getMySeatIndex();
    if (mySeat === null || mySeat !== this.snap.activeSeatIndex) return;
    if (this.lastSubmittedShotTurn === this.snap.turnNumber) return;
    this.lastSubmittedShotTurn = this.snap.turnNumber;

    const payload: ShotSubmitPayload = {
      roomCode: this.roomCode,
      roundNumber: this.snap.roundNumber,
      turnNumber: this.snap.turnNumber,
      playerId: this.playerId,
      seatIndex: mySeat,
      contactOffset: Math.max(-0.5, Math.min(0.5, shot.contactOffset)),
      aimDirX: shot.aimDirX,
      aimDirZ: shot.aimDirZ,
      power: Math.max(0, Math.min(1, shot.power)),
    };

    if (this.isHost) {
      this.validateAndAcceptShot(this.playerId, payload);
    } else {
      this.transport.broadcast('SHOT_SUBMIT', payload);
    }
  }

  private validateAndAcceptShot(senderId: string, p: ShotSubmitPayload): void {
    if (this.snap.phase !== 'aiming' || this.snap.pausedForDisconnect) return;
    if (p.turnNumber !== this.snap.turnNumber) return;
    const activeSeat = this.snap.seats.find((s) => s.seatIndex === this.snap.activeSeatIndex);
    if (!activeSeat || activeSeat.playerId !== senderId) return;

    const len = Math.hypot(p.aimDirX, p.aimDirZ);
    if (len < 1e-4) return;

    const accepted: ShotAcceptedPayload = {
      ...p,
      seatIndex: activeSeat.seatIndex,
      contactOffset: Math.max(-0.5, Math.min(0.5, p.contactOffset)),
      aimDirX: p.aimDirX / len,
      aimDirZ: p.aimDirZ / len,
      power: Math.max(0, Math.min(1, p.power)),
      acceptedAt: Date.now(),
    };

    // Reset idle strikes on valid shot
    this.snap.seats = this.snap.seats.map((s) =>
      s.seatIndex === activeSeat.seatIndex ? { ...s, idleStrikes: 0 } : s,
    );
    this.clearTurnTimer();
    this.snap.turnSecondsLeft = null;

    this.transport.broadcast('SHOT_ACCEPTED', accepted);
    this.executeAcceptedShotLocally(accepted);
  }

  private executeAcceptedShotLocally(accepted: ShotAcceptedPayload): void {
    const shot: ShotInput = {
      seatIndex: accepted.seatIndex,
      contactOffset: accepted.contactOffset,
      aimDirX: accepted.aimDirX,
      aimDirZ: accepted.aimDirZ,
      power: accepted.power,
    };
    const ok = this.physics.applyShot(shot);
    if (!ok) return;
    this.snap.phase = 'simulating';
    this.snap.lastOutcome = null;
    this.callbacks.onRemoteShotAccepted?.(shot);
    this.emit();
  }

  onSimulationSettled(transforms: PenBodyTransform[], droppedOrder: number[]): void {
    if (!this.isHost) {
      // Non-host waits briefly for authoritative TURN_SETTLED from host
      this.snap.transforms = transforms;
      return;
    }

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
      this.startTurnClock();
      this.emitSettled(transforms, droppedOrder);
      return;
    }

    if (outcome.kind === 'double-out-replay') {
      this.snap.phase = 'round-over';
      this.callbacks.onRoundWinner?.('', false, true);
      this.emitSettled(transforms, droppedOrder);
      this.scheduleNextRound(true);
      return;
    }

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
      this.snap.phase = 'match-over';
      const wName = this.snap.seats.find((s) => s.seatIndex === matchWinner)?.name ?? '';
      this.callbacks.onRoundWinner?.(wName, true, false);
      this.emitSettled(transforms, droppedOrder);
      return;
    }

    this.snap.phase = 'round-over';
    const wName = this.snap.seats.find((s) => s.seatIndex === winnerIdx)?.name ?? '';
    this.callbacks.onRoundWinner?.(wName, false, false);
    this.emitSettled(transforms, droppedOrder);
    this.scheduleNextRound(false);
  }

  private emitSettled(transforms: PenBodyTransform[], droppedOrder: number[]): void {
    const payload: TurnSettledPayload = {
      roomCode: this.roomCode,
      roundNumber: this.snap.roundNumber,
      turnNumber: this.snap.turnNumber,
      transforms,
      droppedOrder,
      state: this.toFullState(),
    };
    this.transport.broadcast('TURN_SETTLED', payload);
    this.emit();
  }

  private scheduleNextRound(isReplay: boolean): void {
    if (this.roundAdvanceTimer) clearTimeout(this.roundAdvanceTimer);
    this.roundAdvanceTimer = setTimeout(() => {
      if (isReplay) {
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
      this.spawnLocalPhysicsFromSeats(this.snap.roundNumber);
      this.snap.phase = 'aiming';
      this.startTurnClock();
      this.broadcastFullState();
      this.emit();
    }, 1600);
  }

  private clearTurnTimer(): void {
    if (this.turnTimer) {
      clearInterval(this.turnTimer);
      this.turnTimer = null;
    }
  }

  private clearDisconnectTimer(): void {
    if (this.disconnectTimer) {
      clearInterval(this.disconnectTimer);
      this.disconnectTimer = null;
    }
  }

  private clearCountdownTimer(): void {
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
  }

  dispose(): void {
    this.clearTurnTimer();
    this.clearDisconnectTimer();
    this.clearCountdownTimer();
    if (this.roundAdvanceTimer) clearTimeout(this.roundAdvanceTimer);
    this.transport.leave();
    this.listeners.clear();
  }
}
