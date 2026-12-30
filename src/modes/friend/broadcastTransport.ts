import { clampFriendMaxPlayers } from '@/data/rules';
import { generateRoomCode, normalizeRoomCode } from '@/utils/roomCode';
import type {
  RoomJoinResult,
  RoomTransport,
  RoomTransportCallbacks,
  RoomWireEvent,
} from './protocol';

/**
 * Pure browser BroadcastChannel fallback for same-origin cross-tab testing
 * when neither Supabase Realtime nor the WebSocket relay is reachable.
 */
export class BroadcastChannelTransport implements RoomTransport {
  readonly kind = 'broadcast' as const;
  private ch: BroadcastChannel | null = null;
  private peerId = '';
  private callbacks: RoomTransportCallbacks | null = null;
  private isHost = false;
  private maxPlayers = 2;

  createRoom(opts: {
    code?: string;
    maxPlayers: number;
    peerId: string;
    name: string;
    callbacks: RoomTransportCallbacks;
  }): Promise<RoomJoinResult> {
    this.leave();
    const code = opts.code ? normalizeRoomCode(opts.code) : generateRoomCode();
    this.peerId = opts.peerId;
    this.callbacks = opts.callbacks;
    this.isHost = true;
    this.maxPlayers = clampFriendMaxPlayers(opts.maxPlayers);

    this.ch = new BroadcastChannel(`penfight:bc:${code}`);
    this.ch.onmessage = (ev) => {
      const msg = ev.data as Record<string, unknown>;
      if (!msg || msg.fromId === this.peerId) return;
      if (msg.type === 'hello') {
        const replyRole = msg.role === 'spectator' ? 'spectator' : 'player';
        this.ch?.postMessage({
          type: 'welcome',
          fromId: this.peerId,
          toId: msg.fromId,
          hostId: this.peerId,
          maxPlayers: this.maxPlayers,
        });
        this.callbacks?.onPeerJoined(String(msg.fromId), replyRole, String(msg.name ?? 'Player'));
      } else if (msg.type === 'bye') {
        this.callbacks?.onPeerLeft(
          String(msg.fromId),
          msg.role === 'spectator' ? 'spectator' : 'player',
        );
      } else if (msg.type === 'event') {
        this.callbacks?.onEvent(
          String(msg.fromId),
          msg.event as RoomWireEvent['event'],
          msg.payload,
        );
      }
    };

    return Promise.resolve({
      code,
      hostId: opts.peerId,
      maxPlayers: opts.maxPlayers,
      isHost: true,
      role: 'player',
      peers: [{ id: opts.peerId, role: 'player', name: opts.name }],
    });
  }

  joinRoom(opts: {
    code: string;
    peerId: string;
    name: string;
    role: 'player' | 'spectator';
    callbacks: RoomTransportCallbacks;
  }): Promise<RoomJoinResult> {
    this.leave();
    const code = normalizeRoomCode(opts.code);
    this.peerId = opts.peerId;
    this.callbacks = opts.callbacks;
    this.isHost = false;

    const ch = new BroadcastChannel(`penfight:bc:${code}`);
    this.ch = ch;

    return new Promise((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          this.leave();
          const msg = 'This desk is full or has closed. Open a fresh desk to play.';
          opts.callbacks.onError('not_found', msg);
          reject(new Error(msg));
        }
      }, 1500);

      ch.onmessage = (ev) => {
        const msg = ev.data as Record<string, unknown>;
        if (!msg || msg.fromId === this.peerId) return;
        if (!done && msg.type === 'welcome' && msg.toId === this.peerId) {
          done = true;
          clearTimeout(timer);
          resolve({
            code,
            hostId: String(msg.hostId ?? msg.fromId),
            maxPlayers: clampFriendMaxPlayers(msg.maxPlayers),
            isHost: false,
            role: opts.role,
            peers: [
              { id: String(msg.hostId ?? msg.fromId), role: 'player', name: 'Host' },
              { id: opts.peerId, role: opts.role, name: opts.name },
            ],
          });
        } else if (msg.type === 'bye') {
          this.callbacks?.onPeerLeft(
            String(msg.fromId),
            msg.role === 'spectator' ? 'spectator' : 'player',
          );
        } else if (msg.type === 'event') {
          this.callbacks?.onEvent(
            String(msg.fromId),
            msg.event as RoomWireEvent['event'],
            msg.payload,
          );
        }
      };

      ch.postMessage({ type: 'hello', fromId: opts.peerId, name: opts.name, role: opts.role });
    });
  }

  broadcast(event: RoomWireEvent['event'], payload: unknown): void {
    this.ch?.postMessage({ type: 'event', fromId: this.peerId, event, payload });
  }

  leave(): void {
    if (this.ch) {
      try {
        this.ch.postMessage({ type: 'bye', fromId: this.peerId, role: this.isHost ? 'player' : 'player' });
        this.ch.close();
      } catch {
        // ignore
      }
      this.ch = null;
    }
    this.callbacks = null;
  }
}
