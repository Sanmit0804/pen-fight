import * as THREE from 'three';
import type { PenDefinition } from '@/data/pens';

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export interface DeskTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Procedural weathered Indian wooden school desk PBR textures:
 * honey-teak planks, scratches, compass arcs, subtle ink smudges, faint pencil doodles.
 */
export function createDeskTextures(isPartyDesk: boolean): DeskTextureSet {
  const w = isPartyDesk ? 1280 : 1024;
  const h = isPartyDesk ? 768 : 640;
  const rng = seededRandom(isPartyDesk ? 202604 : 199807);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const ctx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rctx = roughCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bctx = bumpCanvas.getContext('2d')!;

  // Base warm honey-teak wood fill
  ctx.fillStyle = '#9c6c42';
  ctx.fillRect(0, 0, w, h);

  rctx.fillStyle = '#8d8d8d'; // ~0.55 base roughness
  rctx.fillRect(0, 0, w, h);

  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, w, h);

  // Horizontal wooden plank bands with slight shade variation
  const plankCount = isPartyDesk ? 4 : 3;
  const plankH = h / plankCount;
  const plankTones = ['#a47347', '#94653c', '#9f6e44', '#8e6039'];

  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankH;
    ctx.fillStyle = plankTones[p % plankTones.length]!;
    ctx.fillRect(0, y0, w, plankH);

    // Subtle lengthwise gradient along each plank
    const grad = ctx.createLinearGradient(0, y0, w, y0 + plankH);
    grad.addColorStop(0, 'rgba(55, 30, 12, 0.14)');
    grad.addColorStop(0.5, 'rgba(235, 195, 145, 0.08)');
    grad.addColorStop(1, 'rgba(48, 26, 10, 0.16)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, y0, w, plankH);

    // Wood grain fibers
    for (let i = 0; i < 160; i++) {
      const gy = y0 + rng() * plankH;
      const dark = rng() > 0.35;
      const alpha = 0.03 + rng() * 0.09;
      ctx.strokeStyle = dark
        ? `rgba(48, 24, 9, ${alpha.toFixed(3)})`
        : `rgba(218, 174, 120, ${(alpha * 0.65).toFixed(3)})`;
      ctx.lineWidth = 0.8 + rng() * 2.2;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      const waveAmp = 2 + rng() * 6;
      const waveFreq = 0.004 + rng() * 0.008;
      const phase = rng() * Math.PI * 2;
      for (let x = 0; x <= w; x += 48) {
        ctx.lineTo(x, gy + Math.sin(x * waveFreq + phase) * waveAmp);
      }
      ctx.stroke();

      // Mirror light grain in bump
      bctx.strokeStyle = dark ? 'rgba(105,105,105,0.22)' : 'rgba(148,148,148,0.18)';
      bctx.lineWidth = ctx.lineWidth;
      bctx.stroke();
    }

    // Occasional dark wood knot
    if (rng() > 0.25) {
      const kx = 120 + rng() * (w - 240);
      const ky = y0 + plankH * (0.25 + rng() * 0.5);
      const rx = 14 + rng() * 22;
      const ry = 5 + rng() * 8;
      ctx.save();
      ctx.translate(kx, ky);
      ctx.rotate((rng() - 0.5) * 0.14);
      const knotGrad = ctx.createRadialGradient(0, 0, 1, 0, 0, rx);
      knotGrad.addColorStop(0, 'rgba(42, 20, 8, 0.55)');
      knotGrad.addColorStop(0.6, 'rgba(65, 34, 14, 0.28)');
      knotGrad.addColorStop(1, 'rgba(65, 34, 14, 0)');
      ctx.fillStyle = knotGrad;
      ctx.scale(1, ry / rx);
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Plank seam groove
    if (p > 0) {
      ctx.fillStyle = 'rgba(32, 16, 6, 0.58)';
      ctx.fillRect(0, y0 - 1.5, w, 3);
      ctx.fillStyle = 'rgba(220, 175, 120, 0.16)';
      ctx.fillRect(0, y0 + 1.5, w, 1.5);

      bctx.fillStyle = 'rgba(25, 25, 25, 0.85)';
      bctx.fillRect(0, y0 - 1.5, w, 3);
      rctx.fillStyle = 'rgba(215, 215, 215, 0.7)';
      rctx.fillRect(0, y0 - 2, w, 4);
    }
  }

  // Worn smoother center sheen (elbow & notebook polish)
  const centerShine = rctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.08, w * 0.5, h * 0.5, w * 0.48);
  centerShine.addColorStop(0, 'rgba(85, 85, 85, 0.42)');
  centerShine.addColorStop(1, 'rgba(185, 185, 185, 0.22)');
  rctx.fillStyle = centerShine;
  rctx.fillRect(0, 0, w, h);

  // Subtle carved compass-divider arcs (authentic school nostalgia!)
  const drawArc = (cx: number, cy: number, r: number, a0: number, a1: number) => {
    ctx.strokeStyle = 'rgba(226, 194, 148, 0.24)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(54, 28, 12, 0.20)';
    ctx.beginPath();
    ctx.arc(cx, cy + 1, r, a0, a1);
    ctx.stroke();

    bctx.strokeStyle = 'rgba(55, 55, 55, 0.45)';
    bctx.lineWidth = 1.4;
    bctx.beginPath();
    bctx.arc(cx, cy, r, a0, a1);
    bctx.stroke();
  };
  drawArc(w * 0.24, h * 0.34, 48, 0.2, 2.5);
  drawArc(w * 0.78, h * 0.68, 38, 1.4, 4.1);
  drawArc(w * 0.66, h * 0.22, 26, 0, Math.PI * 1.65);

  // Subtle ballpoint ink smudge (blue-black stain near left corner)
  const inkX = w * 0.14;
  const inkY = h * 0.77;
  const inkGrad = ctx.createRadialGradient(inkX, inkY, 2, inkX, inkY, 28);
  inkGrad.addColorStop(0, 'rgba(22, 42, 92, 0.34)');
  inkGrad.addColorStop(0.55, 'rgba(28, 52, 108, 0.14)');
  inkGrad.addColorStop(1, 'rgba(28, 52, 108, 0)');
  ctx.fillStyle = inkGrad;
  ctx.beginPath();
  ctx.ellipse(inkX, inkY, 28, 18, -0.35, 0, Math.PI * 2);
  ctx.fill();

  // Tiny faint pencil/scratch doodles near outer margins (never distracting in center play zone)
  ctx.save();
  ctx.fillStyle = 'rgba(42, 24, 12, 0.26)';
  ctx.font = 'italic 20px Georgia, serif';
  ctx.translate(w * 0.08, h * 0.14);
  ctx.rotate(-0.12);
  ctx.fillText('IX-B', 0, 0);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = 'rgba(42, 24, 12, 0.20)';
  ctx.lineWidth = 1.4;
  ctx.translate(w * 0.87, h * 0.18);
  ctx.rotate(0.18);
  // tiny tally mark doodle
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 6, 0);
    ctx.lineTo(i * 6, 16);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-2, 14);
  ctx.lineTo(22, 3);
  ctx.stroke();
  ctx.restore();

  // Fine scattered desk scratches
  for (let i = 0; i < 95; i++) {
    const sx = rng() * w;
    const sy = rng() * h;
    const len = 8 + rng() * 38;
    const ang = (rng() - 0.5) * 1.4;
    const ex = sx + Math.cos(ang) * len;
    const ey = sy + Math.sin(ang) * len;
    ctx.strokeStyle = rng() > 0.45 ? 'rgba(225, 190, 140, 0.14)' : 'rgba(40, 20, 8, 0.16)';
    ctx.lineWidth = 0.7 + rng() * 0.9;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    bctx.strokeStyle = 'rgba(85, 85, 85, 0.35)';
    bctx.beginPath();
    bctx.moveTo(sx, sy);
    bctx.lineTo(ex, ey);
    bctx.stroke();
  }

  // Subtle dark border wear vignette around desk edge
  const edgeVig = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.30, w * 0.5, h * 0.5, w * 0.62);
  edgeVig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  edgeVig.addColorStop(1, 'rgba(26, 12, 4, 0.28)');
  ctx.fillStyle = edgeVig;
  ctx.fillRect(0, 0, w, h);

  // Chalk dust specks near upper edge
  for (let i = 0; i < 120; i++) {
    const cx = rng() * w;
    const cy = rng() * h;
    const r = 0.6 + rng() * 1.6;
    ctx.fillStyle = `rgba(243, 237, 224, ${(0.015 + rng() * 0.035).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = 2;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = 2;

  return {
    map,
    roughnessMap,
    bumpMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      bumpMap.dispose();
    },
  };
}

/**
 * Classic Indian classroom terrazzo / mosaic floor tiles texture.
 */
export function createFloorTexture(): THREE.CanvasTexture {
  const size = 512;
  const rng = seededRandom(88421);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#a8a296';
  ctx.fillRect(0, 0, size, size);

  // Tile grid 2×2
  ctx.strokeStyle = 'rgba(72, 68, 60, 0.42)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size * 0.5 - 4, size * 0.5 - 4);
  ctx.strokeRect(size * 0.5 + 2, 2, size * 0.5 - 4, size * 0.5 - 4);
  ctx.strokeRect(2, size * 0.5 + 2, size * 0.5 - 4, size * 0.5 - 4);
  ctx.strokeRect(size * 0.5 + 2, size * 0.5 + 2, size * 0.5 - 4, size * 0.5 - 4);

  // Terrazzo stone chips
  const chipColors = ['#d8d1c2', '#6f6a60', '#c49f7d', '#8c887d', '#545049', '#e5dfd2'];
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = chipColors[Math.floor(rng() * chipColors.length)]!;
    const x = rng() * size;
    const y = rng() * size;
    const r = 1 + rng() * 3.4;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 9);
  return tex;
}

/**
 * Procedural wrapped barrel label texture for each of the 12 iconic school pens.
 */
export function createPenBarrelTexture(pen: PenDefinition): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const v = pen.visual;
  ctx.fillStyle = v.barrelColor;
  ctx.fillRect(0, 0, w, h);

  // Subtle brushed streaks for metallic stainless steel pens (P-Vector)
  if (v.barrelMetalness > 0.65) {
    for (let i = 0; i < 160; i++) {
      const y = Math.random() * h;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.10)' : 'rgba(20,25,30,0.09)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  }

  // Fine authentic pen collar pinstripes (NOT thick whiteboard-marker stripes!)
  if (v.barrelSecondary) {
    ctx.fillStyle = v.barrelSecondary;
    ctx.fillRect(0, h * 0.04, w, h * 0.025);
    ctx.fillRect(0, h * 0.935, w, h * 0.02);
  }
  ctx.fillStyle = v.accentColor;
  ctx.fillRect(0, h * 0.075, w, h * 0.012);

  // Writo-Meter signature delicate measurement ticks
  if (v.hasMeterTicks) {
    ctx.fillStyle = 'rgba(18, 42, 92, 0.72)';
    for (let i = 0; i < 16; i++) {
      const y = h * 0.14 + i * (h * 0.045);
      const len = i % 4 === 0 ? 34 : 18;
      ctx.fillRect(w * 0.08, y, len, 1.8);
      ctx.fillRect(w * 0.58, y, len, 1.8);
    }
  }

  // Crisp, fine ballpoint-style label repeated at 4 angles so it reads cleanly from above
  const textColor = isLightHex(v.barrelColor) ? (v.barrelSecondary ?? '#173672') : '#f3ede0';
  ctx.fillStyle = textColor;
  ctx.font = '600 22px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const cx of [w * 0.125, w * 0.375, w * 0.625, w * 0.875]) {
    ctx.save();
    ctx.translate(cx, h * 0.50);
    ctx.rotate(-Math.PI * 0.5);
    ctx.fillText(v.barrelPrint, 0, 0);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return 0.299 * r + 0.587 * g + 0.114 * b > 145;
}
