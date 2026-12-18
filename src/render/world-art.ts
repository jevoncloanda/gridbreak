/// <reference lib="dom" />

import { ALL_WALLS, WORLD, type Building, type Cover, type Decor, type FloorKind, type Rect } from '../engine/data/world';
import { mulberry32 } from '../engine/rng';
import type { Assets, Sprite } from './assets';

/*
 * Procedural art for the compound, painted in world coordinates. `paintWorld` draws
 * everything that touches one rectangle, so chunks can be baked independently and
 * still meet seamlessly: per-feature randomness comes from a coordinate hash or a
 * list precomputed once from the world seed, never from a per-chunk sequence.
 *
 * Palette: muted daylight matte. Sun from the top-left, so every cast shadow falls
 * down and to the right.
 */

type Ctx = CanvasRenderingContext2D;

export const PALETTE = {
  grass: '#7b8757', grassDark: '#6c784b', grassLight: '#8b9765',
  dirt: '#b7a17b', dirtDark: '#a48d68',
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
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b9);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Ground speckles and grass tufts, fixed for the world seed.
interface Blob { x: number; y: number; r: number; color: string; alpha: number }
const blobs: Blob[] = [];
{
  const rng = mulberry32(WORLD.seed ^ 0x51ab);
  for (let i = 0; i < 2600; i++) {
    const x = -200 + rng.next() * (WORLD.width + 400), y = -200 + rng.next() * (WORLD.height + 400);
    const tone = rng.next();
    blobs.push({ x, y, r: 6 + rng.next() * 26, color: tone < 0.5 ? PALETTE.grassDark : PALETTE.grassLight, alpha: 0.25 + rng.next() * 0.35 });
  }
}

const rect = (x0: number, y0: number, x1: number, y1: number): Rect => ({ x0, y0, x1, y1 });
const fillRect = (ctx: Ctx, r: Rect) => ctx.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);

function ground(ctx: Ctx, view: Rect): void {
  ctx.fillStyle = PALETTE.grass;
  fillRect(ctx, view);
  for (const b of blobs) {
    if (b.x + b.r < view.x0 || b.x - b.r > view.x1 || b.y + b.r < view.y0 || b.y - b.r > view.y1) continue;
    ctx.globalAlpha = b.alpha;
    ctx.fillStyle = b.color;
    ctx.beginPath();
    ctx.ellipse(b.x, b.y, b.r, b.r * 0.7, (b.x * 0.01) % Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Dusty courtyards with tyre-worn speckle.
  for (const c of WORLD.courtyards) {
    if (!intersects(c, view)) continue;
    ctx.fillStyle = PALETTE.dirt;
    fillRect(ctx, c);
    ctx.fillStyle = PALETTE.dirtDark;
    for (let y = Math.floor(Math.max(c.y0, view.y0) / 24) * 24; y < Math.min(c.y1, view.y1); y += 24) {
      for (let x = Math.floor(Math.max(c.x0, view.x0) / 24) * 24; x < Math.min(c.x1, view.x1); x += 24) {
        const h = hash(x, y, 7);
        if (h < 0.45) continue;
        ctx.globalAlpha = 0.25 + h * 0.3;
        ctx.fillRect(x + h * 18, y + hash(y, x) * 18, 2 + h * 4, 2 + h * 3);
      }
    }
    ctx.globalAlpha = 1;
  }
}

function street(ctx: Ctx, view: Rect): void {
  for (const s of WORLD.sidewalks) {
    if (!intersects(s, view)) continue;
    ctx.fillStyle = PALETTE.sidewalk;
    fillRect(ctx, s);
    ctx.strokeStyle = PALETTE.joint;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let x = Math.floor(view.x0 / 60) * 60; x <= view.x1; x += 60) { ctx.moveTo(x, s.y0); ctx.lineTo(x, s.y1); }
    ctx.stroke();
  }
  for (const p of WORLD.paths) {
    if (!intersects(p, view)) continue;
    ctx.fillStyle = PALETTE.sidewalk;
    fillRect(ctx, p);
  }
  const road = WORLD.road;
  if (intersects(road, view)) {
    ctx.fillStyle = PALETTE.asphalt;
    fillRect(ctx, road);
    ctx.fillStyle = PALETTE.asphaltLight;
    for (let y = road.y0; y < road.y1; y += 16) for (let x = Math.floor(view.x0 / 16) * 16; x < view.x1; x += 16) {
      const h = hash(x, y, 3);
      if (h > 0.3) continue;
      ctx.globalAlpha = 0.5;
      ctx.fillRect(x + h * 40, y + hash(x, y, 9) * 12, 2, 2);
    }
    ctx.globalAlpha = 1;
    // Curbs, faded centre dashes and a crosswalk at the start point.
    ctx.fillStyle = PALETTE.curb;
    ctx.fillRect(road.x0, road.y0 - 3, road.x1 - road.x0, 6);
    ctx.fillRect(road.x0, road.y1 - 3, road.x1 - road.x0, 6);
    ctx.fillStyle = PALETTE.lane;
    ctx.globalAlpha = 0.8;
    const mid = (road.y0 + road.y1) / 2;
    for (let x = Math.floor(view.x0 / 120) * 120; x < view.x1; x += 120) ctx.fillRect(x, mid - 3, 60, 6);
    ctx.globalAlpha = 0.7;
    for (let y = road.y0 + 14; y < road.y1 - 14; y += 26) ctx.fillRect(WORLD.start.x - 220, y, 90, 14);
    ctx.globalAlpha = 1;
  }
}

function floor(ctx: Ctx, kind: FloorKind, r: Rect, seed: number): void {
  ctx.save();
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
      break;
    }
    case 'carpet': {
      ctx.fillStyle = hash(seed) < 0.5 ? PALETTE.carpet : PALETTE.carpetAlt;
      ctx.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
      for (let y = r.y0; y < r.y1; y += 8) ctx.fillRect(r.x0, y, r.x1 - r.x0, 3);
      break;
    }
  }
  ctx.restore();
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
  }
}

function coverPiece(ctx: Ctx, c: Cover, sprites: Assets['tiles'] | undefined): void {
  for (const r of c.rects) {
    const w = r.x1 - r.x0, h = r.y1 - r.y0;
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(36, 32, 26, 0.7)';
    switch (c.kind) {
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

function doors(ctx: Ctx, b: Building): void {
  for (const d of b.doors) {
    const span = d.to - d.from, leaf = span / 2 - 6, h = hash(d.from, d.at);
    // Threshold strip across the opening.
    ctx.fillStyle = 'rgba(110, 96, 78, 0.5)';
    if (d.axis === 'h') ctx.fillRect(d.from, d.at - 14, span, 28); else ctx.fillRect(d.at - 14, d.from, 28, span);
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

function fence(ctx: Ctx, view: Rect): void {
  const pts = WORLD.boundary;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  ctx.closePath();
  ctx.strokeStyle = 'rgba(28, 30, 24, 0.25)';
  ctx.lineWidth = 10;
  ctx.save();
  ctx.translate(SUN.x * 0.5, SUN.y * 0.5);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = PALETTE.fenceRail;
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.strokeStyle = PALETTE.fence;
  ctx.lineWidth = 2;
  ctx.stroke();
  // Posts every 60 units.
  ctx.fillStyle = PALETTE.fence;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], length = Math.hypot(b.x - a.x, b.y - a.y);
    for (let d = 0; d < length; d += 60) {
      const x = a.x + (b.x - a.x) * d / length, y = a.y + (b.y - a.y) * d / length;
      if (x < view.x0 - 10 || x > view.x1 + 10 || y < view.y0 - 10 || y > view.y1 + 10) continue;
      ctx.fillRect(x - 5, y - 5, 10, 10);
    }
  }
}

function trees(ctx: Ctx, view: Rect, shadowPass: boolean): void {
  for (const t of WORLD.trees) {
    if (!intersects(rect(t.x - t.radius, t.y - t.radius, t.x + t.radius, t.y + t.radius), view, 60)) continue;
    if (shadowPass) {
      ctx.fillStyle = PALETTE.shadow;
      ctx.beginPath(); ctx.ellipse(t.x + 26, t.y + 32, t.radius, t.radius * 0.85, 0, 0, Math.PI * 2); ctx.fill();
      continue;
    }
    ctx.fillStyle = PALETTE.treeDark;
    ctx.beginPath(); ctx.arc(t.x, t.y, t.radius, 0, Math.PI * 2); ctx.fill();
    for (let k = 0; k < 5; k++) {
      const a = hash(t.x, t.y, k) * Math.PI * 2, d = t.radius * 0.45;
      ctx.fillStyle = k % 2 ? PALETTE.tree : PALETTE.treeLight;
      ctx.beginPath(); ctx.arc(t.x + Math.cos(a) * d - 4, t.y + Math.sin(a) * d - 4, t.radius * 0.5, 0, Math.PI * 2); ctx.fill();
    }
  }
}

/** Paints every static feature that touches `view` (world coordinates) into `ctx`. */
export function paintWorld(ctx: Ctx, view: Rect, assets: Assets | undefined): void {
  const pad = 80;
  ground(ctx, view);
  street(ctx, view);
  WORLD.buildings.forEach((b, bi) => {
    if (!intersects(b.bounds, view, pad)) return;
    b.rooms.forEach((room, ri) => floor(ctx, room.floor, room.rect, bi * 16 + ri + 1));
    for (const d of b.decor) if (d.kind === 'rug') decorPiece(ctx, d);
  });

  // Shadow pass, all at once so no shadow lands on top of a neighbouring object.
  ctx.fillStyle = PALETTE.shadow;
  for (const w of ALL_WALLS) if (intersects(w, view, pad)) shadowOf(ctx, w, 30, 0);
  for (const b of WORLD.buildings) {
    if (!intersects(b.bounds, view, pad)) continue;
    for (const c of b.cover) for (const r of c.rects) shadowOf(ctx, r, 12);
    for (const d of b.decor) if (d.kind !== 'rug') shadowOf(ctx, d.rect, 6);
  }
  for (const c of WORLD.outdoorCover) for (const r of c.rects) if (intersects(r, view, pad)) shadowOf(ctx, r, c.kind === 'car' ? 20 : 14, 14);
  trees(ctx, view, true);

  for (const b of WORLD.buildings) {
    if (!intersects(b.bounds, view, pad)) continue;
    for (const d of b.decor) if (d.kind !== 'rug') decorPiece(ctx, d);
    for (const c of b.cover) coverPiece(ctx, c, assets?.tiles);
  }
  for (const c of WORLD.outdoorCover) if (c.rects.some(r => intersects(r, view, pad))) coverPiece(ctx, c, assets?.tiles);
  for (const w of ALL_WALLS) if (intersects(w, view, pad)) wall(ctx, w);
  ctx.strokeStyle = PALETTE.wallLine;
  ctx.lineWidth = 1.5;
  for (const w of ALL_WALLS) if (intersects(w, view, pad)) ctx.strokeRect(w.x0 + 0.75, w.y0 + 0.75, w.x1 - w.x0 - 1.5, w.y1 - w.y0 - 1.5);
  for (const b of WORLD.buildings) if (intersects(b.bounds, view, pad)) doors(ctx, b);
  fence(ctx, view);
  trees(ctx, view, false);
}
