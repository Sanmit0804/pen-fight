import { useState } from 'react';
import { DEFAULT_ARENA_ID, getArenaById } from '@/data/arenas';
import { getPenById, getPenDisplayName, type PenId } from '@/data/pens';
import {
  DEFAULT_HOUSE_RULES,
  getDeskTierLabel,
  getTargetWinsForPlayerCount,
  MAX_FRIEND_PLAYERS,
  MIN_FRIEND_PLAYERS,
  SPECTATOR_MODE_ENABLED,
  type DoubleOutRule,
  type EdgeRule,
  type HouseRules,
} from '@/data/rules';
import type { ArenaId } from '@/engine/physics/types';
import type { MatchStateSnapshot } from '@/modes/types';
import { copyToClipboard } from '@/utils/browser';
import { buildInviteMessage, buildWatchMessage, formatRoomCode } from '@/utils/roomCode';
import { validateDisplayName } from '@/utils/sanitize';
import { loadDisplayName, saveDisplayName } from '@/utils/storage';
import { ArenaSelector } from './ArenaSelector';
import { CompassBox } from './CompassBox';
import { PenPreviewSvg } from './PenPreviewSvg';

interface FriendSetupProps {
  mode: 'create' | 'join';
  joinCode?: string;
  isSpectator?: boolean;
  error?: string | null;
  onCreate: (opts: {
    name: string;
    maxPlayers: number;
    penId: PenId;
    rules: HouseRules;
    arenaId: ArenaId;
  }) => void;
  onJoin: (opts: { name: string; code: string; penId: PenId; role: 'player' | 'spectator' }) => void;
  onBack: () => void;
  onSwitchToCreate?: () => void;
  onClickSound: () => void;
}

export function FriendSetupCard({
  mode,
  joinCode = '',
  isSpectator = false,
  error,
  onCreate,
  onJoin,
  onBack,
  onSwitchToCreate,
  onClickSound,
}: FriendSetupProps) {
  const [name, setName] = useState(() => loadDisplayName() || '');
  const [maxPlayers, setMaxPlayers] = useState<number>(2);
  const [penId, setPenId] = useState<PenId>('045');
  const [arenaId, setArenaId] = useState<ArenaId>(DEFAULT_ARENA_ID);
  const [rules, setRules] = useState<HouseRules>({ ...DEFAULT_HOUSE_RULES });
  const [showRules, setShowRules] = useState(false);
  const [pickingPen, setPickingPen] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const pen = getPenById(penId);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateDisplayName(name, isSpectator ? 'Viewer' : 'Player');
    if (!check.ok) {
      setLocalError(check.error ?? 'Enter a valid name.');
      return;
    }
    saveDisplayName(check.sanitized);
    setLocalError(null);
    onClickSound();
    if (mode === 'create') {
      onCreate({ name: check.sanitized, maxPlayers, penId, rules, arenaId });
    } else {
      onJoin({
        name: check.sanitized,
        code: joinCode,
        penId,
        role: isSpectator ? 'spectator' : 'player',
      });
    }
  };

  return (
    <div className="modal-backdrop">
      <div className={`ruled-paper paper-card ${mode === 'create' ? 'paper-card-wide paper-card-fixture' : ''}`}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div>
            <h2 className="paper-title" style={{ fontSize: '2.1rem' }}>
              {mode === 'create'
                ? 'Private Desk'
                : isSpectator
                  ? 'Watch Desk'
                  : `Join ${formatRoomCode(joinCode)}`}
            </h2>
            <p className="paper-subtitle">
              {mode === 'create'
                ? 'Create a link & 6-char room code'
                : isSpectator
                  ? 'Whose side are you on? Watch live.'
                  : 'Pick your name and pen to sit down.'}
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

        <form onSubmit={handleSubmit} style={{ marginTop: 14 }}>
          <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#1b3668', marginBottom: 4 }}>
            Your Name
          </label>
          <input
            type="text"
            maxLength={16}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setLocalError(null);
            }}
            placeholder="e.g. Rohan"
            className="paper-input"
            autoFocus
          />

          {mode === 'create' && (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  justifyContent: 'space-between',
                  gap: 8,
                  marginTop: 12,
                }}
              >
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#1b3668' }}>
                  Room Size (2–10 Players)
                </span>
                <span style={{ fontSize: '0.72rem', color: '#475569' }}>
                  {getDeskTierLabel(maxPlayers)} · First to {getTargetWinsForPlayerCount(maxPlayers)}
                </span>
              </div>
              <div className="count-pills count-pills-wrap">
                {Array.from(
                  { length: MAX_FRIEND_PLAYERS - MIN_FRIEND_PLAYERS + 1 },
                  (_, i) => MIN_FRIEND_PLAYERS + i,
                ).map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`count-pill count-pill-compact ${maxPlayers === n ? 'active' : ''}`}
                    onClick={() => {
                      onClickSound();
                      setMaxPlayers(n);
                    }}
                  >
                    {n}P
                  </button>
                ))}
              </div>
            </>
          )}

          {!isSpectator && (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#1b3668', marginBottom: 5 }}>
                Your Pen
              </div>
              <button
                type="button"
                className="pen-pick-btn"
                style={{ width: '100%', justifyContent: 'space-between', minHeight: 44 }}
                onClick={() => {
                  onClickSound();
                  setPickingPen(true);
                }}
              >
                <PenPreviewSvg pen={pen} width={118} height={22} />
                <span>{getPenDisplayName(pen)} ▾</span>
              </button>
            </div>
          )}

          {mode === 'create' && (
            <ArenaSelector
              selectedArenaId={arenaId}
              onSelect={(id) => setArenaId(id)}
              onClickSound={onClickSound}
            />
          )}

          {mode === 'create' && (
            <div className="rules-drawer" style={{ marginTop: 12 }}>
              <button
                type="button"
                className="rules-toggle"
                onClick={() => {
                  onClickSound();
                  setShowRules((s) => !s);
                }}
              >
                <span>Class Rules</span>
                <span style={{ fontSize: '0.72rem', opacity: 0.72 }}>{showRules ? '▴' : '▾'}</span>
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
                      <option value="replay">Replay Round</option>
                      <option value="shooter-loses">Shooter Loses</option>
                    </select>
                  </label>
                </div>
              )}
            </div>
          )}

          {(localError || error) && (
            <div className="paper-error" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span>{localError ?? error}</span>
              {mode === 'join' && error && onSwitchToCreate && (
                <button
                  type="button"
                  className="ink-btn ink-btn-secondary"
                  style={{ minHeight: 28, alignSelf: 'flex-start', fontSize: '0.74rem' }}
                  onClick={() => {
                    onClickSound();
                    onSwitchToCreate();
                  }}
                >
                  Create New Room
                </button>
              )}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
            <button type="submit" className="ink-btn ink-btn-green">
              {mode === 'create'
                ? 'Open Private Desk →'
                : isSpectator
                  ? 'Sit & Watch →'
                  : 'Join Desk →'}
            </button>
          </div>
        </form>
      </div>

      {pickingPen && (
        <CompassBox
          title="Pick Your Pen"
          selectedPenId={penId}
          onSelect={(id) => {
            onClickSound();
            setPenId(id);
          }}
          onClose={() => setPickingPen(false)}
        />
      )}
    </div>
  );
}

interface FriendLobbyProps {
  snapshot: MatchStateSnapshot;
  myPlayerId: string;
  transportKind: 'supabase' | 'ws-relay' | 'broadcast';
  maxPlayers: number;
  canStartEarly?: boolean;
  onStartNow?: () => void;
  onUpdateChoice: (name: string, penId: PenId, ready: boolean) => void;
  onLeave: () => void;
  onClickSound: () => void;
}

export function FriendLobby({
  snapshot,
  myPlayerId,
  transportKind,
  maxPlayers,
  canStartEarly = false,
  onStartNow,
  onUpdateChoice,
  onLeave,
  onClickSound,
}: FriendLobbyProps) {
  const [pickingPen, setPickingPen] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);

  const code = snapshot.roomCode ?? '';
  const mySeat = snapshot.seats.find((s) => s.playerId === myPlayerId);
  const hostName = snapshot.seats[0]?.name ?? 'Friend';

  const flashCopied = (label: string) => {
    setCopiedMsg(label);
    setTimeout(() => setCopiedMsg(null), 1800);
  };

  const handleCopyCode = async () => {
    onClickSound();
    if (await copyToClipboard(code)) flashCopied('Code copied');
  };

  const handleCopyInvite = async () => {
    onClickSound();
    if (await copyToClipboard(buildInviteMessage(hostName, code))) {
      flashCopied('Invite copied');
    }
  };

  const handleShare = async () => {
    onClickSound();
    const text = buildInviteMessage(hostName, code);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'Pen Fight Invite', text });
        return;
      } catch {
        // user cancelled or unsupported -> fall back to clipboard
      }
    }
    if (await copyToClipboard(text)) flashCopied('Invite copied');
  };

  const handleCopyWatch = async () => {
    onClickSound();
    if (await copyToClipboard(buildWatchMessage(hostName, code))) {
      flashCopied('Watch link copied');
    }
  };

  const openSlots = Math.max(0, maxPlayers - snapshot.seats.length);

  return (
    <div className="modal-backdrop">
      <div className="ruled-paper paper-card paper-card-wide">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div>
            <h2 className="paper-title" style={{ fontSize: '2.05rem' }}>
              Friend Desk
            </h2>
            <p className="paper-subtitle">
              {maxPlayers}-player room · {getArenaById(snapshot.desk.arenaId).shortName} · First to{' '}
              {snapshot.targetWins} wins
            </p>
          </div>
          <button
            type="button"
            className="ink-btn ink-btn-secondary"
            style={{ minHeight: 32, padding: '0 10px', fontSize: '0.78rem' }}
            onClick={() => {
              onClickSound();
              onLeave();
            }}
          >
            Leave
          </button>
        </div>

        <div className="room-code-box">
          <div>
            <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#3f5066' }}>ROOM CODE</div>
            <div className="room-code-text">{formatRoomCode(code)}</div>
          </div>
          <button type="button" className="ink-btn" onClick={handleCopyCode}>
            {copiedMsg === 'Code copied' ? 'Copied!' : 'Copy Code'}
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          <button type="button" className="ink-btn ink-btn-green" onClick={handleCopyInvite}>
            {copiedMsg === 'Invite copied' ? 'Copied!' : 'Copy Invite Link'}
          </button>
          <button type="button" className="ink-btn ink-btn-secondary" onClick={handleShare}>
            Share
          </button>
          {SPECTATOR_MODE_ENABLED && (
            <button
              type="button"
              className="ink-btn ink-btn-secondary"
              style={{ fontSize: '0.76rem' }}
              onClick={handleCopyWatch}
            >
              {copiedMsg === 'Watch link copied' ? 'Watch Copied!' : 'Copy Watch Link'}
            </button>
          )}
        </div>

        <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#1b3668', marginBottom: 6 }}>
          Seated Players ({snapshot.seats.length}/{maxPlayers}) · {getDeskTierLabel(maxPlayers)}
        </div>

        <div className={maxPlayers > 4 ? 'lobby-seat-list-scroll' : ''}>
          {snapshot.seats.map((seat) => {
            const isMe = seat.playerId === myPlayerId;
            const pen = getPenById(seat.penId);
            return (
              <div key={seat.playerId} className={`lobby-seat-card ${seat.ready ? 'ready' : ''}`}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <span className={`conn-dot ${seat.connected ? '' : 'off'}`} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#1d2430' }}>
                      {seat.name} {isMe ? '(You)' : ''}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                      <PenPreviewSvg pen={pen} width={68} height={16} />
                      <span style={{ fontSize: '0.72rem', color: '#455060' }}>
                        {getPenDisplayName(pen)}
                      </span>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  {isMe && (
                    <button
                      type="button"
                      className="ink-btn ink-btn-secondary"
                      style={{ minHeight: 30, padding: '0 8px', fontSize: '0.72rem' }}
                      onClick={() => {
                        onClickSound();
                        setPickingPen(true);
                      }}
                    >
                      Pen
                    </button>
                  )}
                  {isMe ? (
                    <button
                      type="button"
                      className={`ink-btn ${seat.ready ? 'ink-btn-green' : ''}`}
                      style={{ minHeight: 30, padding: '0 10px', fontSize: '0.74rem' }}
                      onClick={() => {
                        onClickSound();
                        onUpdateChoice(seat.name, seat.penId, !seat.ready);
                      }}
                    >
                      {seat.ready ? 'Ready ✓' : 'Press Ready'}
                    </button>
                  ) : (
                    <span style={{ fontSize: '0.76rem', fontWeight: 700, color: seat.ready ? '#1f5c3e' : '#6b7280' }}>
                      {seat.ready ? 'Ready ✓' : 'Picking...'}
                    </span>
                  )}
                </div>
              </div>
            );
          })}

          {openSlots > 0 && (
            <div
              className="lobby-seat-card"
              style={{ borderStyle: 'dashed', opacity: 0.68 }}
            >
              <span style={{ fontSize: '0.82rem', color: '#4a5568', fontStyle: 'italic' }}>
                Waiting for {openSlots} more {openSlots === 1 ? 'friend' : 'friends'} to join...
              </span>
            </div>
          )}
        </div>

        {canStartEarly && onStartNow && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
            <button
              type="button"
              className="ink-btn ink-btn-green"
              onClick={() => {
                onClickSound();
                onStartNow();
              }}
            >
              Start Now ({snapshot.seats.length} Ready) →
            </button>
          </div>
        )}

        <div style={{ fontSize: '0.71rem', color: '#5b6677', marginTop: 8 }}>
          {transportKind === 'supabase'
            ? 'Connected via Supabase Realtime.'
            : transportKind === 'ws-relay'
              ? 'Connected via local/LAN WebSocket room relay.'
              : 'Same-browser cross-tab mode active (start dev server or add Supabase env for cross-device play).'}
        </div>
      </div>

      {pickingPen && mySeat && (
        <CompassBox
          title="Switch Pen (resets Ready)"
          selectedPenId={mySeat.penId}
          onSelect={(newPenId) => {
            onClickSound();
            onUpdateChoice(mySeat.name, newPenId, false);
          }}
          onClose={() => setPickingPen(false)}
        />
      )}
    </div>
  );
}
