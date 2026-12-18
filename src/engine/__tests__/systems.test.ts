import { expect, it, vi } from 'vitest';
import { damagePlayer, tickCombat } from '../combat';
import { WEAPONS } from '../data/weapons';
import { worldFor } from '../worldgen';
import { createGame } from '../sim';
const { x: X, y: Y } = worldFor(1).start;
import type { Enemy, Projectile } from '../types';

function enemy(id: number, offset: number): Enemy {
  return { id, kind: 'swarmer', x: X + offset, y: Y, radius: 10, hp: 1000,
    damage: 0, speed: 0, spawnTime: 0, slow: 0, impulse: { x: 0, y: 0 },
    actionTime: 0, chargeTell: 0, chargeTime: 0, chargeHeading: { x: 0, y: 0 } };
}

function projectile(overrides: Partial<Projectile> = {}): Projectile {
  return { x: X, y: Y, radius: 2, velocity: { x: 1000, y: 0 }, damage: 20,
    life: 1, pierce: 0, slow: 0, hostile: false, hit: [], ...overrides };
}

it('caps dodge at 60%, applies armor to hits, and skips rolls during invulnerability', () => {
  const s = createGame();
  const next = vi.fn().mockReturnValueOnce(0.59).mockReturnValueOnce(0.6).mockReturnValue(0.99);
  s.rng = { next };
  Object.assign(s.player.stats, { armor: 100, dodge: 10 });
  expect(damagePlayer(s, 80, true)).toBe(0);
  expect(next).not.toHaveBeenCalled();
  expect(damagePlayer(s, 80)).toBe(0);
  expect(damagePlayer(s, 80)).toBe(40);
  expect(damagePlayer(s, 1000)).toBe(60);
  expect(s.player.hp).toBe(0);
});

it('pierces in swept impact order, not array or center order', () => {
  const s = createGame();
  s.player.weapons = [];
  const near = enemy(1, 30), wide = enemy(2, 60), far = enemy(3, 90);
  wide.radius = 50;
  s.enemies.push(far, near, wide);
  const shot = projectile({ pierce: 1, slow: 0.5 });
  s.projectiles.push(shot);
  tickCombat(s, 0.15, false);
  expect(shot.hit).toEqual([2, 1]);
  expect([wide.hp, near.hp, far.hp]).toEqual([980, 980, 1000]);
  expect(near.slow).toBe(0.5);
  expect(s.projectiles).toHaveLength(0);
});

it('does not re-hit overlap on a later tick or travel beyond remaining life', () => {
  const s = createGame();
  s.player.weapons = [];
  const near = enemy(1, 10), far = enemy(2, 60);
  near.slow = 2;
  s.enemies.push(near, far);
  s.projectiles.push(projectile({ life: 0.04, pierce: 2, slow: 0.5 }));
  tickCombat(s, 0.01, false);
  tickCombat(s, 0.12, false);
  expect([near.hp, near.slow, far.hp]).toEqual([980, 2, 1000]);
  expect(s.projectiles).toHaveLength(0);
});

it('sweeps hostile shots against the player and consumes invulnerable impacts', () => {
  const s = createGame();
  s.player.stats.armor = 100;
  s.enemies.push(enemy(1, -50));
  s.player.weapons = [];
  s.projectiles.push(projectile({ hostile: true, x: X - 100 }));
  tickCombat(s, 0.2, true);
  expect(s.player.hp).toBe(100);
  expect(s.projectiles).toHaveLength(0);
  s.projectiles.push(projectile({ hostile: true, x: X - 100 }));
  tickCombat(s, 0.2, false);
  expect(s.player.hp).toBe(90);
  expect(s.projectiles).toHaveLength(0);
  expect(s.enemies[0].hp).toBe(1000);
});

it('aims at the nearest active enemy, scales crit damage and resets haste-adjusted cooldown', () => {
  const s = createGame();
  s.player.weapons = [{ kind: 'pulse', tier: 1, cooldown: 0 }];
  Object.assign(s.player.stats, { crit: 1, damage: 1.5, haste: 2 });
  const def = WEAPONS.pulse[1];
  const target = enemy(3, 50), further = enemy(1, -75), spawning = enemy(2, 20);
  spawning.spawnTime = 1;
  s.enemies.push(further, spawning, target);
  tickCombat(s, 50 / def.speed, false);
  expect(target.hp).toBeCloseTo(1000 - def.damage * 3);
  expect(target.impulse.x).toBeCloseTo(def.knockback);
  expect([further.hp, spawning.hp]).toEqual([1000, 1000]);
  expect(s.player.weapons[0].cooldown).toBeCloseTo(def.cooldown / 2);
});

it('chains to distinct targets, including targets outside player range', () => {
  const s = createGame();
  s.player.weapons = [{ kind: 'arc', tier: 1, cooldown: 0 }];
  s.player.stats.crit = 0;
  const def = WEAPONS.arc[1];
  for (let i = 0; i < def.chains + 2; i++) s.enemies.unshift(enemy(i + 1, def.range * 0.75 * (i + 1)));
  tickCombat(s, 1 / 60, false);
  expect(s.enemies.map(e => e.hp)).toEqual([1000, ...Array(def.chains + 1).fill(1000 - def.damage)]);
  expect(s.projectiles).toHaveLength(0);
});
