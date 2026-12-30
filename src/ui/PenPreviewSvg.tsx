import type { PenDefinition } from '@/data/pens';

interface PenPreviewSvgProps {
  pen: PenDefinition;
  width?: number;
  height?: number;
}

/**
 * Sleek horizontal procedural SVG illustration of each capped school pen
 * (closed tapered tail plug — NO open cone!) used inside the Compass Box & Lobby cards.
 */
export function PenPreviewSvg({ pen, width = 152, height = 24 }: PenPreviewSvgProps) {
  const v = pen.visual;
  const isTri = pen.physics.shape === 'triangular';
  const isLong = pen.id === 'writometer';
  const isMega = pen.id === 'megatop';

  const barrelH = isTri ? 7.8 : isMega ? 6.8 : 6.4;
  const capH = isMega ? 9.2 : isTri ? 8.5 : 7.4;
  const capW = isMega ? 47 : isLong ? 34 : 42;
  const tailW = 8;
  const startX = isLong ? 2 : 9;
  const barrelX = startX + tailW;
  const barrelW = isLong ? 108 : 88;
  const capX = barrelX + barrelW;

  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 156 24"
      fill="none"
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
    >
      {/* Subtle tray shadow */}
      <ellipse cx="78" cy="19.5" rx="66" ry="1.8" fill="rgba(20, 28, 36, 0.15)" />

      {/* Flush closed rear end plug (straight edges, exact barrel height — NO cone!) */}
      <rect
        x={startX}
        y={12 - barrelH / 2}
        width={tailW + 1}
        height={barrelH}
        rx={isTri ? 0.6 : 1.1}
        fill={v.tailColor}
        stroke="rgba(0,0,0,0.18)"
        strokeWidth="0.45"
      />

      {/* Sleek main barrel */}
      <rect
        x={barrelX}
        y={12 - barrelH / 2}
        width={barrelW}
        height={barrelH}
        rx={isTri ? 0.8 : 1.4}
        fill={v.barrelColor}
        opacity={v.translucentBarrel ? 0.84 : 1}
        stroke="rgba(0,0,0,0.20)"
        strokeWidth="0.5"
      />

      {/* Inner ink refill glimpse for translucent pens */}
      {v.translucentBarrel && (
        <rect
          x={barrelX + 4}
          y="11"
          width={barrelW - 8}
          height="2"
          rx="0.9"
          fill={v.inkColor}
          opacity="0.72"
        />
      )}

      {/* Subtle top sheen along sleek barrel */}
      <line
        x1={barrelX + 3}
        y1={12 - barrelH * 0.25}
        x2={capX - 3}
        y2={12 - barrelH * 0.25}
        stroke="rgba(255,255,255,0.42)"
        strokeWidth="0.9"
        strokeLinecap="round"
      />

      {/* Fine pinstripe near cap */}
      {v.barrelSecondary && (
        <rect x={capX - 7} y={12 - barrelH / 2} width="2" height={barrelH} fill={v.barrelSecondary} opacity="0.88" />
      )}

      {/* Writo-Meter delicate tick marks */}
      {v.hasMeterTicks &&
        [0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <line
            key={i}
            x1={barrelX + 12 + i * 10}
            y1="9.2"
            x2={barrelX + 12 + i * 10}
            y2={i % 2 === 0 ? '14.2' : '12.4'}
            stroke="#16356b"
            strokeWidth="0.7"
            opacity="0.7"
          />
        ))}

      {/* Triangular flat-facet highlight line for Tri-Max */}
      {isTri && (
        <line
          x1={barrelX + 2}
          y1="12"
          x2={capX + capW - 2}
          y2="12"
          stroke="rgba(255,255,255,0.48)"
          strokeWidth="1.0"
        />
      )}

      {/* Rubber grip band near cap side */}
      {pen.physics.gripLengthRatio > 0 && (
        <g>
          <rect
            x={capX - Math.max(16, pen.physics.gripLengthRatio * 96)}
            y={12 - barrelH * 0.54}
            width={Math.max(16, pen.physics.gripLengthRatio * 96)}
            height={barrelH * 1.08}
            rx="1.2"
            fill={v.gripColor}
          />
          {[0, 1, 2].map((i) => (
            <line
              key={i}
              x1={capX - 6 - i * 4.5}
              y1={12 - barrelH * 0.54}
              x2={capX - 6 - i * 4.5}
              y2={12 + barrelH * 0.54}
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="0.65"
            />
          ))}
        </g>
      )}

      {/* Fine metallic collar separating barrel & cap */}
      <rect x={capX - 1.5} y={12 - capH * 0.5} width="2.2" height={capH} fill={v.accentColor} />

      {/* Sleek pen cap */}
      <rect
        x={capX}
        y={12 - capH / 2}
        width={capW}
        height={capH}
        rx="2.0"
        fill={v.capColor}
        stroke="rgba(0,0,0,0.24)"
        strokeWidth="0.5"
      />

      {/* Cap finial button */}
      <rect
        x={capX + capW - 2.5}
        y={12 - capH * 0.4}
        width="3.2"
        height={capH * 0.8}
        rx="1.2"
        fill={v.accentColor}
      />

      {/* Cap specular sheen */}
      <line
        x1={capX + 3}
        y1={12 - capH * 0.24}
        x2={capX + capW - 5}
        y2={12 - capH * 0.24}
        stroke="rgba(255,255,255,0.38)"
        strokeWidth="1.0"
        strokeLinecap="round"
      />

      {/* Slim pocket clip */}
      <rect
        x={capX + 6}
        y={12 - capH / 2 - 2.0}
        width={capW - 11}
        height="1.9"
        rx="0.9"
        fill={v.clipColor}
        stroke="rgba(0,0,0,0.22)"
        strokeWidth="0.4"
      />
      <rect x={capX + capW - 8} y={12 - capH / 2 - 1.0} width="3.2" height="2.0" fill={v.clipColor} />
    </svg>
  );
}
