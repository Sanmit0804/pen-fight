import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ensureRapierReady, PenPhysicsWorld } from '@/engine/physics/physicsWorld';
import { DEFAULT_HOUSE_RULES } from '@/data/rules';
import { FriendRoomController } from './friendController';
import type { RoomJoinResult, RoomTransport, RoomTransportCallbacks, RoomWireEvent } from './protocol';

/** In-memory transport bus connecting host & guest controllers deterministically for tests */
class MockRoomBus {
  peers = new Map<string, { role: 'player' | 'spectator'; name: string; cb: RoomTransportCallbacks }>();
  hostId = '';
  code = 'K7M4PX';
  maxPlayers: 2 | 3 = 2;

  makeTransport(peerId: string): RoomTransport {
    const bus = this;
    return {
      kind: 'ws-relay',
      async createRoom(opts): Promise<RoomJoinResult> {
        bus.hostId = opts.peerId;
        bus.maxPlayers = opts.maxPlayers;
        bus.peers.set(opts.peerId, { role: 'player', name: opts.name, cb: opts.callbacks });
        return {
          code: bus.code,
          hostId: opts.peerId,
          maxPlayers: opts.maxPlayers,
          isHost: true,
          role: 'player',
          peers: [{ id: opts.peerId, role: 'player', name: opts.name }],
        };
      },
      async joinRoom(opts): Promise<RoomJoinResult> {
        bus.peers.set(opts.peerId, { role: opts.role, name: opts.name, cb: opts.callbacks });
        for (const [id, p] of bus.peers) {
          if (id !== opts.peerId) {
            p.cb.onPeerJoined(opts.peerId, opts.role, opts.name);
          }
        }
        return {
          code: bus.code,
          hostId: bus.hostId,
          maxPlayers: bus.maxPlayers,
          isHost: false,
          role: opts.role,
          peers: [...bus.peers.entries()].map(([id, p]) => ({ id, role: p.role, name: p.name })),
        };
      },
      broadcast(event: RoomWireEvent['event'], payload: unknown) {
        for (const [id, p] of bus.peers) {
          if (id !== peerId) {
            p.cb.onEvent(peerId, event, payload);
          }
        }
      },
      leave() {
        const self = bus.peers.get(peerId);
        bus.peers.delete(peerId);
        if (self) {
          for (const [, p] of bus.peers) {
            p.cb.onPeerLeft(peerId, self.role);
          }
        }
      },
    };
  }

  disconnect(peerId: string) {
    const self = this.peers.get(peerId);
    if (!self) return;
    this.peers.delete(peerId);
    for (const [, p] of this.peers) {
      p.cb.onPeerLeft(peerId, self.role);
    }
  }

  reconnect(peerId: string, role: 'player' | 'spectator', name: string, cb: RoomTransportCallbacks) {
    this.peers.set(peerId, { role, name, cb });
    for (const [id, p] of this.peers) {
      if (id !== peerId) {
        p.cb.onPeerJoined(peerId, role, name);
      }
    }
  }
}

describe('FriendRoomController (host-authoritative sync)', () => {
  beforeAll(async () => {
    await ensureRapierReady();
  });

  it('gates start on Ready, clears Ready when switching pen, syncs shots, and handles disconnect pause/rejoin', async () => {
    vi.useFakeTimers();
    const bus = new MockRoomBus();
    const hostPhysics = new PenPhysicsWorld();
    const guestPhysics = new PenPhysicsWorld();

    const host = new FriendRoomController(hostPhysics, 'host-1', 'Aarav', {}, bus.makeTransport('host-1'));
    const guest = new FriendRoomController(guestPhysics, 'guest-1', 'Riya', {}, bus.makeTransport('guest-1'));

    const code = await host.createRoom({
      maxPlayers: 2,
      penId: '045',
      name: 'Aarav',
      rules: DEFAULT_HOUSE_RULES,
    });
    expect(code).toBe('K7M4PX');

    await guest.joinRoom({ code, name: 'Riya', penId: 'trimax', role: 'player' });
    expect(host.getSnapshot().seats.length).toBe(2);
    expect(guest.getSnapshot().seats.length).toBe(2);

    // Host presses Ready -> still lobby because guest isn't Ready
    host.updateMyLobbyChoice('Aarav', '045', true);
    expect(host.getSnapshot().phase).toBe('lobby');

    // Host switches pen -> Ready must automatically clear!
    host.updateMyLobbyChoice('Aarav', 'vector', true);
    expect(host.getSnapshot().seats[0]?.ready).toBe(false);

    // Now both confirm Ready -> triggers countdown -> aiming!
    host.updateMyLobbyChoice('Aarav', 'vector', true);
    guest.updateMyLobbyChoice('Riya', 'trimax', true);
    expect(host.getSnapshot().phase).toBe('countdown');
    expect(guest.getSnapshot().phase).toBe('countdown');

    await vi.advanceTimersByTimeAsync(2600);
    expect(host.getSnapshot().phase).toBe('aiming');
    expect(guest.getSnapshot().phase).toBe('aiming');

    // Guest tries to shoot out of turn -> rejected!
    guest.submitShot({ seatIndex: 1, contactOffset: 0, aimDirX: 1, aimDirZ: 0, power: 0.5 });
    expect(host.getSnapshot().phase).toBe('aiming');

    // Host takes turn -> accepted & both enter simulating!
    host.submitShot({ seatIndex: 0, contactOffset: 0, aimDirX: 0, aimDirZ: -1, power: 0.35 });
    expect(host.getSnapshot().phase).toBe('simulating');
    expect(guest.getSnapshot().phase).toBe('simulating');

    // Guest drops mid-match -> 45s disconnect grace pause kicks in!
    const guestEntry = bus.peers.get('guest-1')!;
    bus.disconnect('guest-1');
    expect(host.getSnapshot().pausedForDisconnect?.playerName).toBe('Riya');
    expect(host.getSnapshot().pausedForDisconnect?.secondsLeft).toBe(45);

    await vi.advanceTimersByTimeAsync(5000);
    expect(host.getSnapshot().pausedForDisconnect?.secondsLeft).toBe(40);

    // Guest reconnects -> pause clears cleanly!
    bus.reconnect('guest-1', 'player', 'Riya', guestEntry.cb);
    expect(host.getSnapshot().pausedForDisconnect).toBeNull();

    host.dispose();
    guest.dispose();
    hostPhysics.dispose();
    guestPhysics.dispose();
    vi.useRealTimers();
  });
});
