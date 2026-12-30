import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import { clampFriendMaxPlayers, MAX_FRIEND_PLAYERS, MIN_FRIEND_PLAYERS } from '@/data/rules';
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

interface PresenceMeta {
  role?: 'player' | 'spectator';
  name?: string;
  isHost?: boolean;
  maxPlayers?: number;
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

  private extractPeers(
    channel: RealtimeChannel,
    selfPeerId: string,
    isHost: boolean,
    fallbackMaxPlayers: number,
  ): {
    peers: Array<{ id: string; role: 'player' | 'spectator'; name: string }>;
    detectedHostId: string;
    detectedMax: number;
  } {
    const state = channel.presenceState<PresenceMeta>();
    const peers: Array<{ id: string; role: 'player' | 'spectator'; name: string }> = [];
    let detectedHostId = isHost ? selfPeerId : '';
    let detectedMax = fallbackMaxPlayers;

    for (const [id, entries] of Object.entries(state)) {
      const first = entries[0];
      if (!first) continue;
      if (first.isHost) detectedHostId = id;
      if (typeof first.maxPlayers === 'number' && first.maxPlayers >= MIN_FRIEND_PLAYERS && first.maxPlayers <= MAX_FRIEND_PLAYERS) {
        detectedMax = clampFriendMaxPlayers(first.maxPlayers);
      }
      peers.push({ id, role: first.role ?? 'player', name: first.name ?? 'Player' });
    }
    return { peers, detectedHostId, detectedMax };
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
      let syncWaitTimer: ReturnType<typeof setTimeout> | null = null;

      const clearWait = () => {
        if (syncWaitTimer) {
          clearTimeout(syncWaitTimer);
          syncWaitTimer = null;
        }
      };

      const tryResolveGuest = () => {
        if (resolved || isHost) return;
        const { peers, detectedHostId, detectedMax } = this.extractPeers(
          channel,
          peerId,
          false,
          maxPlayers,
        );
        if (!detectedHostId) return;

        // Enforce lobby room capacity cleanly if another full player joins
        if (role === 'player') {
          const otherPlayers = peers.filter((p) => p.role === 'player' && p.id !== peerId);
          if (otherPlayers.length >= detectedMax) {
            clearWait();
            this.leave();
            const msg = 'This desk is full or has closed. Open a fresh desk to play.';
            callbacks.onError('full', msg);
            resolved = true;
            reject(new Error(msg));
            return;
          }
        }

        for (const p of peers) {
          if (p.id !== peerId) this.knownPeers.add(p.id);
        }
        clearWait();
        resolved = true;
        resolve({
          code,
          hostId: detectedHostId,
          maxPlayers: detectedMax,
          isHost: false,
          role,
          peers,
        });
      };

      channel.on('broadcast', { event: 'msg' }, ({ payload }) => {
        const data = payload as { fromId?: string; event?: RoomWireEvent['event']; payload?: unknown };
        if (data?.fromId && data.event) {
          callbacks.onEvent(data.fromId, data.event, data.payload);
        }
      });

      channel.on('presence', { event: 'sync' }, () => {
        if (!isHost && !resolved) {
          tryResolveGuest();
        }
      });

      channel.on('presence', { event: 'join' }, ({ key, newPresences }) => {
        if (!isHost && !resolved) {
          tryResolveGuest();
          return;
        }
        if (key === this.peerId || this.knownPeers.has(key)) return;
        this.knownPeers.add(key);
        const meta = (newPresences?.[0] ?? {}) as PresenceMeta;
        callbacks.onPeerJoined(key, meta.role ?? 'player', meta.name ?? 'Player');
      });

      channel.on('presence', { event: 'leave' }, ({ key, leftPresences }) => {
        if (key === this.peerId) return;
        this.knownPeers.delete(key);
        const meta = (leftPresences?.[0] ?? {}) as PresenceMeta;
        callbacks.onPeerLeft(key, meta.role ?? 'player');
      });

      channel.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({ role, name, isHost, maxPlayers, joinedAt: Date.now() });

          if (isHost) {
            if (!resolved) {
              const { peers } = this.extractPeers(channel, peerId, true, maxPlayers);
              resolved = true;
              resolve({
                code,
                hostId: peerId,
                maxPlayers,
                isHost: true,
                role,
                peers,
              });
            }
            return;
          }

          // For guests: Supabase delivers the initial Presence state asynchronously via 'sync'/'join'.
          tryResolveGuest();
          if (!resolved) {
            syncWaitTimer = setTimeout(() => {
              if (resolved) return;
              tryResolveGuest();
              if (!resolved) {
                this.leave();
                const msg = 'This desk is full or has closed. Open a fresh desk to play.';
                callbacks.onError('not_found', msg);
                resolved = true;
                reject(new Error(msg));
              }
            }, 3000);
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          clearWait();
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
    maxPlayers: number;
    peerId: string;
    name: string;
    callbacks: RoomTransportCallbacks;
  }): Promise<RoomJoinResult> {
    const code = opts.code ? normalizeRoomCode(opts.code) : generateRoomCode();
    return this.connect(
      code,
      opts.peerId,
      opts.name,
      'player',
      true,
      clampFriendMaxPlayers(opts.maxPlayers),
      opts.callbacks,
    );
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
