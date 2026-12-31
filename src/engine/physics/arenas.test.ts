import { beforeAll, describe, expect, it } from 'vitest';
import { ARENA_ROSTER, getArenaById, pickRandomArenaId } from '@/data/arenas';
import { DEFAULT_HOUSE_RULES } from '@/data/rules';
import { computeRoundSpawnSlots, getDeskForPlayerCount } from './constants';
import { ensureRapierReady, PenPhysicsWorld } from './physicsWorld';
import type { ArenaId } from './types';
import { LocalMatchController } from '@/modes/local/localController';
import { FriendRoomController } from '@/modes/friend/friendController';
import type { RoomJoinResult, RoomTransport, RoomTransportCallbacks, RoomWireEvent } from '@/modes/friend/protocol';

function measureSlideDistance(
  arenaId: ArenaId,
  power: number,
  aimDirX = 1,
  aimDirZ = 0,
  startX = -0.35,
  startZ = 0,
  yaw = Math.PI * 0.5,
) {
  const desk = getDeskForPlayerCount(2, arenaId);
  const w = new PenPhysicsWorld(desk);
  w.resetWorld(desk, [{ seatIndex: 0, penId: '045', x: startX, z: startZ, yaw }]);
  w.applyShot({ seatIndex: 0, contactOffset: 0, aimDirX, aimDirZ, power });
  const end = w.runUntilSettled();
  const t = end.transforms[0]!;
  const dx = t.position.x - startX;
  const dz = t.position.z - startZ;
  w.dispose();
  return {
    dx,
    dz,
    dist: Math.hypot(dx, dz),
    hasFallen: t.hasFallen,
    timedOut: end.timedOut,
    stepCount: end.stepCount,
    pos: t.position,
  };
}

describe('Multiple Physics-Based Arenas', () => {
  beforeAll(async () => {
    await ensureRapierReady();
  });

  it('defines all 5 unique arenas with distinct physical parameters and randomizer', () => {
    expect(ARENA_ROSTER.length).toBe(5);
    const ids = new Set(ARENA_ROSTER.map((a) => a.id));
    expect(ids).toEqual(
      new Set(['classic-wood', 'glass-table', 'rough-bench', 'notebook-paper', 'tilted-desk']),
    );
    expect(getArenaById('glass-table').physics.friction).toBeLessThan(
      getArenaById('classic-wood').physics.friction,
    );
    expect(getArenaById('rough-bench').physics.friction).toBeGreaterThan(
      getArenaById('notebook-paper').physics.friction,
    );
    expect(getArenaById('notebook-paper').physics.friction).toBeGreaterThan(
      getArenaById('classic-wood').physics.friction,
    );
    expect(getArenaById('tilted-desk').physics.slopeAccelX).toBeGreaterThan(0);

    for (let i = 0; i < 20; i++) {
      expect(pickRandomArenaId('classic-wood')).not.toBe('classic-wood');
    }
  });

  it('creates genuinely different sliding distances: glass >> classic > notebook > rough bench', () => {
    const power = 0.42;
    const glass = measureSlideDistance('glass-table', power);
    const wood = measureSlideDistance('classic-wood', power);
    const paper = measureSlideDistance('notebook-paper', power);
    const rough = measureSlideDistance('rough-bench', power);

    console.info('[Arena Slide Calibration @ power=0.42]', {
      glass: `${glass.dist.toFixed(3)}m (fallen=${glass.hasFallen}, steps=${glass.stepCount})`,
      wood: `${wood.dist.toFixed(3)}m (fallen=${wood.hasFallen}, steps=${wood.stepCount})`,
      paper: `${paper.dist.toFixed(3)}m (fallen=${paper.hasFallen}, steps=${paper.stepCount})`,
      rough: `${rough.dist.toFixed(3)}m (fallen=${rough.hasFallen}, steps=${rough.stepCount})`,
    });

    expect(glass.dist).toBeGreaterThan(wood.dist * 1.45);
    expect(wood.dist).toBeGreaterThan(paper.dist * 1.25);
    expect(paper.dist).toBeGreaterThan(rough.dist * 1.25);

    // None should hang or fail to settle cleanly
    expect(glass.timedOut).toBe(false);
    expect(wood.timedOut).toBe(false);
    expect(paper.timedOut).toBe(false);
    expect(rough.timedOut).toBe(false);
  });

  it('damps angular spin significantly faster on rough bench than glass table and classic wood', () => {
    const spinAfter = (arenaId: ArenaId) => {
      const desk = getDeskForPlayerCount(2, arenaId);
      const w = new PenPhysicsWorld(desk);
      w.resetWorld(desk, [{ seatIndex: 0, penId: '045', x: 0, z: 0, yaw: 0 }]);
      // Off-center flick induces strong yaw spin
      w.applyShot({ seatIndex: 0, contactOffset: 0.42, aimDirX: 1, aimDirZ: 0, power: 0.45 });
      for (let i = 0; i < 36; i++) w.stepOnce();
      const t = w.getTransforms()[0]!;
      const spin = Math.hypot(t.angVel.x, t.angVel.y, t.angVel.z);
      w.dispose();
      return spin;
    };

    const glassSpin = spinAfter('glass-table');
    const woodSpin = spinAfter('classic-wood');
    const roughSpin = spinAfter('rough-bench');

    console.info('[Arena Spin Decay @ 300ms]', {
      glass: glassSpin.toFixed(2),
      wood: woodSpin.toFixed(2),
      rough: roughSpin.toFixed(2),
    });

    expect(glassSpin).toBeGreaterThan(woodSpin);
    expect(woodSpin).toBeGreaterThan(roughSpin);
  });

  it('tilted desk holds resting pens stable, sends downhill shots farther, and curves cross shots downhill', () => {
    // 1. Resting stability on tilted desk
    const desk = getDeskForPlayerCount(2, 'tilted-desk');
    const wRest = new PenPhysicsWorld(desk);
    wRest.resetWorld(desk, [
      { seatIndex: 0, penId: '045', x: 0, z: 0.12, yaw: Math.PI * 0.5 },
      { seatIndex: 1, penId: 'vector', x: 0, z: -0.12, yaw: -Math.PI * 0.5 },
    ]);
    const initial = wRest.getTransforms();
    for (let i = 0; i < 240; i++) wRest.stepOnce();
    const after = wRest.getTransforms();
    for (let i = 0; i < 2; i++) {
      const drift = Math.hypot(
        after[i]!.position.x - initial[i]!.position.x,
        after[i]!.position.z - initial[i]!.position.z,
      );
      expect(drift).toBeLessThan(0.006);
      expect(after[i]!.hasFallen).toBe(false);
    }
    wRest.dispose();

    // 2. Downhill (+X) vs Uphill (-X)
    const downhill = measureSlideDistance('tilted-desk', 0.44, 1, 0, -0.1, 0, Math.PI * 0.5);
    const uphill = measureSlideDistance('tilted-desk', 0.44, -1, 0, 0.1, 0, Math.PI * 0.5);

    // 3. Cross-slope (-Z) curves toward +X
    const cross = measureSlideDistance('tilted-desk', 0.48, 0, -1, 0, 0.22, 0);

    console.info('[Tilted Desk Physics]', {
      downhill: `${downhill.dx.toFixed(3)}m`,
      uphill: `${Math.abs(uphill.dx).toFixed(3)}m`,
      crossDriftX: `${cross.dx.toFixed(3)}m (dz=${cross.dz.toFixed(3)}m)`,
    });

    expect(downhill.dx).toBeGreaterThan(Math.abs(uphill.dx) * 1.45);
    expect(cross.dx).toBeGreaterThan(0.015);
  });

  it('supports every arena across 2, 3, 4, 5, and 6 player local matches with clean spawns and collisions', () => {
    for (const arena of ARENA_ROSTER) {
      for (const count of [2, 3, 4, 5, 6]) {
        const desk = getDeskForPlayerCount(count, arena.id);
        const w = new PenPhysicsWorld(desk);
        const ctrl = new LocalMatchController(w, {
          seats: Array.from({ length: count }, (_, i) => ({
            name: `P${i + 1}`,
            penId: i % 2 === 0 ? '045' : 'trimax',
          })),
          rules: DEFAULT_HOUSE_RULES,
          arenaId: arena.id,
        });

        expect(ctrl.getSnapshot().desk.arenaId).toBe(arena.id);
        expect(ctrl.getSnapshot().seats.length).toBe(count);

        // Verify all spawn slots are inside the desk and settle stably
        const slots = computeRoundSpawnSlots(count, desk, 0);
        expect(slots.length).toBe(count);
        for (let s = 0; s < 60; s++) w.stepOnce();
        for (const t of w.getTransforms()) {
          expect(t.hasFallen).toBe(false);
          expect(Number.isFinite(t.position.x)).toBe(true);
          expect(Number.isFinite(t.position.y)).toBe(true);
          expect(Number.isFinite(t.position.z)).toBe(true);
        }

        // Persist preserves arenaId for party matches
        if (count >= 4) {
          const saved = ctrl.persistPartyState();
          expect(saved.arenaId).toBe(arena.id);
        }

        ctrl.dispose();
        w.dispose();
      }
    }
  });

  it('syncs selected arenaId across host and guest in FriendRoomController', async () => {
    const peers = new Map<string, { role: 'player' | 'spectator'; name: string; cb: RoomTransportCallbacks }>();
    const makeTransport = (peerId: string): RoomTransport => ({
      kind: 'ws-relay',
      async createRoom(opts): Promise<RoomJoinResult> {
        peers.set(opts.peerId, { role: 'player', name: opts.name, cb: opts.callbacks });
        return {
          code: 'ARENA1',
          hostId: opts.peerId,
          maxPlayers: opts.maxPlayers,
          isHost: true,
          role: 'player',
          peers: [{ id: opts.peerId, role: 'player', name: opts.name }],
        };
      },
      async joinRoom(opts): Promise<RoomJoinResult> {
        peers.set(opts.peerId, { role: opts.role, name: opts.name, cb: opts.callbacks });
        for (const [id, p] of peers) {
          if (id !== opts.peerId) p.cb.onPeerJoined(opts.peerId, opts.role, opts.name);
        }
        return {
          code: 'ARENA1',
          hostId: 'host-a',
          maxPlayers: 2,
          isHost: false,
          role: opts.role,
          peers: [...peers.entries()].map(([id, p]) => ({ id, role: p.role, name: p.name })),
        };
      },
      broadcast(event: RoomWireEvent['event'], payload: unknown) {
        for (const [id, p] of peers) {
          if (id !== peerId) p.cb.onEvent(peerId, event, payload);
        }
      },
      leave() {
        peers.delete(peerId);
      },
    });

    const hp = new PenPhysicsWorld();
    const gp = new PenPhysicsWorld();
    const host = new FriendRoomController(hp, 'host-a', 'Host', {}, makeTransport('host-a'));
    const guest = new FriendRoomController(gp, 'guest-a', 'Guest', {}, makeTransport('guest-a'));

    await host.createRoom({
      maxPlayers: 2,
      penId: '045',
      name: 'Host',
      rules: DEFAULT_HOUSE_RULES,
      arenaId: 'glass-table',
    });
    await guest.joinRoom({ code: 'ARENA1', name: 'Guest', penId: 'vector', role: 'player' });

    expect(host.getSnapshot().desk.arenaId).toBe('glass-table');
    expect(guest.getSnapshot().desk.arenaId).toBe('glass-table');
    expect(guest.getSnapshot().desk.friction).toBe(getArenaById('glass-table').physics.friction);

    host.dispose();
    guest.dispose();
    hp.dispose();
    gp.dispose();
  });
});
