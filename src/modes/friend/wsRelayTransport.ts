import { clampFriendMaxPlayers } from '@/data/rules';
import type {
  OpenRoomSummary,
  RoomJoinResult,
  RoomTransport,
  RoomTransportCallbacks,
  RoomWireEvent,
} from './protocol';

function getDefaultWsUrl(): string {
  const override = import.meta.env.VITE_ROOM_WS_URL;
  if (override && typeof override === 'string') return override;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/rooms`;
}

/**
 * WebSocket Room Relay transport connecting to `server/room-relay.mjs`
 * (mounted automatically on `/ws/rooms` during `npm run dev` & `vite preview`).
 * Supports both private 6-char room codes / invite links AND same-network open desk discovery.
 */
export class WsRelayTransport implements RoomTransport {
  readonly kind = 'ws-relay' as const;
  private ws: WebSocket | null = null;
  private callbacks: RoomTransportCallbacks | null = null;
  private url: string;

  constructor(url?: string) {
    this.url = url ?? getDefaultWsUrl();
  }

  private openSocket(): Promise<WebSocket> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve(this.ws);
    }
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          ws.close();
          reject(new Error('Relay connection timed out'));
        }
      }, 2800);

      ws.addEventListener('open', () => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          this.ws = ws;
          resolve(ws);
        }
      });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(new Error('Relay unavailable'));
        }
      });
      ws.addEventListener('message', (ev) => {
        this.handleMessage(String(ev.data));
      });
      ws.addEventListener('close', () => {
        if (this.ws === ws) {
          this.ws = null;
          this.callbacks?.onClose?.();
        }
      });
    });
  }

  private pendingResolve: ((res: RoomJoinResult) => void) | null = null;
  private pendingReject: ((err: Error) => void) | null = null;
  private pendingRoomsResolve: ((rooms: OpenRoomSummary[]) => void) | null = null;

  private handleMessage(raw: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    const type = msg.type;
    if (type === 'room_joined' && this.pendingResolve) {
      const res: RoomJoinResult = {
        code: String(msg.code ?? ''),
        hostId: String(msg.hostId ?? ''),
        maxPlayers: clampFriendMaxPlayers(msg.maxPlayers),
        isHost: Boolean(msg.isHost),
        role: msg.role === 'spectator' ? 'spectator' : 'player',
        peers: Array.isArray(msg.peers)
          ? (msg.peers as Array<{ id: string; role: 'player' | 'spectator'; name: string }>)
          : [],
      };
      const fn = this.pendingResolve;
      this.pendingResolve = null;
      this.pendingReject = null;
      fn(res);
      return;
    }
    if (type === 'open_rooms' && this.pendingRoomsResolve) {
      const rooms = Array.isArray(msg.rooms) ? (msg.rooms as OpenRoomSummary[]) : [];
      const fn = this.pendingRoomsResolve;
      this.pendingRoomsResolve = null;
      fn(rooms);
      return;
    }
    if (type === 'room_event') {
      this.callbacks?.onEvent(
        String(msg.fromId ?? ''),
        msg.event as RoomWireEvent['event'],
        msg.payload,
      );
      return;
    }
    if (type === 'peer_joined') {
      this.callbacks?.onPeerJoined(
        String(msg.peerId ?? ''),
        msg.role === 'spectator' ? 'spectator' : 'player',
        String(msg.name ?? 'Player'),
      );
      return;
    }
    if (type === 'peer_left') {
      this.callbacks?.onPeerLeft(
        String(msg.peerId ?? ''),
        msg.role === 'spectator' ? 'spectator' : 'player',
      );
      return;
    }
    if (type === 'error') {
      const message = String(msg.message ?? 'Room error.');
      const reason = String(msg.reason ?? 'unknown');
      if (this.pendingReject) {
        const rej = this.pendingReject;
        this.pendingResolve = null;
        this.pendingReject = null;
        rej(new Error(message));
      } else {
        this.callbacks?.onError(reason, message);
      }
    }
  }

  async createRoom(opts: {
    code?: string;
    maxPlayers: number;
    peerId: string;
    name: string;
    callbacks: RoomTransportCallbacks;
  }): Promise<RoomJoinResult> {
    this.callbacks = opts.callbacks;
    const ws = await this.openSocket();
    return new Promise((resolve, reject) => {
      this.pendingResolve = resolve;
      this.pendingReject = reject;
      ws.send(
        JSON.stringify({
          type: 'create_room',
          code: opts.code,
          maxPlayers: clampFriendMaxPlayers(opts.maxPlayers),
          peerId: opts.peerId,
          name: opts.name,
        }),
      );
    });
  }

  async joinRoom(opts: {
    code: string;
    peerId: string;
    name: string;
    role: 'player' | 'spectator';
    callbacks: RoomTransportCallbacks;
  }): Promise<RoomJoinResult> {
    this.callbacks = opts.callbacks;
    const ws = await this.openSocket();
    return new Promise((resolve, reject) => {
      this.pendingResolve = resolve;
      this.pendingReject = reject;
      ws.send(
        JSON.stringify({
          type: 'join_room',
          code: opts.code,
          peerId: opts.peerId,
          name: opts.name,
          role: opts.role,
        }),
      );
    });
  }

  broadcast(event: RoomWireEvent['event'], payload: unknown, includeSelf = false): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'broadcast', event, payload, includeSelf }));
  }

  updateRoomMeta(meta: { phase?: string; hostName?: string; maxPlayers?: number }): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'room_meta', ...meta }));
  }

  async listOpenRooms(): Promise<OpenRoomSummary[]> {
    try {
      const ws = await this.openSocket();
      return await new Promise<OpenRoomSummary[]>((resolve) => {
        const timer = setTimeout(() => {
          this.pendingRoomsResolve = null;
          resolve([]);
        }, 1200);
        this.pendingRoomsResolve = (rooms) => {
          clearTimeout(timer);
          resolve(rooms);
        };
        ws.send(JSON.stringify({ type: 'list_open_rooms' }));
      });
    } catch {
      return [];
    }
  }

  leave(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'leave_room' }));
      this.ws.close();
    }
    this.ws = null;
    this.callbacks = null;
    this.pendingResolve = null;
    this.pendingReject = null;
    this.pendingRoomsResolve = null;
  }
}
