import type { DeskSpec, PenBodyTransform, PhysicsCollisionEvent } from '@/engine/physics/types';
import type {
  ReplayClip,
  ReplayFrame,
  ReplayPenPose,
  ReplayPhase,
  ReplayRecordedEvent,
  ReplayTriggerKind,
} from './types';

/** Rolling history duration (~7 seconds fits comfortably inside the 5–8s requirement) */
export const REPLAY_BUFFER_DURATION_SEC = 7.0;
/** Snapshot sampling rate (60 Hz from 120 Hz physics = silky cubic + slerp interpolation) */
export const REPLAY_SAMPLE_STRIDE = 2;
export const REPLAY_MAX_FRAMES = Math.round(REPLAY_BUFFER_DURATION_SEC * 60); // 420 slots
export const REPLAY_MAX_EVENTS = 256;

/** Significant non-elimination collision threshold for automatic highlight replay */
export const SIGNIFICANT_IMPACT_THRESHOLD = 0.68;

interface MutableFrameSlot {
  valid: boolean;
  frameIndex: number;
  timeSec: number;
  penCount: number;
  pens: ReplayPenPose[];
}

function createEmptyPose(): ReplayPenPose {
  return {
    seatIndex: 0,
    penId: '045',
    px: 0,
    py: 0,
    pz: 0,
    qx: 0,
    qy: 0,
    qz: 0,
    qw: 1,
    vx: 0,
    vy: 0,
    vz: 0,
    avx: 0,
    avy: 0,
    avz: 0,
    hasFallen: false,
  };
}

function clonePose(src: ReplayPenPose): ReplayPenPose {
  return {
    seatIndex: src.seatIndex,
    penId: src.penId,
    px: src.px,
    py: src.py,
    pz: src.pz,
    qx: src.qx,
    qy: src.qy,
    qz: src.qz,
    qw: src.qw,
    vx: src.vx,
    vy: src.vy,
    vz: src.vz,
    avx: src.avx,
    avy: src.avy,
    avz: src.avz,
    hasFallen: src.hasFallen,
  };
}

/**
 * High-performance circular-buffer recorder for Pen Fight gameplay.
 *
 * Pre-allocates frame slots and per-pen pose objects so normal gameplay recording
 * causes virtually zero garbage-collection churn. Stores ALL pens simultaneously
 * plus collision/fall events across a rolling ~7s window.
 */
export class ReplayRecorder {
  private readonly capacity: number;
  private readonly slots: MutableFrameSlot[];
  private writeIdx = 0;
  private count = 0;

  private readonly eventCap: number;
  private readonly eventRing: Array<ReplayRecordedEvent | null>;
  private eventWriteIdx = 0;
  private eventCount = 0;

  private stepCounter = 0;
  private currentShotStartTime = 0;
  private currentShotStartFrame = 0;
  private currentShotShooterSeat: number | null = null;
  private lastShotReplayedKey: string | null = null;
  private shotSequence = 0;

  private prevFallenSeats = new Set<number>();

  constructor(capacity = REPLAY_MAX_FRAMES, eventCap = REPLAY_MAX_EVENTS) {
    this.capacity = capacity;
    this.eventCap = eventCap;
    this.slots = Array.from({ length: capacity }, () => ({
      valid: false,
      frameIndex: 0,
      timeSec: 0,
      penCount: 0,
      pens: [],
    }));
    this.eventRing = new Array<ReplayRecordedEvent | null>(eventCap).fill(null);
  }

  /** Clear all recorded history (call on match restart, match end, or returning to menu) */
  clear(): void {
    for (let i = 0; i < this.capacity; i++) {
      const slot = this.slots[i]!;
      slot.valid = false;
      slot.penCount = 0;
    }
    this.writeIdx = 0;
    this.count = 0;
    this.eventRing.fill(null);
    this.eventWriteIdx = 0;
    this.eventCount = 0;
    this.stepCounter = 0;
    this.currentShotStartTime = 0;
    this.currentShotStartFrame = 0;
    this.currentShotShooterSeat = null;
    this.lastShotReplayedKey = null;
    this.prevFallenSeats.clear();
  }

  /** Mark the start of a new shot while keeping rolling buffer continuity */
  beginShot(
    shooterSeatIndex: number,
    frameIndex: number,
    timeSec: number,
    transforms: PenBodyTransform[],
  ): void {
    this.shotSequence += 1;
    this.currentShotShooterSeat = shooterSeatIndex;
    this.currentShotStartFrame = frameIndex;
    this.currentShotStartTime = timeSec;
    this.prevFallenSeats.clear();
    for (const t of transforms) {
      if (t.hasFallen) this.prevFallenSeats.add(t.seatIndex);
    }
    // Always capture the exact launch instant frame
    this.writeFrame(frameIndex, timeSec, transforms);
  }

  /**
   * Record one physics step. Samples every `REPLAY_SAMPLE_STRIDE` steps OR immediately
   * whenever a collision or new fall happens so exact impact moments are never missed.
   */
  recordStep(
    frameIndex: number,
    timeSec: number,
    transforms: PenBodyTransform[],
    events: PhysicsCollisionEvent[],
  ): void {
    this.stepCounter += 1;
    let newlyFallen = false;

    for (let i = 0; i < transforms.length; i++) {
      const t = transforms[i]!;
      if (t.hasFallen && !this.prevFallenSeats.has(t.seatIndex)) {
        this.prevFallenSeats.add(t.seatIndex);
        newlyFallen = true;
        this.pushEvent({
          frameIndex,
          timeSec,
          kind: 'fall',
          seatA: t.seatIndex,
          seatB: null,
          penIdA: t.penId,
          penIdB: null,
          intensity: 1.0,
          px: t.position.x,
          py: t.position.y,
          pz: t.position.z,
        });
      }
    }

    for (let i = 0; i < events.length; i++) {
      const ev = events[i]!;
      this.pushEvent({
        frameIndex,
        timeSec,
        kind: ev.kind,
        seatA: ev.seatA,
        seatB: ev.seatB,
        penIdA: ev.penIdA,
        penIdB: ev.penIdB,
        partA: ev.partA,
        partB: ev.partB,
        intensity: ev.intensity,
        px: ev.position.x,
        py: ev.position.y,
        pz: ev.position.z,
      });
    }

    const forceSample = events.length > 0 || newlyFallen;
    if (forceSample || this.stepCounter % REPLAY_SAMPLE_STRIDE === 0) {
      this.writeFrame(frameIndex, timeSec, transforms);
    }
  }

  private pushEvent(ev: ReplayRecordedEvent): void {
    this.eventRing[this.eventWriteIdx] = ev;
    this.eventWriteIdx = (this.eventWriteIdx + 1) % this.eventCap;
    if (this.eventCount < this.eventCap) {
      this.eventCount += 1;
    }
  }

  private writeFrame(frameIndex: number, timeSec: number, transforms: PenBodyTransform[]): void {
    let slotIdx = this.writeIdx;
    if (this.count > 0) {
      const prevIdx = (this.writeIdx - 1 + this.capacity) % this.capacity;
      const prev = this.slots[prevIdx]!;
      if (prev.valid && prev.frameIndex === frameIndex) {
        slotIdx = prevIdx;
      }
    }

    const slot = this.slots[slotIdx]!;
    slot.valid = true;
    slot.frameIndex = frameIndex;
    slot.timeSec = timeSec;
    slot.penCount = transforms.length;

    while (slot.pens.length < transforms.length) {
      slot.pens.push(createEmptyPose());
    }

    for (let i = 0; i < transforms.length; i++) {
      const t = transforms[i]!;
      const p = slot.pens[i]!;
      p.seatIndex = t.seatIndex;
      p.penId = t.penId;
      p.px = t.position.x;
      p.py = t.position.y;
      p.pz = t.position.z;
      p.qx = t.rotation.x;
      p.qy = t.rotation.y;
      p.qz = t.rotation.z;
      p.qw = t.rotation.w;
      p.vx = t.linVel.x;
      p.vy = t.linVel.y;
      p.vz = t.linVel.z;
      p.avx = t.angVel.x;
      p.avy = t.angVel.y;
      p.avz = t.angVel.z;
      p.hasFallen = t.hasFallen;
    }

    if (slotIdx === this.writeIdx) {
      this.writeIdx = (this.writeIdx + 1) % this.capacity;
      if (this.count < this.capacity) {
        this.count += 1;
      }
    }
  }

  getFrameCount(): number {
    return this.count;
  }

  getEventCount(): number {
    return this.eventCount;
  }

  getOrderedEvents(): ReplayRecordedEvent[] {
    const out: ReplayRecordedEvent[] = [];
    const start = (this.eventWriteIdx - this.eventCount + this.eventCap) % this.eventCap;
    for (let i = 0; i < this.eventCount; i++) {
      const ev = this.eventRing[(start + i) % this.eventCap];
      if (ev) out.push(ev);
    }
    return out;
  }

  private getOrderedFrames(): MutableFrameSlot[] {
    const out: MutableFrameSlot[] = [];
    const start = (this.writeIdx - this.count + this.capacity) % this.capacity;
    for (let i = 0; i < this.count; i++) {
      const slot = this.slots[(start + i) % this.capacity]!;
      if (slot.valid && slot.penCount > 0) out.push(slot);
    }
    return out;
  }

  /**
   * Decide whether the just-settled shot warrants an automatic cinematic 3D replay.
   * Prioritizes eliminations > double-outs > self-outs > significant high-intensity impacts.
   * Captures exact impact & knockout timestamps for the 4-phase broadcast sequence.
   */
  extractClipForSettledShot(opts: {
    shotKey: string;
    shooterSeatIndex: number;
    newlyEliminated: number[];
    desk?: DeskSpec;
    isDoubleOut?: boolean;
    isSelfOut?: boolean;
  }): ReplayClip | null {
    if (this.lastShotReplayedKey === opts.shotKey) return null;

    const allFrames = this.getOrderedFrames();
    if (allFrames.length < 3) return null;

    const allEvents = this.getOrderedEvents();
    const shotEvents = allEvents.filter((e) => e.frameIndex >= this.currentShotStartFrame);

    let triggerKind: ReplayTriggerKind | null = null;
    let label = '';
    let keyEventTime = allFrames[allFrames.length - 1]!.timeSec;
    let knockoutAbsTime: number | null = null;
    let attackerSeatIndex: number | null = opts.shooterSeatIndex;
    const eliminatedSeatIndices = [...opts.newlyEliminated];
    let focusX = 0;
    let focusY = 0.02;
    let focusZ = 0;

    if (opts.newlyEliminated.length > 0) {
      if (opts.isDoubleOut && opts.newlyEliminated.length >= 2) {
        triggerKind = 'double-out';
        label = 'DOUBLE-OUT!';
      } else if (opts.isSelfOut) {
        triggerKind = 'self-out';
        label = 'SELF-OUT!';
        attackerSeatIndex = null;
      } else {
        triggerKind = 'elimination';
        label = opts.newlyEliminated.length >= 2 ? 'DOUBLE KNOCKOUT!' : 'KNOCKOUT!';
      }

      const firstOut = opts.newlyEliminated[0]!;
      const fallEv = shotEvents.find(
        (e) => e.kind === 'fall' && opts.newlyEliminated.includes(e.seatA),
      );
      const hitOnOut = [...shotEvents]
        .reverse()
        .find(
          (e) =>
            e.kind === 'pen-pen' &&
            (e.seatA === firstOut || e.seatB === firstOut),
        );

      if (fallEv) {
        knockoutAbsTime = fallEv.timeSec;
      }

      if (hitOnOut && !opts.isSelfOut) {
        attackerSeatIndex = hitOnOut.seatA === firstOut ? hitOnOut.seatB : hitOnOut.seatA;
        keyEventTime = hitOnOut.timeSec;
        focusX = hitOnOut.px;
        focusY = Math.max(0.01, hitOnOut.py);
        focusZ = hitOnOut.pz;
      } else if (fallEv) {
        keyEventTime = fallEv.timeSec;
        focusX = fallEv.px;
        focusY = 0;
        focusZ = fallEv.pz;
      }
    } else {
      let bestHit: ReplayRecordedEvent | null = null;
      for (const e of shotEvents) {
        if (e.kind === 'pen-pen' && e.intensity >= SIGNIFICANT_IMPACT_THRESHOLD) {
          if (!bestHit || e.intensity > bestHit.intensity) {
            bestHit = e;
          }
        }
      }
      if (!bestHit) return null;
      triggerKind = 'impact';
      label = 'BIG IMPACT!';
      attackerSeatIndex = opts.shooterSeatIndex;
      keyEventTime = bestHit.timeSec;
      focusX = bestHit.px;
      focusY = Math.max(0.01, bestHit.py);
      focusZ = bestHit.pz;
    }

    // Window captures buildup to impact + full fall off the desk & brief settle (clamped ~1.2–3.4s)
    const rawEnd = allFrames[allFrames.length - 1]!.timeSec;
    const anchorAfter = knockoutAbsTime !== null ? Math.max(keyEventTime, knockoutAbsTime) : keyEventTime;
    const minWindowStart = Math.max(
      this.currentShotStartTime - 0.15,
      allFrames[0]!.timeSec,
      keyEventTime - 1.25,
    );
    const windowEnd = Math.min(rawEnd, anchorAfter + (triggerKind === 'impact' ? 0.72 : 1.0));
    const windowStart = Math.min(minWindowStart, Math.max(allFrames[0]!.timeSec, windowEnd - 1.3));

    const slice = allFrames.filter(
      (f) => f.timeSec >= windowStart - 0.001 && f.timeSec <= windowEnd + 0.001,
    );
    if (slice.length < 2) return null;

    const clipStart = slice[0]!.timeSec;
    const clipEnd = slice[slice.length - 1]!.timeSec;
    const durationSec = Math.max(0.45, Math.min(3.5, clipEnd - clipStart));

    if (focusX === 0 && focusZ === 0 && eliminatedSeatIndices.length > 0) {
      const targetSeat = eliminatedSeatIndices[0]!;
      const sample = slice[Math.min(slice.length - 1, Math.floor(slice.length * 0.6))]!;
      const pose = sample.pens.find((p, idx) => idx < sample.penCount && p.seatIndex === targetSeat);
      if (pose) {
        focusX = pose.px;
        focusY = Math.max(0, pose.py);
        focusZ = pose.pz;
      }
    }

    const immutableFrames: ReplayFrame[] = slice.map((slot) => ({
      frameIndex: slot.frameIndex,
      timeSec: Math.max(0, slot.timeSec - clipStart),
      pens: slot.pens.slice(0, slot.penCount).map(clonePose),
    }));

    const immutableEvents: ReplayRecordedEvent[] = shotEvents
      .filter((e) => e.timeSec >= clipStart - 0.001 && e.timeSec <= clipEnd + 0.001)
      .map((e) => ({
        ...e,
        timeSec: Math.max(0, e.timeSec - clipStart),
      }));

    this.lastShotReplayedKey = opts.shotKey;

    const impactTimeSec = Math.max(0, Math.min(durationSec, keyEventTime - clipStart));
    const knockoutTimeSec =
      knockoutAbsTime !== null
        ? Math.max(impactTimeSec, Math.min(durationSec, knockoutAbsTime - clipStart))
        : null;

    const keyMomentProgress = impactTimeSec / durationSec;
    const knockoutProgress = knockoutTimeSec !== null ? knockoutTimeSec / durationSec : null;

    return {
      id: `replay-${this.shotSequence}-${opts.shotKey}`,
      triggerKind,
      label,
      attackerSeatIndex: attackerSeatIndex ?? this.currentShotShooterSeat,
      eliminatedSeatIndices,
      desk: opts.desk ? { ...opts.desk } : undefined,
      durationSec,
      impactTimeSec,
      knockoutTimeSec,
      keyMomentProgress,
      knockoutProgress,
      focusX,
      focusY,
      focusZ,
      frames: immutableFrames,
      events: immutableEvents,
    };
  }
}

/**
 * Determine active 4-phase cinematic sequence stage for playback time `tSec`.
 */
export function getReplayPhaseAt(
  clip: ReplayClip,
  tSec: number,
  holdingFinal: boolean,
): ReplayPhase {
  if (holdingFinal || tSec >= clip.durationSec * 0.94) {
    return 'final-shot';
  }
  const impactT = clip.impactTimeSec;
  const koT = clip.knockoutTimeSec;
  if (tSec <= Math.min(clip.durationSec * 0.72, impactT + 0.14)) {
    return 'impact';
  }
  if (koT !== null && tSec >= Math.max(impactT + 0.18, koT - 0.34)) {
    return 'knockout';
  }
  if (koT === null && tSec >= clip.durationSec * 0.72) {
    return 'knockout';
  }
  return 'slow-motion';
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  const val =
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  // Clamp gently to prevent cubic overshoot past neighboring keyframes (keeps desk contact crisp)
  const minBound = Math.min(p1, p2) - 0.0025;
  const maxBound = Math.max(p1, p2) + 0.0025;
  return Math.max(minBound, Math.min(maxBound, val));
}

function findPose(frame: ReplayFrame | undefined, seatIndex: number): ReplayPenPose | undefined {
  if (!frame) return undefined;
  return frame.pens.find((p) => p.seatIndex === seatIndex);
}

/**
 * Sample an immutable ReplayClip at playback time `tSec` using clamped Catmull-Rom cubic
 * interpolation on positions and shortest-path quaternion slerp on rotations — silky smooth
 * even at 0.1x extreme slow motion with zero physics re-simulation or teleportation.
 */
export function sampleReplayClipAt(clip: ReplayClip, tSec: number): ReplayPenPose[] {
  const frames = clip.frames;
  if (frames.length === 0) return [];
  if (frames.length === 1 || tSec <= frames[0]!.timeSec) {
    return frames[0]!.pens;
  }
  const last = frames[frames.length - 1]!;
  if (tSec >= last.timeSec) {
    return last.pens;
  }

  let lo = 0;
  let hi = frames.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (frames[mid]!.timeSec <= tSec) lo = mid;
    else hi = mid;
  }

  const f0 = frames[Math.max(0, lo - 1)]!;
  const f1 = frames[lo]!;
  const f2 = frames[hi]!;
  const f3 = frames[Math.min(frames.length - 1, hi + 1)]!;
  const span = f2.timeSec - f1.timeSec;
  const alpha = span > 1e-6 ? Math.max(0, Math.min(1, (tSec - f1.timeSec) / span)) : 0;

  const out: ReplayPenPose[] = [];
  for (let i = 0; i < f1.pens.length; i++) {
    const p1 = f1.pens[i]!;
    const p2 = findPose(f2, p1.seatIndex) ?? p1;
    const p0 = findPose(f0, p1.seatIndex) ?? p1;
    const p3 = findPose(f3, p1.seatIndex) ?? p2;
    const q = slerpQuat(p1.qx, p1.qy, p1.qz, p1.qw, p2.qx, p2.qy, p2.qz, p2.qw, alpha);

    out.push({
      seatIndex: p1.seatIndex,
      penId: p1.penId,
      px: catmullRom(p0.px, p1.px, p2.px, p3.px, alpha),
      py: catmullRom(p0.py, p1.py, p2.py, p3.py, alpha),
      pz: catmullRom(p0.pz, p1.pz, p2.pz, p3.pz, alpha),
      qx: q.x,
      qy: q.y,
      qz: q.z,
      qw: q.w,
      vx: p1.vx + (p2.vx - p1.vx) * alpha,
      vy: p1.vy + (p2.vy - p1.vy) * alpha,
      vz: p1.vz + (p2.vz - p1.vz) * alpha,
      avx: p1.avx + (p2.avx - p1.avx) * alpha,
      avy: p1.avy + (p2.avy - p1.avy) * alpha,
      avz: p1.avz + (p2.avz - p1.avz) * alpha,
      hasFallen: alpha >= 1 ? p2.hasFallen : p1.hasFallen,
    });
  }
  return out;
}

function slerpQuat(
  ax: number,
  ay: number,
  az: number,
  aw: number,
  bx: number,
  by: number,
  bz: number,
  bw: number,
  t: number,
): { x: number; y: number; z: number; w: number } {
  let dot = ax * bx + ay * by + az * bz + aw * bw;
  let cbx = bx;
  let cby = by;
  let cbz = bz;
  let cbw = bw;

  if (dot < 0) {
    dot = -dot;
    cbx = -cbx;
    cby = -cby;
    cbz = -cbz;
    cbw = -cbw;
  }

  if (dot > 0.9995) {
    const x = ax + (cbx - ax) * t;
    const y = ay + (cby - ay) * t;
    const z = az + (cbz - az) * t;
    const w = aw + (cbw - aw) * t;
    const len = Math.hypot(x, y, z, w) || 1;
    return { x: x / len, y: y / len, z: z / len, w: w / len };
  }

  const theta0 = Math.acos(Math.max(-1, Math.min(1, dot)));
  const sinTheta0 = Math.sin(theta0);
  const theta = theta0 * t;
  const sinTheta = Math.sin(theta);

  const s0 = Math.cos(theta) - (dot * sinTheta) / sinTheta0;
  const s1 = sinTheta / sinTheta0;

  return {
    x: s0 * ax + s1 * cbx,
    y: s0 * ay + s1 * cby,
    z: s0 * az + s1 * cbz,
    w: s0 * aw + s1 * cbw,
  };
}
