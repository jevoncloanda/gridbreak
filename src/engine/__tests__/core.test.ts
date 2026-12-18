import { expect, it } from 'vitest';
import { mulberry32 } from '../rng';
import { WORLD } from '../data/world';
import { createGame, FIXED_DT, step } from '../sim';
import { fenceDistance } from '../world';
import { SpatialHash } from '../spatial';
import type { Enemy } from '../types';
const still = { move: { x: 0, y: 0 } };
function contact(x: number, y: number): Enemy {
  return { id: 1, kind: 'swarmer', x, y, radius: 12, hp: 10, damage: 60, speed: 0, spawnTime: 0, slow: 0,
    impulse: { x: 0, y: 0 }, actionTime: 0, chargeTell: 0, chargeTime: 0, chargeHeading: { x: 0, y: 0 } };
}
it('replays seeded random sequences', () => {
  const sample = (seed: number) => { const rng = mulberry32(seed); return Array.from({ length: 32 }, () => rng.next()); };
  expect(sample(7)).toEqual(sample(7));
  expect(sample(7)).not.toEqual(sample(8));
  expect(sample(7).every(n => n >= 0 && n < 1)).toBe(true);
});
it('queries exact circle overlaps across cell boundaries', () => {
  const grid = new SpatialHash(16), hit = { x: -17, y: 0, radius: 9 };
  grid.insert(hit); grid.insert({ x: -16, y: 14, radius: 1 });
  expect(grid.query(-6, 0, 2)).toEqual([hit]);
  grid.clear(); expect(grid.query(-6, 0, 2)).toEqual([]);
});
it('keeps the player inside the compound fence by body radius', () => {
  const s = createGame(); s.player.weapons = []; s.spawnClock = 1e9; s.player.x = WORLD.start.x; s.player.y = 80;
  for (let t = 0; t < 1 / FIXED_DT; t++) step(s, { move: { x: 0.3, y: -1 } });
  expect(fenceDistance(s.player.x, s.player.y)).toBeGreaterThanOrEqual(s.player.radius - 1e-6);
  expect(fenceDistance(s.player.x, s.player.y)).toBeLessThan(s.player.radius + 1);
});
it('separates coincident bodies and applies contact damage', () => {
  const s = createGame(); s.enemies.push(contact(WORLD.start.x, WORLD.start.y));
  step(s, still);
  expect(s.player.x).toBe(WORLD.start.x + 26); expect(s.player.hp).toBe(99);
});
it('grants dash i-frames and enforces cooldown', () => {
  const s = createGame(); s.player.weapons.length = 0; s.spawnClock = 3; s.enemies.push(contact(WORLD.start.x + 14, WORLD.start.y));
  step(s, { ...still, dash: true }); expect(s.player.hp).toBe(100);
  for (let i = 1; i < 11; i++) step(s, still);
  expect(s.player.dashTime).toBe(0);
  s.enemies[0].x = s.player.x; const before = s.player.hp; step(s, { ...still, dash: true });
  expect(s.player.hp).toBeCloseTo(before - 1); expect(s.player.dashTime).toBe(0);
  s.enemies.length = 0;
  for (let i = 12; i < 150; i++) step(s, still);
  expect(s.player.dashCooldown).toBe(0);
  step(s, { ...still, dash: true }); expect(s.player.dashTime).toBeGreaterThan(0);
});
