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
  maxPlayers = 2;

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

  it('supports up to 10 players in a Friend Room on GRAND_DESK with zero spawn overlap and early Start Now', async () => {
    vi.useFakeTimers();
    const bus = new MockRoomBus();
    const hostPhysics = new PenPhysicsWorld();
    const host = new FriendRoomController(hostPhysics, 'h-10', 'Host', {}, bus.makeTransport('h-10'));

    const code = await host.createRoom({
      maxPlayers: 10,
      penId: '045',
      name: 'Host',
      rules: DEFAULT_HOUSE_RULES,
    });
    expect(host.getMaxPlayers()).toBe(10);
    expect(host.getSnapshot().desk.id).toBe('grand');
    expect(host.getSnapshot().targetWins).toBe(2);

    const guests: Array<{ ctrl: FriendRoomController; physics: PenPhysicsWorld }> = [];
    for (let i = 1; i <= 9; i++) {
      const gp = new PenPhysicsWorld();
      const g = new FriendRoomController(gp, `g-${i}`, `P${i + 1}`, {}, bus.makeTransport(`g-${i}`));
      await g.joinRoom({ code, name: `P${i + 1}`, penId: 'trimax', role: 'player' });
      guests.push({ ctrl: g, physics: gp });
    }
    expect(host.getSnapshot().seats.length).toBe(10);

    // 11th player attempting to join must NOT be seated
    const extraPhysics = new PenPhysicsWorld();
    const extra = new FriendRoomController(extraPhysics, 'g-extra', 'Extra', {}, bus.makeTransport('g-extra'));
    await extra.joinRoom({ code, name: 'Extra', penId: 'v5', role: 'player' });
    expect(host.getSnapshot().seats.length).toBe(10);

    // All 10 players Ready -> countdown -> aiming on GRAND_DESK with zero falls!
    host.updateMyLobbyChoice('Host', '045', true);
    for (let i = 0; i < guests.length; i++) {
      guests[i]!.ctrl.updateMyLobbyChoice(`P${i + 2}`, 'trimax', true);
    }
    expect(host.getSnapshot().phase).toBe('countdown');
    await vi.advanceTimersByTimeAsync(2600);
    expect(host.getSnapshot().phase).toBe('aiming');

    const transforms = host.getSnapshot().transforms;
    expect(transforms.length).toBe(10);
    for (const t of transforms) {
      expect(t.hasFallen).toBe(false);
      expect(Math.abs(t.position.x)).toBeLessThan(host.getSnapshot().desk.width * 0.5);
      expect(Math.abs(t.position.z)).toBeLessThan(host.getSnapshot().desk.depth * 0.5);
    }

    // Verify all 10 pens settle peacefully with zero overlap bumps
    for (let s = 0; s < 120; s++) hostPhysics.stepOnce();
    for (const t of hostPhysics.getTransforms()) {
      expect(t.hasFallen).toBe(false);
    }

    extra.dispose();
    extraPhysics.dispose();
    for (const g of guests) {
      g.ctrl.dispose();
      g.physics.dispose();
    }
    host.dispose();
    hostPhysics.dispose();

    // Early Start Now test (host opens 10P room, 4 join & Ready)
    const bus2 = new MockRoomBus();
    const hp2 = new PenPhysicsWorld();
    const h2 = new FriendRoomController(hp2, 'h2', 'Captain', {}, bus2.makeTransport('h2'));
    const c2 = await h2.createRoom({ maxPlayers: 10, penId: 'vector', name: 'Captain', rules: DEFAULT_HOUSE_RULES });
    const g2s: Array<{ ctrl: FriendRoomController; physics: PenPhysicsWorld }> = [];
    for (let i = 1; i <= 3; i++) {
      const gp = new PenPhysicsWorld();
      const g = new FriendRoomController(gp, `k-${i}`, `K${i}`, {}, bus2.makeTransport(`k-${i}`));
      await g.joinRoom({ code: c2, name: `K${i}`, penId: '045', role: 'player' });
      g2s.push({ ctrl: g, physics: gp });
    }
    expect(h2.canHostStartEarly()).toBe(false);
    h2.updateMyLobbyChoice('Captain', 'vector', true);
    for (const g of g2s) g.ctrl.updateMyLobbyChoice(g.ctrl.getSnapshot().seats[0]?.name ?? 'K', '045', true);
    // Explicitly send Ready for each guest seat using its own playerId name
    g2s.forEach((g, idx) => g.ctrl.updateMyLobbyChoice(`K${idx + 1}`, '045', true));
    expect(h2.canHostStartEarly()).toBe(true);
    h2.startNow();
    expect(h2.getSnapshot().phase).toBe('countdown');
    expect(h2.getSnapshot().desk.id).toBe('party');

    for (const g of g2s) {
      g.ctrl.dispose();
      g.physics.dispose();
    }
    h2.dispose();
    hp2.dispose();
    vi.useRealTimers();
  });
});
