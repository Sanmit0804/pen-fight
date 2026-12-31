import {
  REPLAY_CAMERA_MODES,
  REPLAY_SPEED_OPTIONS,
  type ReplayCameraMode,
  type ReplayPhase,
  type ReplayPlaybackState,
  type ReplaySpeed,
} from '@/engine/replay/types';

interface ReplayOverlayProps {
  state: ReplayPlaybackState;
  onTogglePlayPause: () => void;
  onSetSpeed: (speed: ReplaySpeed) => void;
  onSetCameraMode: (mode: ReplayCameraMode) => void;
  onResetCamera: () => void;
  onToggleDof?: () => void;
  onRestart: () => void;
  onSeek: (progress01: number) => void;
  onSkip: () => void;
  onClickSound: () => void;
}

function phaseLabel(phase: ReplayPhase): string {
  switch (phase) {
    case 'impact':
      return 'IMPACT';
    case 'slow-motion':
      return 'SLOW-MO';
    case 'knockout':
      return 'KNOCKOUT';
    case 'final-shot':
      return 'FINAL SHOT';
  }
}

function formatSec(sec: number): string {
  return `${sec.toFixed(1)}s`;
}

/**
 * Polished cinematic 3D Shot Replay HUD:
 * - Top broadcast pill displaying 3D status, active playback speed, and 4-phase stage
 * - Subtle KNOCKOUT! beat callout during Phase 4
 * - Minimal bottom control dock with scrubbable event timeline, speed selector
 *   (1×, 0.5×, 0.25×, 0.1×), 6 camera mode presets, Reset Camera, Restart, and Skip
 */
export function ReplayOverlay({
  state,
  onTogglePlayPause,
  onSetSpeed,
  onSetCameraMode,
  onResetCamera,
  onToggleDof,
  onRestart,
  onSeek,
  onSkip,
  onClickSound,
}: ReplayOverlayProps) {
  const pct = Math.max(0, Math.min(100, state.progress * 100));
  const keyPct = Math.max(0, Math.min(100, state.keyMomentProgress * 100));
  const koPct =
    state.knockoutProgress !== null
      ? Math.max(0, Math.min(100, state.knockoutProgress * 100))
      : null;

  const badgeTone =
    state.triggerKind === 'impact'
      ? 'impact'
      : state.triggerKind === 'self-out'
        ? 'self-out'
        : 'elim';

  return (
    <div className="replay-layer" role="region" aria-label="3D Cinematic Replay Controls">
      <div className="replay-letterbox replay-letterbox-top" />
      <div className="replay-letterbox replay-letterbox-bottom" />

      {/* Top Broadcast Status Banner */}
      <div className={`replay-banner replay-banner-${badgeTone}`}>
        <span className="replay-dot" aria-hidden="true" />
        <span className="replay-tag">
          {state.isDedicated3D ? '3D REPLAY' : 'REPLAY'} · {state.speed}×
        </span>
        <span className={`replay-phase-pill phase-${state.phase}`}>
          {phaseLabel(state.phase)}
        </span>
        <span className="replay-event-label">{state.clipLabel}</span>
      </div>

      {/* Subtle Final-Shot KNOCKOUT! Callout */}
      {state.showKnockoutBeat && (
        <div className="replay-ko-callout" aria-live="polite">
          <span>{state.clipLabel}</span>
        </div>
      )}

      {/* Minimal Unobtrusive Bottom Broadcast Control Dock */}
      <div className="replay-controls-bar replay-controls-pro">
        {/* Scrubbable Progress Timeline with Impact & Knockout Event Markers */}
        <div className="replay-timeline-row">
          <span className="replay-time-label">{formatSec(state.currentTimeSec)}</span>
          <div
            className="replay-progress-track"
            role="slider"
            aria-label="Replay progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(pct)}
            tabIndex={0}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const frac = (e.clientX - rect.left) / Math.max(1, rect.width);
              onSeek(frac);
            }}
          >
            <div className="replay-progress-fill" style={{ width: `${pct}%` }} />
            <div
              className="replay-key-marker"
              style={{ left: `${keyPct}%` }}
              title="Collision impact"
            />
            {koPct !== null && (
              <div
                className="replay-ko-marker"
                style={{ left: `${koPct}%` }}
                title="Knockout fall"
              />
            )}
            <div className="replay-progress-knob" style={{ left: `${pct}%` }} />
          </div>
          <span className="replay-time-label">{formatSec(state.durationSec)}</span>
        </div>

        {/* Playback & Speed Row */}
        <div className="replay-actions-row">
          <div className="replay-btn-group">
            <button
              type="button"
              className="replay-ctrl-btn replay-ctrl-primary"
              onClick={() => {
                onClickSound();
                onTogglePlayPause();
              }}
              aria-label={state.paused ? 'Play replay' : 'Pause replay'}
            >
              {state.paused ? '▶ Play' : '⏸ Pause'}
            </button>

            <button
              type="button"
              className="replay-ctrl-btn"
              onClick={() => {
                onClickSound();
                onRestart();
              }}
              aria-label="Restart replay"
            >
              ↺ Restart
            </button>
          </div>

          <div className="replay-speed-group" role="group" aria-label="Replay speed">
            {REPLAY_SPEED_OPTIONS.map((spd) => (
              <button
                key={spd}
                type="button"
                className={`replay-speed-pill ${state.speed === spd ? 'active' : ''}`}
                onClick={() => {
                  onClickSound();
                  onSetSpeed(spd);
                }}
              >
                {spd}×
              </button>
            ))}
          </div>

          <button
            type="button"
            className="replay-ctrl-btn replay-ctrl-skip"
            onClick={() => {
              onClickSound();
              onSkip();
            }}
          >
            Skip →
          </button>
        </div>

        {/* 360° Camera Mode Presets + Reset Camera */}
        {state.isDedicated3D && (
          <div className="replay-cam-row" role="group" aria-label="Camera modes">
            <div className="replay-cam-pills">
              {REPLAY_CAMERA_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`replay-cam-pill ${state.cameraMode === m.id ? 'active' : ''}`}
                  onClick={() => {
                    onClickSound();
                    onSetCameraMode(m.id);
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div className="replay-btn-group">
              {onToggleDof && (
                <button
                  type="button"
                  className={`replay-cam-pill ${state.dofEnabled ? 'active-subtle' : ''}`}
                  onClick={() => {
                    onClickSound();
                    onToggleDof();
                  }}
                  title="Toggle subtle depth-of-field blur"
                >
                  DOF
                </button>
              )}
              <button
                type="button"
                className="replay-cam-pill replay-reset-cam"
                onClick={() => {
                  onClickSound();
                  onResetCamera();
                }}
              >
                ⟲ Reset Cam
              </button>
            </div>
          </div>
        )}

        {state.isDedicated3D && (
          <div className="replay-hint-row">
            Drag / 1-finger: 360° orbit · Scroll / pinch: zoom · Right-drag / 2-finger: pan · Double-click: reset
          </div>
        )}
      </div>
    </div>
  );
}
