import * as THREE from 'three';
import type { PenDefinition } from '@/data/pens';
import type { ArenaId } from '@/engine/physics/types';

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
 * Dispatcher building arena-specific PBR surface textures while keeping Classic Wood untouched.
 */
export function createArenaDeskTextures(arenaId: ArenaId, isPartyDesk: boolean): DeskTextureSet {
  switch (arenaId) {
    case 'glass-table':
      return createGlassTableTextures(isPartyDesk);
    case 'rough-bench':
      return createRoughBenchTextures(isPartyDesk);
    case 'notebook-paper':
      return createNotebookPaperTextures(isPartyDesk);
    case 'tilted-desk':
      return createTiltedDeskTextures(isPartyDesk);
    case 'classic-wood':
    default:
      return createDeskTextures(isPartyDesk);
  }
}

function createGlassTableTextures(isPartyDesk: boolean): DeskTextureSet {
  const w = isPartyDesk ? 1280 : 1024;
  const h = isPartyDesk ? 768 : 640;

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

  // Cool tempered glass tint gradient
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#c6e4e8');
  grad.addColorStop(0.45, '#d9eef1');
  grad.addColorStop(0.8, '#b5d6dc');
  grad.addColorStop(1, '#9fc8cf');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle diagonal window sheen bands across the tabletop
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.beginPath();
  ctx.moveTo(w * 0.14, 0);
  ctx.lineTo(w * 0.28, 0);
  ctx.lineTo(w * 0.04, h);
  ctx.lineTo(-w * 0.06, h);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.beginPath();
  ctx.moveTo(w * 0.34, 0);
  ctx.lineTo(w * 0.39, 0);
  ctx.lineTo(w * 0.15, h);
  ctx.lineTo(w * 0.10, h);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.beginPath();
  ctx.moveTo(w * 0.72, 0);
  ctx.lineTo(w * 0.85, 0);
  ctx.lineTo(w * 0.58, h);
  ctx.lineTo(w * 0.45, h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Subtle frosted inner frame band + crisp beveled border highlight
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.strokeStyle = 'rgba(54, 118, 128, 0.32)';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, w - 40, h - 40);

  // Subtle center watermark rings so pens moving on clear glass show speed unmistakably
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, Math.min(w, h) * 0.16, 0, Math.PI * 2);
  ctx.stroke();

  // Mirror-smooth roughness map (very glossy center, lightly frosted perimeter)
  rctx.fillStyle = '#1d1d1d';
  rctx.fillRect(0, 0, w, h);
  rctx.strokeStyle = '#686868';
  rctx.lineWidth = 24;
  rctx.strokeRect(0, 0, w, h);

  // Flat smooth glass bump
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, w, h);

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

function createRoughBenchTextures(isPartyDesk: boolean): DeskTextureSet {
  const w = isPartyDesk ? 1280 : 1024;
  const h = isPartyDesk ? 768 : 640;
  const rng = seededRandom(774109);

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

  ctx.fillStyle = '#61442d';
  ctx.fillRect(0, 0, w, h);
  rctx.fillStyle = '#dadada'; // very matte rough aged wood
  rctx.fillRect(0, 0, w, h);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, w, h);

  const plankCount = isPartyDesk ? 4 : 3;
  const plankH = h / plankCount;
  const tones = ['#694a31', '#5a3d27', '#63462f', '#523824'];

  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankH;
    ctx.fillStyle = tones[p % tones.length]!;
    ctx.fillRect(0, y0, w, plankH);

    // Coarse rough wood fibers & heavy dark grain
    for (let i = 0; i < 260; i++) {
      const gy = y0 + rng() * plankH;
      const dark = rng() > 0.28;
      ctx.strokeStyle = dark
        ? `rgba(28, 16, 7, ${(0.1 + rng() * 0.18).toFixed(3)})`
        : `rgba(148, 114, 78, ${(0.05 + rng() * 0.1).toFixed(3)})`;
      ctx.lineWidth = 1.2 + rng() * 3.0;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      const amp = 2 + rng() * 7;
      const freq = 0.006 + rng() * 0.012;
      const phase = rng() * Math.PI * 2;
      for (let x = 0; x <= w; x += 36) {
        ctx.lineTo(x, gy + Math.sin(x * freq + phase) * amp);
      }
      ctx.stroke();

      bctx.strokeStyle = dark ? 'rgba(65,65,65,0.45)' : 'rgba(175,175,175,0.34)';
      bctx.lineWidth = ctx.lineWidth;
      bctx.stroke();
    }

    // Thick rough plank seam
    if (p > 0) {
      ctx.fillStyle = 'rgba(18, 9, 4, 0.78)';
      ctx.fillRect(0, y0 - 2.5, w, 5);
      bctx.fillStyle = 'rgba(10, 10, 10, 0.95)';
      bctx.fillRect(0, y0 - 3, w, 6);
    }
  }

  // Deep etched school-bench scratches & carved gouges
  for (let i = 0; i < 210; i++) {
    const sx = rng() * w;
    const sy = rng() * h;
    const len = 14 + rng() * 68;
    const ang = (rng() - 0.5) * 1.1;
    const ex = sx + Math.cos(ang) * len;
    const ey = sy + Math.sin(ang) * len;
    ctx.strokeStyle = rng() > 0.5 ? 'rgba(202, 165, 118, 0.24)' : 'rgba(22, 11, 4, 0.34)';
    ctx.lineWidth = 1.0 + rng() * 1.8;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    bctx.strokeStyle = 'rgba(30, 30, 30, 0.65)';
    bctx.lineWidth = ctx.lineWidth;
    bctx.stroke();
  }

  // Weathered matte grain stipple
  for (let i = 0; i < 1800; i++) {
    const x = rng() * w;
    const y = rng() * h;
    ctx.fillStyle = rng() > 0.5 ? 'rgba(24, 14, 6, 0.16)' : 'rgba(160, 128, 92, 0.10)';
    ctx.fillRect(x, y, 2 + rng() * 3, 1.5);
  }

  // Dark aged border vignette
  const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.24, w * 0.5, h * 0.5, w * 0.62);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(14,8,3,0.42)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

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

function createNotebookPaperTextures(isPartyDesk: boolean): DeskTextureSet {
  const w = isPartyDesk ? 1280 : 1024;
  const h = isPartyDesk ? 768 : 640;
  const rng = seededRandom(551029);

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

  // Warm wooden desk margin peeking around the large open notebook
  ctx.fillStyle = '#8b5f3a';
  ctx.fillRect(0, 0, w, h);
  rctx.fillStyle = '#bcbcbc';
  rctx.fillRect(0, 0, w, h);
  bctx.fillStyle = '#787878';
  bctx.fillRect(0, 0, w, h);

  const padX = Math.round(w * 0.045);
  const padY = Math.round(h * 0.055);
  const nbW = w - padX * 2;
  const nbH = h - padY * 2;
  const midX = w * 0.5;

  // Notebook drop shadow onto desk
  ctx.fillStyle = 'rgba(20, 12, 5, 0.36)';
  ctx.fillRect(padX + 6, padY + 8, nbW, nbH);

  // Subtle hard cover border peeking out under pages
  ctx.fillStyle = '#335344';
  ctx.fillRect(padX - 6, padY - 5, nbW + 12, nbH + 10);

  // Cream ruled pages (slightly warmer near edges)
  ctx.fillStyle = '#f6f1e3';
  ctx.fillRect(padX, padY, nbW, nbH);

  // Paper fiber bump & roughness
  rctx.fillStyle = '#d4d4d4';
  rctx.fillRect(padX, padY, nbW, nbH);
  bctx.fillStyle = '#888888';
  bctx.fillRect(padX, padY, nbW, nbH);

  // Faint horizontal cyan ruled lines across both pages
  const lineStep = Math.max(22, Math.round(nbH / 20));
  ctx.strokeStyle = 'rgba(116, 162, 204, 0.62)';
  ctx.lineWidth = 1.25;
  for (let y = padY + lineStep * 2; y < padY + nbH - 12; y += lineStep) {
    ctx.beginPath();
    ctx.moveTo(padX + 6, y);
    ctx.lineTo(midX - 6, y);
    ctx.moveTo(midX + 6, y);
    ctx.lineTo(padX + nbW - 6, y);
    ctx.stroke();
  }

  // Double red margin lines on top header + left side of each page
  ctx.strokeStyle = 'rgba(204, 86, 86, 0.72)';
  ctx.lineWidth = 1.8;
  // Header double rule
  const hdrY = padY + lineStep * 1.45;
  ctx.beginPath();
  ctx.moveTo(padX + 6, hdrY);
  ctx.lineTo(padX + nbW - 6, hdrY);
  ctx.moveTo(padX + 6, hdrY + 4);
  ctx.lineTo(padX + nbW - 6, hdrY + 4);
  // Left page vertical margin
  ctx.moveTo(padX + 62, padY + 4);
  ctx.lineTo(padX + 62, padY + nbH - 4);
  // Right page vertical margin
  ctx.moveTo(midX + 58, padY + 4);
  ctx.lineTo(midX + 58, padY + nbH - 4);
  ctx.stroke();

  // Center binding gutter shadow & subtle staple stitches
  const spineGrad = ctx.createLinearGradient(midX - 38, 0, midX + 38, 0);
  spineGrad.addColorStop(0, 'rgba(90, 72, 48, 0)');
  spineGrad.addColorStop(0.45, 'rgba(72, 56, 36, 0.16)');
  spineGrad.addColorStop(0.5, 'rgba(42, 30, 16, 0.42)');
  spineGrad.addColorStop(0.55, 'rgba(72, 56, 36, 0.16)');
  spineGrad.addColorStop(1, 'rgba(90, 72, 48, 0)');
  ctx.fillStyle = spineGrad;
  ctx.fillRect(midX - 38, padY, 76, nbH);

  // Small metal staples along center fold
  ctx.fillStyle = '#9ba5ad';
  for (const frac of [0.22, 0.5, 0.78]) {
    ctx.fillRect(midX - 2, padY + nbH * frac - 9, 4, 18);
  }

  // Tiny authentic corner date box & faint pen-fight tally doodle
  ctx.strokeStyle = 'rgba(116, 162, 204, 0.7)';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(padX + nbW - 115, padY + 10, 96, 22);
  ctx.fillStyle = 'rgba(27, 54, 104, 0.42)';
  ctx.font = 'italic 13px Georgia, serif';
  ctx.fillText('Date: ___/___', padX + nbW - 108, padY + 25);

  ctx.fillStyle = 'rgba(27, 54, 104, 0.25)';
  ctx.font = 'italic 18px Georgia, serif';
  ctx.fillText('Pg. 42', padX + 18, padY + 28);

  // Soft paper speckles for tactile feel
  for (let i = 0; i < 1100; i++) {
    const x = padX + rng() * nbW;
    const y = padY + rng() * nbH;
    ctx.fillStyle = 'rgba(120, 100, 70, 0.045)';
    ctx.fillRect(x, y, 2, 2);
    bctx.fillStyle = rng() > 0.5 ? 'rgba(148,148,148,0.16)' : 'rgba(115,115,115,0.16)';
    bctx.fillRect(x, y, 2, 2);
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

function createTiltedDeskTextures(isPartyDesk: boolean): DeskTextureSet {
  const base = createDeskTextures(isPartyDesk);
  const srcCanvas = base.map.image as HTMLCanvasElement;
  const ctx = srcCanvas.getContext('2d')!;
  const w = srcCanvas.width;
  const h = srcCanvas.height;

  // Subtle downhill slope tint (slightly brighter high left, darker low right)
  const slopeGrad = ctx.createLinearGradient(0, 0, w, 0);
  slopeGrad.addColorStop(0, 'rgba(255, 244, 214, 0.12)');
  slopeGrad.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
  slopeGrad.addColorStop(1, 'rgba(32, 16, 4, 0.22)');
  ctx.fillStyle = slopeGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle chalk downhill chevron arrows near top and bottom margins so gravity direction is unmistakable
  ctx.save();
  ctx.strokeStyle = 'rgba(247, 238, 212, 0.42)';
  ctx.fillStyle = 'rgba(247, 238, 212, 0.48)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const ry of [h * 0.12, h * 0.88]) {
    for (let i = 0; i < 4; i++) {
      const cx = w * 0.22 + i * (w * 0.18);
      ctx.beginPath();
      ctx.moveTo(cx - 12, ry - 11);
      ctx.lineTo(cx + 4, ry);
      ctx.lineTo(cx - 12, ry + 11);
      ctx.stroke();
    }
    ctx.font = 'bold 16px Inter, sans-serif';
    ctx.fillText('SLOPE', w * 0.81, ry + 5);
  }
  ctx.restore();

  base.map.needsUpdate = true;
  return base;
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
