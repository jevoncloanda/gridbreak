import { expect, it } from 'vitest';
import { tickCombat } from '../combat';
import { BARREL_SURFACE, COVER_SURFACE, SHIELD_SURFACE, type Destructible } from '../data/structures';
import { leaveShop, openShop } from '../shop';
import { createGame, FIXED_DT, step } from '../sim';
import type { Enemy, GameState } from '../types';
import { blocked, curbSurfaceAt, propHp, sweepSurface, worldOf, type SurfaceHit } from '../world';

function findProp(state: GameState, kind: Destructible['kind']): Destructible {
  const world = worldOf(state);
  for (let cy = -2; cy <= 2; cy++) for (let cx = -2; cx <= 2; cx++) {
    for (const s of world.cell(cx, cy).structures) {
      for (const d of s.doors) if (d.leaf?.kind === kind) return d.leaf;
      for (const cover of s.cover) {
        const prop = cover.destructibles?.find(p => p.kind === kind);
        if (prop) return prop;
      }
    }
  }
  throw new Error(`No ${kind} found`);
}

function approach(prop: Destructible) {
  const { x0, x1, y0, y1 } = prop.rect;
  const x = (x0 + x1) / 2, y = (y0 + y1) / 2;
  const horizontal = x1 - x0 >= y1 - y0;
  const dx = Number(!horizontal), dy = Number(horizontal);
  return { x, y, dx, dy, entryX: dx ? x0 : x, entryY: dy ? y0 : y };
}

function shoot(state: GameState, prop: Destructible, damage: number): void {
  const a = approach(prop);
  state.projectiles.push({
    x: a.entryX - a.dx * 28, y: a.entryY - a.dy * 28, radius: 3, damage,
    velocity: { x: a.dx * 2300, y: a.dy * 2300 }, hostile: false, life: 0.1, hit: [], pierce: 0, slow: 0,
  });
  tickCombat(state, 0.025, false);
}

function nextWave(state: GameState): void {
  openShop(state);
  expect(leaveShop(state)).toBe(true);
}

it.each([false, true])('kicks a door open on contact (dash=%s) and restores it next wave', dash => {
  const s = createGame(1), world = worldOf(s);
  const door = findProp(s, 'door');
  const a = approach(door);
  s.events = [];
  s.player.weapons = [];
  s.spawnClock = 100;
  s.player.x = a.entryX - a.dx * (s.player.radius + 1);
  s.player.y = a.entryY - a.dy * (s.player.radius + 1);
  step(s, { move: { x: a.dx, y: a.dy }, dash });
  expect(propHp(s, door)).toBe(0);
  expect(blocked(world, a.x, a.y, 14, true, s)).toBe(false);
  expect(s.events).toContainEqual(expect.objectContaining({ type: 'impact', surface: 'wood', shattered: true }));
  nextWave(s);
  expect(propHp(s, door)).toBe(35);
  expect(blocked(world, a.x, a.y, 14, true, s)).toBe(true);
  expect(blocked(world, s.player.x, s.player.y, s.player.radius - 0.1, true, s)).toBe(false);
});

it.each(['door', 'crate'] as const)('damages and shatters a %s with rounds, clears collision, and resets', kind => {
  const s = createGame(1), world = worldOf(s);
  const prop = findProp(s, kind);
  const a = approach(prop);
  s.events = [];
  expect(blocked(world, a.x, a.y, 14, true, s)).toBe(true);
  shoot(s, prop, 12);
  expect(propHp(s, prop)).toBe(prop.maxHp - 12);
  expect(s.events).toContainEqual(expect.objectContaining({ type: 'impact', surface: 'wood', shattered: false }));
  shoot(s, prop, 60);
  expect(propHp(s, prop)).toBe(0);
  expect(blocked(world, a.x, a.y, 14, true, s)).toBe(false);
  expect(s.events).toContainEqual(expect.objectContaining({ type: 'impact', surface: 'wood', shattered: true }));
  expect(s.crateSalvage).toBeLessThanOrEqual(2);
  // Damage cannot leak into another run using the same streamed world.
  expect(propHp(createGame(1), prop)).toBe(prop.maxHp);
  nextWave(s);
  expect(propHp(s, prop)).toBe(prop.maxHp);
});

it('lets an enemy bash through an interior door without becoming trapped', () => {
  const s = createGame(1), world = worldOf(s);
  const door = findProp(s, 'door');
  const a = approach(door);
  s.player.weapons = [];
  s.spawnClock = 100;
  s.player.x = a.x + a.dx * 57;
  s.player.y = a.y + a.dy * 57;
  const enemy: Enemy = {
    id: s.nextId++, kind: 'swarmer', x: a.entryX - a.dx * 14, y: a.entryY - a.dy * 14,
    radius: 12, hp: 100, damage: 1, speed: 150, spawnTime: 0, slow: 0,
    impulse: { x: 0, y: 0 }, actionTime: 0, chargeTell: 0, chargeTime: 0, chargeHeading: { x: 0, y: 0 },
  };
  s.enemies.push(enemy);
  step(s, { move: { x: 0, y: 0 } });
  expect(propHp(s, door)).toBeLessThan(door.maxHp);
  for (let i = 0; i < 120; i++) {
    step(s, { move: { x: 0, y: 0 } }, FIXED_DT);
    expect(blocked(world, enemy.x, enemy.y, enemy.radius - 0.5, true, s)).toBe(false);
  }
  expect(propHp(s, door)).toBe(0);
  expect((enemy.x - a.x) * a.dx + (enemy.y - a.y) * a.dy).toBeGreaterThan(0);
});

it('looks up wood, concrete, and metal from the collision geometry', () => {
  const s = createGame(), world = worldOf(s);
  const result: SurfaceHit = { time: Infinity };
  const crate = findProp(s, 'crate');
  const wall = world.cellAt(crate.rect.x0, crate.rect.y0).walls[0];
  const a = approach(crate);
  sweepSurface(s, world, a.entryX - a.dx * 18, a.entryY - a.dy * 18, a.dx * 30, a.dy * 30, 1, false, result);
  expect(result.blocker?.surface).toBe('wood');
  sweepSurface(s, world, (wall.x0 + wall.x1) / 2, (wall.y0 + wall.y1) / 2, 0, 0, 1, false, result);
  expect(result.blocker?.surface).toBe('concrete');
  let car;
  for (let cy = -2; cy <= 2 && !car; cy++) for (let cx = -2; cx <= 2 && !car; cx++) {
    car = world.cell(cx, cy).cover.find(cover => cover.kind === 'car')?.rects[0];
  }
  if (!car) throw new Error('No car found');
  sweepSurface(s, world, (car.x0 + car.x1) / 2, (car.y0 + car.y1) / 2, 0, 0, 1, false, result);
  expect(result.blocker?.surface).toBe(COVER_SURFACE.car);
  expect([COVER_SURFACE.car, BARREL_SURFACE, SHIELD_SURFACE]).toEqual(['metal', 'metal', 'metal']);
  const east = world.cell(0, 0).roads.find(road => road.ax === s.player.x && road.ay === s.player.y && road.bx > 2000)!;
  const dx = east.bx - east.ax, dy = east.by - east.ay, length = Math.hypot(dx, dy);
  const distance = east.width / 2 + 3;
  const x = east.ax + dx * 0.35 + dy / length * distance;
  const y = east.ay + dy * 0.35 - dx / length * distance;
  expect(curbSurfaceAt(world, x, y)).toBe('concrete');
  expect(blocked(world, x, y, 14, true, s)).toBe(false);
});
