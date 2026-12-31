import { useEffect, useRef, useState } from 'react';
import { getArenaById } from '@/data/arenas';
import { pickThought } from '@/data/thoughts';
import type { MatchStateSnapshot } from '@/modes/types';
import { isFullscreenSupported, toggleFullscreen } from '@/utils/browser';

interface BlackboardHUDProps {
  snapshot: MatchStateSnapshot;
  isLocalTurn: boolean;
  walkMode: boolean;
  replayActive?: boolean;
  onToggleWalkMode: () => void;
  onResetView: () => void;
  onOpenSound: () => void;
  onOpenRules: () => void;
  onRestart: () => void;
  onLeaveDesk: () => void;
  onSendReaction?: (emoji: string) => void;
  onClickSound: () => void;
}

/**
 * Green classroom blackboard HUD mounted horizontally across the top edge.
 * Displays chalk scores with blink flash on score updates, rotating "Thought for the Day",
 * compact ≡ menu, Walk Round the Desk toggle, active turn indicator & 30s online timer ring.
 */
export function BlackboardHUD({
  snapshot,
  isLocalTurn,
  walkMode,
  replayActive = false,
  onToggleWalkMode,
  onResetView,
  onOpenSound,
  onOpenRules,
  onRestart,
  onLeaveDesk,
  onSendReaction,
  onClickSound,
}: BlackboardHUDProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [flashSeat, setFlashSeat] = useState<number | null>(null);
  const prevWinsRef = useRef<number[]>([]);

  useEffect(() => {
    const prev = prevWinsRef.current;
    snapshot.seats.forEach((s, i) => {
      if (prev[i] !== undefined && s.wins > (prev[i] ?? 0)) {
        setFlashSeat(s.seatIndex);
        setTimeout(() => setFlashSeat((cur) => (cur === s.seatIndex ? null : cur)), 1000);
      }
    });
    prevWinsRef.current = snapshot.seats.map((s) => s.wins);
  }, [snapshot.seats]);

  const activeSeat = snapshot.seats.find((s) => s.seatIndex === snapshot.activeSeatIndex);
  const thought = pickThought(snapshot.thoughtSeed);
  const isTwoPlayer = snapshot.seats.length === 2;
  const isParty = snapshot.seats.length >= 4;
  const turnSeconds = snapshot.turnSecondsLeft;
  const arenaName = getArenaById(snapshot.desk.arenaId).shortName;

  return (
    <div className={`blackboard-wrap ${replayActive ? 'replay-dim' : ''}`}>
      <div className="blackboard">
        <div className="board-top-row">
          <button
            type="button"
            className="board-menu-btn"
            aria-label="Open match menu"
            onClick={() => {
              onClickSound();
              setMenuOpen((o) => !o);
              setConfirmLeave(false);
            }}
          >
            ≡
          </button>

          <div className={`board-scores ${snapshot.seats.length >= 6 ? 'crowded' : ''}`}>
            {isTwoPlayer ? (
              <>
                {snapshot.seats[0] && (
                  <div
                    className={`score-pill ${snapshot.activeSeatIndex === 0 && snapshot.phase === 'aiming' ? 'active' : ''} ${flashSeat === 0 ? 'flash' : ''}`}
                  >
                    <span className="score-name">{snapshot.seats[0].name}</span>
                    <span className="score-num">{snapshot.seats[0].wins}</span>
                  </div>
                )}
                <span className="score-sep">–</span>
                {snapshot.seats[1] && (
                  <div
                    className={`score-pill ${snapshot.activeSeatIndex === 1 && snapshot.phase === 'aiming' ? 'active' : ''} ${flashSeat === 1 ? 'flash' : ''}`}
                  >
                    <span className="score-num">{snapshot.seats[1].wins}</span>
                    <span className="score-name">{snapshot.seats[1].name}</span>
                  </div>
                )}
              </>
            ) : (
              snapshot.seats.map((s) => (
                <div
                  key={s.seatIndex}
                  className={`score-pill ${snapshot.activeSeatIndex === s.seatIndex && snapshot.phase === 'aiming' ? 'active' : ''} ${s.eliminated ? 'eliminated' : ''} ${flashSeat === s.seatIndex ? 'flash' : ''}`}
                >
                  <span className="score-name">{s.name}</span>
                  <span className="score-num">{s.wins}</span>
                </div>
              ))
            )}
          </div>

          <div
            style={{
              fontFamily: 'var(--hand)',
              fontSize: '0.84rem',
              color: 'rgba(243,237,224,0.74)',
              whiteSpace: 'nowrap',
              flexShrink: 0,
              textAlign: 'right',
              lineHeight: 1.05,
            }}
          >
            <div>First to {snapshot.targetWins}</div>
            <div style={{ fontSize: '0.72rem', opacity: 0.78 }}>{arenaName}</div>
          </div>
        </div>

        <div className="board-thought-row">
          <span>Thought: “{thought}”</span>
        </div>

        {menuOpen && (
          <div className="board-dropdown" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                onClickSound();
                onToggleWalkMode();
                setMenuOpen(false);
              }}
            >
              {walkMode ? 'Exit Walk Round' : 'Walk Round the Desk'}
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                onClickSound();
                onOpenSound();
                setMenuOpen(false);
              }}
            >
              Sound Mixer
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                onClickSound();
                onOpenRules();
                setMenuOpen(false);
              }}
            >
              Rules Quick-Check
            </button>
            {isFullscreenSupported() && (
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  onClickSound();
                  void toggleFullscreen();
                  setMenuOpen(false);
                }}
              >
                Toggle Fullscreen
              </button>
            )}
            {snapshot.mode === 'local' && (
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  onClickSound();
                  onRestart();
                  setMenuOpen(false);
                }}
              >
                Restart Match
              </button>
            )}
            {!confirmLeave ? (
              <button
                type="button"
                className="menu-item danger"
                onClick={() => {
                  onClickSound();
                  if (snapshot.phase === 'match-over') {
                    onLeaveDesk();
                    setMenuOpen(false);
                  } else {
                    setConfirmLeave(true);
                  }
                }}
              >
                Leave Desk
              </button>
            ) : (
              <button
                type="button"
                className="menu-item danger"
                style={{ fontWeight: 700, background: 'rgba(180,48,37,0.1)' }}
                onClick={() => {
                  onClickSound();
                  onLeaveDesk();
                  setMenuOpen(false);
                }}
              >
                Confirm Leave?
              </button>
            )}
          </div>
        )}
      </div>

      {/* Lightweight live controls just below the blackboard */}
      <div className="board-sub-controls">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className={`hud-chip ${walkMode ? 'active' : ''}`}
            onClick={() => {
              onClickSound();
              onToggleWalkMode();
            }}
          >
            {walkMode ? 'Done Inspecting' : 'Walk Round'}
          </button>
          {walkMode && (
            <button
              type="button"
              className="hud-chip"
              onClick={() => {
                onClickSound();
                onResetView();
              }}
            >
              Reset View
            </button>
          )}
          {isParty && (
            <span className="hud-chip landscape-hint show" style={{ cursor: 'default', opacity: 0.9 }}>
              Rotate for wider desk
            </span>
          )}
        </div>

        {activeSeat && snapshot.phase === 'aiming' && (
          <div className="turn-chip">
            <span>
              {snapshot.isSpectator
                ? `${activeSeat.name}'s turn`
                : isLocalTurn
                  ? `${activeSeat.name}'s turn`
                  : `Waiting for ${activeSeat.name}...`}
            </span>
            {typeof turnSeconds === 'number' && turnSeconds <= 10 && (
              <span className={`timer-ring ${turnSeconds <= 5 ? 'urgent' : ''}`}>{turnSeconds}</span>
            )}
          </div>
        )}
      </div>

      {/* Spectator reaction bar */}
      {snapshot.isSpectator && onSendReaction && (
        <div className="reaction-bar" style={{ pointerEvents: 'auto' }}>
          {['👏', '😱', '🔥', '😅'].map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="reaction-btn"
              aria-label={`React ${emoji}`}
              onClick={() => {
                onClickSound();
                onSendReaction(emoji);
              }}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
