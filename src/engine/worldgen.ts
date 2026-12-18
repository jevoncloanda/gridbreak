import {
  DOOR_MIN, orientedSize, orientRect, TEMPLATES, WALL_THICKNESS,
  type Cover, type Decor, type Door, type GroundKind, type Orientation, type Rect, type Room, type Template, type TemplateKind, type Tree,
} from './data/structures';
import type { Vec } from './types';

/*
 * Infinite, deterministic world. Space is cut into CELL x CELL macro cells; each cell's
 * contents depend only on (cellX, cellY, seed), so any cell can be regenerated at any
 * time and two runs with the same seed see the same map.
 *
 * - Roads join one jittered node per cell to its east and south neighbours (and now and
 *   then diagonally), so streets wander and branch instead of forming a grid. Roads are
 *   ground paint only; they never block movement.
 * - Each cell holds zero to two sites (buildings, yards, parks, lots) at random offsets,
 *   rotated in 90 degree steps and optionally mirrored, kept clear of roads and inset
 *   from the cell edge so sites in neighbouring cells are always a full lane apart.
 */

export const CELL = 2000;
/** Sites keep this far inside their cell, so neighbouring cells' sites are 2x apart. */
export const CELL_INSET = 110;
const NODE_JITTER = 420;
export const STREET_WIDTH = 200;
export const PATH_WIDTH = 110;
export const CURB_WIDTH = 6;
/** Clear radius around the player start in which no site may sit. */
export const START_CLEARANCE = 340;
/** Generated cells kept per world; older ones are dropped and regenerated on demand. */
export const CELL_CACHE_LIMIT = 64;

export interface Road { ax: number; ay: number; bx: number; by: number; width: number; kind: 'street' | 'dirt' }
export interface Structure {
  kind: TemplateKind;
  name: string;
  landmarkLabel?: string;
  bounds: Rect;
  orientation: Orientation;
  walls: Rect[];
  doors: Door[];
  rooms: Room[];
  cover: Cover[];
  decor: Decor[];
  ground?: GroundKind;
}
export interface Cell {
  cx: number;
  cy: number;
  bounds: Rect;
  structures: Structure[];
  walls: Rect[];
  cover: Cover[];
  trees: Tree[];
  roads: Road[];
}

/** Integer hash in [0, 1) of up to four integers. */
export function hash4(a: number, b: number, c: number, d = 0): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b9) ^ Math.imul(d | 0, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Small deterministic generator for one cell. */
function cellRandom(seed: number, cx: number, cy: number): () => number {
  let i = 0;
  return () => hash4(seed, cx, cy, ++i);
}

function segmentRectDistance(ax: number, ay: number, bx: number, by: number, r: Rect): number {
  // Sample-free exact distance: min over the segment of the point-rect distance is
  // convex, so a short ternary search is exact enough at world scale.
  const at = (t: number) => {
    const x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
    const dx = Math.max(r.x0 - x, 0, x - r.x1), dy = Math.max(r.y0 - y, 0, y - r.y1);
    return Math.hypot(dx, dy);
  };
  let lo = 0, hi = 1;
  for (let k = 0; k < 40; k++) {
    const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
    if (at(m1) <= at(m2)) hi = m2; else lo = m1;
  }
  return at((lo + hi) / 2);
}

export function rectGap(a: Rect, b: Rect): number {
  const dx = Math.max(0, a.x0 - b.x1, b.x0 - a.x1), dy = Math.max(0, a.y0 - b.y1, b.y0 - a.y1);
  return Math.hypot(dx, dy);
}

function destructible(kind: 'door' | 'crate' | 'table', rect: Rect, maxHp: number) {
  return { key: `${kind}:${rect.x0}:${rect.y0}`, kind, rect, maxHp };
}

function build(t: Template, o: Orientation, ox: number, oy: number): Structure {
  const box = (b: readonly [number, number, number, number]) => orientRect(t, o, ox, oy, b);
  const walls: Rect[] = [], doors: Door[] = [];
  const half = WALL_THICKNESS / 2;
  for (const line of t.walls) {
    const gaps = [...(line.doors ?? [])].sort((a, b) => a[0] - b[0]);
    const local = (a: number, b: number): [number, number, number, number] =>
      line.axis === 'h' ? [a, line.at, b, line.at] : [line.at, a, line.at, b];
    let start = line.from;
    const segment = (a: number, b: number) => {
      // Outer ends overlap the crossing wall; ends at a doorway stop flush at the jamb.
      const a0 = a - (a === line.from ? half : 0), b0 = b + (b === line.to ? half : 0);
      if (b0 <= a0) return;
      const [x0, y0, x1, y1] = local(a0, b0);
      const r = box(line.axis === 'h' ? [x0, y0 - half, x1, y1 + half] : [x0 - half, y0, x1 + half, y1]);
      walls.push(r);
    };
    for (const [a, b] of gaps) {
      segment(start, a);
      const r = box(local(a, b));
      // An h wall stays horizontal after an even number of quarter turns.
      const horizontal = (line.axis === 'h') === (o.turns % 2 === 0);
      doors.push(horizontal ? { axis: 'h', at: r.y0, from: r.x0, to: r.x1 } : { axis: 'v', at: r.x0, from: r.y0, to: r.y1 });
      start = b;
    }
    segment(start, line.to);
  }
  const [w, h] = orientedSize(t, o);
  const interior = doors.find(d => d.axis === 'h'
    ? d.at > oy && d.at < oy + h
    : d.at > ox && d.at < ox + w);
  // One leaf per multi-room building. Keep exterior access open.
  if (interior) {
    const { axis, from, to, at } = interior;
    const rect = axis === 'h'
      ? { x0: from, x1: to, y0: at - 6, y1: at + 6 }
      : { x0: at - 6, x1: at + 6, y0: from, y1: to };
    interior.leaf = destructible('door', rect, 35);
  }
  const pad = t.walls.length ? half : 0;
  return {
    kind: t.kind, name: t.name, landmarkLabel: t.landmarkLabel ?? (t.rooms.length ? t.name.toUpperCase() : undefined),
    orientation: o, ground: t.ground,
    bounds: { x0: ox - pad, y0: oy - pad, x1: ox + w + pad, y1: oy + h + pad },
    walls, doors,
    rooms: t.rooms.map(r => ({ rect: box(r.box), floor: r.floor, name: r.name })),
    cover: t.cover.map(c => {
      const rects = c.boxes.map(box);
      const kind = c.kind;
      const destructibles = t.rooms.length && (kind === 'crate' || kind === 'table')
        ? rects.map(rect => destructible(kind, rect, 45)) : undefined;
      return { kind, rects, destructibles };
    }),
    decor: t.decor.map(d => ({ kind: d.kind, rect: box(d.box) })),
  };
}

const SITE_WEIGHTS: readonly [TemplateKind | 'clearing', number][] = [
  ['house', 11], ['clinic', 11], ['precinct', 11], ['warehouse', 11],
  ['lhouse', 8], ['garage', 7], ['apartment', 7], ['store', 7], ['shack', 8],
  ['yard', 8], ['park', 7], ['parking', 7], ['clearing', 4],
];
const SECOND_SITES: readonly TemplateKind[] = ['shack', 'yard', 'park', 'parking', 'shack'];
const TOTAL_WEIGHT = SITE_WEIGHTS.reduce((sum, [, w]) => sum + w, 0);

function pickSite(r: number): TemplateKind | 'clearing' {
  let roll = r * TOTAL_WEIGHT;
  for (const [kind, w] of SITE_WEIGHTS) if ((roll -= w) < 0) return kind;
  return 'clearing';
}

export class World {
  readonly start: Vec;
  private readonly cells = new Map<number, { cell: Cell; used: number }>();

  constructor(readonly seed: number) {
    this.start = this.node(0, 0);
  }

  /** Number of generated cells currently cached. */
  get cachedCells(): number { return this.cells.size; }

  /** The road junction of a cell. The start cell's junction is its exact centre. */
  node(cx: number, cy: number): Vec {
    if (cx === 0 && cy === 0) return { x: CELL / 2, y: CELL / 2 };
    return {
      x: cx * CELL + CELL / 2 + (hash4(this.seed, cx, cy, 101) * 2 - 1) * NODE_JITTER,
      y: cy * CELL + CELL / 2 + (hash4(this.seed, cx, cy, 102) * 2 - 1) * NODE_JITTER,
    };
  }

  /** Roads leaving a cell's node east, south and (rarely) south-east. */
  private outgoing(cx: number, cy: number): Road[] {
    const roads: Road[] = [];
    const a = this.node(cx, cy);
    const edge = (dx: number, dy: number, street: number, dirt: number, salt: number) => {
      const h = hash4(this.seed, cx, cy, salt);
      // The start junction always has streets east and west, and one south.
      const forced = (cy === 0 && (cx === 0 || cx === -1) && dx === 1 && dy === 0) || (cx === 0 && cy === 0 && dy === 1 && dx === 0);
      if (!forced && h >= dirt) return;
      const b = this.node(cx + dx, cy + dy);
      const isStreet = forced || h < street;
      roads.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, width: isStreet ? STREET_WIDTH : PATH_WIDTH, kind: isStreet ? 'street' : 'dirt' });
    };
    edge(1, 0, 0.55, 0.78, 201);
    edge(0, 1, 0.42, 0.62, 202);
    edge(1, 1, 0, 0.12, 203);
    return roads;
  }

  /** Every road that passes within `pad` of a rectangle. */
  roadsNear(r: Rect, pad = 0): Road[] {
    const out: Road[] = [];
    const c0 = Math.floor(r.x0 / CELL) - 1, c1 = Math.floor(r.x1 / CELL) + 1;
    const r0 = Math.floor(r.y0 / CELL) - 1, r1 = Math.floor(r.y1 / CELL) + 1;
    for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
      for (const road of this.outgoing(cx, cy)) {
        if (segmentRectDistance(road.ax, road.ay, road.bx, road.by, r) <= road.width / 2 + pad) out.push(road);
      }
    }
    return out;
  }

  cellAt(x: number, y: number): Cell {
    return this.cell(Math.floor(x / CELL), Math.floor(y / CELL));
  }

  private last: Cell | undefined;
  private clock = 0;

  /** Generates (or returns the cached) contents of a cell, evicting the least recently used past the limit. */
  cell(cx: number, cy: number): Cell {
    // Most queries in a tick hit the same cell; skip the map entirely for repeats.
    const last = this.last;
    if (last && last.cx === cx && last.cy === cy) return last;
    const key = (cx + 0x8000) * 0x10000 + (cy + 0x8000);
    const hit = this.cells.get(key);
    if (hit) {
      hit.used = ++this.clock;
      return this.last = hit.cell;
    }
    const cell = this.generate(cx, cy);
    this.cells.set(key, { cell, used: ++this.clock });
    if (this.cells.size > CELL_CACHE_LIMIT) {
      // Eviction is rare (only when the player reaches new ground), so a linear scan is fine.
      let oldest = -1, stamp = Infinity;
      for (const [k, entry] of this.cells) if (entry.used < stamp) { stamp = entry.used; oldest = k; }
      this.cells.delete(oldest);
    }
    return this.last = cell;
  }

  private generate(cx: number, cy: number): Cell {
    const rand = cellRandom(this.seed, cx, cy);
    const bounds: Rect = { x0: cx * CELL, y0: cy * CELL, x1: (cx + 1) * CELL, y1: (cy + 1) * CELL };
    const roads = this.roadsNear(bounds, 0);
    const structures: Structure[] = [];
    const isStart = cx === 0 && cy === 0;

    const fits = (b: Rect) => {
      if (b.x0 < bounds.x0 + CELL_INSET || b.y0 < bounds.y0 + CELL_INSET || b.x1 > bounds.x1 - CELL_INSET || b.y1 > bounds.y1 - CELL_INSET) return false;
      for (const road of roads) if (segmentRectDistance(road.ax, road.ay, road.bx, road.by, b) < road.width / 2 + 30) return false;
      for (const s of structures) if (rectGap(b, s.bounds) < DOOR_MIN) return false;
      if (isStart) {
        const dx = Math.max(b.x0 - this.start.x, 0, this.start.x - b.x1), dy = Math.max(b.y0 - this.start.y, 0, this.start.y - b.y1);
        if (Math.hypot(dx, dy) < START_CLEARANCE) return false;
      }
      return true;
    };
    const place = (kind: TemplateKind): boolean => {
      const t = TEMPLATES[kind];
      for (let attempt = 0; attempt < 24; attempt++) {
        const o: Orientation = { turns: Math.floor(rand() * 4) as Orientation['turns'], mirror: rand() < 0.5 };
        const [w, h] = orientedSize(t, o);
        const span = CELL - 2 * CELL_INSET;
        if (w > span || h > span) continue;
        const ox = bounds.x0 + CELL_INSET + 16 + rand() * (span - w - 32), oy = bounds.y0 + CELL_INSET + 16 + rand() * (span - h - 32);
        const s = build(t, o, Math.round(ox), Math.round(oy));
        if (!fits(s.bounds)) continue;
        structures.push(s);
        return true;
      }
      return false;
    };

    // The start cell always gets one of the four signature landmarks nearby, so the first view isn't empty.
    const first = isStart ? (['house', 'clinic', 'precinct', 'warehouse'] as const)[Math.floor(rand() * 4)] : pickSite(rand());
    if (first !== 'clearing' && !place(first)) place(SECOND_SITES[Math.floor(rand() * SECOND_SITES.length)]);
    if (rand() < 0.55 || isStart) place(SECOND_SITES[Math.floor(rand() * SECOND_SITES.length)]);

    // Trees: scattered on open ground, off roads and well clear of every site.
    const trees: Tree[] = [];
    for (const s of structures) {
      const t = TEMPLATES[s.kind];
      for (const [x, y, radius] of t.trees ?? []) {
        const r = orientRect(t, s.orientation, s.bounds.x0, s.bounds.y0, [x, y, x, y]);
        trees.push({ x: r.x0, y: r.y0, radius, seed: Math.floor(rand() * 1e9) });
      }
    }
    for (let i = 0, n = 5 + Math.floor(rand() * 6); i < n; i++) {
      const radius = 40 + rand() * 30;
      const x = bounds.x0 + 60 + rand() * (CELL - 120), y = bounds.y0 + 60 + rand() * (CELL - 120);
      const spot: Rect = { x0: x - radius, y0: y - radius, x1: x + radius, y1: y + radius };
      if (structures.some(s => rectGap(spot, s.bounds) < 60)) continue;
      if (roads.some(road => segmentRectDistance(road.ax, road.ay, road.bx, road.by, spot) < road.width / 2 + 10)) continue;
      if (isStart && Math.hypot(x - this.start.x, y - this.start.y) < START_CLEARANCE) continue;
      trees.push({ x, y, radius, seed: Math.floor(rand() * 1e9) });
    }
    return {
      cx, cy, bounds, structures, trees, roads,
      walls: structures.flatMap(s => s.walls),
      cover: structures.flatMap(s => s.cover),
    };
  }
}

const worlds = new Map<number, World>();
/** Shared World per seed (a handful kept), so every system of a run sees the same cells. */
export function worldFor(seed: number): World {
  let w = worlds.get(seed);
  if (w) return w;
  w = new World(seed);
  worlds.set(seed, w);
  if (worlds.size > 4) worlds.delete(worlds.keys().next().value!);
  return w;
}
