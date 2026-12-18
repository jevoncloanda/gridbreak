import { ALL_COVER, ALL_WALLS, WORLD, type Rect } from './data/world';
import type { Body, GameState, Vec } from './types';

/*
 * World queries: containment in the fence, collision with walls (solid) and low cover,
 * line of sight, a navigation flow field toward the player, and spawn placement.
 * Static geometry is bucketed into a coarse grid once, so per-body queries touch only
 * the few rectangles near them.
 */

interface Blocker { rect: Rect; solid: boolean; stamp: number }

const BUCKET = 128;
const COLS = Math.ceil(WORLD.width / BUCKET), ROWS = Math.ceil(WORLD.height / BUCKET);
/** Largest body radius that can touch a blocker from a neighbouring bucket. */
const REACH = 40;
const buckets: Blocker[][] = Array.from({ length: COLS * ROWS }, () => []);
const blockers: Blocker[] = [
  ...ALL_WALLS.map(rect => ({ rect, solid: true, stamp: 0 })),
  ...ALL_COVER.flatMap(c => c.rects).map(rect => ({ rect, solid: false, stamp: 0 })),
];
for (const b of blockers) {
  const c0 = Math.max(0, Math.floor((b.rect.x0 - REACH) / BUCKET)), c1 = Math.min(COLS - 1, Math.floor((b.rect.x1 + REACH) / BUCKET));
  const r0 = Math.max(0, Math.floor((b.rect.y0 - REACH) / BUCKET)), r1 = Math.min(ROWS - 1, Math.floor((b.rect.y1 + REACH) / BUCKET));
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) buckets[r * COLS + c].push(b);
}
const EMPTY: Blocker[] = [];
function near(x: number, y: number): Blocker[] {
  const c = Math.floor(x / BUCKET), r = Math.floor(y / BUCKET);
  return c < 0 || r < 0 || c >= COLS || r >= ROWS ? EMPTY : buckets[r * COLS + c];
}
function nearFence(x: number, y: number): boolean {
  const c = Math.floor(x / BUCKET), r = Math.floor(y / BUCKET);
  return c < 0 || r < 0 || c >= COLS || r >= ROWS || fenceBuckets[r * COLS + c] === 1;
}

/** Fence half-planes: inside when nx*x + ny*y - c >= 0. */
const FENCE = WORLD.boundary.map((a, i, all) => {
  const b = all[(i + 1) % all.length];
  let nx = a.y - b.y, ny = b.x - a.x;
  const length = Math.hypot(nx, ny);
  nx /= length; ny /= length;
  const cx = WORLD.start.x, cy = WORLD.start.y;
  if (nx * (cx - a.x) + ny * (cy - a.y) < 0) { nx = -nx; ny = -ny; }
  return { nx, ny, c: nx * a.x + ny * a.y };
});

/** Distance inside the fence (negative outside). */
export function fenceDistance(x: number, y: number): number {
  let best = Infinity;
  for (const e of FENCE) best = Math.min(best, e.nx * x + e.ny * y - e.c);
  return best;
}

/** Buckets whose area comes within reach of the fence; elsewhere the fence test is skipped. */
const fenceBuckets = new Uint8Array(COLS * ROWS);
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
  fenceBuckets[r * COLS + c] = fenceDistance((c + 0.5) * BUCKET, (r + 0.5) * BUCKET) < BUCKET * 0.75 + REACH ? 1 : 0;
}

/** Signed distance from a point to a rectangle (negative inside) and the outward normal. */
export function rectDistance(r: Rect, x: number, y: number, normal?: Vec): number {
  const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2, hw = (r.x1 - r.x0) / 2, hh = (r.y1 - r.y0) / 2;
  const dx = x - cx, dy = y - cy, qx = Math.abs(dx) - hw, qy = Math.abs(dy) - hh;
  if (qx > 0 || qy > 0) {
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0), d = Math.sqrt(ox * ox + oy * oy);
    if (normal) { normal.x = Math.sign(dx) * ox / d; normal.y = Math.sign(dy) * oy / d; }
    return d;
  }
  if (normal) {
    if (qx > qy) { normal.x = dx < 0 ? -1 : 1; normal.y = 0; } else { normal.x = 0; normal.y = dy < 0 ? -1 : 1; }
  }
  return Math.max(qx, qy);
}

const scratch: Vec = { x: 0, y: 0 };

/**
 * Keeps a body inside the fence and out of every wall and piece of cover. Returns
 * whether a blocker pushed it, with the last contact normal in `contact`.
 */
export function resolveWorld(body: Body, contact?: Vec): boolean {
  let touched = false;
  for (let pass = 0; pass < 2; pass++) {
    const list = near(body.x, body.y);
    if (!list.length && !nearFence(body.x, body.y)) break;
    for (const b of list) {
      const depth = body.radius - rectDistance(b.rect, body.x, body.y, scratch);
      if (depth <= 0) continue;
      body.x += scratch.x * depth;
      body.y += scratch.y * depth;
      if (contact) { contact.x = scratch.x; contact.y = scratch.y; }
      touched = true;
    }
    if (nearFence(body.x, body.y)) for (const e of FENCE) {
      const depth = body.radius - (e.nx * body.x + e.ny * body.y - e.c);
      if (depth > 0) { body.x += e.nx * depth; body.y += e.ny * depth; }
    }
    if (!touched) break;
  }
  return touched;
}

/** Whether a circle overlaps a wall (or, with `cover`, low cover too), or crosses the fence. */
export function blocked(x: number, y: number, radius: number, cover: boolean): boolean {
  if (nearFence(x, y) && fenceDistance(x, y) < radius) return true;
  for (const b of near(x, y)) if ((b.solid || cover) && rectDistance(b.rect, x, y) < radius) return true;
  return false;
}

/** Slab test: does segment a->b cross the rectangle? */
function segmentHitsRect(ax: number, ay: number, bx: number, by: number, r: Rect): boolean {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay;
  for (const [p, d, lo, hi] of [[ax, dx, r.x0, r.x1], [ay, dy, r.y0, r.y1]] as const) {
    if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return false; continue; }
    let u0 = (lo - p) / d, u1 = (hi - p) / d;
    if (u0 > u1) [u0, u1] = [u1, u0];
    t0 = Math.max(t0, u0); t1 = Math.min(t1, u1);
    if (t0 > t1) return false;
  }
  return true;
}

let stamp = 0;
/** Whether full walls (and, with `cover`, low cover) break the line between two points. */
export function lineBlocked(ax: number, ay: number, bx: number, by: number, cover = false): boolean {
  stamp++;
  const c0 = Math.max(0, Math.floor(Math.min(ax, bx) / BUCKET)), c1 = Math.min(COLS - 1, Math.floor(Math.max(ax, bx) / BUCKET));
  const r0 = Math.max(0, Math.floor(Math.min(ay, by) / BUCKET)), r1 = Math.min(ROWS - 1, Math.floor(Math.max(ay, by) / BUCKET));
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    for (const b of buckets[r * COLS + c]) {
      if (b.stamp === stamp || !(b.solid || cover)) continue;
      b.stamp = stamp;
      if (segmentHitsRect(ax, ay, bx, by, b.rect)) return true;
    }
  }
  return false;
}

// ---------- Navigation ----------

export const NAV_CELL = 40;
const NAV_COLS = Math.ceil(WORLD.width / NAV_CELL), NAV_ROWS = Math.ceil(WORLD.height / NAV_CELL);
/** Clearance from blockers for a nav cell centre to count as walkable. */
const NAV_CLEARANCE = 18;
const walkable = new Uint8Array(NAV_COLS * NAV_ROWS);
for (let r = 0; r < NAV_ROWS; r++) for (let c = 0; c < NAV_COLS; c++) {
  walkable[r * NAV_COLS + c] = blocked((c + 0.5) * NAV_CELL, (r + 0.5) * NAV_CELL, NAV_CLEARANCE, true) ? 0 : 1;
}
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

interface Field { dist: Int16Array; time: number; cell: number }
const fields = new WeakMap<GameState, Field>();
const queue = new Int32Array(NAV_COLS * NAV_ROWS);
/** Seconds between flow-field rebuilds; also rebuilt whenever the player changes cell. */
const NAV_REFRESH = 0.3;

const cellOf = (x: number, y: number) => {
  const c = Math.min(NAV_COLS - 1, Math.max(0, Math.floor(x / NAV_CELL))), r = Math.min(NAV_ROWS - 1, Math.max(0, Math.floor(y / NAV_CELL)));
  return r * NAV_COLS + c;
};
export const navWalkable = (x: number, y: number) => walkable[cellOf(x, y)] === 1;

/** Nearest walkable cell to a point, searching outward in rings. */
function nearestWalkable(cell: number): number {
  if (walkable[cell]) return cell;
  const c0 = cell % NAV_COLS, r0 = Math.floor(cell / NAV_COLS);
  for (let ring = 1; ring < 6; ring++) for (let dr = -ring; dr <= ring; dr++) for (let dc = -ring; dc <= ring; dc++) {
    const c = c0 + dc, r = r0 + dr;
    if (c >= 0 && r >= 0 && c < NAV_COLS && r < NAV_ROWS && walkable[r * NAV_COLS + c]) return r * NAV_COLS + c;
  }
  return cell;
}

/** BFS distance (in cells) from the player over walkable cells, 4-connected so it stays cheap. */
function build(field: Field, origin: number): void {
  const { dist } = field;
  dist.fill(-1);
  let head = 0, tail = 0;
  dist[origin] = 0;
  queue[tail++] = origin;
  while (head < tail) {
    const cell = queue[head++], c = cell % NAV_COLS, next = dist[cell] + 1;
    if (c + 1 < NAV_COLS && walkable[cell + 1] && dist[cell + 1] < 0) { dist[cell + 1] = next; queue[tail++] = cell + 1; }
    if (c > 0 && walkable[cell - 1] && dist[cell - 1] < 0) { dist[cell - 1] = next; queue[tail++] = cell - 1; }
    if (cell + NAV_COLS < dist.length && walkable[cell + NAV_COLS] && dist[cell + NAV_COLS] < 0) { dist[cell + NAV_COLS] = next; queue[tail++] = cell + NAV_COLS; }
    if (cell >= NAV_COLS && walkable[cell - NAV_COLS] && dist[cell - NAV_COLS] < 0) { dist[cell - NAV_COLS] = next; queue[tail++] = cell - NAV_COLS; }
  }
}

function field(state: GameState): Field {
  let f = fields.get(state);
  if (!f) {
    f = { dist: new Int16Array(NAV_COLS * NAV_ROWS), time: -Infinity, cell: -1 };
    fields.set(state, f);
  }
  // Rebuild at most every NAV_REFRESH seconds, and only when the player changed cell
  // (or after a wave reset rewound the clock).
  const elapsed = state.time - f.time;
  if (elapsed >= NAV_REFRESH || elapsed < 0 || f.cell < 0) {
    const cell = nearestWalkable(cellOf(state.player.x, state.player.y));
    if (cell !== f.cell || elapsed < 0) build(f, cell);
    f.cell = cell;
    f.time = state.time;
  }
  return f;
}

/** Path distance in cells from a point to the player, or -1 when unreachable. */
export function pathCells(state: GameState, x: number, y: number): number {
  return field(state).dist[cellOf(x, y)];
}

/**
 * Steering direction for a body chasing the player. Within a few cells, or with a
 * clear line, it heads straight at the player; otherwise it follows the flow field
 * downhill toward the neighbouring cell nearest the player.
 */
export function chaseDirection(state: GameState, body: Body, out: Vec): Vec {
  const p = state.player;
  const f = field(state);
  const cell = cellOf(body.x, body.y);
  const here = f.dist[cell];
  let tx = p.x, ty = p.y;
  if (here > 3 || here < 0) {
    const c = cell % NAV_COLS, r = (cell - c) / NAV_COLS;
    let best = here < 0 ? 0x7fff : here, target = -1;
    for (const [dc, dr] of NEIGHBOURS) {
      const nc = c + dc, nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= NAV_COLS || nr >= NAV_ROWS) continue;
      const n = nr * NAV_COLS + nc, d = f.dist[n];
      if (d >= 0 && d < best) { best = d; target = n; }
    }
    if (target >= 0) {
      tx = (target % NAV_COLS + 0.5) * NAV_CELL;
      ty = (Math.floor(target / NAV_COLS) + 0.5) * NAV_CELL;
    }
  }
  const dx = tx - body.x, dy = ty - body.y, d = Math.sqrt(dx * dx + dy * dy);
  out.x = d ? dx / d : 0; out.y = d ? dy / d : 0;
  return out;
}

// ---------- Spawning ----------

/** View half-extents used when the host hasn't reported its camera (1280x720 at 1.6x zoom). */
export const DEFAULT_VIEW = { halfWidth: 400, halfHeight: 225 } as const;

/**
 * A spawn point on walkable compound ground, reachable from the player, in a ring just
 * outside the camera view. Falls back to any reachable cell at least 300 units away.
 */
export function spawnPoint(state: GameState, radius: number, out: Vec): Vec {
  const view = state.view ?? DEFAULT_VIEW;
  const p = state.player;
  const valid = (x: number, y: number) => x > 0 && y > 0 && x < WORLD.width && y < WORLD.height
    && !blocked(x, y, radius + 4, true) && pathCells(state, x, y) >= 0;
  for (let attempt = 0; attempt < 16; attempt++) {
    const a = state.rng.next() * Math.PI * 2, cos = Math.cos(a), sin = Math.sin(a);
    const edge = Math.min(view.halfWidth / Math.max(1e-6, Math.abs(cos)), view.halfHeight / Math.max(1e-6, Math.abs(sin)));
    const r = edge + radius + 24 + state.rng.next() * 96;
    const x = p.x + cos * r, y = p.y + sin * r;
    if (valid(x, y)) { out.x = x; out.y = y; return out; }
  }
  const f = field(state);
  for (let attempt = 0; attempt < 64; attempt++) {
    const cell = Math.floor(state.rng.next() * f.dist.length);
    if (f.dist[cell] < 0) continue;
    const x = (cell % NAV_COLS + 0.5) * NAV_CELL, y = (Math.floor(cell / NAV_COLS) + 0.5) * NAV_CELL;
    if (Math.hypot(x - p.x, y - p.y) >= 300 && valid(x, y)) { out.x = x; out.y = y; return out; }
  }
  out.x = WORLD.start.x; out.y = WORLD.start.y;
  return out;
}

export const NAV_GRID = { cols: NAV_COLS, rows: NAV_ROWS, cell: NAV_CELL, walkable } as const;
