import { useEffect, useState } from 'react';
import type { OpenRoomSummary } from '@/modes/friend/protocol';
import { probeOpenLanRooms } from '@/modes/friend/transport';
import { formatRoomCode, isValidRoomCode, normalizeRoomCode } from '@/utils/roomCode';

interface EntrySheetProps {
  onStartLocal: () => void;
  onCreateFriendRoom: () => void;
  onJoinFriendCode: (code: string) => void;
  onOpenHowToPlay: () => void;
  onOpenSound: () => void;
  onClickSound: () => void;
  externalError?: string | null;
}

/**
 * Ruled notebook Entry Sheet ("pick your fight") laid directly over the live 3D wooden desk.
 */
export function EntrySheet({
  onStartLocal,
  onCreateFriendRoom,
  onJoinFriendCode,
  onOpenHowToPlay,
  onOpenSound,
  onClickSound,
  externalError,
}: EntrySheetProps) {
  const [showJoinInput, setShowJoinInput] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [openRooms, setOpenRooms] = useState<OpenRoomSummary[]>([]);

  useEffect(() => {
    let active = true;
    void probeOpenLanRooms().then((rooms) => {
      if (active) setOpenRooms(rooms);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const norm = normalizeRoomCode(codeInput);
    if (!isValidRoomCode(norm)) {
      setError('Enter a 6-character room code (or paste the invite link).');
      return;
    }
    setError(null);
    onClickSound();
    onJoinFriendCode(norm);
  };

  return (
    <div className="modal-backdrop">
      <div className="ruled-paper paper-card">
        <h1 className="paper-title">Pen Fight</h1>
        <p className="paper-subtitle">the unofficial sport of the last bench</p>
        <div className="paper-kicker">pick your fight</div>

        {/* Local Pass-and-Play */}
        <div className="mode-card">
          <div className="mode-card-head">
            <span className="mode-card-title">Local</span>
            <span className="mode-card-meta">2–6 players · one screen</span>
          </div>
          <div style={{ fontSize: '0.82rem', color: '#455060', marginTop: 4 }}>
            Pass the phone or crowd around a laptop. Wider desk for 4–6 players.
          </div>
          <div className="mode-card-actions">
            <button
              type="button"
              className="ink-btn"
              onClick={() => {
                onClickSound();
                onStartLocal();
              }}
            >
              Start →
            </button>
          </div>
        </div>

        {/* Private Online Friend Room */}
        <div className="mode-card">
          <div className="mode-card-head">
            <span className="mode-card-title">Friend Room</span>
            <span className="mode-card-meta">2–10 players · private link / code</span>
          </div>
          <div style={{ fontSize: '0.82rem', color: '#455060', marginTop: 4 }}>
            Share an invite link or 6-character code — no login needed.
          </div>
          <div className="mode-card-actions">
            <button
              type="button"
              className="ink-btn ink-btn-green"
              onClick={() => {
                onClickSound();
                onCreateFriendRoom();
              }}
            >
              Create Room →
            </button>
            <button
              type="button"
              className="ink-btn ink-btn-secondary"
              onClick={() => {
                onClickSound();
                setShowJoinInput((prev) => !prev);
                setError(null);
              }}
            >
              Join Room
            </button>
          </div>

          {showJoinInput && (
            <form
              onSubmit={handleJoinSubmit}
              style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center' }}
            >
              <input
                type="text"
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value);
                  setError(null);
                }}
                placeholder="K7M4PX"
                aria-label="Room code or invite link"
                className="paper-input code-input"
                autoFocus
              />
              <button type="submit" className="ink-btn" style={{ flexShrink: 0 }}>
                Join
              </button>
            </form>
          )}

          {openRooms.length > 0 && (
            <div style={{ marginTop: 10, borderTop: '1px dashed rgba(27,54,104,0.22)', paddingTop: 8 }}>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#3b4a5e', marginBottom: 5 }}>
                Open desks on this network:
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {openRooms.map((r) => (
                  <button
                    key={r.code}
                    type="button"
                    className="ink-btn ink-btn-secondary"
                    style={{ minHeight: 28, padding: '0 9px', fontSize: '0.74rem' }}
                    onClick={() => {
                      onClickSound();
                      onJoinFriendCode(r.code);
                    }}
                  >
                    {r.hostName} · {formatRoomCode(r.code)} ({r.playerCount}/{r.maxPlayers})
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {(error || externalError) && <div className="paper-error">{error ?? externalError}</div>}

        <div className="paper-links-row">
          <button
            type="button"
            className="paper-link"
            onClick={() => {
              onClickSound();
              onOpenHowToPlay();
            }}
          >
            How to Play
          </button>
          <button
            type="button"
            className="paper-link"
            onClick={() => {
              onClickSound();
              onOpenSound();
            }}
          >
            Sound Mixer
          </button>
        </div>
      </div>
    </div>
  );
}
