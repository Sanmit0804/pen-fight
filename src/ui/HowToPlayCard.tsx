interface HowToPlayCardProps {
  onClose: () => void;
}

export function HowToPlayCard({ onClose }: HowToPlayCardProps) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="ruled-paper paper-card" onClick={(e) => e.stopPropagation()}>
        <h2 className="paper-title" style={{ fontSize: '2.1rem' }}>
          How to Play
        </h2>
        <p className="paper-subtitle" style={{ marginBottom: 12 }}>
          One flick per turn. Keep your pen on the wood.
        </p>

        <ol style={{ margin: '0 0 14px', paddingLeft: 18, lineHeight: 1.55, fontSize: '0.88rem' }}>
          <li>
            <strong>Pull back &amp; release</strong> on <em>your own</em> pen to flick it across
            the desk.
          </li>
          <li>
            Hit the <strong>middle</strong> for a straight shove; clip either{' '}
            <strong>end</strong> to spin and whip your rival off!
          </li>
          <li>
            Drag back into the small starting circle to <strong>cancel</strong> without losing
            your turn.
          </li>
          <li>
            <strong>Fall Rule (default):</strong> knock the other pen off the edge to score. Self-out
            gives the point away; double-out replays the round (unless Shooter Loses is turned on).
          </li>
          <li>
            Use <strong>Walk Round</strong> to orbit the desk and inspect tight overhangs before
            committing.
          </li>
          <li>
            <strong>Local 2–3P:</strong> first to 3 wins. <strong>Party 4–6P:</strong> wider desk,
            last pen standing, first to 2 wins.
          </li>
        </ol>

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="ink-btn" onClick={onClose}>
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
