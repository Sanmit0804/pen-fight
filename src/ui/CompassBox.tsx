import { getPenDisplayName, PEN_ROSTER, type PenId } from '@/data/pens';
import { PenPreviewSvg } from './PenPreviewSvg';

interface CompassBoxProps {
  title?: string;
  selectedPenId: PenId;
  onSelect: (penId: PenId) => void;
  onClose: () => void;
}

function StatDots({ label, value }: { label: string; value: number }) {
  return (
    <div className="stat-row">
      <span>{label}</span>
      <span className="stat-dots" aria-label={`${value} out of 5`}>
        {[1, 2, 3, 4, 5].map((n) => (
          <span key={n} className={`stat-dot ${n <= value ? 'on' : ''}`} />
        ))}
      </span>
    </div>
  );
}

/**
 * Classic metallic Indian school Compass Box opened flat, showing all 12 pens unlocked
 * with realistic barrel previews, shape badges, feel tags, and tactical trade-offs.
 */
export function CompassBox({
  title = 'Compass Box',
  selectedPenId,
  onSelect,
  onClose,
}: CompassBoxProps) {
  return (
    <div className="modal-backdrop" onClick={onClose} style={{ zIndex: 35 }}>
      <div className="compass-box" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="compass-header">
          <div>
            <h2 className="compass-title">{title}</h2>
            <div style={{ fontSize: '0.75rem', color: '#394656', marginTop: 2 }}>
              All 12 school pens unlocked — pick your feel.
            </div>
          </div>
          <button
            type="button"
            className="ink-btn ink-btn-secondary"
            style={{ minHeight: 34, padding: '0 12px', background: 'rgba(255,255,255,0.62)' }}
            onClick={onClose}
          >
            Close
          </button>
        </div>

        <div className="compass-tray">
          {PEN_ROSTER.map((pen) => {
            const isSelected = pen.id === selectedPenId;
            const badge =
              pen.physics.shape === 'triangular'
                ? 'Triangular'
                : pen.physics.shape === 'compound-cap-heavy'
                  ? 'Top-Heavy'
                  : pen.id === 'writometer'
                    ? 'Extra-Long'
                    : pen.soundClass === 'metal'
                      ? 'Steel'
                      : null;

            return (
              <button
                key={pen.id}
                type="button"
                className={`pen-slot-card ${isSelected ? 'selected' : ''}`}
                onClick={() => {
                  onSelect(pen.id);
                  onClose();
                }}
              >
                <div className="pen-slot-top">
                  <span className="pen-slot-name">{getPenDisplayName(pen)}</span>
                  {badge && <span className="pen-badge">{badge}</span>}
                </div>

                <div style={{ display: 'flex', justifyContent: 'center', padding: '2px 0' }}>
                  <PenPreviewSvg pen={pen} width={156} height={26} />
                </div>

                <div className="pen-tag">
                  {pen.tagline} ·{' '}
                  <span style={{ opacity: 0.82 }}>
                    {pen.physics.density.label} (~{Math.round(pen.physics.mass * 1000)}g)
                  </span>
                </div>
                <div className="pen-tradeoff">{pen.tradeoff}</div>

                <div className="pen-stats-grid">
                  <StatDots label="Weight" value={pen.stats.weight} />
                  <StatDots label="Grip" value={pen.stats.grip} />
                  <StatDots label="Bounce" value={pen.stats.bounce} />
                  <StatDots label="Stable" value={pen.stats.stability} />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
