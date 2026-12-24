import { MAX_WEAPON_LIMIT, relicBonus } from './data/relics';
import { COVER_SURFACE, type Destructible, type Rect, type Surface, type TemplateKind } from './data/structures';
import { KICK_RADIUS, OPERATORS } from './data/classes';
import { ITEM_TRIGGERS } from './data/items';
import { rollWaveModifier, rollWaveObjective, SCENARIO } from './data/twists';
import type { Body, Enemy, GameState, PickupKind, RelicId, Tier, Vec } from './types';
import { CELL, CURB_WIDTH, hash4, rectGap, worldFor, type Cell, type Structure, type World } from './worldgen';

/*
 * World queries over the streamed cells: collision with walls (solid) and low cover,
 * line of sight, a local navigation flow field that slides with the player, spawn
 * placement just outside the view, and culling of enemies left far behind.
 *
 * Sites sit at least CELL_INSET inside their cell and bodies are at most REACH wide,
 * so a body only ever touches blockers of the cell it stands in.
 */

export interface Blocker { rect: Rect; solid: boolean; ballistic: boolean; surface: Surface; prop?: Destructible; stamp: number }
interface CellIndex { buckets: Blocker[][]; walkable?: Uint8Array }

const BUCKET = 200;
const BUCKETS = CELL / BUCKET;
const REACH = 40;
const index = new WeakMap<Cell, CellIndex>();

function indexOf(cell: Cell): CellIndex {
  let idx = index.get(cell);
  if (idx) return idx;
  const buckets: Blocker[][] = Array.from({ length: BUCKETS * BUCKETS }, () => []);
  const add = (rect: Rect, solid: boolean, surface: Surface, ballistic = solid, prop?: Destructible) => {
    const b: Blocker = { rect, solid, ballistic, surface, prop, stamp: 0 };
    const lx0 = rect.x0 - cell.bounds.x0 - REACH, lx1 = rect.x1 - cell.bounds.x0 + REACH;
    const ly0 = rect.y0 - cell.bounds.y0 - REACH, ly1 = rect.y1 - cell.bounds.y0 + REACH;
    for (let r = Math.max(0, Math.floor(ly0 / BUCKET)); r <= Math.min(BUCKETS - 1, Math.floor(ly1 / BUCKET)); r++) {
      for (let c = Math.max(0, Math.floor(lx0 / BUCKET)); c <= Math.min(BUCKETS - 1, Math.floor(lx1 / BUCKET)); c++) buckets[r * BUCKETS + c].push(b);
    }
  };
  for (const w of cell.walls) add(w, true, 'concrete');
  for (const c of cell.cover) for (let i = 0; i < c.rects.length; i++) {
    const prop = c.destructibles?.[i];
    add(c.rects[i], false, COVER_SURFACE[c.kind], Boolean(prop) || c.kind === 'car' || c.kind === 'fence', prop);
  }
  for (const s of cell.structures) for (const d of s.doors) {
    if (d.leaf) add(d.leaf.rect, false, 'wood', true, d.leaf);
  }
  idx = { buckets };
  index.set(cell, idx);
  return idx;
}

function near(world: World, x: number, y: number): Blocker[] {
  const cell = world.cellAt(x, y);
  const c = Math.min(BUCKETS - 1, Math.floor((x - cell.bounds.x0) / BUCKET)), r = Math.min(BUCKETS - 1, Math.floor((y - cell.bounds.y0) / BUCKET));
  return indexOf(cell).buckets[r * BUCKETS + c];
}

/** The World a run is played in. */
export const worldOf = (state: GameState): World => worldFor(state.worldSeed);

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

/** Keep the warning footprint clear of walls, props and overhanging tree art. */
export function hazardGroundClear(state: GameState, world: World, tile: Rect): boolean {
  // The largest canopy extends up to 95 units from its trunk.
  const canopyReach = 96;
  const firstRow = Math.floor((tile.y0 - canopyReach) / CELL);
  const lastRow = Math.floor((tile.y1 + canopyReach) / CELL);
  const firstCol = Math.floor((tile.x0 - canopyReach) / CELL);
  const lastCol = Math.floor((tile.x1 + canopyReach) / CELL);
  for (let row = firstRow; row <= lastRow; row++) {
    for (let col = firstCol; col <= lastCol; col++) {
      const { walls, cover, trees, structures } = world.cell(col, row);
      if (walls.some(wall => rectGap(tile, wall) === 0)) return false;
      if (cover.some(piece => piece.rects.some(rect => rectGap(tile, rect) === 0))) return false;
      for (const structure of structures) {
        for (const { leaf } of structure.doors) {
          if (leaf && rectGap(tile, leaf.rect) === 0) return false;
        }
      }
      if (trees.some(tree => rectDistance(tile, tree.x, tree.y) < tree.radius * 1.35)) return false;
    }
  }
  return !state.barrels.some(barrel => !barrel.exploded
    && rectDistance(tile, barrel.x, barrel.y) < barrel.radius);
}

/** Breach & Clear reinforces doors: they take twice the damage to break this wave. */
export function propMaxHp(state: GameState, prop: Destructible): number {
  return prop.kind === 'door' && state.waveModifier === 'breach_clear' ? prop.maxHp * SCENARIO.breachDoorHp : prop.maxHp;
}

export function propHp(state: GameState, prop: Destructible): number {
  return state.propDamage.get(prop.key)?.hp ?? propMaxHp(state, prop);
}

/** Breacher operator door kick: shove and stagger enemies standing near the door it smashes. */
function doorKick(state: GameState, prop: Destructible): void {
  const impulse = OPERATORS[state.operator].kickImpulse;
  if (!impulse) return;
  const cx = (prop.rect.x0 + prop.rect.x1) / 2, cy = (prop.rect.y0 + prop.rect.y1) / 2;
  const px = state.player.x, py = state.player.y;
  for (const e of state.enemies) {
    if (e.hp <= 0 || e.spawnTime > 0 || (e.x - cx) ** 2 + (e.y - cy) ** 2 > KICK_RADIUS ** 2) continue;
    const dx = e.x - px, dy = e.y - py, d = Math.hypot(dx, dy) || 1;
    const scale = e.kind === 'apex' ? 0.15 : 1;
    e.impulse.x += dx / d * impulse * scale;
    e.impulse.y += dy / d * impulse * scale;
    if (e.kind !== 'apex') e.stun = Math.max(e.stun ?? 0, 0.35);
  }
}

export function damageProp(state: GameState, prop: Destructible, damage: number, x: number, y: number, hostile = false): void {
  const record = state.propDamage.get(prop.key);
  const before = record?.hp ?? propMaxHp(state, prop);
  if (before <= 0) return;
  const hp = Math.max(0, before - damage);
  if (record) { record.hp = hp; record.time = state.time; }
  else state.propDamage.set(prop.key, { hp, time: state.time, prop });
  if (!hp && prop.kind !== 'door') {
    const field = fields.get(state);
    if (field) field.cell = NaN;
  }
  state.events?.push({ type: 'impact', surface: 'wood', x, y, hostile, shattered: hp === 0 });
  if (hp === 0 && !hostile) {
    state.propsBroken++;
    if (prop.kind === 'door' && state.player.items.includes('breacher_boots')) {
      state.player.breachTime = ITEM_TRIGGERS.breacherBoots.duration;
    }
    if (prop.kind === 'door') doorKick(state, prop);
  }
  if (hp === 0 && prop.kind === 'crate' && state.crateSalvage < 4 && state.gems.length < 192) {
    const roll = hash4(state.worldSeed, Math.round(prop.rect.x0), Math.round(prop.rect.y0), state.wave);
    if (roll < 0.25) {
      const scrap = roll < 0.1 && state.crateSalvage < 3 ? 2 : 1;
      state.crateSalvage += scrap;
      state.gems.push({ x: (prop.rect.x0 + prop.rect.x1) / 2, y: (prop.rect.y0 + prop.rect.y1) / 2, radius: 5, scrap, xp: 0 });
    }
  }
}

/** Whether (x, y) lies inside any building room (cutaway interiors; open sites have no rooms). */
export function indoors(state: GameState, x: number, y: number): boolean {
  for (const s of worldOf(state).cellAt(x, y).structures) {
    if (!s.rooms.length || x < s.bounds.x0 || x > s.bounds.x1 || y < s.bounds.y0 || y > s.bounds.y1) continue;
    for (const room of s.rooms) {
      const r = room.rect;
      if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) return true;
    }
  }
  return false;
}

/**
 * Standing doors and crates whose nearest point is within `radius` of (x, y) and inside the
 * `arc` (radians, centred on `angle`). Used by the Breaching Axe cleave.
 */
export function propsInArc(state: GameState, x: number, y: number, radius: number, angle: number, arc: number, out: Destructible[]): Destructible[] {
  out.length = 0;
  const world = worldOf(state);
  const cx = Math.cos(angle), cy = Math.sin(angle);
  for (const reach of [0, 0.5, 0.9]) {
    for (const b of near(world, x + cx * radius * reach, y + cy * radius * reach)) {
      const prop = b.prop;
      if (!prop || out.includes(prop) || propHp(state, prop) <= 0) continue;
      const nx = Math.max(b.rect.x0, Math.min(x, b.rect.x1)), ny = Math.max(b.rect.y0, Math.min(y, b.rect.y1));
      const dx = nx - x, dy = ny - y, d = Math.hypot(dx, dy);
      if (d > radius) continue;
      if (d > 1 && Math.abs(wrapAngle(Math.atan2(dy, dx) - angle)) > arc / 2) continue;
      out.push(prop);
    }
  }
  return out;
}

export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function present(b: Blocker, state?: GameState): boolean {
  return !b.prop || (state ? propHp(state, b.prop) > 0 : b.prop.kind !== 'door');
}

/** The raised lip is a ground surface. It doesn't obstruct bodies or rounds in flight. */
export function curbSurfaceAt(world: World, x: number, y: number): Surface | undefined {
  let curb = false;
  for (const road of world.cellAt(x, y).roads) {
    if (road.kind !== 'street') continue;
    const dx = road.bx - road.ax, dy = road.by - road.ay;
    const t = Math.max(0, Math.min(1, ((x - road.ax) * dx + (y - road.ay) * dy) / (dx * dx + dy * dy)));
    const d2 = (x - road.ax - t * dx) ** 2 + (y - road.ay - t * dy) ** 2;
    const half = road.width / 2;
    if (d2 <= half ** 2) return undefined; // Asphalt covers the curb at junctions.
    if (d2 <= (half + CURB_WIDTH) ** 2) curb = true;
  }
  return curb ? 'concrete' : undefined;
}

const scratch: Vec = { x: 0, y: 0 };

/** Pushes a body out of walls and cover. Returns whether it moved, with the last normal in `contact`. */
export function resolveWorld(world: World, body: Body, contact?: Vec, state?: GameState, bash = 0): boolean {
  let touched = false;
  for (let pass = 0; pass < 2; pass++) {
    let moved = false;
    for (const b of near(world, body.x, body.y)) {
      if (!present(b, state)) continue;
      const depth = body.radius - rectDistance(b.rect, body.x, body.y, scratch);
      if (depth <= 0) continue;
      if (state && bash > 0 && pass === 0 && b.prop?.kind === 'door') {
        damageProp(state, b.prop, bash, body.x, body.y, body !== state.player);
        if (propHp(state, b.prop) <= 0) continue;
      }
      body.x += scratch.x * depth;
      body.y += scratch.y * depth;
      if (contact) { contact.x = scratch.x; contact.y = scratch.y; }
      touched = moved = true;
    }
    if (!moved) break;
  }
  return touched;
}

/** Whether a circle overlaps a wall (or, with `cover`, low cover too). */
export function blocked(world: World, x: number, y: number, radius: number, cover: boolean, state?: GameState, ignoreDoors = false): boolean {
  for (const b of near(world, x, y)) {
    if (!(b.solid || cover) || (ignoreDoors && b.prop?.kind === 'door') || !present(b, state)) continue;
    if (rectDistance(b.rect, x, y) < radius) return true;
  }
  return false;
}

/** First intersection of a segment and a rectangle expanded by pad. */
function rectTime(ax: number, ay: number, dx: number, dy: number, r: Rect, pad = 0): number {
  let enter = 0, exit = 1;
  const x0 = r.x0 - pad, x1 = r.x1 + pad, y0 = r.y0 - pad, y1 = r.y1 + pad;
  if (dx === 0) {
    if (ax < x0 || ax > x1) return Infinity;
  } else {
    enter = Math.max(enter, ((dx > 0 ? x0 : x1) - ax) / dx);
    exit = Math.min(exit, ((dx > 0 ? x1 : x0) - ax) / dx);
  }
  if (dy === 0) {
    if (ay < y0 || ay > y1) return Infinity;
  } else {
    enter = Math.max(enter, ((dy > 0 ? y0 : y1) - ay) / dy);
    exit = Math.min(exit, ((dy > 0 ? y1 : y0) - ay) / dy);
  }
  return enter <= exit ? enter : Infinity;
}

export interface SurfaceHit { time: number; blocker?: Blocker }

/** Sweep the round against the relevant collision buckets without allocating a result. */
export function sweepSurface(state: GameState, world: World, x: number, y: number, dx: number, dy: number,
  pad: number, hostile: boolean, out: SurfaceHit): void {
  out.time = Infinity;
  out.blocker = undefined;
  stamp++;
  const x0 = Math.min(x, x + dx), x1 = Math.max(x, x + dx);
  const y0 = Math.min(y, y + dy), y1 = Math.max(y, y + dy);
  for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
    const cell = world.cell(cx, cy);
    const { buckets } = indexOf(cell);
    const ox = cell.bounds.x0, oy = cell.bounds.y0;
    const c0 = Math.max(0, Math.floor((x0 - ox) / BUCKET)), c1 = Math.min(BUCKETS - 1, Math.floor((x1 - ox) / BUCKET));
    const r0 = Math.max(0, Math.floor((y0 - oy) / BUCKET)), r1 = Math.min(BUCKETS - 1, Math.floor((y1 - oy) / BUCKET));
    for (let row = r0; row <= r1; row++) for (let col = c0; col <= c1; col++) {
      for (const b of buckets[row * BUCKETS + col]) {
        if (b.stamp === stamp || (!hostile && !b.ballistic) || !present(b, state)) continue;
        b.stamp = stamp;
        const t = rectTime(x, y, dx, dy, b.rect, pad);
        if (t >= out.time) continue;
        out.time = t;
        out.blocker = b;
      }
    }
  }
}

let stamp = 0;
/** Whether walls (and, with `cover`, low cover) break the line between two points. */
export function lineBlocked(world: World, ax: number, ay: number, bx: number, by: number, cover = false, state?: GameState): boolean {
  stamp++;
  const x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), y0 = Math.min(ay, by), y1 = Math.max(ay, by);
  for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
    const cell = world.cell(cx, cy);
    if (!cell.walls.length && !(cover && cell.cover.length)) continue;
    const { buckets } = indexOf(cell);
    const ox = cell.bounds.x0, oy = cell.bounds.y0;
    const c0 = Math.max(0, Math.floor((x0 - ox) / BUCKET)), c1 = Math.min(BUCKETS - 1, Math.floor((x1 - ox) / BUCKET));
    const r0 = Math.max(0, Math.floor((y0 - oy) / BUCKET)), r1 = Math.min(BUCKETS - 1, Math.floor((y1 - oy) / BUCKET));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      for (const b of buckets[r * BUCKETS + c]) {
        if (b.stamp === stamp || !(b.solid || cover || (state && b.prop?.kind === 'door')) || !present(b, state)) continue;
        b.stamp = stamp;
        if (rectTime(ax, ay, bx - ax, by - ay, b.rect) !== Infinity) return true;
      }
    }
  }
  return false;
}

// ---------- Sliding local navigation ----------

export const NAV_CELL = 40;
/** The flow field covers a NAV_SIZE x NAV_SIZE window of nav cells centred on the player. */
export const NAV_SIZE = 64;
const NAV_PER_CELL = CELL / NAV_CELL;
const NAV_CLEARANCE = 18;
const NAV_REFRESH = 0.3;

/** Walkability of one macro cell at nav resolution, computed once per generated cell. */
function walkableOf(world: World, cell: Cell): Uint8Array {
  const idx = indexOf(cell);
  if (idx.walkable) return idx.walkable;
  const w = new Uint8Array(NAV_PER_CELL * NAV_PER_CELL);
  for (let r = 0; r < NAV_PER_CELL; r++) for (let c = 0; c < NAV_PER_CELL; c++) {
    const x = cell.bounds.x0 + (c + 0.5) * NAV_CELL, y = cell.bounds.y0 + (r + 0.5) * NAV_CELL;
    w[r * NAV_PER_CELL + c] = blocked(world, x, y, NAV_CLEARANCE, true) ? 0 : 1;
  }
  idx.walkable = w;
  return w;
}

/** Walkable test at nav resolution for any world point. */
export function navWalkable(world: World, x: number, y: number): boolean {
  const cell = world.cellAt(x, y);
  const c = Math.floor((x - cell.bounds.x0) / NAV_CELL), r = Math.floor((y - cell.bounds.y0) / NAV_CELL);
  return walkableOf(world, cell)[r * NAV_PER_CELL + c] === 1;
}

interface Field { dist: Int16Array; walk: Uint8Array; ox: number; oy: number; time: number; cell: number; seed: number }
const fields = new WeakMap<GameState, Field>();
const queue = new Int32Array(NAV_SIZE * NAV_SIZE);

function fillWindow(world: World, f: Field): void {
  // Copy row segments macro cell by macro cell, so each cell is looked up once per row.
  for (let r = 0; r < NAV_SIZE; r++) {
    const gy = f.oy + r, cy = Math.floor(gy / NAV_PER_CELL), row = (gy - cy * NAV_PER_CELL) * NAV_PER_CELL;
    for (let c = 0; c < NAV_SIZE;) {
      const gx = f.ox + c, cx = Math.floor(gx / NAV_PER_CELL);
      const w = walkableOf(world, world.cell(cx, cy));
      const lx = gx - cx * NAV_PER_CELL, run = Math.min(NAV_PER_CELL - lx, NAV_SIZE - c);
      f.walk.set(w.subarray(row + lx, row + lx + run), r * NAV_SIZE + c);
      c += run;
    }
  }
}

/** Reopen nav cells previously occupied by wooden cover destroyed in this run. */
function openClearedCover(state: GameState, world: World, f: Field): void {
  for (const { hp, prop } of state.propDamage.values()) {
    if (hp > 0 || prop.kind === 'door') continue;
    const r = prop.rect;
    const c0 = Math.max(0, Math.floor((r.x0 - NAV_CLEARANCE) / NAV_CELL) - f.ox);
    const c1 = Math.min(NAV_SIZE - 1, Math.floor((r.x1 + NAV_CLEARANCE) / NAV_CELL) - f.ox);
    const r0 = Math.max(0, Math.floor((r.y0 - NAV_CLEARANCE) / NAV_CELL) - f.oy);
    const r1 = Math.min(NAV_SIZE - 1, Math.floor((r.y1 + NAV_CLEARANCE) / NAV_CELL) - f.oy);
    for (let row = r0; row <= r1; row++) for (let col = c0; col <= c1; col++) {
      const i = row * NAV_SIZE + col;
      if (f.walk[i]) continue;
      const x = (f.ox + col + 0.5) * NAV_CELL, y = (f.oy + row + 0.5) * NAV_CELL;
      if (!blocked(world, x, y, NAV_CLEARANCE, true, state, true)) f.walk[i] = 1;
    }
  }
}

function bfs(f: Field, origin: number): void {
  const { dist, walk } = f;
  dist.fill(-1);
  if (origin < 0) return;
  let head = 0, tail = 0;
  dist[origin] = 0;
  queue[tail++] = origin;
  while (head < tail) {
    const cell = queue[head++], c = cell % NAV_SIZE, next = dist[cell] + 1;
    if (c + 1 < NAV_SIZE && walk[cell + 1] && dist[cell + 1] < 0) { dist[cell + 1] = next; queue[tail++] = cell + 1; }
    if (c > 0 && walk[cell - 1] && dist[cell - 1] < 0) { dist[cell - 1] = next; queue[tail++] = cell - 1; }
    if (cell + NAV_SIZE < dist.length && walk[cell + NAV_SIZE] && dist[cell + NAV_SIZE] < 0) { dist[cell + NAV_SIZE] = next; queue[tail++] = cell + NAV_SIZE; }
    if (cell >= NAV_SIZE && walk[cell - NAV_SIZE] && dist[cell - NAV_SIZE] < 0) { dist[cell - NAV_SIZE] = next; queue[tail++] = cell - NAV_SIZE; }
  }
}

/** Window-local index of a world point, or -1 outside the window. */
function local(f: Field, x: number, y: number): number {
  const c = Math.floor(x / NAV_CELL) - f.ox, r = Math.floor(y / NAV_CELL) - f.oy;
  return c < 0 || r < 0 || c >= NAV_SIZE || r >= NAV_SIZE ? -1 : r * NAV_SIZE + c;
}

function field(state: GameState): Field {
  let f = fields.get(state);
  if (!f || f.seed !== state.worldSeed) {
    f = { dist: new Int16Array(NAV_SIZE * NAV_SIZE), walk: new Uint8Array(NAV_SIZE * NAV_SIZE), ox: 0, oy: 0, time: -Infinity, cell: NaN, seed: state.worldSeed };
    fields.set(state, f);
  }
  const elapsed = state.time - f.time;
  if (elapsed >= NAV_REFRESH || elapsed < 0) {
    const px = Math.floor(state.player.x / NAV_CELL), py = Math.floor(state.player.y / NAV_CELL);
    const key = py * 1e6 + px;
    if (key !== f.cell || elapsed < 0) {
      // Slide the window so the player stays at its centre, then rebuild the field.
      const world = worldOf(state);
      f.ox = px - NAV_SIZE / 2;
      f.oy = py - NAV_SIZE / 2;
      fillWindow(world, f);
      openClearedCover(state, world, f);
      let origin = local(f, state.player.x, state.player.y);
      if (origin >= 0 && !f.walk[origin]) origin = nearestWalkable(f, origin);
      bfs(f, origin);
      f.cell = key;
    }
    f.time = state.time;
  }
  return f;
}

function nearestWalkable(f: Field, cell: number): number {
  const c0 = cell % NAV_SIZE, r0 = Math.floor(cell / NAV_SIZE);
  for (let ring = 1; ring < 6; ring++) for (let dr = -ring; dr <= ring; dr++) for (let dc = -ring; dc <= ring; dc++) {
    const c = c0 + dc, r = r0 + dr;
    if (c >= 0 && r >= 0 && c < NAV_SIZE && r < NAV_SIZE && f.walk[r * NAV_SIZE + c]) return r * NAV_SIZE + c;
  }
  return cell;
}

/** Path distance in nav cells from a point to the player, or -1 when unreachable or outside the window. */
export function pathCells(state: GameState, x: number, y: number): number {
  const f = field(state), i = local(f, x, y);
  return i < 0 ? -1 : f.dist[i];
}

const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/**
 * Steering direction for a body chasing the player: straight in when close or outside
 * the window, otherwise downhill on the flow field toward the neighbour nearest the player.
 */
export function chaseDirection(state: GameState, body: Body, out: Vec): Vec {
  const p = state.player, f = field(state);
  const i = local(f, body.x, body.y);
  const here = i < 0 ? -1 : f.dist[i];
  let tx = p.x, ty = p.y;
  if (i >= 0 && (here > 3 || here < 0)) {
    const c = i % NAV_SIZE, r = (i - c) / NAV_SIZE;
    let best = here < 0 ? 0x7fff : here, target = -1;
    for (const [dc, dr] of NEIGHBOURS) {
      const nc = c + dc, nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= NAV_SIZE || nr >= NAV_SIZE) continue;
      const n = nr * NAV_SIZE + nc, d = f.dist[n];
      if (d >= 0 && d < best) { best = d; target = n; }
    }
    if (target >= 0) {
      tx = (f.ox + target % NAV_SIZE + 0.5) * NAV_CELL;
      ty = (f.oy + Math.floor(target / NAV_SIZE) + 0.5) * NAV_CELL;
    }
  }
  const dx = tx - body.x, dy = ty - body.y, d = Math.sqrt(dx * dx + dy * dy);
  out.x = d ? dx / d : 0; out.y = d ? dy / d : 0;
  return out;
}

// ---------- Spawning and culling ----------

/** View half-extents used when the host hasn't reported its camera (1280x720 at 1.6x zoom). */
export const DEFAULT_VIEW = { halfWidth: 400, halfHeight: 225 } as const;

/**
 * A spawn point on walkable ground, reachable from the player, in a ring just outside
 * the camera view. Falls back to any reachable window cell at least 300 units away.
 */
export function spawnPoint(state: GameState, radius: number, out: Vec): Vec {
  const view = state.view ?? DEFAULT_VIEW;
  const world = worldOf(state);
  const p = state.player;
  const valid = (x: number, y: number) => !blocked(world, x, y, radius + 4, true, state) && pathCells(state, x, y) >= 0;
  for (let attempt = 0; attempt < 16; attempt++) {
    const a = state.rng.next() * Math.PI * 2, cos = Math.cos(a), sin = Math.sin(a);
    const edge = Math.min(view.halfWidth / Math.max(1e-6, Math.abs(cos)), view.halfHeight / Math.max(1e-6, Math.abs(sin)));
    const r = edge + radius + 24 + state.rng.next() * 96;
    const x = p.x + cos * r, y = p.y + sin * r;
    if (valid(x, y)) { out.x = x; out.y = y; return out; }
  }
  const f = field(state);
  for (let attempt = 0; attempt < 64; attempt++) {
    const i = Math.floor(state.rng.next() * f.dist.length);
    if (f.dist[i] < 0) continue;
    const x = (f.ox + i % NAV_SIZE + 0.5) * NAV_CELL, y = (f.oy + Math.floor(i / NAV_SIZE) + 0.5) * NAV_CELL;
    if (Math.hypot(x - p.x, y - p.y) >= 300 && valid(x, y)) { out.x = x; out.y = y; return out; }
  }
  out.x = p.x + 300; out.y = p.y;
  return out;
}

/** Seconds an enemy may stay stranded before it is brought back near the player. */
export const STRAND_TIME = 2.5;
const strand = new WeakMap<Enemy, number>();
const respawn: Vec = { x: 0, y: 0 };

/**
 * Enemies left far behind (well past the view, outside the nav window, or with no path)
 * are moved back into the spawn ring after STRAND_TIME, keeping their health, so combat
 * stays dense as the player travels. Returns how many were moved this call.
 */
export function cullStragglers(state: GameState, dt: number): number {
  const view = state.view ?? DEFAULT_VIEW;
  const limit = Math.hypot(view.halfWidth, view.halfHeight) + 700;
  const p = state.player;
  let moved = 0;
  for (const e of state.enemies) {
    if (e.hp <= 0 || e.spawnTime > 0) continue;
    const far = Math.hypot(e.x - p.x, e.y - p.y) > limit || pathCells(state, e.x, e.y) < 0;
    if (!far) { strand.delete(e); continue; }
    const t = (strand.get(e) ?? 0) + dt;
    if (t < STRAND_TIME) { strand.set(e, t); continue; }
    strand.delete(e);
    spawnPoint(state, e.radius, respawn);
    e.x = respawn.x; e.y = respawn.y;
    e.impulse.x = e.impulse.y = 0;
    e.chargeTell = e.chargeTime = 0;
    moved++;
  }
  return moved;
}

export const MAX_WAVE_PICKUPS = 6;
export const MAX_WAVE_BARRELS = 8;
export const BARREL_HP = 25;

/** Returns the uppercase landmark label for the building room containing (x, y), or undefined if outdoors. */
export function landmarkAt(state: GameState, x = state.player.x, y = state.player.y): string | undefined {
  const cell = worldOf(state).cellAt(x, y);
  for (const s of cell.structures) {
    if (!s.landmarkLabel || x < s.bounds.x0 || x > s.bounds.x1 || y < s.bounds.y0 || y > s.bounds.y1) continue;
    for (const room of s.rooms) {
      const r = room.rect;
      if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) return s.landmarkLabel;
    }
  }
  return undefined;
}

function biasedPickup(kind: TemplateKind, roll: number): PickupKind {
  if (kind === 'clinic') return roll < 0.65 ? 'medkit' : roll < 0.85 ? 'overclock' : 'supply_crate';
  if (kind === 'precinct') return roll < 0.6 ? 'overclock' : roll < 0.8 ? 'medkit' : roll < 0.9 ? 'salvage_cache' : 'supply_crate';
  return roll < 0.5 ? 'salvage_cache' : roll < 0.75 ? 'medkit' : roll < 0.9 ? 'overclock' : 'supply_crate';
}

/**
 * Deterministically clears and respawns interior pickups and explosive barrels for the current wave
 * around the player's active macro-cell neighborhood. Uses coordinate/wave hashes so combat RNG is unaffected.
 */
export function spawnWaveFeatures(state: GameState): void {
  state.propDamage.clear();
  state.crateSalvage = 0;
  for (const w of state.player.weapons) w.burst = undefined;
  // A reset may close a leaf under the player. Move them clear before combat resumes.
  resolveWorld(worldOf(state), state.player, undefined, state);
  state.pickups.length = 0;
  state.barrels.length = 0;
  state.waveModifier = rollWaveModifier(state.worldSeed, state.wave);
  state.objective = undefined;
  const world = worldOf(state);
  const px = state.player.x, py = state.player.y;
  const pcx = Math.floor(px / CELL), pcy = Math.floor(py / CELL);
  // Breach & Clear reaches further so more buildings get stocked.
  const reach = state.waveModifier === 'breach_clear' ? 1500 : 900;
  const c0 = Math.floor((px - reach) / CELL), c1 = Math.floor((px + reach) / CELL);
  const r0 = Math.floor((py - reach) / CELL), r1 = Math.floor((py + reach) / CELL);
  const structures: Structure[] = [];
  for (let cy = r0; cy <= r1; cy++) {
    for (let cx = c0; cx <= c1; cx++) {
      for (const s of world.cell(cx, cy).structures) {
        if (s.rooms.length > 0) structures.push(s);
      }
    }
  }
  if (!structures.length) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      for (const s of world.cell(pcx + dx, pcy + dy).structures) if (s.rooms.length > 0) structures.push(s);
    }
  }
  structures.sort((a, b) => {
    const ax = (a.bounds.x0 + a.bounds.x1) / 2 - px, ay = (a.bounds.y0 + a.bounds.y1) / 2 - py;
    const bx = (b.bounds.x0 + b.bounds.x1) / 2 - px, by = (b.bounds.y0 + b.bounds.y1) / 2 - py;
    return ax * ax + ay * ay - (bx * bx + by * by);
  });

function biasedRelic(kind: TemplateKind, canSling: boolean, roll: number): RelicId {
  if (canSling && roll < 0.22) return 'sling';
  if (kind === 'clinic') return roll < 0.58 ? 'auto_injector' : 'kevlar_rig';
  if (kind === 'precinct') return roll < 0.44 ? 'reflex_chip' : roll < 0.74 ? 'recon_uplink' : 'kevlar_rig';
  if (kind === 'warehouse') return roll < 0.44 ? 'ap_ammo' : roll < 0.72 ? 'recon_uplink' : 'salvage_scanner';
  return roll < 0.6 ? 'salvage_scanner' : 'reflex_chip';
}

function relicTierForWave(wave: number, rareBonus: number, roll: number): Tier {
  const r = Math.max(0, roll - rareBonus);
  if (wave >= 18 && r < 0.14) return 4;
  if (wave >= 10 && r < 0.3) return 3;
  if (wave >= 5 && r < 0.52) return 2;
  return 1;
}

  // 1. Interior pickups inside reachable rooms (1-2 per landmark, capped at MAX_WAVE_PICKUPS).
  const inset = 54;
  const rareBonus = relicBonus(state.player.relics, 'salvage_scanner')?.rareBonus ?? 0;
  let relicPlaced = false;
  // Breach & Clear stocks every room of the nearest buildings.
  const breach = state.waveModifier === 'breach_clear';
  const pickupCap = breach ? SCENARIO.breachPickups : MAX_WAVE_PICKUPS;
  for (let si = 0; si < structures.length && state.pickups.length < pickupCap; si++) {
    const s = structures[si];
    let placedInBuilding = 0;
    const perBuilding = breach ? s.rooms.length : Math.min(2, s.rooms.length);
    for (let ri = 0; ri < s.rooms.length && placedInBuilding < perBuilding && state.pickups.length < pickupCap; ri++) {
      const room = s.rooms[(ri + state.wave) % s.rooms.length];
      const r = room.rect;
      const w = r.x1 - r.x0 - inset * 2, h = r.y1 - r.y0 - inset * 2;
      if (w < 40 || h < 40) continue;
      for (let attempt = 0; attempt < 12; attempt++) {
        const hx = hash4(state.worldSeed, state.wave, si * 97 + ri * 17 + attempt, 701);
        const hy = hash4(state.worldSeed, state.wave, si * 97 + ri * 17 + attempt, 702);
        const x = r.x0 + inset + hx * w;
        const y = r.y0 + inset + hy * h;
        if (blocked(world, x, y, 24, true) || !navWalkable(world, x, y)) continue;
        if (state.pickups.some(p => (p.x - x) ** 2 + (p.y - y) ** 2 < 100 ** 2)) continue;
        const kindRoll = hash4(state.worldSeed, state.wave, si * 53 + ri * 13 + attempt, 703);
        const relicRoll = hash4(state.worldSeed, state.wave, si * 71 + ri * 19 + attempt, 704);
        const wantsRelic = !relicPlaced && state.wave >= 2 && relicRoll < 0.55 + rareBonus;
        if (wantsRelic) {
          const canSling = (state.player.maxWeaponSlots || 6) < MAX_WEAPON_LIMIT;
          const relic = biasedRelic(s.kind, canSling, kindRoll);
          const tier = relic === 'sling' ? 1 : relicTierForWave(state.wave, rareBonus, hash4(state.worldSeed, state.wave, si * 37 + ri, 705));
          state.pickups.push({ id: state.wave * 100 + state.pickups.length + 1, kind: 'relic', relic, tier, x, y, radius: 14 });
          relicPlaced = true;
        } else {
          state.pickups.push({ id: state.wave * 100 + state.pickups.length + 1, kind: biasedPickup(s.kind, kindRoll), x, y, radius: 13 });
        }
        placedInBuilding++;
        break;
      }
    }
  }

  // 2. Shootable explosive barrels: inside Warehouse bays and outdoor corners (extra during Volatile Stockpile).
  const barrelCap = state.waveModifier === 'volatile_stockpile' ? MAX_WAVE_BARRELS + 6 : MAX_WAVE_BARRELS;
  const tryBarrel = (x: number, y: number): boolean => {
    if (state.barrels.length >= barrelCap) return false;
    if (blocked(world, x, y, 42, true) || !navWalkable(world, x, y)) return false;
    if ((x - px) ** 2 + (y - py) ** 2 < 90 ** 2) return false;
    if (state.barrels.some(b => (b.x - x) ** 2 + (b.y - y) ** 2 < 120 ** 2)) return false;
    if (state.pickups.some(p => (p.x - x) ** 2 + (p.y - y) ** 2 < 64 ** 2)) return false;
    state.barrels.push({ id: state.wave * 100 + state.barrels.length + 1, x, y, radius: 14, hp: BARREL_HP, maxHp: BARREL_HP, fuse: 0, exploded: false });
    return true;
  };

  for (let si = 0; si < structures.length && state.barrels.length < barrelCap; si++) {
    const s = structures[si];
    if (s.kind === 'warehouse' || state.waveModifier === 'volatile_stockpile') {
      const bay = s.rooms.find(rm => rm.name === 'Main bay') ?? s.rooms[0];
      if (bay) {
        const r = bay.rect;
        const w = r.x1 - r.x0 - 160, h = r.y1 - r.y0 - 160;
        if (w > 40 && h > 40) {
          let placed = 0;
          const targetCount = s.kind === 'warehouse' ? 2 : 1;
          for (let attempt = 0; attempt < 16 && placed < targetCount; attempt++) {
            const x = r.x0 + 80 + hash4(state.worldSeed, state.wave, si * 41 + attempt, 801) * w;
            const y = r.y0 + 80 + hash4(state.worldSeed, state.wave, si * 41 + attempt, 802) * h;
            if (tryBarrel(x, y)) placed++;
          }
        }
      }
    }
    // Outdoor corner barrels near landmarks, offset safely outside walls.
    const corners: readonly [number, number][] = [
      [s.bounds.x0 - 68, s.bounds.y0 - 68],
      [s.bounds.x1 + 68, s.bounds.y0 - 68],
      [s.bounds.x0 - 68, s.bounds.y1 + 68],
      [s.bounds.x1 + 68, s.bounds.y1 + 68],
    ];
    const pick = Math.floor(hash4(state.worldSeed, state.wave, si, 803) * corners.length);
    const maxCorners = state.waveModifier === 'volatile_stockpile' ? 2 : 1;
    let added = 0;
    for (let k = 0; k < corners.length && added < maxCorners; k++) {
      const [cx, cy] = corners[(pick + k) % corners.length];
      if (tryBarrel(cx, cy)) added++;
    }
  }
  if (state.waveModifier === 'volatile_stockpile') {
    for (let attempt = 0; attempt < 32 && state.barrels.length < barrelCap; attempt++) {
      const ang = hash4(state.worldSeed, state.wave, attempt, 804) * Math.PI * 2;
      const dist = 140 + hash4(state.worldSeed, state.wave, attempt, 805) * 760;
      tryBarrel(px + Math.cos(ang) * dist, py + Math.sin(ang) * dist);
    }
  }

  // 2b. Breach & Clear: breakable loot crates across the rooms (Barrel entities flagged `crate`).
  if (breach) {
    let crates = 0;
    for (let si = 0; si < structures.length && crates < SCENARIO.breachCrates; si++) {
      const s = structures[si];
      for (let ri = 0; ri < s.rooms.length && crates < SCENARIO.breachCrates; ri++) {
        const r = s.rooms[ri].rect;
        const w = r.x1 - r.x0 - 90, h = r.y1 - r.y0 - 90;
        if (w < 20 || h < 20) continue;
        // Up to two crates per room.
        for (let attempt = 0, inRoom = 0; attempt < 16 && inRoom < 2 && crates < SCENARIO.breachCrates; attempt++) {
          const x = r.x0 + 45 + hash4(state.worldSeed, state.wave, si * 59 + ri * 11 + attempt, 811) * w;
          const y = r.y0 + 45 + hash4(state.worldSeed, state.wave, si * 59 + ri * 11 + attempt, 812) * h;
          if (blocked(world, x, y, 24, true) || !navWalkable(world, x, y)) continue;
          if (state.barrels.some(b => (b.x - x) ** 2 + (b.y - y) ** 2 < 90 ** 2)) continue;
          if (state.pickups.some(p => (p.x - x) ** 2 + (p.y - y) ** 2 < 60 ** 2)) continue;
          state.barrels.push({ id: state.wave * 100 + 50 + crates, x, y, radius: 14, hp: 30, maxHp: 30, fuse: 0, exploded: false, crate: true });
          crates++;
          inRoom++;
        }
      }
    }
  }

  // 3. Optional Mini-Objective (HVT or Supply Flare) anchored inside a reachable landmark room.
  const objKind = rollWaveObjective(state.worldSeed, state.wave);
  if (objKind && structures.length) {
    outer: for (let si = 0; si < structures.length; si++) {
      const s = structures[si];
      for (let ri = 0; ri < s.rooms.length; ri++) {
        const r = s.rooms[(ri + state.wave) % s.rooms.length].rect;
        const w = r.x1 - r.x0 - inset * 2, h = r.y1 - r.y0 - inset * 2;
        if (w < 40 || h < 40) continue;
        for (let attempt = 0; attempt < 12; attempt++) {
          const x = r.x0 + inset + hash4(state.worldSeed, state.wave, si * 31 + ri * 7 + attempt, 901) * w;
          const y = r.y0 + inset + hash4(state.worldSeed, state.wave, si * 31 + ri * 7 + attempt, 902) * h;
          if (blocked(world, x, y, 26, true) || !navWalkable(world, x, y)) continue;
          const duration = objKind === 'supply_flare' ? 19 : 999;
          state.objective = { kind: objKind, x, y, timer: duration, maxTimer: duration, completed: false };
          break outer;
        }
      }
    }
  }
}
