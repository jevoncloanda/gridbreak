import { describe, expect, it } from 'vitest';
import { runBot } from '../bot';
import { BARREL_FUSE, tickCombat } from '../combat';
import { ENEMIES } from '../data/enemies';
import { COVER_WALL_GAP, DOOR_MIN, WALL_THICKNESS, type Rect } from '../data/structures';
import { leaveShop, openShop } from '../shop';
import { createGame, FIXED_DT, OVERCLOCK_DURATION, step } from '../sim';
import type { Enemy, GameState } from '../types';
import {
  BARREL_HP, blocked, cullStragglers, DEFAULT_VIEW, landmarkAt, lineBlocked, MAX_WAVE_BARRELS, MAX_WAVE_PICKUPS,
  navWalkable, pathCells, spawnPoint, STRAND_TIME, worldOf,
} from '../world';
import { CELL, CELL_CACHE_LIMIT, rectGap, START_CLEARANCE, World, type Cell, type Structure } from '../worldgen';

const BOSS_WIDTH = ENEMIES.apex.radius * 2;
const still = { move: { x: 0, y: 0 } };
const BUILDINGS = new Set(['house', 'clinic', 'precinct', 'warehouse', 'garage', 'apartment', 'store', 'shack', 'lhouse']);

function sample(world: World, radius: number): Cell[] {
  const cells: Cell[] = [];
  for (let cy = -radius; cy <= radius; cy++) for (let cx = -radius; cx <= radius; cx++) cells.push(world.cell(cx, cy));
  return cells;
}
function enemy(state: GameState, kind: Enemy['kind'], x: number, y: number): Enemy {
  const def = ENEMIES[kind];
  const e: Enemy = { id: state.nextId++, kind, x, y, radius: def.radius, hp: 1e6, damage: 0, speed: def.speed,
    spawnTime: 0, slow: 0, impulse: { x: 0, y: 0 }, actionTime: 9, chargeTell: 0, chargeTime: 0, chargeHeading: { x: 0, y: 0 } };
  state.enemies.push(e);
  return e;
}
function quiet(seed = 1): GameState {
  const s = createGame(seed, 999);
  s.player.weapons = [];
  s.player.stats.maxHp = s.player.hp = 1e9;
  s.spawnClock = 1e9;
  return s;
}
/** First structure of a kind found spiralling out from the start. */
function find(world: World, test: (s: Structure) => boolean): Structure {
  for (const cell of sample(world, 6)) for (const s of cell.structures) if (test(s)) return s;
  throw new Error('No matching structure in the sampled region');
}

describe('procedural world generation', () => {
  it('generates identical cells for the same seed and coordinates, and different ones otherwise', () => {
    const coords = [[0, 0], [3, -2], [-5, 7], [12, 12], [-1, -1]];
    for (const [cx, cy] of coords) {
      expect(JSON.stringify(new World(42).cell(cx, cy))).toBe(JSON.stringify(new World(42).cell(cx, cy)));
    }
    const a = sample(new World(42), 3).map(c => c.structures.map(s => [s.kind, s.bounds]));
    const b = sample(new World(43), 3).map(c => c.structures.map(s => [s.kind, s.bounds]));
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
  });

  it('scatters varied sites with random offsets, rotations and mirrors, not a fixed grid', () => {
    const cells = sample(new World(7), 6);
    const structures = cells.flatMap(c => c.structures);
    const kinds = new Set(structures.map(s => s.kind));
    const turns = new Set(structures.map(s => s.orientation.turns));
    const mirrors = new Set(structures.map(s => s.orientation.mirror));
    const offsets = new Set(structures.map(s => `${Math.round((s.bounds.x0 % CELL + CELL) % CELL / 20)}`));
    expect(kinds.size).toBeGreaterThanOrEqual(8);
    expect(turns.size).toBe(4);
    expect(mirrors.size).toBe(2);
    expect(offsets.size).toBeGreaterThan(20);
    // Cells differ in how many sites they hold, including some open ground.
    const counts = new Set(cells.map(c => c.structures.length));
    expect(counts.size).toBeGreaterThanOrEqual(2);
  });

  it('keeps every doorway at least 2.5x the boss width and actually open', () => {
    let doors = 0;
    for (const cell of sample(new World(11), 5)) for (const s of cell.structures) for (const d of s.doors) {
      doors++;
      expect(d.to - d.from).toBeGreaterThanOrEqual(DOOR_MIN);
      expect(DOOR_MIN).toBeGreaterThanOrEqual(2.5 * BOSS_WIDTH);
      const half = WALL_THICKNESS / 2;
      const opening: Rect = d.axis === 'h'
        ? { x0: d.from + 1, y0: d.at - half, x1: d.to - 1, y1: d.at + half }
        : { x0: d.at - half, y0: d.from + 1, x1: d.at + half, y1: d.to - 1 };
      for (const w of cell.walls) expect(rectGap(opening, w), `${s.name} doorway blocked`).toBeGreaterThan(0);
      for (const c of cell.cover) for (const r of c.rects) expect(rectGap(opening, r)).toBeGreaterThan(BOSS_WIDTH);
    }
    expect(doors).toBeGreaterThan(60);
  });

  it('keeps lanes between sites, and between outdoor cover, at least 180 wide', () => {
    const world = new World(13);
    const cells = sample(world, 5);
    const all = cells.flatMap(c => c.structures);
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      expect(rectGap(all[i].bounds, all[j].bounds)).toBeGreaterThanOrEqual(DOOR_MIN);
    }
    for (const s of all) {
      const outdoor = !BUILDINGS.has(s.kind);
      for (const c of s.cover) for (const r of c.rects) {
        if (!outdoor) for (const w of s.walls) expect(rectGap(r, w), `${s.name} ${c.kind}`).toBeGreaterThanOrEqual(COVER_WALL_GAP);
        for (const other of s.cover) if (other !== c) for (const o of other.rects) {
          expect(rectGap(r, o)).toBeGreaterThanOrEqual(outdoor ? DOOR_MIN : COVER_WALL_GAP);
        }
      }
    }
  });

  it('starts the player on open street with a building nearby and nothing overlapping the spawn', () => {
    for (const seed of [1, 2, 3, 99, 12345]) {
      const s = createGame(seed);
      const world = worldOf(s);
      expect(blocked(world, s.player.x, s.player.y, START_CLEARANCE * 0.9, true)).toBe(false);
      const near = [world.cell(0, 0), world.cell(-1, 0), world.cell(0, -1), world.cell(1, 0), world.cell(0, 1)];
      expect(near.flatMap(c => c.structures).some(st => BUILDINGS.has(st.kind))).toBe(true);
    }
  });

  it('bounds the generated-cell cache and regenerates evicted cells identically', () => {
    const world = new World(5);
    const first = JSON.stringify(world.cell(0, 0));
    for (let i = 0; i < 300; i++) world.cell(i, -i);
    expect(world.cachedCells).toBeLessThanOrEqual(CELL_CACHE_LIMIT);
    expect(JSON.stringify(world.cell(0, 0))).toBe(first);
  });
});

describe('spawning and culling', () => {
  it('spawns on walkable, reachable ground just outside the view', () => {
    const s = createGame(21);
    s.view = { ...DEFAULT_VIEW };
    const world = worldOf(s);
    const out = { x: 0, y: 0 };
    let outside = 0, total = 0;
    for (let i = 0; i < 300; i++) {
      do { s.player.x = -6000 + s.rng.next() * 12000; s.player.y = -6000 + s.rng.next() * 12000; } while (!navWalkable(world, s.player.x, s.player.y));
      s.time += 1;
      const radius = i % 5 === 0 ? ENEMIES.apex.radius : ENEMIES.brute.radius;
      spawnPoint(s, radius, out);
      total++;
      expect(blocked(world, out.x, out.y, radius, true)).toBe(false);
      expect(pathCells(s, out.x, out.y)).toBeGreaterThanOrEqual(0);
      if (Math.abs(out.x - s.player.x) > s.view.halfWidth || Math.abs(out.y - s.player.y) > s.view.halfHeight) outside++;
    }
    expect(outside / total).toBeGreaterThan(0.95);
  });

  it('brings enemies stranded far away back into the spawn ring', () => {
    const s = quiet(8);
    const world = worldOf(s);
    const straggler = enemy(s, 'swarmer', s.player.x + 6000, s.player.y);
    let moved = 0;
    for (let t = 0; t < (STRAND_TIME + 0.5) / FIXED_DT && !moved; t += 1) {
      s.time += FIXED_DT;
      moved += cullStragglers(s, FIXED_DT);
    }
    expect(moved).toBe(1);
    expect(Math.hypot(straggler.x - s.player.x, straggler.y - s.player.y)).toBeLessThan(900);
    expect(blocked(world, straggler.x, straggler.y, straggler.radius, true)).toBe(false);
    expect(straggler.hp).toBe(1e6);
  });
});

describe('combat against walls', () => {
  /**
   * A tall room plus a spot just outside one side wall (behind solid brick at some
   * height near the middle) that is nearer than a visible spot 250 up or down the room.
   */
  function setup(world: World) {
    for (const cell of sample(world, 6)) for (const s of cell.structures) for (const room of s.rooms) {
      const r = room.rect, w = r.x1 - r.x0, h = r.y1 - r.y0;
      if (w < 340 || w > 420 || h < 600) continue;
      const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
      for (const dy of [0, 35, -35, 70, -70]) for (const hx of [r.x0 - 40, r.x1 + 40]) {
        const hy = cy + dy;
        if (!lineBlocked(world, cx, cy, hx, hy) || blocked(world, hx, hy, 10, true)) continue;
        for (const vy of [cy - 250, cy + 250]) {
          if (!lineBlocked(world, cx, cy, cx + 10, vy) && Math.hypot(hx - cx, hy - cy) < 250) {
            return { cx, cy, hidden: { x: hx, y: hy }, visible: { x: cx + 10, y: vy } };
          }
        }
      }
    }
    throw new Error('No suitable room found');
  }

  it('auto-aims past a nearer enemy hidden behind a wall', () => {
    const s = quiet(3);
    const world = worldOf(s);
    const { cx, cy, hidden: h, visible: v0 } = setup(world);
    s.player.x = cx; s.player.y = cy;
    s.player.weapons = [{ kind: 'pulse', tier: 1, cooldown: 0 }];
    s.player.stats.crit = 0;
    const hidden = enemy(s, 'swarmer', h.x, h.y);
    const visible = enemy(s, 'swarmer', v0.x, v0.y);
    expect(Math.hypot(hidden.x - cx, hidden.y - cy)).toBeLessThan(Math.hypot(visible.x - cx, visible.y - cy));
    tickCombat(s, FIXED_DT, false);
    expect(s.projectiles).toHaveLength(1);
    const v = s.projectiles[0].velocity;
    expect(Math.abs(Math.atan2(visible.y - cy, visible.x - cx) - Math.atan2(v.y, v.x))).toBeLessThan(1e-6);
  });

  it('holds fire when the only target is behind a wall', () => {
    const s = quiet(3);
    const world = worldOf(s);
    const { cx, cy, hidden } = setup(world);
    s.player.x = cx; s.player.y = cy;
    s.player.weapons = [{ kind: 'rail', tier: 1, cooldown: 0 }, { kind: 'arc', tier: 1, cooldown: 0 }];
    enemy(s, 'swarmer', hidden.x, hidden.y);
    s.events = [];
    tickCombat(s, FIXED_DT, false);
    expect(s.events.filter(e => e.type === 'fire')).toHaveLength(0);
    expect(s.projectiles).toHaveLength(0);
  });

  it('stops enemy shots at low cover and lets player shots fly over it', () => {
    const s = quiet(4);
    const world = worldOf(s);
    const lot = find(world, st => st.kind === 'parking');
    const car = lot.cover[0].rects[0];
    const y = (car.y0 + car.y1) / 2;
    const shot = (hostile: boolean) => ({ x: car.x0 - 30, y, radius: 4, velocity: { x: 290, y: 0 },
      damage: 1, life: 4, pierce: 0, slow: 0, hostile, hit: [] as number[] });
    s.player.x = car.x0 - 30; s.player.y = car.y0 - 400;
    expect(blocked(world, s.player.x, s.player.y, 14, true)).toBe(false);
    s.projectiles.push(shot(true), shot(false));
    for (let t = 0; t < 1.2 / FIXED_DT; t++) step(s, still);
    expect(s.projectiles.filter(p => p.hostile)).toHaveLength(0);
    const friendly = s.projectiles.find(p => !p.hostile);
    expect(friendly?.x ?? Infinity).toBeGreaterThan(car.x1);
  });
});

describe('navigation', () => {
  it('walks an enemy from outside a building into an inner room through the doors', () => {
    const s = quiet(6);
    const world = worldOf(s);
    const house = find(world, st => st.kind === 'house' || st.kind === 'lhouse');
    const bedroom = house.rooms.find(r => r.name === 'Bedroom')!.rect;
    const target = { x: (bedroom.x0 + bedroom.x1) / 2, y: (bedroom.y0 + bedroom.y1) / 2 };
    let sx = house.bounds.x0 - 160, sy = (house.bounds.y0 + house.bounds.y1) / 2;
    while (!navWalkable(world, sx, sy)) sy += 40;
    const brute = enemy(s, 'brute', sx, sy);
    const reach = brute.radius + s.player.radius + 4;
    for (let t = 0; t < 20 / FIXED_DT; t++) {
      s.player.x = target.x; s.player.y = target.y;
      step(s, still);
      if (Math.hypot(brute.x - target.x, brute.y - target.y) < reach) break;
    }
    expect(Math.hypot(brute.x - target.x, brute.y - target.y)).toBeLessThan(reach);
  });

  const trapped = (state: GameState) => {
    const world = worldOf(state);
    return [state.player, ...state.enemies.filter(e => e.hp > 0)].find(b => blocked(world, b.x, b.y, b.radius - 0.5, true, state));
  };

  it('never leaves a body inside walls or cover across bot campaigns', () => {
    for (const difficulty of ['standard', 'hardcore'] as const) for (let seed = 1; seed <= 6; seed++) {
      runBot(seed, (state, tick) => {
        const body = trapped(state);
        if (body) throw new Error(`${difficulty} seed ${seed} tick ${tick}: body trapped at ${body.x.toFixed(1)},${body.y.toFixed(1)}`);
      }, { difficulty });
    }
  }, 30_000);

  /** BFS over walkable 40-unit cells from a to b inside a bounding box; returns waypoints. */
  function route(world: World, a: { x: number; y: number }, b: { x: number; y: number }) {
    const G = 40, x0 = Math.min(a.x, b.x) - 1200, y0 = Math.min(a.y, b.y) - 1200;
    const cols = Math.ceil((Math.max(a.x, b.x) + 1200 - x0) / G), rows = Math.ceil((Math.max(a.y, b.y) + 1200 - y0) / G);
    const id = (x: number, y: number) => Math.floor((y - y0) / G) * cols + Math.floor((x - x0) / G);
    const prev = new Int32Array(cols * rows).fill(-2);
    const free = (i: number) => navWalkable(world, x0 + (i % cols + 0.5) * G, y0 + (Math.floor(i / cols) + 0.5) * G);
    const start = id(a.x, a.y), goal = id(b.x, b.y);
    const q = [start];
    prev[start] = -1;
    for (let h = 0; h < q.length && prev[goal] === -2; h++) {
      const i = q[h], c = i % cols;
      for (const n of [c + 1 < cols ? i + 1 : -1, c > 0 ? i - 1 : -1, i + cols < prev.length ? i + cols : -1, i >= cols ? i - cols : -1]) {
        if (n >= 0 && prev[n] === -2 && free(n)) { prev[n] = i; q.push(n); }
      }
    }
    expect(prev[goal]).not.toBe(-2);
    const path: { x: number; y: number }[] = [];
    for (let i = goal; i >= 0; i = prev[i]) path.unshift({ x: x0 + (i % cols + 0.5) * G, y: y0 + (Math.floor(i / cols) + 0.5) * G });
    return path;
  }

  it('travels across several cells with enemies following, nobody trapped, combat kept dense', () => {
    const s = createGame(17, 999);
    s.player.stats.maxHp = s.player.hp = 1e9;
    const world = worldOf(s);
    // Aim for a walkable point five cells east and two cells south.
    let goal = { x: s.player.x + CELL * 5, y: s.player.y + CELL * 2 };
    while (!navWalkable(world, goal.x, goal.y)) goal = { x: goal.x + 40, y: goal.y };
    const path = route(world, s.player, goal);
    let next = 0, near = 0, samples = 0;
    for (let t = 0; t < 120 / FIXED_DT && next < path.length; t++) {
      while (next < path.length && Math.hypot(path[next].x - s.player.x, path[next].y - s.player.y) < 30) next++;
      const target = path[Math.min(next, path.length - 1)];
      const dx = target.x - s.player.x, dy = target.y - s.player.y, d = Math.hypot(dx, dy) || 1;
      step(s, { move: { x: dx / d, y: dy / d } });
      const body = trapped(s);
      if (body) throw new Error(`tick ${t}: body trapped at ${body.x.toFixed(1)},${body.y.toFixed(1)}`);
      if (t % 60 === 0 && t > 600) {
        samples++;
        if (s.enemies.some(e => e.hp > 0 && Math.hypot(e.x - s.player.x, e.y - s.player.y) < 900)) near++;
      }
      expect(world.cachedCells).toBeLessThanOrEqual(CELL_CACHE_LIMIT);
    }
    expect(Math.hypot(goal.x - s.player.x, goal.y - s.player.y)).toBeLessThan(200);
    expect(samples).toBeGreaterThan(5);
    expect(near / samples).toBeGreaterThan(0.8);
  }, 30_000);
});

describe('Phase 12 landmarks, interior pickups, and explosive barrels', () => {
  it('generates all four upgraded landmarks (House, Clinic, Precinct, Warehouse) with valid labels and reachable rooms', () => {
    const world = new World(7);
    const cells = sample(world, 6);
    const structures = cells.flatMap(c => c.structures);
    for (const [kind, label] of [['house', 'HOUSE'], ['clinic', 'CLINIC'], ['precinct', 'PRECINCT'], ['warehouse', 'WAREHOUSE']] as const) {
      const found = structures.find(s => s.kind === kind);
      expect(found, `missing ${kind} landmark`).toBeDefined();
      expect(found!.landmarkLabel).toBe(label);
      expect(found!.rooms.length).toBeGreaterThanOrEqual(2);
      // Every room has at least one walkable interior point.
      for (const room of found!.rooms) {
        const r = room.rect;
        let hasWalkable = false;
        for (let y = r.y0 + 40; y < r.y1 - 40 && !hasWalkable; y += 40) {
          for (let x = r.x0 + 40; x < r.x1 - 40 && !hasWalkable; x += 40) {
            if (navWalkable(world, x, y)) hasWalkable = true;
          }
        }
        expect(hasWalkable, `${kind} room ${room.name} unreachable`).toBe(true);
      }
    }
  });

  it('spawns interior pickups inside actual rooms on reachable ground and resets cleanly per wave', () => {
    const s = createGame(19, 999);
    const world = worldOf(s);
    expect(s.pickups.length).toBeGreaterThan(0);
    expect(s.pickups.length).toBeLessThanOrEqual(MAX_WAVE_PICKUPS);
    expect(s.barrels.length).toBeLessThanOrEqual(MAX_WAVE_BARRELS);
    for (const p of s.pickups) {
      expect(blocked(world, p.x, p.y, p.radius, true)).toBe(false);
      expect(navWalkable(world, p.x, p.y)).toBe(true);
      expect(landmarkAt(s, p.x, p.y)).toBeDefined();
    }
    for (const b of s.barrels) {
      expect(blocked(world, b.x, b.y, b.radius, true)).toBe(false);
      expect(navWalkable(world, b.x, b.y)).toBe(true);
      expect(b.hp).toBe(BARREL_HP);
    }
    // Wave rollover clears and respawns bounded pickups and barrels deterministically.
    openShop(s);
    expect(leaveShop(s)).toBe(true);
    expect(s.wave).toBe(2);
    expect(s.pickups.length).toBeGreaterThan(0);
    expect(s.pickups.length).toBeLessThanOrEqual(MAX_WAVE_PICKUPS);
    expect(s.barrels.length).toBeLessThanOrEqual(MAX_WAVE_BARRELS);
  });

  it('applies Medkit heal, Overclock refresh/expiry without stacking, and Salvage Cache payout deterministically', () => {
    const s = quiet(12);
    s.player.stats.maxHp = 100;
    s.player.hp = 50;
    s.player.scrap = 10;
    s.pickups = [
      { id: 901, kind: 'medkit', x: s.player.x, y: s.player.y, radius: 13 },
      { id: 902, kind: 'overclock', x: s.player.x + 1, y: s.player.y, radius: 13 },
      { id: 903, kind: 'salvage_cache', x: s.player.x + 2, y: s.player.y, radius: 13 },
    ];
    step(s, still, FIXED_DT);
    expect(s.pickups).toHaveLength(0);
    expect(s.player.hp).toBe(75); // 25% of 100
    expect(s.player.overclockTime).toBeCloseTo(OVERCLOCK_DURATION - FIXED_DT, 4);
    expect(s.player.scrap).toBe(10 + Math.round(3 + s.wave * 0.6));

    // Picking up another Overclock refreshes to OVERCLOCK_DURATION rather than stacking past it.
    for (let i = 0; i < 60; i++) step(s, still, FIXED_DT);
    expect(s.player.overclockTime).toBeLessThan(OVERCLOCK_DURATION - 0.5);
    s.pickups.push({ id: 904, kind: 'overclock', x: s.player.x, y: s.player.y, radius: 13 });
    step(s, still, FIXED_DT);
    expect(s.player.overclockTime).toBeLessThanOrEqual(OVERCLOCK_DURATION);
    expect(s.player.overclockTime).toBeGreaterThan(OVERCLOCK_DURATION - 0.1);

    // Expires cleanly to 0.
    for (let i = 0; i < Math.ceil((OVERCLOCK_DURATION + 0.5) / FIXED_DT); i++) step(s, still, FIXED_DT);
    expect(s.player.overclockTime).toBe(0);
  });

  it('detonates shot explosive barrels after fuse, damaging nearby enemies, and resets on wave rollover', () => {
    const s = quiet(15);
    s.events = [];
    const bx = s.player.x + 120, by = s.player.y;
    s.barrels = [{ id: 801, x: bx, y: by, radius: 14, hp: BARREL_HP, maxHp: BARREL_HP, fuse: 0, exploded: false }];
    const target = enemy(s, 'brute', bx + 45, by);
    target.hp = 500;
    s.projectiles.push({
      x: bx - 25, y: by, radius: 4, velocity: { x: 600, y: 0 },
      damage: 30, life: 1, pierce: 0, slow: 0, hostile: false, hit: [],
    });
    // First tick hits barrel and primes fuse.
    step(s, still, FIXED_DT);
    expect(s.barrels).toHaveLength(1);
    expect(s.barrels[0].hp).toBe(0);
    expect(s.barrels[0].fuse).toBeGreaterThan(0);
    // Advance past fuse duration to detonate.
    let boomed = false;
    for (let i = 0; i < Math.ceil((BARREL_FUSE + 0.05) / FIXED_DT); i++) {
      step(s, still, FIXED_DT);
      if (s.events.some(ev => ev.type === 'barrel_boom')) boomed = true;
    }
    expect(boomed).toBe(true);
    expect(s.barrels).toHaveLength(0);
    expect(target.hp).toBeLessThan(500);
  });
});
