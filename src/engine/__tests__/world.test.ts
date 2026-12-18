import { describe, expect, it } from 'vitest';
import { runBot } from '../bot';
import { tickCombat } from '../combat';
import { ENEMIES } from '../data/enemies';
import { ALL_COVER, ALL_WALLS, COVER_WALL_GAP, DOOR_MIN, WALL_THICKNESS, WORLD, type Rect } from '../data/world';
import { createGame, FIXED_DT, step } from '../sim';
import type { Enemy, GameState } from '../types';
import { blocked, fenceDistance, lineBlocked, navWalkable, pathCells, spawnPoint } from '../world';

const BOSS_WIDTH = ENEMIES.apex.radius * 2;
const still = { move: { x: 0, y: 0 } };

/** Gap between two axis-aligned rectangles (0 when they touch or overlap). */
function gap(a: Rect, b: Rect): number {
  const dx = Math.max(0, a.x0 - b.x1, b.x0 - a.x1), dy = Math.max(0, a.y0 - b.y1, b.y0 - a.y1);
  return Math.hypot(dx, dy);
}
function fenceGap(r: Rect): number {
  return Math.min(...[[r.x0, r.y0], [r.x1, r.y0], [r.x0, r.y1], [r.x1, r.y1]].map(([x, y]) => fenceDistance(x, y)));
}
function enemy(state: GameState, kind: Enemy['kind'], x: number, y: number): Enemy {
  const def = ENEMIES[kind];
  const e: Enemy = { id: state.nextId++, kind, x, y, radius: def.radius, hp: 1e6, damage: 0, speed: def.speed,
    spawnTime: 0, slow: 0, impulse: { x: 0, y: 0 }, actionTime: 9, chargeTell: 0, chargeTime: 0, chargeHeading: { x: 0, y: 0 } };
  state.enemies.push(e);
  return e;
}
function quiet(): GameState {
  const s = createGame(1, 999);
  s.player.weapons = [];
  s.player.stats.maxHp = s.player.hp = 1e9;
  s.spawnClock = 1e9;
  return s;
}

describe('compound geometry', () => {
  it('keeps every doorway at least 2.5x the boss width and actually open', () => {
    expect(DOOR_MIN).toBeGreaterThanOrEqual(2.5 * BOSS_WIDTH);
    let doors = 0;
    for (const b of WORLD.buildings) for (const d of b.doors) {
      doors++;
      expect(d.to - d.from).toBeGreaterThanOrEqual(DOOR_MIN);
      const half = WALL_THICKNESS / 2;
      const opening: Rect = d.axis === 'h'
        ? { x0: d.from + 1, y0: d.at - half, x1: d.to - 1, y1: d.at + half }
        : { x0: d.at - half, y0: d.from + 1, x1: d.at + half, y1: d.to - 1 };
      for (const wall of ALL_WALLS) expect(gap(opening, wall), `${b.name} door blocked`).toBeGreaterThan(0);
      for (const c of ALL_COVER) for (const r of c.rects) expect(gap(opening, r)).toBeGreaterThan(BOSS_WIDTH);
    }
    expect(doors).toBeGreaterThanOrEqual(12);
  });

  it('keeps exterior lanes between buildings, outdoor cover and the fence wide enough', () => {
    const groups: Rect[] = [...WORLD.buildings.map(b => b.bounds), ...WORLD.outdoorCover.flatMap(c => c.rects)];
    for (let i = 0; i < groups.length; i++) {
      expect(fenceGap(groups[i])).toBeGreaterThanOrEqual(DOOR_MIN);
      for (let j = i + 1; j < groups.length; j++) expect(gap(groups[i], groups[j])).toBeGreaterThanOrEqual(DOOR_MIN);
    }
  });

  it('separates indoor low cover from walls and from other cover', () => {
    for (const b of WORLD.buildings) {
      for (const c of b.cover) for (const r of c.rects) {
        for (const wall of b.walls) expect(gap(r, wall), `${b.name} ${c.kind}`).toBeGreaterThanOrEqual(COVER_WALL_GAP);
        for (const other of b.cover) if (other !== c) for (const o of other.rects) expect(gap(r, o)).toBeGreaterThanOrEqual(COVER_WALL_GAP);
      }
    }
    expect(COVER_WALL_GAP).toBeGreaterThan(BOSS_WIDTH);
  });

  it('has a convex fence and four buildings of connected rooms', () => {
    const b = WORLD.boundary;
    for (let i = 0; i < b.length; i++) {
      const p = b[i], q = b[(i + 1) % b.length], r = b[(i + 2) % b.length];
      expect((q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x)).toBeGreaterThan(0);
    }
    expect(WORLD.buildings).toHaveLength(4);
    const s = quiet();
    for (const building of WORLD.buildings) {
      expect(building.rooms.length).toBeGreaterThanOrEqual(2);
      for (const room of building.rooms) {
        const cx = (room.rect.x0 + room.rect.x1) / 2, cy = (room.rect.y0 + room.rect.y1) / 2;
        let reachable = false;
        for (let dx = -60; dx <= 60 && !reachable; dx += 20) for (let dy = -60; dy <= 60; dy += 20) {
          if (navWalkable(cx + dx, cy + dy) && pathCells(s, cx + dx, cy + dy) >= 0) { reachable = true; break; }
        }
        expect(reachable, `${building.name} ${room.name}`).toBe(true);
      }
    }
  });
});

describe('spawning', () => {
  it('spawns on walkable, reachable compound ground just outside the view', () => {
    const s = createGame(11);
    s.view = { halfWidth: 400, halfHeight: 225 };
    const out = { x: 0, y: 0 };
    let outside = 0, total = 0;
    for (let i = 0; i < 400; i++) {
      // Move the player around walkable ground, including indoors and near the fence.
      do { s.player.x = 60 + s.rng.next() * 2880; s.player.y = 60 + s.rng.next() * 2480; } while (blocked(s.player.x, s.player.y, 20, true));
      s.time += 1;
      const radius = i % 5 === 0 ? ENEMIES.apex.radius : ENEMIES.brute.radius;
      spawnPoint(s, radius, out);
      total++;
      expect(blocked(out.x, out.y, radius, true)).toBe(false);
      expect(fenceDistance(out.x, out.y)).toBeGreaterThanOrEqual(radius);
      expect(pathCells(s, out.x, out.y)).toBeGreaterThanOrEqual(0);
      if (Math.abs(out.x - s.player.x) > s.view.halfWidth || Math.abs(out.y - s.player.y) > s.view.halfHeight) outside++;
    }
    expect(outside / total).toBeGreaterThan(0.95);
  });
});

describe('combat against walls', () => {
  // The House living room spans x 456-824, y 336-984 inside its walls; its north wall sits at y 304-336.
  const living = () => WORLD.buildings[0].rooms.find(r => r.name === 'Living room')!.rect;

  it('auto-aims past a nearer enemy hidden behind a wall', () => {
    const s = quiet();
    const room = living();
    s.player.x = room.x0 + 80; s.player.y = room.y0 + 60;
    s.player.weapons = [{ kind: 'pulse', tier: 1, cooldown: 0 }];
    s.player.stats.crit = 0;
    const hidden = enemy(s, 'swarmer', s.player.x, room.y0 - 50);
    const visible = enemy(s, 'swarmer', s.player.x + 180, s.player.y + 380);
    expect(Math.hypot(hidden.x - s.player.x, hidden.y - s.player.y)).toBeLessThan(Math.hypot(visible.x - s.player.x, visible.y - s.player.y));
    expect(lineBlocked(s.player.x, s.player.y, hidden.x, hidden.y)).toBe(true);
    expect(lineBlocked(s.player.x, s.player.y, visible.x, visible.y)).toBe(false);
    s.events = [];
    tickCombat(s, FIXED_DT, false);
    expect(s.projectiles).toHaveLength(1);
    const v = s.projectiles[0].velocity;
    expect(Math.abs(Math.atan2(visible.y - s.player.y, visible.x - s.player.x) - Math.atan2(v.y, v.x))).toBeLessThan(1e-6);
  });

  it('holds fire when the only target is behind a wall', () => {
    const s = quiet();
    const room = living();
    s.player.x = room.x0 + 80; s.player.y = room.y0 + 60;
    s.player.weapons = [{ kind: 'rail', tier: 1, cooldown: 0 }, { kind: 'arc', tier: 1, cooldown: 0 }];
    enemy(s, 'swarmer', s.player.x, room.y0 - 50);
    s.events = [];
    tickCombat(s, FIXED_DT, false);
    expect(s.events.filter(e => e.type === 'fire')).toHaveLength(0);
    expect(s.projectiles).toHaveLength(0);
  });

  it('stops all shots at walls, enemy shots at low cover, and lets player shots over cover', () => {
    const s = quiet();
    const counter = WORLD.buildings[0].cover.find(c => c.kind === 'table')!.rects[0];
    const y = (counter.y0 + counter.y1) / 2;
    const shot = (hostile: boolean, x: number, vx: number) => ({ x, y, radius: 4, velocity: { x: vx, y: 0 },
      damage: 1, life: 4, pierce: 0, slow: 0, hostile, hit: [] as number[] });
    s.player.x = WORLD.start.x; s.player.y = WORLD.start.y;
    s.projectiles.push(shot(true, counter.x0 - 40, 290), shot(false, counter.x0 - 40, 290));
    for (let t = 0; t < 0.3 / FIXED_DT; t++) step(s, still);
    expect(s.projectiles.map(p => p.hostile)).toEqual([false]);
    s.events = [];
    let impacts = 0;
    for (let t = 0; t < 3 / FIXED_DT && s.projectiles.length; t++) {
      step(s, still);
      impacts += s.events.filter(e => e.type === 'impact').length;
    }
    // The player shot crossed the table, the doorway into the kitchen, then hit the kitchen's east wall.
    expect(s.projectiles).toHaveLength(0);
    expect(impacts).toBe(1);
  });
});

describe('navigation', () => {
  it('walks an enemy from the street into an inner room through the doors', () => {
    const s = quiet();
    const bedroom = WORLD.buildings[0].rooms.find(r => r.name === 'Bedroom')!.rect;
    const target = { x: (bedroom.x0 + bedroom.x1) / 2, y: (bedroom.y0 + bedroom.y1) / 2 };
    const brute = enemy(s, 'brute', WORLD.start.x - 300, WORLD.start.y);
    for (let t = 0; t < 14 / FIXED_DT; t++) {
      s.player.x = target.x; s.player.y = target.y;
      step(s, still);
      if (Math.hypot(brute.x - target.x, brute.y - target.y) < brute.radius + s.player.radius + 4) break;
    }
    expect(Math.hypot(brute.x - target.x, brute.y - target.y)).toBeLessThan(brute.radius + s.player.radius + 4);
  });

  it('never leaves a body inside walls, cover or past the fence across bot campaigns', () => {
    for (const difficulty of ['standard', 'hardcore'] as const) for (let seed = 1; seed <= 6; seed++) {
      runBot(seed, (state, tick) => {
        for (const body of [state.player, ...state.enemies.filter(e => e.hp > 0)]) {
          if (blocked(body.x, body.y, body.radius - 0.5, true)) {
            throw new Error(`${difficulty} seed ${seed} tick ${tick}: body trapped at ${body.x.toFixed(1)},${body.y.toFixed(1)}`);
          }
        }
      }, { difficulty });
    }
  }, 30_000);
});
