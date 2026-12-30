import type { AudioPrefs } from '@/utils/storage';

interface SoundMixerProps {
  prefs: AudioPrefs;
  onChange: (partial: Partial<AudioPrefs>) => void;
  onClose: () => void;
  onClickSound: () => void;
}

/**
 * 3-Channel classroom audio mixer matching penfight.xyz:
 * Room (voices, fans, room tone), Game Sounds (pens, bell, cheers), Crowd (spectators).
 */
export function SoundMixer({ prefs, onChange, onClose, onClickSound }: SoundMixerProps) {
  const channels: Array<{
    label: string;
    desc: string;
    volKey: 'roomVolume' | 'gameVolume' | 'crowdVolume';
    muteKey: 'roomMuted' | 'gameMuted' | 'crowdMuted';
  }> = [
    {
      label: 'Room',
      desc: 'Ceiling fans, quiet voices & room tone',
      volKey: 'roomVolume',
      muteKey: 'roomMuted',
    },
    {
      label: 'Game Sounds',
      desc: 'Pen clacks, wood slide, floor drop & school bell',
      volKey: 'gameVolume',
      muteKey: 'gameMuted',
    },
    {
      label: 'Crowd',
      desc: 'Cheers, close edge gasps & spectator reactions',
      volKey: 'crowdVolume',
      muteKey: 'crowdMuted',
    },
  ];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="ruled-paper paper-card" onClick={(e) => e.stopPropagation()}>
        <h2 className="paper-title" style={{ fontSize: '2.1rem' }}>
          Classroom Sound
        </h2>
        <p className="paper-subtitle" style={{ marginBottom: 14 }}>
          Mix each channel separately — saved on this device.
        </p>

        {channels.map((ch) => {
          const muted = prefs[ch.muteKey];
          const vol = prefs[ch.volKey];
          return (
            <div key={ch.label} className="mixer-row">
              <div>
                <div className="mixer-label">{ch.label}</div>
                <div className="mixer-desc">{ch.desc}</div>
              </div>
              <button
                type="button"
                className={`ink-btn ${muted ? 'ink-btn-secondary' : ''}`}
                style={{ minHeight: 30, padding: '0 10px', fontSize: '0.74rem' }}
                onClick={() => {
                  onClickSound();
                  onChange({ [ch.muteKey]: !muted });
                }}
              >
                {muted ? 'Muted' : 'On'}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : vol}
                className="mixer-slider"
                aria-label={`${ch.label} volume`}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  onChange({ [ch.volKey]: v, [ch.muteKey]: v <= 0.001 });
                }}
              />
            </div>
          );
        })}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
          <button
            type="button"
            className="ink-btn"
            onClick={() => {
              onClickSound();
              onClose();
            }}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
