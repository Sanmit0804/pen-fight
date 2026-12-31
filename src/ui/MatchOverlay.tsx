import { useState } from 'react';
import { getPenById, getPenDisplayName } from '@/data/pens';
import type { MatchStateSnapshot } from '@/modes/types';

interface MatchOverlayProps {
  snapshot: MatchStateSnapshot;
  hideDuringReplay?: boolean;
  onPlayAgain: () => void;
  onSaveAndExit?: () => void;
  onBackToMenu: () => void;
  onClickSound: () => void;
}

/**
 * Displays:
 * - Countdown (`3-2-1`) before online friend matches
 * - Round result chalk toast (win, self-out, double-out replay)
 * - Disconnect 45s grace pause notice
 * - Post-match ruled-paper Winner card (Play Again / Series Standings / Save & Exit / Rematch)
 */
export function MatchOverlay({
  snapshot,
  hideDuringReplay = false,
  onPlayAgain,
  onSaveAndExit,
  onBackToMenu,
  onClickSound,
}: MatchOverlayProps) {
  const [showStandings, setShowStandings] = useState(false);

  if (hideDuringReplay) return null;

  if (snapshot.phase === 'countdown' && snapshot.countdownValue) {
    return (
      <div className="countdown-overlay">
        <div className="countdown-num">{snapshot.countdownValue}</div>
        <div
          style={{
            fontFamily: 'var(--hand)',
            fontSize: '1.6rem',
            color: '#f3ede0',
            marginTop: 8,
          }}
        >
          Pens ready on the wood...
        </div>
      </div>
    );
  }

  if (snapshot.pausedForDisconnect) {
    return (
      <div className="round-banner" style={{ fontSize: '1.45rem' }}>
        {snapshot.pausedForDisconnect.playerName} stepped away from the desk — waiting{' '}
        {snapshot.pausedForDisconnect.secondsLeft}s to reconnect...
      </div>
    );
  }

  if (snapshot.phase === 'round-over' && snapshot.lastOutcome?.message) {
    return <div className="round-banner">{snapshot.lastOutcome.message}</div>;
  }

  if (snapshot.phase === 'aiming' && snapshot.lastOutcome?.message) {
    return <div className="floating-toast">{snapshot.lastOutcome.message}</div>;
  }

  if (snapshot.phase !== 'match-over') return null;

  const winner = snapshot.seats.find((s) => s.seatIndex === snapshot.matchWinnerSeatIndex);
  const winnerPen = winner ? getPenById(winner.penId) : null;
  const isParty = snapshot.mode === 'local' && snapshot.seats.length >= 4;
  const sortedStandings = [...snapshot.seats].sort((a, b) => b.seriesWins - a.seriesWins || b.wins - a.wins);

  return (
    <div className="modal-backdrop">
      <div className="ruled-paper paper-card">
        <h2 className="paper-title" style={{ fontSize: '2.35rem' }}>
          Winner: {winner?.name ?? 'Match Over'}
        </h2>
        {winnerPen && (
          <p className="paper-subtitle">
            Playing with {getPenDisplayName(winnerPen)}
            {snapshot.lastOutcome?.kind === 'forfeit' ? ' (by forfeit)' : ''}
          </p>
        )}

        <table className="standings-table">
          <thead>
            <tr>
              <th>Player</th>
              <th>Round Wins</th>
              {isParty && <th>Series</th>}
            </tr>
          </thead>
          <tbody>
            {sortedStandings.map((s) => (
              <tr key={s.seatIndex}>
                <td style={{ fontWeight: s.seatIndex === snapshot.matchWinnerSeatIndex ? 700 : 500 }}>
                  {s.name}
                </td>
                <td>{s.wins}</td>
                {isParty && <td>{s.seriesWins}</td>}
              </tr>
            ))}
          </tbody>
        </table>

        {showStandings && isParty && (
          <div style={{ fontSize: '0.78rem', color: '#475569', marginBottom: 10 }}>
            Series tally after {snapshot.matchesPlayed}{' '}
            {snapshot.matchesPlayed === 1 ? 'match' : 'matches'} (saved on this device).
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
          {!snapshot.isSpectator && (
            <button
              type="button"
              className="ink-btn ink-btn-green"
              onClick={() => {
                onClickSound();
                onPlayAgain();
              }}
            >
              {snapshot.mode === 'friend' ? 'Rematch' : 'Play Again'}
            </button>
          )}
          {isParty && (
            <button
              type="button"
              className="ink-btn ink-btn-secondary"
              onClick={() => {
                onClickSound();
                setShowStandings((v) => !v);
              }}
            >
              Series Standings
            </button>
          )}
          {isParty && onSaveAndExit && (
            <button
              type="button"
              className="ink-btn ink-btn-secondary"
              onClick={() => {
                onClickSound();
                onSaveAndExit();
              }}
            >
              Save &amp; Exit
            </button>
          )}
          <button
            type="button"
            className="ink-btn ink-btn-secondary"
            onClick={() => {
              onClickSound();
              onBackToMenu();
            }}
          >
            Back to Menu
          </button>
        </div>
      </div>
    </div>
  );
}
