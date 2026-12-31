import { ARENA_ROSTER, pickRandomArenaId, type ArenaDefinition } from '@/data/arenas';
import type { ArenaId } from '@/engine/physics/types';

interface ArenaSelectorProps {
  selectedArenaId: ArenaId;
  onSelect: (arenaId: ArenaId) => void;
  onClickSound: () => void;
}

function ArenaThumbnailSvg({ arena }: { arena: ArenaDefinition }) {
  switch (arena.id) {
    case 'classic-wood':
      return (
        <svg viewBox="0 0 120 52" className="arena-thumb-svg" aria-hidden="true">
          <defs>
            <linearGradient id="cw-bg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#ad794c" />
              <stop offset="100%" stopColor="#895932" />
            </linearGradient>
          </defs>
          <rect width="120" height="52" rx="4" fill="url(#cw-bg)" />
          <line x1="0" y1="18" x2="120" y2="18" stroke="#3c200d" strokeOpacity="0.45" strokeWidth="1.2" />
          <line x1="0" y1="35" x2="120" y2="35" stroke="#3c200d" strokeOpacity="0.45" strokeWidth="1.2" />
          <path d="M8 10 Q40 6 82 11 T116 9" fill="none" stroke="#d9ae78" strokeOpacity="0.3" strokeWidth="1" />
          <path d="M4 28 Q35 24 72 29 T118 26" fill="none" stroke="#3e200c" strokeOpacity="0.25" strokeWidth="1" />
          <path d="M18 42 A14 14 0 0 1 38 30" fill="none" stroke="#f0cfa0" strokeOpacity="0.35" strokeWidth="1" />
          <circle cx="96" cy="40" r="6" fill="#1b3266" fillOpacity="0.24" />
        </svg>
      );
    case 'glass-table':
      return (
        <svg viewBox="0 0 120 52" className="arena-thumb-svg" aria-hidden="true">
          <defs>
            <linearGradient id="gl-bg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#d8eff2" />
              <stop offset="55%" stopColor="#b9dce2" />
              <stop offset="100%" stopColor="#8ebdc6" />
            </linearGradient>
          </defs>
          <rect width="120" height="52" rx="4" fill="url(#gl-bg)" />
          <polygon points="18,0 38,0 14,52 -2,52" fill="#ffffff" fillOpacity="0.42" />
          <polygon points="44,0 52,0 28,52 20,52" fill="#ffffff" fillOpacity="0.28" />
          <polygon points="82,0 100,0 76,52 58,52" fill="#ffffff" fillOpacity="0.24" />
          <rect x="4" y="4" width="112" height="44" rx="2" fill="none" stroke="#ffffff" strokeOpacity="0.65" strokeWidth="1.5" />
          <circle cx="60" cy="26" r="10" fill="none" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="1" />
        </svg>
      );
    case 'rough-bench':
      return (
        <svg viewBox="0 0 120 52" className="arena-thumb-svg" aria-hidden="true">
          <defs>
            <linearGradient id="rb-bg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#6c4d34" />
              <stop offset="100%" stopColor="#4a321f" />
            </linearGradient>
          </defs>
          <rect width="120" height="52" rx="4" fill="url(#rb-bg)" />
          <line x1="0" y1="17" x2="120" y2="17" stroke="#1e0e05" strokeOpacity="0.7" strokeWidth="2" />
          <line x1="0" y1="35" x2="120" y2="35" stroke="#1e0e05" strokeOpacity="0.7" strokeWidth="2" />
          <path d="M0 7 L120 9 M0 24 L120 22 M0 42 L120 45" stroke="#221106" strokeOpacity="0.38" strokeWidth="1.4" />
          <path d="M16 11 L38 14 M54 27 L88 23 M72 41 L106 38 M26 39 L44 43" stroke="#cca878" strokeOpacity="0.36" strokeWidth="1.1" />
        </svg>
      );
    case 'notebook-paper':
      return (
        <svg viewBox="0 0 120 52" className="arena-thumb-svg" aria-hidden="true">
          <rect width="120" height="52" rx="4" fill="#855a37" />
          <rect x="6" y="4" width="108" height="44" rx="2" fill="#f7f2e4" stroke="#315243" strokeWidth="1.6" />
          <line x1="60" y1="4" x2="60" y2="48" stroke="#806c50" strokeOpacity="0.45" strokeWidth="3" />
          <line x1="60" y1="4" x2="60" y2="48" stroke="#3d3020" strokeOpacity="0.35" strokeWidth="1" />
          {[14, 21, 28, 35, 42].map((y) => (
            <line key={y} x1="8" y1={y} x2="112" y2={y} stroke="#78a6cf" strokeOpacity="0.65" strokeWidth="0.9" />
          ))}
          <line x1="19" y1="4" x2="19" y2="48" stroke="#cf5d5d" strokeOpacity="0.72" strokeWidth="1.1" />
          <line x1="72" y1="4" x2="72" y2="48" stroke="#cf5d5d" strokeOpacity="0.72" strokeWidth="1.1" />
          <line x1="8" y1="11" x2="112" y2="11" stroke="#cf5d5d" strokeOpacity="0.7" strokeWidth="0.9" />
        </svg>
      );
    case 'tilted-desk':
      return (
        <svg viewBox="0 0 120 52" className="arena-thumb-svg" aria-hidden="true">
          <defs>
            <linearGradient id="td-bg" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#bd8753" />
              <stop offset="100%" stopColor="#774c28" />
            </linearGradient>
          </defs>
          <rect width="120" height="52" rx="4" fill="#2c4437" />
          <polygon points="8,14 112,24 112,42 8,32" fill="url(#td-bg)" stroke="#4c2c14" strokeWidth="1.2" />
          <polygon points="10,33 24,35 24,44 10,44" fill="#d9b97e" />
          <path d="M36 22 L43 27 L36 31 M58 24 L65 29 L58 33 M80 26 L87 31 L80 35" fill="none" stroke="#fff2cf" strokeOpacity="0.82" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
  }
}

export function ArenaSelector({ selectedArenaId, onSelect, onClickSound }: ArenaSelectorProps) {
  const activeArena = ARENA_ROSTER.find((a) => a.id === selectedArenaId) ?? ARENA_ROSTER[0]!;

  return (
    <div className="arena-section">
      <div className="arena-section-head">
        <div>
          <span className="arena-section-title">Arena Surface</span>
          <span className="arena-section-sub"> · {activeArena.shortName}</span>
        </div>
        <button
          type="button"
          className="arena-shuffle-btn"
          onClick={() => {
            onClickSound();
            onSelect(pickRandomArenaId(selectedArenaId));
          }}
        >
          ↻ Randomize
        </button>
      </div>

      <div className="arena-strip" role="radiogroup" aria-label="Select arena surface">
        {ARENA_ROSTER.map((arena) => {
          const isSelected = arena.id === selectedArenaId;
          return (
            <button
              key={arena.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              className={`arena-card ${isSelected ? 'selected' : ''}`}
              onClick={() => {
                onClickSound();
                onSelect(arena.id);
              }}
            >
              <ArenaThumbnailSvg arena={arena} />
              <div className="arena-card-body">
                <div className="arena-card-name">{arena.shortName}</div>
                <div className="arena-card-desc">{arena.description}</div>
                <div className="arena-card-meta">
                  <span className="arena-friction-wrap" title={`Friction: ${arena.frictionLabel}`}>
                    <span className="arena-friction-dots">
                      {[1, 2, 3, 4, 5].map((d) => (
                        <span
                          key={d}
                          className={`stat-dot ${d <= arena.frictionRating ? 'on' : ''}`}
                        />
                      ))}
                    </span>
                    <span>{arena.frictionLabel}</span>
                  </span>
                  <span className={`arena-diff-badge diff-${arena.difficulty.toLowerCase()}`}>
                    {arena.difficulty}
                  </span>
                </div>
                <div className={`arena-select-pill ${isSelected ? 'active' : ''}`}>
                  {isSelected ? 'Selected ✓' : 'Select'}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
