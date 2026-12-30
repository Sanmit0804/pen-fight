import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import { generateRoomCode, normalizeRoomCode } from '@/utils/roomCode';
import type {
  RoomJoinResult,
  RoomTransport,
  RoomTransportCallbacks,
  RoomWireEvent,
} from './protocol';

function hasSupabaseEnv(): boolean {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  return Boolean(url && key && typeof url === 'string' && typeof key === 'string');
}

export function isSupabaseConfigured(): boolean {
  return hasSupabaseEnv();
}

/**
 * Production internet-wide transport backed by Supabase Realtime (Broadcast + Presence).
 * Activated automatically whenever VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set.
 */
export class SupabaseRealtimeTransport implements RoomTransport {
  readonly kind = 'supabase' as const;
  private client: SupabaseClient | null = null;
  private channel: RealtimeChannel | null = null;
  private peerId = '';
  private knownPeers = new Set<string>();

  private getClient(): SupabaseClient {
    if (!this.client) {
      this.client = createClient(
        import.meta.env.VITE_SUPABASE_URL as string,
        import.meta.env.VITE_SUPABASE_ANON_KEY as string,
        { realtime: { params: { eventsPerSecond: 20 } } },
      );
    }
    return this.client;
  }

  private async connect(
    code: string,
    peerId: string,
    name: string,
    role: 'player' | 'spectator',
    isHost: boolean,
    maxPlayers: number,
    callbacks: RoomTransportCallbacks,
  ): Promise<RoomJoinResult> {
    this.leave();
    this.peerId = peerId;
    this.knownPeers.clear();

    const client = this.getClient();
    const channel = client.channel(`penfight:room:${code}`, {
      config: {
        presence: { key: peerId },
        broadcast: { self: false },
      },
    });
    this.channel = channel;

    return new Promise<RoomJoinResult>((resolve, reject) => {
      let resolved = false;

      channel.on('broadcast', { event: 'msg' }, ({ payload }) => {
        const data = payload as { fromId?: string; event?: RoomWireEvent['event']; payload?: unknown };
        if (data?.fromId && data.event) {
          callbacks.onEvent(data.fromId, data.event, data.payload);
        }
      });

      channel.on('presence', { event: 'join' }, ({ key, newPresences }) => {
        if (key === this.peerId || this.knownPeers.has(key)) return;
        this.knownPeers.add(key);
        const meta = (newPresences?.[0] ?? {}) as { role?: 'player' | 'spectator'; name?: string };
        callbacks.onPeerJoined(key, meta.role ?? 'player', meta.name ?? 'Player');
      });

      channel.on('presence', { event: 'leave' }, ({ key, leftPresences }) => {
        if (key === this.peerId) return;
        this.knownPeers.delete(key);
        const meta = (leftPresences?.[0] ?? {}) as { role?: 'player' | 'spectator' };
        callbacks.onPeerLeft(key, meta.role ?? 'player');
      });

      channel.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({ role, name, isHost, maxPlayers, joinedAt: Date.now() });
          const state = channel.presenceState<{ role?: 'player' | 'spectator'; name?: string; isHost?: boolean; maxPlayers?: number }>();
          const peers: Array<{ id: string; role: 'player' | 'spectator'; name: string }> = [];
          let detectedHostId = isHost ? peerId : '';
          let detectedMax = maxPlayers;

          for (const [id, entries] of Object.entries(state)) {
            const first = entries[0];
            if (!first) continue;
            if (id !== peerId) this.knownPeers.add(id);
            if (first.isHost) detectedHostId = id;
            if (first.maxPlayers === 2 || first.maxPlayers === 3) detectedMax = first.maxPlayers;
            peers.push({ id, role: first.role ?? 'player', name: first.name ?? 'Player' });
          }

          if (!isHost && !detectedHostId) {
            this.leave();
            const msg = 'This desk is full or has closed. Open a fresh desk to play.';
            callbacks.onError('not_found', msg);
            if (!resolved) {
              resolved = true;
              reject(new Error(msg));
            }
            return;
          }

          if (!resolved) {
            resolved = true;
            resolve({
              code,
              hostId: detectedHostId || peerId,
              maxPlayers: detectedMax,
              isHost,
              role,
              peers,
            });
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          const msg = 'Could not reach the room server. Check your connection.';
          callbacks.onError('network', msg);
          if (!resolved) {
            resolved = true;
            reject(new Error(msg));
          }
        }
      });
    });
  }

  async createRoom(opts: {
    code?: string;
    maxPlayers: 2 | 3;
    peerId: string;
    name: string;
    callbacks: RoomTransportCallbacks;
  }): Promise<RoomJoinResult> {
    const code = opts.code ? normalizeRoomCode(opts.code) : generateRoomCode();
    return this.connect(code, opts.peerId, opts.name, 'player', true, opts.maxPlayers, opts.callbacks);
  }

  async joinRoom(opts: {
    code: string;
    peerId: string;
    name: string;
    role: 'player' | 'spectator';
    callbacks: RoomTransportCallbacks;
  }): Promise<RoomJoinResult> {
    return this.connect(
      normalizeRoomCode(opts.code),
      opts.peerId,
      opts.name,
      opts.role,
      false,
      2,
      opts.callbacks,
    );
  }

  broadcast(event: RoomWireEvent['event'], payload: unknown, includeSelf = false): void {
    if (!this.channel) return;
    void this.channel.send({
      type: 'broadcast',
      event: 'msg',
      payload: { fromId: this.peerId, event, payload },
    });
    void includeSelf;
  }

  leave(): void {
    if (this.channel && this.client) {
      void this.client.removeChannel(this.channel);
    }
    this.channel = null;
    this.knownPeers.clear();
  }
}
