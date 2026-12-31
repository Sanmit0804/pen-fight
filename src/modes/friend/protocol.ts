import type { PenId } from '@/data/pens';
import type { HouseRules } from '@/data/rules';
import type { ArenaId, PenBodyTransform } from '@/engine/physics/types';
import type { MatchPhase, MatchSeat, RoundOutcome } from '@/modes/types';

export interface OpenRoomSummary {
  code: string;
  hostName: string;
  maxPlayers: number;
  playerCount: number;
  createdAt: number;
}

export interface RoomSeatSync {
  seatIndex: number;
  playerId: string;
  name: string;
  penId: PenId;
  wins: number;
  eliminated: boolean;
  connected: boolean;
  ready: boolean;
  idleStrikes: number;
}

export interface RoomFullState {
  code: string;
  hostId: string;
  maxPlayers: number;
  phase: MatchPhase;
  rules: HouseRules;
  arenaId?: ArenaId;
  targetWins: number;
  roundNumber: number;
  turnNumber: number;
  openingSeatIndex: number;
  activeSeatIndex: number;
  seats: RoomSeatSync[];
  transforms: PenBodyTransform[];
  lastOutcome: RoundOutcome | null;
  matchWinnerSeatIndex: number | null;
  thoughtSeed: number;
  countdownValue: number | null;
  pausedForDisconnect: { playerName: string; secondsLeft: number } | null;
  turnSecondsLeft: number | null;
}

export interface ShotSubmitPayload {
  roomCode: string;
  roundNumber: number;
  turnNumber: number;
  playerId: string;
  seatIndex: number;
  contactOffset: number;
  aimDirX: number;
  aimDirZ: number;
  power: number;
}

export interface ShotAcceptedPayload extends ShotSubmitPayload {
  acceptedAt: number;
}

export interface TurnSettledPayload {
  roomCode: string;
  roundNumber: number;
  turnNumber: number;
  transforms: PenBodyTransform[];
  droppedOrder: number[];
  state: RoomFullState;
}

export interface SeatUpdatePayload {
  playerId: string;
  name: string;
  penId: PenId;
  ready: boolean;
}

export interface SpectatorReactionPayload {
  emoji: string;
  fromName: string;
}

export type RoomWireEvent =
  | { event: 'STATE_SYNC'; payload: RoomFullState }
  | { event: 'SEAT_UPDATE'; payload: SeatUpdatePayload }
  | { event: 'REQUEST_STATE'; payload: { playerId: string } }
  | { event: 'SHOT_SUBMIT'; payload: ShotSubmitPayload }
  | { event: 'SHOT_ACCEPTED'; payload: ShotAcceptedPayload }
  | { event: 'TURN_SETTLED'; payload: TurnSettledPayload }
  | { event: 'REMATCH_REQUEST'; payload: { playerId: string } }
  | { event: 'SPECTATOR_REACTION'; payload: SpectatorReactionPayload };

export type TransportKind = 'supabase' | 'ws-relay' | 'broadcast';

export interface RoomJoinResult {
  code: string;
  hostId: string;
  maxPlayers: number;
  isHost: boolean;
  role: 'player' | 'spectator';
  peers: Array<{ id: string; role: 'player' | 'spectator'; name: string }>;
}

export interface RoomTransportCallbacks {
  onEvent: (fromId: string, event: RoomWireEvent['event'], payload: unknown) => void;
  onPeerJoined: (peerId: string, role: 'player' | 'spectator', name: string) => void;
  onPeerLeft: (peerId: string, role: 'player' | 'spectator') => void;
  onError: (reason: string, message: string) => void;
  onClose?: () => void;
}

/**
 * Swappable transport contract enabling Supabase Realtime, LAN WebSocket Relay,
 * BroadcastChannel local demo, or future Socket.IO / PartyKit adapters.
 */
export interface RoomTransport {
  readonly kind: TransportKind;
  createRoom(opts: {
    code?: string;
    maxPlayers: number;
    peerId: string;
    name: string;
    callbacks: RoomTransportCallbacks;
  }): Promise<RoomJoinResult>;
  joinRoom(opts: {
    code: string;
    peerId: string;
    name: string;
    role: 'player' | 'spectator';
    callbacks: RoomTransportCallbacks;
  }): Promise<RoomJoinResult>;
  broadcast(event: RoomWireEvent['event'], payload: unknown, includeSelf?: boolean): void;
  updateRoomMeta?(meta: { phase?: string; hostName?: string; maxPlayers?: number }): void;
  listOpenRooms?(): Promise<OpenRoomSummary[]>;
  leave(): void;
}

export function seatToSync(s: MatchSeat): RoomSeatSync {
  return {
    seatIndex: s.seatIndex,
    playerId: s.playerId,
    name: s.name,
    penId: s.penId,
    wins: s.wins,
    eliminated: s.eliminated,
    connected: s.connected,
    ready: s.ready,
    idleStrikes: s.idleStrikes,
  };
}
