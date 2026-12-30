import { getPenById, type PenId } from '@/data/pens';
import type { PenPartKind } from '@/engine/physics/types';
import { DEFAULT_AUDIO_PREFS, loadAudioPrefs, saveAudioPrefs, type AudioPrefs } from '@/utils/storage';

type ClipKey =
  | 'room-ambience'
  | 'school-bell'
  | 'pen-clack-plastic'
  | 'pen-clack-metal'
  | 'pen-drop-floor'
  | 'round-win'
  | 'match-cheer'
  | 'chalk-write'
  | 'crowd-oooh'
  | 'crowd-double-out';

const OPTIONAL_CLIPS: readonly ClipKey[] = [
  'room-ambience',
  'school-bell',
  'pen-clack-plastic',
  'pen-clack-metal',
  'pen-drop-floor',
  'round-win',
  'match-cheer',
  'chalk-write',
  'crowd-oooh',
  'crowd-double-out',
];

/**
 * 3-Channel Web Audio Classroom Soundscape:
 * - Room (voices, ceiling fan hum, subtle room tone)
 * - Game Sounds (flick pop, plastic/metal pen clacks, wood slide, floor drop, bell, chalk)
 * - Crowd (spectator reactions, close edge saves, double-out exclamations)
 *
 * Synthesizes every sound procedurally out of the box and seamlessly upgrades any clip
 * if real recordings are placed in /public/audio/<key>.mp3.
 */
export class ClassroomSoundEngine {
  private ctx: AudioContext | null = null;
  private roomGain: GainNode | null = null;
  private gameGain: GainNode | null = null;
  private crowdGain: GainNode | null = null;
  private slideGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private roomLoopStarted = false;
  private prefs: AudioPrefs = { ...DEFAULT_AUDIO_PREFS };
  private clips = new Map<ClipKey, AudioBuffer>();
  private clipsProbed = false;

  constructor() {
    if (typeof window !== 'undefined') {
      this.prefs = loadAudioPrefs();
    }
  }

  getPrefs(): AudioPrefs {
    return { ...this.prefs };
  }

  updatePrefs(partial: Partial<AudioPrefs>): AudioPrefs {
    this.prefs = { ...this.prefs, ...partial };
    saveAudioPrefs(this.prefs);
    this.applyGainLevels();
    return { ...this.prefs };
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.roomGain = this.ctx.createGain();
      this.gameGain = this.ctx.createGain();
      this.crowdGain = this.ctx.createGain();
      this.roomGain.connect(this.ctx.destination);
      this.gameGain.connect(this.ctx.destination);
      this.crowdGain.connect(this.ctx.destination);
      this.noiseBuffer = this.createNoiseBuffer(this.ctx, 2.0);
      this.applyGainLevels();
      this.startSlideLoop();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (!this.roomLoopStarted) {
      this.roomLoopStarted = true;
      this.startRoomAmbience();
    }
    if (!this.clipsProbed) {
      this.clipsProbed = true;
      void this.probeOptionalClips();
    }
  }

  private applyGainLevels(): void {
    if (!this.ctx || !this.roomGain || !this.gameGain || !this.crowdGain) return;
    const now = this.ctx.currentTime;
    this.roomGain.gain.setTargetAtTime(this.prefs.roomMuted ? 0 : this.prefs.roomVolume * 0.24, now, 0.04);
    this.gameGain.gain.setTargetAtTime(this.prefs.gameMuted ? 0 : this.prefs.gameVolume, now, 0.03);
    this.crowdGain.gain.setTargetAtTime(this.prefs.crowdMuted ? 0 : this.prefs.crowdVolume, now, 0.04);
  }

  private createNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    // Pink-ish warm filtered noise
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.08) * 1.4));
    }
    return buffer;
  }

  private async probeOptionalClips(): Promise<void> {
    if (!this.ctx) return;
    for (const key of OPTIONAL_CLIPS) {
      try {
        const res = await fetch(`/audio/${key}.mp3`, { method: 'GET' });
        const ct = res.headers.get('content-type') ?? '';
        if (!res.ok || ct.includes('text/html')) continue;
        const arr = await res.arrayBuffer();
        const decoded = await this.ctx.decodeAudioData(arr);
        this.clips.set(key, decoded);
      } catch {
        // Optional clip not present — keep procedural synth cleanly
      }
    }
  }

  private playClipIfAvailable(key: ClipKey, channel: 'room' | 'game' | 'crowd', gain = 1, rate = 1): boolean {
    if (!this.ctx) return false;
    const buf = this.clips.get(key);
    if (!buf) return false;
    const target = channel === 'room' ? this.roomGain : channel === 'crowd' ? this.crowdGain : this.gameGain;
    if (!target) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g);
    g.connect(target);
    src.start();
    return true;
  }

  private startRoomAmbience(): void {
    if (!this.ctx || !this.roomGain || !this.noiseBuffer) return;

    // Gentle ceiling fan air + faint classroom room tone
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 260;

    // Soft ceiling-fan blade modulation (~4.8 Hz rhythmic flutter)
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 4.6;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 55;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    const g = this.ctx.createGain();
    g.gain.value = 0.55;

    src.connect(filter);
    filter.connect(g);
    g.connect(this.roomGain);
    src.start();
    lfo.start();
  }

  private startSlideLoop(): void {
    if (!this.ctx || !this.gameGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1150;
    bp.Q.value = 1.6;

    this.slideGain = this.ctx.createGain();
    this.slideGain.gain.value = 0;

    src.connect(bp);
    bp.connect(this.slideGain);
    this.slideGain.connect(this.gameGain);
    src.start();
  }

  updateSlideSpeed(speed: number): void {
    if (!this.ctx || !this.slideGain) return;
    const norm = Math.max(0, Math.min(1, speed / 1.4));
    const level = norm > 0.04 ? norm * 0.095 : 0;
    this.slideGain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.03);
  }

  playFlickLaunch(penId: PenId, power: number): void {
    if (!this.ctx || !this.gameGain) return;
    const pen = getPenById(penId);
    const now = this.ctx.currentTime;

    // Crisp finger-flick pop/twang
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = pen.soundClass === 'metal' ? 'triangle' : 'sine';
    const baseFreq = pen.soundClass === 'metal' ? 290 : pen.soundClass === 'matte' ? 190 : 240;
    osc.frequency.setValueAtTime(baseFreq * (0.9 + power * 0.35), now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.065);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14 + power * 0.16, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    osc.connect(gain);
    gain.connect(this.gameGain);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  playPenClack(
    penIdA: PenId,
    penIdB: PenId,
    intensity: number,
    partA?: PenPartKind,
    partB?: PenPartKind,
  ): void {
    if (!this.ctx || !this.gameGain) return;
    const a = getPenById(penIdA);
    const b = getPenById(penIdB);
    const hitClipOrMetal =
      partA === 'clip' || partB === 'clip' || partA === 'collar' || partB === 'collar' || partA === 'button' || partB === 'button';
    const hasMetal = a.soundClass === 'metal' || b.soundClass === 'metal' || hitClipOrMetal;
    const vol = Math.max(0.12, Math.min(1, intensity)) * (hitClipOrMetal ? 0.38 : 0.42);

    if (
      this.playClipIfAvailable(
        hasMetal ? 'pen-clack-metal' : 'pen-clack-plastic',
        'game',
        vol,
        0.92 + Math.random() * 0.16,
      )
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    // Short high transient burst for authentic plastic/steel clack
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    if (hasMetal) {
      osc.type = 'triangle';
      osc2.type = 'sine';
      osc.frequency.setValueAtTime(2200 + Math.random() * 300, now);
      osc2.frequency.setValueAtTime(3480 + Math.random() * 250, now);
      gain.gain.setValueAtTime(vol * 0.9, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    } else {
      osc.type = 'square';
      osc2.type = 'triangle';
      osc.frequency.setValueAtTime(1450 + Math.random() * 350, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.025);
      osc2.frequency.setValueAtTime(980 + Math.random() * 220, now);
      gain.gain.setValueAtTime(vol * 0.72, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
    }

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = hasMetal ? 2600 : 1800;
    filter.Q.value = hasMetal ? 2.4 : 1.4;

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.gameGain);

    osc.start(now);
    osc2.start(now);
    osc.stop(now + 0.1);
    osc2.stop(now + 0.1);
  }

  playDeskTap(intensity: number): void {
    if (!this.ctx || !this.gameGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(180 + Math.random() * 45, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.05);
    g.gain.setValueAtTime(Math.min(0.25, intensity * 0.22), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g);
    g.connect(this.gameGain);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  playFloorDrop(intensity: number): void {
    if (!this.ctx || !this.gameGain) return;
    if (this.playClipIfAvailable('pen-drop-floor', 'game', Math.max(0.25, intensity * 0.7))) {
      return;
    }
    // Classic hollow double-clatter bouncing on classroom terrazzo tiles
    const now = this.ctx.currentTime;
    [0, 0.085, 0.15].forEach((offset, idx) => {
      if (!this.ctx || !this.gameGain) return;
      const t = now + offset;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const freq = 520 + idx * 110 + Math.random() * 60;
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(140, t + 0.045);
      const peak = (0.34 - idx * 0.1) * Math.max(0.4, intensity);
      g.gain.setValueAtTime(peak, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
      osc.connect(g);
      g.connect(this.gameGain);
      osc.start(t);
      osc.stop(t + 0.075);
    });
  }

  playSchoolBell(): void {
    if (!this.ctx || !this.gameGain) return;
    if (this.playClipIfAvailable('school-bell', 'game', 0.52)) return;

    const now = this.ctx.currentTime;
    // Authentic brass school hand-bell double chime harmonics
    const freqs = [1046, 1568, 2240, 2960];
    [0, 0.18].forEach((strikeOffset) => {
      freqs.forEach((f, idx) => {
        if (!this.ctx || !this.gameGain) return;
        const t = now + strikeOffset;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t);
        const amp = (0.11 / (idx + 1)) * (strikeOffset === 0 ? 1 : 0.72);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(amp, t + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 0.78);
        osc.connect(g);
        g.connect(this.gameGain);
        osc.start(t);
        osc.stop(t + 0.82);
      });
    });
  }

  playChalkWrite(): void {
    if (!this.ctx || !this.gameGain || !this.noiseBuffer) return;
    if (this.playClipIfAvailable('chalk-write', 'game', 0.35)) return;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2600, now);
    bp.frequency.linearRampToValueAtTime(3400, now + 0.18);
    bp.Q.value = 3.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.09, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.gameGain);
    src.start(now);
    src.stop(now + 0.24);
  }

  playRoundWin(): void {
    if (!this.ctx || !this.gameGain) return;
    if (this.playClipIfAvailable('round-win', 'game', 0.55)) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      if (!this.ctx || !this.gameGain) return;
      const t = now + i * 0.075;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g);
      g.connect(this.gameGain);
      osc.start(t);
      osc.stop(t + 0.30);
    });
  }

  playMatchWin(): void {
    this.playSchoolBell();
    if (!this.ctx || !this.crowdGain || !this.noiseBuffer) return;
    if (this.playClipIfAvailable('match-cheer', 'crowd', 0.65)) return;

    // Gentle filtered applause burst simulating classmates clapping
    const now = this.ctx.currentTime;
    for (let i = 0; i < 14; i++) {
      const t = now + 0.1 + i * 0.065 + Math.random() * 0.025;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1100 + Math.random() * 900;
      bp.Q.value = 1.1;
      const g = this.ctx.createGain();
      const env = Math.sin((i / 14) * Math.PI);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.06 + env * 0.09, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.crowdGain);
      src.start(t);
      src.stop(t + 0.06);
    }
  }

  playCrowdOooh(): void {
    if (!this.ctx || !this.crowdGain || !this.noiseBuffer) return;
    if (this.playClipIfAvailable('crowd-oooh', 'crowd', 0.45)) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(520, now);
    bp.frequency.exponentialRampToValueAtTime(340, now + 0.42);
    bp.Q.value = 4.0;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.crowdGain);
    src.start(now);
    src.stop(now + 0.48);
  }

  playCrowdDoubleOut(): void {
    if (!this.ctx || !this.crowdGain) return;
    if (this.playClipIfAvailable('crowd-double-out', 'crowd', 0.5)) return;
    this.playCrowdOooh();
  }

  playUiClick(): void {
    if (!this.ctx || !this.gameGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1250, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.018);
    g.gain.setValueAtTime(0.075, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
    osc.connect(g);
    g.connect(this.gameGain);
    osc.start(now);
    osc.stop(now + 0.028);
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
