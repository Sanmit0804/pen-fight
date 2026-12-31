import { useState } from 'react';
import { DEFAULT_ARENA_ID } from '@/data/arenas';
import { DEFAULT_SEAT_PENS, getPenById, getPenDisplayName, type PenId } from '@/data/pens';
import {
  DEFAULT_HOUSE_RULES,
  getTargetWinsForPlayerCount,
  type DoubleOutRule,
  type EdgeRule,
  type HouseRules,
} from '@/data/rules';
import type { ArenaId } from '@/engine/physics/types';
import type { LocalSetupSeat } from '@/modes/local/localController';
import { validateDisplayName } from '@/utils/sanitize';
import {
  clearSavedLocalParty,
  loadLocalNames,
  loadSavedLocalParty,
  type SavedLocalParty,
} from '@/utils/storage';
import { ArenaSelector } from './ArenaSelector';
import { CompassBox } from './CompassBox';
import { PenPreviewSvg } from './PenPreviewSvg';

interface FixtureCardProps {
  onStart: (
    seats: LocalSetupSeat[],
    rules: HouseRules,
    arenaId: ArenaId,
    matchesPlayed?: number,
  ) => void;
  onBack: () => void;
  onClickSound: () => void;
}

const DEFAULT_NAMES = ['Aarav', 'Riya', 'Kabir', 'Ananya', 'Dev', 'Meera'];

export function FixtureCard({ onStart, onBack, onClickSound }: FixtureCardProps) {
  const [savedParty, setSavedParty] = useState<SavedLocalParty | null>(() => loadSavedLocalParty());
  const [playerCount, setPlayerCount] = useState(2);
  const [names, setNames] = useState<string[]>(() => {
    const stored = loadLocalNames();
    return Array.from({ length: 6 }, (_, i) => stored[i] || DEFAULT_NAMES[i] || `Player ${i + 1}`);
  });
  const [pens, setPens] = useState<PenId[]>(() => [...DEFAULT_SEAT_PENS]);
  const [arenaId, setArenaId] = useState<ArenaId>(DEFAULT_ARENA_ID);
  const [rules, setRules] = useState<HouseRules>({ ...DEFAULT_HOUSE_RULES });
  const [showRules, setShowRules] = useState(false);
  const [pickingSeat, setPickingSeat] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const targetWins = getTargetWinsForPlayerCount(playerCount);
  const deskLabel = playerCount >= 4 ? 'Wider Party Desk' : 'Standard School Desk';

  const handleResumeSaved = () => {
    if (!savedParty) return;
    onClickSound();
    onStart(
      savedParty.seats.map((s) => ({ name: s.name, penId: s.penId, seriesWins: s.seriesWins })),
      savedParty.rules,
      savedParty.arenaId ?? DEFAULT_ARENA_ID,
      savedParty.matchesPlayed,
    );
  };

  const handleStart = () => {
    const seats: LocalSetupSeat[] = [];
    for (let i = 0; i < playerCount; i++) {
      const check = validateDisplayName(names[i] ?? '', DEFAULT_NAMES[i] ?? `Player ${i + 1}`);
      if (!check.ok) {
        setError(`Player ${i + 1}: ${check.error}`);
        return;
      }
      seats.push({
        name: check.sanitized,
        penId: pens[i] ?? DEFAULT_SEAT_PENS[i] ?? '045',
      });
    }
    setError(null);
    onClickSound();
    onStart(seats, rules, arenaId, 0);
  };

  return (
    <div className="modal-backdrop">
      <div className="ruled-paper paper-card paper-card-wide paper-card-fixture">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div>
            <h2 className="paper-title" style={{ fontSize: '2.15rem' }}>
              Fixture Card
            </h2>
            <p className="paper-subtitle">
              {deskLabel} · First to {targetWins} wins
            </p>
          </div>
          <button
            type="button"
            className="ink-btn ink-btn-secondary"
            style={{ minHeight: 32, padding: '0 10px', fontSize: '0.78rem' }}
            onClick={() => {
              onClickSound();
              onBack();
            }}
          >
            ← Back
          </button>
        </div>

        {savedParty && (
          <div className="paper-notice" style={{ marginTop: 10 }}>
            <span>
              Saved group: <strong>{savedParty.playerCount} players</strong> ({savedParty.matchesPlayed}{' '}
              {savedParty.matchesPlayed === 1 ? 'match' : 'matches'} played)
            </span>
            <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
              <button
                type="button"
                className="ink-btn"
                style={{ minHeight: 28, padding: '0 9px', fontSize: '0.74rem' }}
                onClick={handleResumeSaved}
              >
                Resume
              </button>
              <button
                type="button"
                className="ink-btn ink-btn-secondary"
                style={{ minHeight: 28, padding: '0 7px', fontSize: '0.74rem' }}
                aria-label="Clear saved group"
                onClick={() => {
                  clearSavedLocalParty();
                  setSavedParty(null);
                }}
              >
                ×
              </button>
            </div>
          </div>
        )}

        <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#1b3668', marginTop: 10 }}>
          Players on this desk
        </div>
        <div className="count-pills">
          {[2, 3, 4, 5, 6].map((n) => (
            <button
              key={n}
              type="button"
              className={`count-pill ${playerCount === n ? 'active' : ''}`}
              onClick={() => {
                onClickSound();
                setPlayerCount(n);
                setError(null);
              }}
            >
              {n}P
            </button>
          ))}
        </div>

        <div>
          {Array.from({ length: playerCount }, (_, idx) => {
            const pen = getPenById(pens[idx] ?? '045');
            return (
              <div key={idx} className="seat-row">
                <div className="seat-idx">{idx + 1}</div>
                <input
                  type="text"
                  maxLength={16}
                  value={names[idx] ?? ''}
                  onChange={(e) => {
                    const next = [...names];
                    next[idx] = e.target.value;
                    setNames(next);
                    setError(null);
                  }}
                  aria-label={`Player ${idx + 1} name`}
                  placeholder={DEFAULT_NAMES[idx]}
                  className="paper-input"
                />
                <button
                  type="button"
                  className="pen-pick-btn"
                  onClick={() => {
                    onClickSound();
                    setPickingSeat(idx);
                  }}
                >
                  <PenPreviewSvg pen={pen} width={66} height={18} />
                  <span>{getPenDisplayName(pen)}</span>
                </button>
              </div>
            );
          })}
        </div>

        {/* Arena Selection */}
        <ArenaSelector
          selectedArenaId={arenaId}
          onSelect={(id) => setArenaId(id)}
          onClickSound={onClickSound}
        />

        {/* Collapsible Class Rules */}
        <div className="rules-drawer">
          <button
            type="button"
            className="rules-toggle"
            onClick={() => {
              onClickSound();
              setShowRules((s) => !s);
            }}
          >
            <span>Class Rules</span>
            <span style={{ fontSize: '0.72rem', opacity: 0.72 }}>
              {rules.edgeRule === 'fall' ? 'Fall' : rules.edgeRule === 'centre' ? 'Centre' : 'Overhang'} ·{' '}
              {rules.doubleOutRule === 'replay' ? 'Replay' : 'Shooter Loses'} {showRules ? '▴' : '▾'}
            </span>
          </button>
          {showRules && (
            <div className="rules-body">
              <label className="rule-select-row">
                <span>Edge Rule</span>
                <select
                  value={rules.edgeRule}
                  onChange={(e) => setRules({ ...rules, edgeRule: e.target.value as EdgeRule })}
                >
                  <option value="fall">Fall Rule (Standard)</option>
                  <option value="centre">Centre Past Edge</option>
                  <option value="overhang">Any Overhang</option>
                </select>
              </label>
              <label className="rule-select-row">
                <span>Double-Out</span>
                <select
                  value={rules.doubleOutRule}
                  onChange={(e) =>
                    setRules({ ...rules, doubleOutRule: e.target.value as DoubleOutRule })
                  }
                >
                  <option value="replay">Replay Round (Default)</option>
                  <option value="shooter-loses">Shooter Loses</option>
                </select>
              </label>
            </div>
          )}
        </div>

        {error && <div className="paper-error">{error}</div>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
          <button type="button" className="ink-btn ink-btn-green" onClick={handleStart}>
            Put Pens Down →
          </button>
        </div>
      </div>

      {pickingSeat !== null && (
        <CompassBox
          title={`Compass Box · ${names[pickingSeat] || `Player ${pickingSeat + 1}`}`}
          selectedPenId={pens[pickingSeat] ?? '045'}
          onSelect={(penId) => {
            onClickSound();
            const next = [...pens];
            next[pickingSeat] = penId;
            setPens(next);
          }}
          onClose={() => setPickingSeat(null)}
        />
      )}
    </div>
  );
}
