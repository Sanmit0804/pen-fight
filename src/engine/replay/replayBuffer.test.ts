import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, getDeskForPlayerCount, STANDARD_DESK } from '@/engine/physics/constants';
import { ensureRapierReady, PenPhysicsWorld } from '@/engine/physics/physicsWorld';
import {
  getReplayPhaseAt,
  REPLAY_MAX_FRAMES,
  ReplayRecorder,
  sampleReplayClipAt,
} from './replayBuffer';
import {
  REPLAY_CAMERA_MODES,
  REPLAY_DEFAULT_SPEED,
  REPLAY_SPEED_OPTIONS,
} from './types';

describe('Cinematic Shot Replay Circular Buffer', () => {
  beforeAll(async () => {
    await ensureRapierReady();
  });

  it('caps rolling history to circular buffer capacity and clears cleanly on reset', () => {
    const recorder = new ReplayRecorder(20, 10);
    const dummyTransform = (step: number) => [
      {
        seatIndex: 0,
        penId: '045' as const,
        position: { x: step * 0.001, y: 0.008, z: 0 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
        linVel: { x: 0.2, y: 0, z: 0 },
        angVel: { x: 0, y: 0, z: 0 },
        hasFallen: false,
        droppedAtStep: null,
      },
    ];

    recorder.beginShot(0, 0, 0, dummyTransform(0));
    for (let s = 1; s <= 120; s++) {
      recorder.recordStep(s, s * FIXED_DT, dummyTransform(s), []);
    }
    expect(recorder.getFrameCount()).toBeLessThanOrEqual(20);
    expect(REPLAY_MAX_FRAMES).toBe(420); // 7.0s @ 60 Hz

    recorder.clear();
    expect(recorder.getFrameCount()).toBe(0);
    expect(recorder.getEventCount()).toBe(0);
  });

  it('captures real elimination physics identically, prioritizes elimination, deduplicates, and leaves physics world untouched', () => {
    const world = new PenPhysicsWorld(STANDARD_DESK);
    const recorder = new ReplayRecorder();

    // Place steel vector facing lengthwise along Z so a clean power shot slams the target right off the -Z edge
    world.resetWorld(STANDARD_DESK, [
      { seatIndex: 0, penId: 'vector', x: 0, z: 0.02, yaw: 0 },
      { seatIndex: 1, penId: '045', x: 0, z: -0.24, yaw: Math.PI * 0.5 },
    ]);

    const startTransforms = world.getTransforms();
    recorder.beginShot(0, 0, 0, startTransforms);
    world.applyShot({ seatIndex: 0, contactOffset: 0, aimDirX: 0, aimDirZ: -1, power: 1.0 });

    let frameIdx = 0;
    while (!world.isSettled().settled && frameIdx < 780) {
      const events = world.stepOnce();
      frameIdx = world.getStepCount();
      recorder.recordStep(frameIdx, frameIdx * FIXED_DT, world.getTransforms(), events);
    }

    const finalTransforms = world.getTransforms();
    const targetFinal = finalTransforms.find((t) => t.seatIndex === 1)!;
    expect(targetFinal.hasFallen).toBe(true);

    const clip = recorder.extractClipForSettledShot({
      shotKey: 'round1:turn1',
      shooterSeatIndex: 0,
      newlyEliminated: [1],
      desk: STANDARD_DESK,
    });
    expect(clip).not.toBeNull();
    expect(clip!.triggerKind).toBe('elimination');
    expect(clip!.label).toBe('KNOCKOUT!');
    expect(clip!.desk?.arenaId).toBe('classic-wood');
    expect(clip!.knockoutTimeSec).not.toBeNull();
    expect(clip!.knockoutProgress).not.toBeNull();
    expect(clip!.eliminatedSeatIndices).toEqual([1]);
    expect(clip!.attackerSeatIndex).toBe(0);
    expect(clip!.frames.length).toBeGreaterThan(10);
    expect(clip!.durationSec).toBeGreaterThan(0.4);
    expect(clip!.durationSec).toBeLessThanOrEqual(3.5);
    expect(clip!.events.some((e) => e.kind === 'pen-pen')).toBe(true);
    expect(clip!.events.some((e) => e.kind === 'fall')).toBe(true);

    // 4-phase sequence covers impact -> slow-motion -> knockout -> final-shot
    expect(getReplayPhaseAt(clip!, 0, false)).toBe('impact');
    expect(getReplayPhaseAt(clip!, clip!.durationSec, true)).toBe('final-shot');
    expect(getReplayPhaseAt(clip!, clip!.knockoutTimeSec!, false)).toBe('knockout');

    // Speed defaults & 6 camera mode presets match spec
    expect(REPLAY_DEFAULT_SPEED).toBe(0.25);
    expect(REPLAY_SPEED_OPTIONS).toEqual([1, 0.5, 0.25, 0.1]);
    expect(REPLAY_CAMERA_MODES.map((m) => m.id)).toEqual([
      'orbit',
      'free',
      'follow',
      'closeup',
      'top',
      'side',
    ]);

    // Ultra slow-motion 0.1x sampling continuity check (no NaN, no sudden teleportation)
    let prevPos = sampleReplayClipAt(clip!, 0).find((p) => p.seatIndex === 1)!;
    for (let t = 0.004; t <= clip!.durationSec; t += 0.004) {
      const sample = sampleReplayClipAt(clip!, t).find((p) => p.seatIndex === 1)!;
      expect(Number.isFinite(sample.px)).toBe(true);
      expect(Number.isFinite(sample.py)).toBe(true);
      expect(Number.isFinite(sample.pz)).toBe(true);
      const qLen = Math.hypot(sample.qx, sample.qy, sample.qz, sample.qw);
      expect(qLen).toBeCloseTo(1, 3);
      const jump = Math.hypot(
        sample.px - prevPos.px,
        sample.py - prevPos.py,
        sample.pz - prevPos.pz,
      );
      expect(jump).toBeLessThan(0.04);
      prevPos = sample;
    }

    // Deduplication: same shotKey must never trigger a duplicate overlapping replay
    expect(
      recorder.extractClipForSettledShot({
        shotKey: 'round1:turn1',
        shooterSeatIndex: 0,
        newlyEliminated: [1],
      }),
    ).toBeNull();

    // Accuracy: sampled start, mid, and end frames match exact recorded snapshots & stay smooth
    const startSample = sampleReplayClipAt(clip!, 0);
    const midSample = sampleReplayClipAt(clip!, clip!.durationSec * 0.5);
    const endSample = sampleReplayClipAt(clip!, clip!.durationSec);
    expect(startSample.length).toBe(2);
    expect(midSample.length).toBe(2);
    expect(endSample.find((p) => p.seatIndex === 1)?.hasFallen).toBe(true);

    const lastRecordedTarget = clip!.frames[clip!.frames.length - 1]!.pens.find((p) => p.seatIndex === 1)!;
    const sampledEndTarget = endSample.find((p) => p.seatIndex === 1)!;
    expect(sampledEndTarget.px).toBeCloseTo(lastRecordedTarget.px, 6);
    expect(sampledEndTarget.py).toBeCloseTo(lastRecordedTarget.py, 6);
    expect(sampledEndTarget.pz).toBeCloseTo(lastRecordedTarget.pz, 6);

    // Live world transforms must remain completely untouched after sampling replay!
    const afterSampling = world.getTransforms();
    for (let i = 0; i < finalTransforms.length; i++) {
      expect(afterSampling[i]!.position).toEqual(finalTransforms[i]!.position);
      expect(afterSampling[i]!.rotation).toEqual(finalTransforms[i]!.rotation);
      expect(afterSampling[i]!.hasFallen).toBe(finalTransforms[i]!.hasFallen);
    }

    world.dispose();
  });

  it('triggers BIG IMPACT replay on strong collision even without elimination', () => {
    const recorder = new ReplayRecorder();
    const makePair = (x0: number, x1: number) => [
      {
        seatIndex: 0,
        penId: '045' as const,
        position: { x: x0, y: 0.008, z: 0 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
        linVel: { x: 1.0, y: 0, z: 0 },
        angVel: { x: 0, y: 0, z: 0 },
        hasFallen: false,
        droppedAtStep: null,
      },
      {
        seatIndex: 1,
        penId: 'trimax' as const,
        position: { x: x1, y: 0.008, z: 0 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
        linVel: { x: 0, y: 0, z: 0 },
        angVel: { x: 0, y: 0, z: 0 },
        hasFallen: false,
        droppedAtStep: null,
      },
    ];

    recorder.beginShot(0, 1, FIXED_DT, makePair(-0.2, 0.1));
    recorder.recordStep(10, 10 * FIXED_DT, makePair(0.05, 0.1), [
      {
        kind: 'pen-pen',
        seatA: 0,
        seatB: 1,
        penIdA: '045',
        penIdB: 'trimax',
        intensity: 0.85,
        position: { x: 0.08, y: 0.01, z: 0 },
      },
    ]);
    recorder.recordStep(80, 80 * FIXED_DT, makePair(0.02, 0.25), []);

    const clip = recorder.extractClipForSettledShot({
      shotKey: 'round1:turn2',
      shooterSeatIndex: 0,
      newlyEliminated: [],
    });
    expect(clip).not.toBeNull();
    expect(clip!.triggerKind).toBe('impact');
    expect(clip!.label).toBe('BIG IMPACT!');
    expect(clip!.eliminatedSeatIndices).toEqual([]);
  });

  it('captures all 6 pens simultaneously for 6-player matches with exact desk metadata', () => {
    const desk = getDeskForPlayerCount(6, 'glass-table');
    const recorder = new ReplayRecorder();
    const sixPens = (step: number) =>
      Array.from({ length: 6 }, (_, i) => ({
        seatIndex: i,
        penId: (i % 2 === 0 ? '045' : 'trimax') as '045' | 'trimax',
        position: { x: -0.3 + i * 0.12 + step * 0.002, y: 0.009, z: i === 2 ? -0.2 : 0 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
        linVel: { x: i === 0 ? 0.8 : 0, y: 0, z: 0 },
        angVel: { x: 0, y: 0, z: 0 },
        hasFallen: i === 5 && step >= 40,
        droppedAtStep: i === 5 && step >= 40 ? 40 : null,
      }));

    recorder.beginShot(0, 0, 0, sixPens(0));
    for (let s = 1; s <= 60; s++) {
      recorder.recordStep(
        s,
        s * FIXED_DT,
        sixPens(s),
        s === 18
          ? [
              {
                kind: 'pen-pen',
                seatA: 0,
                seatB: 5,
                penIdA: '045',
                penIdB: 'trimax',
                intensity: 0.82,
                position: { x: 0.25, y: 0.01, z: 0 },
              },
            ]
          : [],
      );
    }

    const clip = recorder.extractClipForSettledShot({
      shotKey: '6p:round1:turn1',
      shooterSeatIndex: 0,
      newlyEliminated: [5],
      desk,
    });
    expect(clip).not.toBeNull();
    expect(clip!.desk?.arenaId).toBe('glass-table');
    expect(clip!.frames[0]!.pens.length).toBe(6);
    expect(clip!.eliminatedSeatIndices).toEqual([5]);
    expect(clip!.attackerSeatIndex).toBe(0);
    expect(getReplayPhaseAt(clip!, clip!.impactTimeSec, false)).toBe('impact');
    expect(getReplayPhaseAt(clip!, (clip!.impactTimeSec + clip!.knockoutTimeSec!) * 0.5, false)).toMatch(
      /slow-motion|knockout|impact/,
    );
  });
});
