import type { PenDefinition } from '@/data/pens';

export interface PenPartMetrics {
  totalLength: number;
  halfLen: number;
  isTriangular: boolean;
  isCapHeavy: boolean;
  /** Sealed, gently tapered tail plug at -Z (classic capped pen rear end — NO open cone!) */
  tailLen: number;
  tailCenterZ: number;
  tailBaseRadius: number;
  tailEndRadius: number;
  /** Rubberized grip band near front of barrel under cap or near tail (zero if smooth) */
  gripLen: number;
  gripCenterZ: number;
  gripRadius: number;
  /** Main sleek barrel segment */
  barrelLen: number;
  barrelCenterZ: number;
  barrelRadius: number;
  /** Fine step collar ring separating barrel & cap */
  collarLen: number;
  collarCenterZ: number;
  collarRadius: number;
  /** Sleek pen cap (+Z end covering the writing tip) */
  capLen: number;
  capCenterZ: number;
  capRadius: number;
  /** Rear cap finial / top dome plug (+Z extreme) */
  buttonLen: number;
  buttonCenterZ: number;
  buttonRadius: number;
  /** Physically attached protruding pocket clip on top (+Y) of cap */
  clipBarLen: number;
  clipBarWidth: number;
  clipBarThickness: number;
  clipBarCenterY: number;
  clipBarCenterZ: number;
  /** Clip heel/mount connecting clip cleanly to cap rear */
  clipMountHeight: number;
  clipMountLen: number;
  clipMountCenterY: number;
  clipMountCenterZ: number;
  /** Subtle rounded catch lip nub at open front (-Z) tip of pocket clip */
  clipLipHeight: number;
  clipLipLen: number;
  clipLipCenterY: number;
  clipLipCenterZ: number;
  /** Highest Y protrusion of clip assembly */
  clipTopY: number;
}

/**
 * Single source of truth for EVERY capped pen's compound collider AND 3D visual mesh dimensions.
 * Local orientation: longitudinal axis along Z (-Z = sealed tapered tail plug, +Z = cap with pocket clip), +Y = clip side.
 */
export function getPenPartMetrics(pen: PenDefinition): PenPartMetrics {
  const {
    length,
    radius,
    shape,
    capLengthRatio,
    gripLengthRatio,
    tailLengthRatio,
    capRadiusScale,
    clipProtrusion,
    clipWidthRatio,
    clipLengthRatio,
    clipLipHeight,
  } = pen.physics;

  const isTriangular = shape === 'triangular';
  const isCapHeavy = shape === 'compound-cap-heavy';
  const halfLen = length * 0.5;

  const buttonLen = 0.0040;
  const tailLen = length * tailLengthRatio;
  const capLen = length * capLengthRatio - buttonLen * 0.5;
  const collarLen = 0.0028;
  const gripLen = gripLengthRatio > 0 ? length * gripLengthRatio : 0;

  const bodySpan = length - buttonLen - capLen - tailLen;
  const barrelLen = Math.max(0.02, bodySpan - gripLen);

  const barrelRadius = isCapHeavy ? radius * 0.90 : isTriangular ? radius * 0.97 : radius;
  const capRadius = radius * capRadiusScale;
  const gripRadius = isTriangular ? radius * 1.0 : barrelRadius * 1.035;
  const collarRadius = Math.max(barrelRadius, capRadius) * 1.015;
  const buttonRadius = capRadius * 0.86;

  // Layout cleanly from -halfLen (closed tail) to +halfLen (cap top finial)
  const tailCenterZ = -halfLen + tailLen * 0.5;
  const barrelCenterZ = -halfLen + tailLen + barrelLen * 0.5;
  const gripCenterZ = -halfLen + tailLen + barrelLen + gripLen * 0.5;
  const capCenterZ = halfLen - buttonLen - capLen * 0.5;
  const collarCenterZ = capCenterZ - capLen * 0.5;
  const buttonCenterZ = halfLen - buttonLen * 0.5;

  // Flush straight rear end plug (same exact radius as barrel — NO tapered cone!)
  const tailBaseRadius = barrelRadius;
  const tailEndRadius = barrelRadius;

  // Pocket clip mounts cleanly atop the cap surface (+Y)
  const capTopSurfaceY = isTriangular ? capRadius * 0.93 : capRadius;
  const clipBarWidth = Math.max(0.0024, radius * clipWidthRatio);
  const clipBarThickness = 0.0016;
  const clipBarLen = Math.max(0.024, capLen * clipLengthRatio);

  const effectiveGap = Math.max(0.0010, clipProtrusion - clipBarThickness * 0.5);
  const clipBarCenterY = capTopSurfaceY + effectiveGap;
  const clipBarCenterZ = capCenterZ + capLen * 0.5 - clipBarLen * 0.5 - 0.0030;

  const clipMountLen = 0.0056;
  const clipMountHeight = effectiveGap + clipBarThickness * 0.5 + 0.0012;
  const clipMountCenterY = capTopSurfaceY + (clipBarCenterY - capTopSurfaceY) * 0.5;
  const clipMountCenterZ = clipBarCenterZ + clipBarLen * 0.5 - clipMountLen * 0.5;

  const clipLipLen = 0.0042;
  const lipH = Math.max(0.0011, clipLipHeight);
  const clipLipCenterY = clipBarCenterY + clipBarThickness * 0.5 + lipH * 0.30;
  const clipLipCenterZ = clipBarCenterZ - clipBarLen * 0.5 + clipLipLen * 0.5;

  const clipTopY = Math.max(
    clipBarCenterY + clipBarThickness * 0.5,
    clipLipCenterY + lipH * 0.5,
  );

  return {
    totalLength: length,
    halfLen,
    isTriangular,
    isCapHeavy,
    tailLen,
    tailCenterZ,
    tailBaseRadius,
    tailEndRadius,
    gripLen,
    gripCenterZ,
    gripRadius,
    barrelLen,
    barrelCenterZ,
    barrelRadius,
    collarLen,
    collarCenterZ,
    collarRadius,
    capLen,
    capCenterZ,
    capRadius,
    buttonLen,
    buttonCenterZ,
    buttonRadius,
    clipBarLen,
    clipBarWidth,
    clipBarThickness,
    clipBarCenterY,
    clipBarCenterZ,
    clipMountHeight,
    clipMountLen,
    clipMountCenterY,
    clipMountCenterZ,
    clipLipHeight: lipH,
    clipLipLen,
    clipLipCenterY,
    clipLipCenterZ,
    clipTopY,
  };
}

/**
 * Exact resting center Y above desk surface (y = 0) given axial roll angle.
 * roll = 0 => clip faces UP (+Y); roll = PI => clip rests straight DOWN (-Y) on the wood!
 */
export function getPenRestYForRoll(pen: PenDefinition, roll = 0): number {
  const m = getPenPartMetrics(pen);
  const cosR = Math.cos(roll);
  const sinR = Math.sin(roll);

  if (m.isTriangular) {
    const rIn = m.capRadius * 0.5;
    const baseY = -rIn;
    const clipExt = m.clipTopY * cosR;
    const sideExt = Math.max(
      Math.abs(baseY * cosR),
      Math.abs(clipExt),
      Math.abs(m.capRadius * sinR * 0.86),
    );
    return Math.max(rIn, sideExt) + 0.0003;
  }

  const maxBodyR = Math.max(m.capRadius, m.gripLen > 0 ? m.gripRadius : 0, m.collarRadius);
  const clipDownExtent = -cosR > 0 ? m.clipTopY * (-cosR) : 0;
  return Math.max(maxBodyR, clipDownExtent) + 0.0003;
}
