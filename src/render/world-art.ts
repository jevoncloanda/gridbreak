/// <reference lib="dom" />

import type { Cover, Decor, FloorKind, GroundKind, Rect, Tree } from '../engine/data/structures';
import { CELL, CURB_WIDTH, hash4, type Road, type Structure, type World } from '../engine/worldgen';
import type { Assets, Sprite } from './assets';

/*
 * Procedural art for the streamed world, painted in world coordinates. `paintWorld`
 * draws everything that touches one rectangle, so 512 px chunks can be baked on demand
 * and still meet seamlessly: all variation comes from coordinate hashes, never from a
 * per-chunk random sequence.
 *
 * Palette: muted daylight matte. Sun from the top-left, so every cast shadow falls
 * down and to the right. Tree canopies are not baked; the canvas draws them per frame
 * so they can fade when someone walks underneath.
 */

type Ctx = CanvasRenderingContext2D;

/*
 * Surface grain: four tiny seeded noise tiles, built once and reused as repeating patterns.
 * Patterns live in user space, so they stay anchored to world coordinates and meet across
 * chunk seams. Baked into chunks only; nothing here runs per frame.
 */
type Grain = 'aggregate' | 'speckle' | 'woodgrain' | 'slab';
const GRAIN_SIZE = 128;
const grainTiles = new Map<Grain, HTMLCanvasElement>();
const grainPatterns = new WeakMap<Ctx, Map<Grain, CanvasPattern | null>>();

function grainTile(kind: Grain): HTMLCanvasElement | undefined {
  const cached = grainTiles.get(kind);
  if (cached) return cached;
  if (typeof document === 'undefined') return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = GRAIN_SIZE;
  const g = canvas.getContext('2d');
  if (!g) return undefined;
  const image = g.createImageData(GRAIN_SIZE, GRAIN_SIZE);
  const data = image.data;
  const salt = kind === 'aggregate' ? 3 : kind === 'speckle' ? 5 : kind === 'woodgrain' ? 7 : 11;
  for (let y = 0; y < GRAIN_SIZE; y++) for (let x = 0; x < GRAIN_SIZE; x++) {
    const i = (y * GRAIN_SIZE + x) * 4;
    const h = hash4(x, y, salt, 0x6a1);
    let light = 0, alpha = 0;
    if (kind === 'aggregate') {
      // Asphalt: dense dark and pale stones.
      if (h < 0.16) { light = 20; alpha = 70; } else if (h > 0.9) { light = 235; alpha = 46; }
    } else if (kind === 'speckle' || kind === 'slab') {
      // Concrete: sparser speckle; slabs also get faint broad mottling.
      if (h < 0.06) { light = 30; alpha = 60; } else if (h > 0.96) { light = 240; alpha = 40; }
      if (kind === 'slab' && !alpha) {
        const m = hash4(x >> 4, y >> 4, salt, 0x6a2);
        light = m < 0.5 ? 40 : 230; alpha = 10;
      }
    } else {
      // Wood: horizontal grain streaks that wander slightly.
      const wave = Math.sin((x + hash4(y >> 3, 0, salt, 0x6a3) * 40) * 0.09) * 1.2;
      const line = (y + wave) % 6;
      if (line < 0.9) { light = 30; alpha = 46 + h * 30; } else if (h > 0.97) { light = 20; alpha = 50; }
    }
    data[i] = data[i + 1] = data[i + 2] = light;
    data[i + 3] = alpha;
  }
  g.putImageData(image, 0, 0);
  grainTiles.set(kind, canvas);
  return canvas;
}

function grain(ctx: Ctx, kind: Grain): CanvasPattern | null {
  let map = grainPatterns.get(ctx);
  if (!map) grainPatterns.set(ctx, map = new Map());
  if (map.has(kind)) return map.get(kind)!;
  const tile = grainTile(kind);
  const pattern = tile ? ctx.createPattern(tile, 'repeat') : null;
  map.set(kind, pattern);
  return pattern;
}

/** Fills `r` with a grain pattern at the given strength. */
function grainRect(ctx: Ctx, kind: Grain, r: Rect, alpha: number): void {
  const pattern = grain(ctx, kind);
  if (!pattern) return;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = pattern;
  ctx.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
  ctx.globalAlpha = 1;
}

/**
 * Wall-edge ambient occlusion: two soft dark strokes around each wall (16 then 8 units wide)
 * leave a tight 4-8 unit contact band on the floor once the wall itself is drawn on top.
 */
function occlusion(ctx: Ctx, rects: readonly Rect[], strong: number): void {
  if (!rects.length) return;
  ctx.lineJoin = 'round';
  for (const [width, alpha] of [[16, strong * 0.45], [8, strong]] as const) {
    ctx.lineWidth = width;
    ctx.strokeStyle = `rgba(18, 16, 12, ${alpha})`;
    ctx.beginPath();
    for (const r of rects) ctx.rect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    ctx.stroke();
  }
}

/** Faint hairline cracks scattered along a street, from coordinate hashes. */
function roadCracks(ctx: Ctx, r: Road): void {
  const dx = r.bx - r.ax, dy = r.by - r.ay, length = Math.hypot(dx, dy);
  if (length < 1) return;
  const ux = dx / length, uy = dy / length, half = r.width / 2 - 14;
  ctx.beginPath();
  for (let s = 60; s < length; s += 170) {
    const h = hash(Math.round(r.ax + ux * s), Math.round(r.ay + uy * s), 91);
    if (h < 0.45) continue;
    const off = (h - 0.7) * 2 * half;
    let x = r.ax + ux * s - uy * off, y = r.ay + uy * s + ux * off;
    ctx.moveTo(x, y);
    for (let k = 0; k < 4; k++) {
      const a = Math.atan2(uy, ux) + (hash(k, s, h * 1000) - 0.5) * 2.2;
      x += Math.cos(a) * 16; y += Math.sin(a) * 16;
      ctx.lineTo(x, y);
    }
  }
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(30, 30, 30, 0.32)';
  ctx.stroke();
}

/** Light top-left and dark bottom-right bevel per tile, reading as shallow grout channels. */
function tileBevels(ctx: Ctx, r: Rect, size: number): void {
  ctx.beginPath();
  for (let y = r.y0; y < r.y1; y += size) for (let x = r.x0; x < r.x1; x += size) {
    ctx.moveTo(x + 1.5, y + size - 1.5); ctx.lineTo(x + 1.5, y + 1.5); ctx.lineTo(x + size - 1.5, y + 1.5);
  }
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.stroke();
  ctx.beginPath();
  for (let y = r.y0; y < r.y1; y += size) for (let x = r.x0; x < r.x1; x += size) {
    ctx.moveTo(x + size - 1.5, y + 1.5); ctx.lineTo(x + size - 1.5, y + size - 1.5); ctx.lineTo(x + 1.5, y + size - 1.5);
  }
  ctx.strokeStyle = 'rgba(40, 44, 44, 0.18)';
  ctx.stroke();
}

export const PALETTE = {
  grass: '#7b8757', grassDark: '#6c784b', grassLight: '#8b9765',
  dirt: '#b7a17b', dirtDark: '#a48d68', lawn: '#86955e',
  asphalt: '#5d6064', asphaltLight: '#6a6d70', lane: '#e3d6a4', curb: '#cfcac0', sidewalk: '#b9b5ab', joint: '#a19d93',
  concrete: '#a9a69f', wood: '#b07c4b', woodDark: '#8f6139', tile: '#d2d5d0', tileAlt: '#bcc3c1', grout: '#a7aeac',
  carpet: '#8a7378', carpetAlt: '#7a8794',
  wallSide: '#8c857a', wallTop: '#ebe5d8', wallLine: '#4a453e',
  shadow: 'rgba(28, 30, 24, 0.3)',
  fence: '#5e5446', fenceRail: '#8a7f6f',
  tree: '#4d6034', treeLight: '#617648', treeDark: '#3f4f2a',
} as const;

/** Cast-shadow offset from the top-left sun. */
const SUN = { x: 10, y: 13 } as const;

const intersects = (r: Rect, view: Rect, pad = 0) =>
  r.x1 + pad > view.x0 && r.x0 - pad < view.x1 && r.y1 + pad > view.y0 && r.y0 - pad < view.y1;

/** Integer hash in [0, 1) for stable per-feature variation. */
function hash(a: number, b = 0, c = 0): number {
  return hash4(a, b, c, 0x51ab);
}

const rect = (x0: number, y0: number, x1: number, y1: number): Rect => ({ x0, y0, x1, y1 });
const fillRect = (ctx: Ctx, r: Rect) => ctx.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);

/** Grass with hashed tufts on a 128-unit lattice, so any rectangle paints the same blobs. */
function ground(ctx: Ctx, view: Rect, seed: number): void {
  ctx.fillStyle = PALETTE.grass;
  fillRect(ctx, view);
  const G = 128;
  for (let gy = Math.floor((view.y0 - 40) / G); gy <= Math.floor((view.y1 + 40) / G); gy++) {
    for (let gx = Math.floor((view.x0 - 40) / G); gx <= Math.floor((view.x1 + 40) / G); gx++) {
      for (let k = 0; k < 3; k++) {
        const h = hash4(seed, gx, gy, k + 11);
        const x = (gx + hash4(seed, gx, gy, k + 21)) * G, y = (gy + hash4(seed, gx, gy, k + 31)) * G, r = 6 + h * 26;
        ctx.globalAlpha = 0.25 + hash4(seed, gx, gy, k + 41) * 0.35;
        ctx.fillStyle = h < 0.5 ? PALETTE.grassDark : PALETTE.grassLight;
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * 0.7, (x * 0.01) % Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.globalAlpha = 1;
}

/** Ground patch under an open site: a dusty yard, a mown lawn or a parking lot. */
function sitePatch(ctx: Ctx, kind: GroundKind, r: Rect): void {
  const pad = 30;
  const patch = rect(r.x0 - pad, r.y0 - pad, r.x1 + pad, r.y1 + pad);
  ctx.fillStyle = kind === 'dirt' ? PALETTE.dirt : kind === 'lawn' ? PALETTE.lawn : PALETTE.asphalt;
  roundRect(ctx, patch, 26);
  ctx.fill();
  if (kind === 'dirt') {
    ctx.fillStyle = PALETTE.dirtDark;
    for (let y = patch.y0; y < patch.y1; y += 24) for (let x = patch.x0; x < patch.x1; x += 24) {
      const h = hash(x, y, 7);
      if (h < 0.5) continue;
      ctx.globalAlpha = 0.25 + h * 0.3;
      ctx.fillRect(x + h * 18, y + hash(y, x) * 18, 2 + h * 4, 2 + h * 3);
    }
    ctx.globalAlpha = 1;
  } else if (kind === 'asphalt') {
    ctx.strokeStyle = PALETTE.curb;
    ctx.lineWidth = 5;
    roundRect(ctx, patch, 26);
    ctx.stroke();
  }
}

/** Streets (sidewalk, curb, asphalt, centre dashes) and dirt paths as stroked polylines. */
function roads(ctx: Ctx, list: readonly Road[]): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const line = (r: Road) => { ctx.beginPath(); ctx.moveTo(r.ax, r.ay); ctx.lineTo(r.bx, r.by); };
  // Layered passes so junctions blend: dirt and sidewalks first, then curbs, asphalt, paint.
  for (const r of list) if (r.kind === 'dirt') {
    line(r); ctx.strokeStyle = PALETTE.dirtDark; ctx.lineWidth = r.width + 10; ctx.stroke();
    line(r); ctx.strokeStyle = PALETTE.dirt; ctx.lineWidth = r.width; ctx.stroke();
  }
  for (const r of list) if (r.kind === 'street') { line(r); ctx.strokeStyle = PALETTE.sidewalk; ctx.lineWidth = r.width + 120; ctx.stroke(); }
  const speckle = grain(ctx, 'speckle'), aggregate = grain(ctx, 'aggregate');
  if (speckle) {
    ctx.globalAlpha = 0.55;
    for (const r of list) if (r.kind === 'street') { line(r); ctx.strokeStyle = speckle; ctx.lineWidth = r.width + 120; ctx.stroke(); }
    ctx.globalAlpha = 1;
  }
  for (const r of list) if (r.kind === 'street') { line(r); ctx.strokeStyle = PALETTE.curb; ctx.lineWidth = r.width + CURB_WIDTH * 2; ctx.stroke(); }
  for (const r of list) if (r.kind === 'street') { line(r); ctx.strokeStyle = PALETTE.asphalt; ctx.lineWidth = r.width; ctx.stroke(); }
  if (aggregate) {
    ctx.globalAlpha = 0.6;
    for (const r of list) if (r.kind === 'street') { line(r); ctx.strokeStyle = aggregate; ctx.lineWidth = r.width; ctx.stroke(); }
    ctx.globalAlpha = 1;
  }
  ctx.lineCap = 'butt';
  for (const r of list) if (r.kind === 'street') roadCracks(ctx, r);
  ctx.lineCap = 'round';
  ctx.setLineDash([60, 60]);
  for (const r of list) if (r.kind === 'street') {
    line(r); ctx.strokeStyle = PALETTE.lane; ctx.globalAlpha = 0.75; ctx.lineWidth = 6; ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

function floor(ctx: Ctx, kind: FloorKind, r: Rect, seed: number): void {
  ctx.save();
  try {
    ctx.beginPath();
    ctx.rect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    ctx.clip();
    switch (kind) {
      case 'wood': {
        // Staggered oak planks with per-plank tone.
        const plank = 18;
        for (let y = r.y0, row = 0; y < r.y1; y += plank, row++) {
          let x = r.x0 - hash(seed, row) * 120;
          for (let k = 0; x < r.x1; k++) {
            const length = 90 + hash(seed, row, k) * 90, tone = hash(row, k, seed);
            ctx.fillStyle = tone < 0.33 ? PALETTE.woodDark : tone < 0.66 ? PALETTE.wood : '#bb875a';
            ctx.fillRect(x, y, length - 2, plank - 2);
            x += length;
          }
        }
        grainRect(ctx, 'woodgrain', r, 0.7);
        break;
      }
      case 'tile': {
        const size = 40;
        ctx.fillStyle = PALETTE.grout;
        ctx.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
        for (let y = r.y0, j = 0; y < r.y1; y += size, j++) for (let x = r.x0, i = 0; x < r.x1; x += size, i++) {
          ctx.fillStyle = (i + j) % 2 ? PALETTE.tile : PALETTE.tileAlt;
          ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
        }
        tileBevels(ctx, r, size);
        break;
      }
      case 'concrete': {
        ctx.fillStyle = PALETTE.concrete;
        ctx.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
        ctx.strokeStyle = 'rgba(80, 78, 72, 0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let x = r.x0 + 140; x < r.x1; x += 140) { ctx.moveTo(x, r.y0); ctx.lineTo(x, r.y1); }
        for (let y = r.y0 + 140; y < r.y1; y += 140) { ctx.moveTo(r.x0, y); ctx.lineTo(r.x1, y); }
        ctx.stroke();
        ctx.fillStyle = 'rgba(40, 38, 34, 0.14)';
        for (let i = 0; i < 6; i++) {
          ctx.beginPath();
          ctx.ellipse(r.x0 + hash(seed, i) * (r.x1 - r.x0), r.y0 + hash(i, seed) * (r.y1 - r.y0), 20 + hash(seed, i, 1) * 40, 14 + hash(seed, i, 2) * 26, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        grainRect(ctx, 'slab', r, 0.85);
        break;
      }
      case 'carpet': {
        ctx.fillStyle = hash(seed) < 0.5 ? PALETTE.carpet : PALETTE.carpetAlt;
        ctx.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
        for (let y = r.y0; y < r.y1; y += 8) ctx.fillRect(r.x0, y, r.x1 - r.x0, 3);
        break;
      }
      case 'sterile': {
        const size = 40;
        ctx.fillStyle = '#9db8b4';
        ctx.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
        for (let y = r.y0, j = 0; y < r.y1; y += size, j++) for (let x = r.x0, i = 0; x < r.x1; x += size, i++) {
          ctx.fillStyle = (i + j) % 2 ? '#d7e7e4' : '#c6dbd7';
          ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
        }
        tileBevels(ctx, r, size);
        break;
      }
      case 'slate': {
        const size = 44;
        ctx.fillStyle = '#68737d';
        ctx.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
        for (let y = r.y0, j = 0; y < r.y1; y += size, j++) for (let x = r.x0, i = 0; x < r.x1; x += size, i++) {
          ctx.fillStyle = (i + j) % 2 ? '#98a4af' : '#8894a0';
          ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
        }
        tileBevels(ctx, r, size);
        break;
      }
    }
  } finally {
    ctx.restore();
  }
}

function roundRect(ctx: Ctx, r: Rect, radius: number): void {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0, radius);
  else ctx.rect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
}

function shadowOf(ctx: Ctx, r: Rect, height: number, radius = 3): void {
  const k = height / 30;
  roundRect(ctx, rect(r.x0 + SUN.x * k, r.y0 + SUN.y * k, r.x1 + SUN.x * k, r.y1 + SUN.y * k), radius);
  ctx.fill();
}

function decorPiece(ctx: Ctx, d: Decor): void {
  const r = d.rect, w = r.x1 - r.x0, h = r.y1 - r.y0;
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(40, 36, 30, 0.55)';
  switch (d.kind) {
    case 'rug':
      ctx.fillStyle = '#8f4f3e';
      roundRect(ctx, r, 6); ctx.fill();
      ctx.strokeStyle = '#d9c39a'; ctx.lineWidth = 3;
      roundRect(ctx, rect(r.x0 + 10, r.y0 + 10, r.x1 - 10, r.y1 - 10), 4); ctx.stroke();
      return;
    case 'bed':
      ctx.fillStyle = '#6f5a46'; roundRect(ctx, r, 4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e8e2d4'; roundRect(ctx, rect(r.x0 + 6, r.y0 + 6, r.x1 - 6, r.y1 - 6), 3); ctx.fill();
      ctx.fillStyle = '#7d93a6'; ctx.fillRect(r.x0 + 6, r.y0 + h * 0.38, w - 12, h * 0.56);
      ctx.fillStyle = '#f6f2e8';
      roundRect(ctx, rect(r.x0 + 12, r.y0 + 10, r.x0 + w / 2 - 4, r.y0 + h * 0.3), 4); ctx.fill();
      roundRect(ctx, rect(r.x0 + w / 2 + 4, r.y0 + 10, r.x1 - 12, r.y0 + h * 0.3), 4); ctx.fill();
      return;
    case 'sofa':
      ctx.fillStyle = '#5f6b4f'; roundRect(ctx, r, 8); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#738061'; roundRect(ctx, rect(r.x0 + 10, r.y0 + 8, r.x1 - 4, r.y1 - 8), 5); ctx.fill();
      return;
    case 'chair':
      ctx.fillStyle = '#7a5434'; roundRect(ctx, r, 3); ctx.fill(); ctx.stroke();
      return;
    case 'nightstand': case 'cabinet':
      ctx.fillStyle = d.kind === 'cabinet' ? '#7c858c' : '#7a5434'; roundRect(ctx, r, 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.beginPath();
      for (let y = r.y0 + h / 3; y < r.y1 - 2; y += h / 3) { ctx.moveTo(r.x0 + 4, y); ctx.lineTo(r.x1 - 4, y); }
      ctx.stroke();
      return;
    case 'shelf': case 'bench':
      ctx.fillStyle = d.kind === 'bench' ? '#6d6458' : '#8a6a48'; roundRect(ctx, r, 2); ctx.fill(); ctx.stroke();
      for (let i = 0; i < 6; i++) {
        const along = w > h, t = (i + 0.5) / 6, s = Math.min(w, h) * 0.55;
        ctx.fillStyle = ['#c0533f', '#d6b45a', '#5b7a9a', '#e3ded2'][Math.floor(hash(r.x0, r.y0, i) * 4)];
        const cx = along ? r.x0 + w * t : r.x0 + w / 2, cy = along ? r.y0 + h / 2 : r.y0 + h * t;
        ctx.fillRect(cx - s / 2, cy - s / 2, s, s);
      }
      return;
    case 'stove': case 'fridge':
      ctx.fillStyle = d.kind === 'fridge' ? '#e6e8e6' : '#d4d6d4'; roundRect(ctx, r, 3); ctx.fill(); ctx.stroke();
      if (d.kind === 'stove') {
        ctx.fillStyle = '#3d3f42';
        for (const [fx, fy] of [[0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]]) {
          ctx.beginPath(); ctx.arc(r.x0 + w * fx, r.y0 + h * fy, Math.min(w, h) * 0.14, 0, Math.PI * 2); ctx.fill();
        }
      }
      return;
    case 'desk':
      ctx.fillStyle = '#8a6a48'; roundRect(ctx, r, 2); ctx.fill(); ctx.stroke();
      return;
    case 'parking': {
      // Painted bay lines across the row, every 95 units.
      ctx.strokeStyle = 'rgba(230, 224, 200, 0.7)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      const along = w > h;
      for (let t = along ? r.x0 : r.y0; t <= (along ? r.x1 : r.y1); t += 95) {
        if (along) { ctx.moveTo(t, r.y0); ctx.lineTo(t, r.y1); } else { ctx.moveTo(r.x0, t); ctx.lineTo(r.x1, t); }
      }
      ctx.stroke();
      return;
    }
    case 'medcross': {
      const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
      const arm = Math.min(w, h) * 0.42, thick = arm * 0.48;
      ctx.fillStyle = 'rgba(210, 56, 72, 0.72)';
      ctx.fillRect(cx - thick / 2, cy - arm, thick, arm * 2);
      ctx.fillRect(cx - arm, cy - thick / 2, arm * 2, thick);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, arm * 1.18, 0, Math.PI * 2);
      ctx.stroke();
      return;
    }
    case 'cellbars': {
      ctx.fillStyle = '#384049';
      ctx.fillRect(r.x0, r.y0, w, h);
      ctx.strokeStyle = '#1b2026';
      ctx.lineWidth = 2;
      ctx.strokeRect(r.x0, r.y0, w, h);
      ctx.fillStyle = '#9aa5b0';
      const along = w >= h;
      const step = 22;
      if (along) {
        for (let x = r.x0 + 10; x < r.x1 - 6; x += step) ctx.fillRect(x, r.y0 + 3, 5, h - 6);
      } else {
        for (let y = r.y0 + 10; y < r.y1 - 6; y += step) ctx.fillRect(r.x0 + 3, y, w - 6, 5);
      }
      return;
    }
    case 'caution': {
      ctx.save();
      try {
        ctx.beginPath();
        ctx.rect(r.x0, r.y0, w, h);
        ctx.clip();
        ctx.fillStyle = 'rgba(218, 168, 44, 0.62)';
        ctx.fillRect(r.x0, r.y0, w, h);
        ctx.fillStyle = 'rgba(34, 36, 38, 0.65)';
        const span = Math.max(w, h) + Math.min(w, h);
        for (let t = -Math.min(w, h); t < span; t += 28) {
          ctx.beginPath();
          ctx.moveTo(r.x0 + t, r.y0);
          ctx.lineTo(r.x0 + t + 14, r.y0);
          ctx.lineTo(r.x0 + t + 14 - h, r.y1);
          ctx.lineTo(r.x0 + t - h, r.y1);
          ctx.closePath();
          ctx.fill();
        }
      } finally {
        ctx.restore();
      }
      return;
    }
  }
}

function coverPiece(ctx: Ctx, c: Cover, sprites: Assets['tiles'] | undefined): void {
  for (const r of c.rects) {
    const w = r.x1 - r.x0, h = r.y1 - r.y0;
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(36, 32, 26, 0.7)';
    switch (c.kind) {
      case 'fence':
        // Weathered plank fence: rails with a post every 60 units.
        ctx.fillStyle = PALETTE.fenceRail; ctx.fillRect(r.x0, r.y0, w, h); ctx.strokeRect(r.x0, r.y0, w, h);
        ctx.fillStyle = PALETTE.fence;
        if (w > h) for (let x = r.x0; x <= r.x1; x += 60) ctx.fillRect(Math.min(x, r.x1 - 10), r.y0 - 3, 10, h + 6);
        else for (let y = r.y0; y <= r.y1; y += 60) ctx.fillRect(r.x0 - 3, Math.min(y, r.y1 - 10), w + 6, 10);
        break;
      case 'table':
        ctx.fillStyle = '#8a5f3c'; roundRect(ctx, r, 4); ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(255, 240, 210, 0.16)'; ctx.fillRect(r.x0 + 4, r.y0 + 4, w - 8, 5);
        break;
      case 'counter':
        ctx.fillStyle = '#9b948a'; roundRect(ctx, r, 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#ece8df'; ctx.fillRect(r.x0 + 3, r.y0 + 3, w - 6, h - 6);
        break;
      case 'crate': {
        const sprite: Sprite | undefined = sprites?.crate[0];
        if (sprite) ctx.drawImage(sprite.image, r.x0, r.y0, w, h);
        else { ctx.fillStyle = '#a9773f'; ctx.fillRect(r.x0, r.y0, w, h); }
        ctx.strokeRect(r.x0, r.y0, w, h);
        break;
      }
      case 'hedge':
        ctx.fillStyle = '#4f6235'; roundRect(ctx, r, 18); ctx.fill();
        ctx.fillStyle = '#617a44';
        for (let x = r.x0 + 14; x < r.x1 - 6; x += 22) {
          ctx.beginPath(); ctx.arc(x, r.y0 + h / 2 - 2 + hash(x, r.y0) * 6 - 3, h * 0.42, 0, Math.PI * 2); ctx.fill();
        }
        break;
      case 'car': {
        const body = ['#46566b', '#7a3b36', '#c8bfa6', '#5a6650'][Math.floor(hash(r.x0, r.y0) * 4)];
        ctx.fillStyle = body; roundRect(ctx, r, 18); ctx.fill(); ctx.stroke();
        const along = w > h, len = along ? w : h;
        // Windscreen, roof and rear glass along the car's length.
        ctx.fillStyle = '#34404b';
        const glass = (t0: number, t1: number) => along
          ? ctx.fillRect(r.x0 + len * t0, r.y0 + 10, len * (t1 - t0), h - 20)
          : ctx.fillRect(r.x0 + 10, r.y0 + len * t0, w - 20, len * (t1 - t0));
        glass(0.24, 0.36); glass(0.66, 0.76);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        along ? ctx.fillRect(r.x0 + len * 0.37, r.y0 + 12, len * 0.28, h - 24) : ctx.fillRect(r.x0 + 12, r.y0 + len * 0.37, w - 24, len * 0.28);
        break;
      }
    }
  }
}

function wall(ctx: Ctx, r: Rect): void {
  ctx.fillStyle = PALETTE.wallSide;
  fillRect(ctx, r);
  // Lighter top face, inset to read as height under the top-left sun.
  ctx.fillStyle = PALETTE.wallTop;
  ctx.fillRect(r.x0 + 2, r.y0 + 2, r.x1 - r.x0 - 6, r.y1 - r.y0 - 6);
}

function doors(ctx: Ctx, b: Structure): void {
  for (const d of b.doors) {
    const span = d.to - d.from, leaf = span / 2 - 6, h = hash(d.from, d.at);
    // Threshold strip across the opening.
    ctx.fillStyle = 'rgba(110, 96, 78, 0.5)';
    if (d.axis === 'h') ctx.fillRect(d.from, d.at - 14, span, 28); else ctx.fillRect(d.at - 14, d.from, 28, span);
    if (d.leaf) continue;
    const side = h < 0.5 ? 1 : -1;
    for (const [hinge, dir] of [[d.from, 1], [d.to, -1]] as const) {
      const hx = d.axis === 'h' ? hinge : d.at, hy = d.axis === 'h' ? d.at : hinge;
      // Open leaf: rotated 90 degrees off the wall, with a faint swing arc.
      const ax = d.axis === 'h' ? 0 : side, ay = d.axis === 'h' ? side : 0;
      ctx.strokeStyle = 'rgba(60, 50, 40, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      const start = Math.atan2(d.axis === 'h' ? 0 : dir, d.axis === 'h' ? dir : 0), end = Math.atan2(ay, ax);
      let delta = end - start;
      if (delta > Math.PI) delta -= Math.PI * 2;
      if (delta < -Math.PI) delta += Math.PI * 2;
      ctx.arc(hx, hy, leaf, start, start + delta, delta < 0);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#a07a52';
      ctx.strokeStyle = PALETTE.wallLine;
      ctx.lineWidth = 1.5;
      const x0 = Math.min(hx, hx + ax * leaf) - (ax ? 0 : 4), y0 = Math.min(hy, hy + ay * leaf) - (ay ? 0 : 4);
      const fw = ax ? leaf : 8, fh = ay ? leaf : 8;
      ctx.fillRect(x0, y0, fw, fh);
      ctx.strokeRect(x0, y0, fw, fh);
    }
  }
}

/** Soft grounded shadow under a tree, baked into chunks; the canopy itself is drawn live. */
function treeShadow(ctx: Ctx, t: Tree): void {
  ctx.fillStyle = 'rgba(28, 30, 24, 0.18)';
  ctx.beginPath(); ctx.ellipse(t.x + 30, t.y + 36, t.radius * 1.12, t.radius * 0.92, 0.3, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(28, 30, 24, 0.16)';
  ctx.beginPath(); ctx.ellipse(t.x + 22, t.y + 26, t.radius * 0.86, t.radius * 0.7, 0.3, 0, Math.PI * 2); ctx.fill();
  // Trunk base.
  ctx.fillStyle = '#5a4632';
  ctx.beginPath(); ctx.arc(t.x + 3, t.y + 4, Math.max(5, t.radius * 0.12), 0, Math.PI * 2); ctx.fill();
}

/** Scalloped multi-lobe outline around a centre, as one closed path of arcs. */
function lobes(t: Tree, scale: number, salt: number): Path2D {
  const path = new Path2D();
  const n = 7 + Math.floor(hash4(t.seed, salt, 1, 0) * 4);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + hash4(t.seed, salt, i, 2) * 0.5;
    const d = t.radius * scale * (0.55 + hash4(t.seed, salt, i, 3) * 0.2);
    const r = t.radius * scale * (0.42 + hash4(t.seed, salt, i, 4) * 0.18);
    path.moveTo(t.x + Math.cos(a) * d + r, t.y + Math.sin(a) * d);
    path.arc(t.x + Math.cos(a) * d, t.y + Math.sin(a) * d, r, 0, Math.PI * 2);
  }
  path.moveTo(t.x + t.radius * scale * 0.62, t.y);
  path.arc(t.x, t.y, t.radius * scale * 0.62, 0, Math.PI * 2);
  return path;
}

export interface Canopy { dark: Path2D; mid: Path2D; light: Path2D }
/** Builds the three foliage layers of a tree once; the canvas caches them per tree. */
export function canopyOf(t: Tree): Canopy {
  return { dark: lobes(t, 1, 1), mid: lobes({ ...t, x: t.x - 4, y: t.y - 5 }, 0.84, 2), light: lobes({ ...t, x: t.x - 12, y: t.y - 14 }, 0.5, 3) };
}

/** Paints a canopy at the given opacity: dark underside, main foliage, sunlit top-left lobes. */
export function drawCanopy(ctx: Ctx, c: Canopy, alpha: number): void {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = PALETTE.treeDark; ctx.fill(c.dark);
  ctx.strokeStyle = 'rgba(30, 38, 20, 0.6)'; ctx.lineWidth = 1.5; ctx.stroke(c.dark);
  ctx.fillStyle = PALETTE.tree; ctx.fill(c.mid);
  ctx.fillStyle = PALETTE.treeLight; ctx.fill(c.light);
  ctx.globalAlpha = 1;
}

/** Structures, trees and roads touching a rectangle, gathered from the cells under it. */
export function contentsNear(world: World, view: Rect, pad: number): { structures: Structure[]; trees: Tree[]; roads: Road[] } {
  const structures: Structure[] = [], trees: Tree[] = [];
  for (let cy = Math.floor((view.y0 - pad) / CELL); cy <= Math.floor((view.y1 + pad) / CELL); cy++) {
    for (let cx = Math.floor((view.x0 - pad) / CELL); cx <= Math.floor((view.x1 + pad) / CELL); cx++) {
      const cell = world.cell(cx, cy);
      for (const s of cell.structures) if (intersects(s.bounds, view, pad)) structures.push(s);
      for (const t of cell.trees) if (intersects(rect(t.x - t.radius, t.y - t.radius, t.x + t.radius, t.y + t.radius), view, pad)) trees.push(t);
    }
  }
  return { structures, trees, roads: world.roadsNear(view, pad) };
}

/** Paints every static feature that touches `view` (world coordinates) into `ctx`. */
export function paintWorld(ctx: Ctx, view: Rect, world: World, assets: Assets | undefined): void {
  const pad = 80;
  const { structures, trees, roads: roadList } = contentsNear(world, view, pad);
  ground(ctx, view, world.seed);
  roads(ctx, roadList);
  structures.forEach(s => {
    if (s.ground) sitePatch(ctx, s.ground, s.bounds);
    s.rooms.forEach(room => floor(ctx, room.floor, room.rect, Math.floor(room.rect.x0 * 7 + room.rect.y0 * 13)));
    for (const d of s.decor) if (d.kind === 'rug' || d.kind === 'parking') decorPiece(ctx, d);
  });

  // Shadow pass, all at once so no shadow lands on top of a neighbouring object.
  ctx.fillStyle = PALETTE.shadow;
  for (const s of structures) {
    for (const w of s.walls) shadowOf(ctx, w, 30, 0);
    const outdoor = s.walls.length === 0;
    for (const c of s.cover) if (!c.destructibles) for (const r of c.rects) shadowOf(ctx, r, c.kind === 'car' ? 20 : c.kind === 'fence' ? 10 : outdoor ? 14 : 12, c.kind === 'car' || c.kind === 'hedge' ? 14 : 3);
    for (const d of s.decor) if (d.kind !== 'rug' && d.kind !== 'parking') shadowOf(ctx, d.rect, 6);
  }
  for (const t of trees) treeShadow(ctx, t);

  // Contact ambient occlusion at the base of every wall and around large fixed cover.
  for (const s of structures) {
    occlusion(ctx, s.walls, 0.2);
    for (const c of s.cover) if (!c.destructibles && (c.kind === 'car' || c.kind === 'counter' || c.kind === 'table')) occlusion(ctx, c.rects, 0.12);
  }

  for (const s of structures) {
    for (const d of s.decor) if (d.kind !== 'rug' && d.kind !== 'parking') decorPiece(ctx, d);
    for (const c of s.cover) if (!c.destructibles) coverPiece(ctx, c, assets?.tiles);
  }
  for (const s of structures) for (const w of s.walls) wall(ctx, w);
  ctx.strokeStyle = PALETTE.wallLine;
  ctx.lineWidth = 1.5;
  for (const s of structures) for (const w of s.walls) ctx.strokeRect(w.x0 + 0.75, w.y0 + 0.75, w.x1 - w.x0 - 1.5, w.y1 - w.y0 - 1.5);
  for (const s of structures) doors(ctx, s);
}
