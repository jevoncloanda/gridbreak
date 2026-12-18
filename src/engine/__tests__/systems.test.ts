import { expect, it, vi } from 'vitest';
import { damagePlayer, tickCombat } from '../combat';
import { WEAPONS } from '../data/weapons';
import { worldFor } from '../worldgen';
import { createGame } from '../sim';
const { x: X, y: Y } = worldFor(1).start;
import type { Enemy, Projectile, WeaponId } from '../types';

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

it.each(Object.keys(WEAPONS) as WeaponId[])('%s fires physical rounds that damage targets', kind => {
  const s = createGame();
  s.player.weapons = [{ kind, tier: 1, cooldown: 0 }];
  s.player.stats.crit = 0;
  s.events = [];
  s.enemies.push(enemy(1, 48));
  tickCombat(s, 1 / 60, false);
  expect(s.projectiles.every(shot => shot.weapon === kind && shot.velocity.x > 0)).toBe(true);
  expect(s.events.some(event => event.type === 'fire' && event.weapon === kind)).toBe(true);
  for (let i = 0; i < 18; i++) tickCombat(s, 1 / 60, false);
  expect(s.enemies[0].hp).toBeLessThan(1000);
  expect(s.enemies[0].impulse.x).toBeGreaterThan(0);
});

it('fires a three-round MP5 burst on separate ticks and ricochets to distinct targets', () => {
  const s = createGame();
  s.player.weapons = [{ kind: 'arc', tier: 1, cooldown: 0 }];
  s.player.stats.crit = 0;
  s.events = [];
  const primary = enemy(1, 60), second = enemy(2, 160), third = enemy(3, 280);
  s.enemies.push(primary, second, third);
  const fireTicks: number[] = [];
  for (let i = 0; i < 40; i++) {
    s.events.length = 0;
    tickCombat(s, 1 / 60, false);
    if (s.events.some(event => event.type === 'fire')) fireTicks.push(i);
  }
  expect(fireTicks).toEqual([0, 4, 8]);
  for (const target of s.enemies) expect(target.hp).toBeCloseTo(1000 - WEAPONS.arc[1].damage);
});

it('suppresses nearby targets without hitting the direct target twice', () => {
  const s = createGame();
  s.player.weapons = [{ kind: 'cryo', tier: 1, cooldown: 0 }];
  s.player.stats.crit = 0;
  s.events = [];
  const primary = enemy(1, 68), nearby = enemy(2, 75), outside = enemy(3, 160);
  nearby.y += 55;
  s.enemies.push(primary, nearby, outside);
  for (let i = 0; i < 20; i++) tickCombat(s, 1 / 60, false);
  expect(primary.hp).toBe(992);
  expect(nearby.hp).toBeCloseTo(1000 - 8 * 0.35);
  expect(nearby.slow).toBe(WEAPONS.cryo[1].slow);
  expect(outside.hp).toBe(1000);
  expect(s.events.some(event => event.type === 'shockwave')).toBe(true);
});

it('pierces multiple targets with a Tier 2 AK-47 and an M24', () => {
  for (const kind of ['coil', 'rail'] as const) {
    const s = createGame();
    s.player.weapons = [{ kind, tier: 2, cooldown: 0 }];
    s.player.stats.crit = 0;
    s.enemies.push(enemy(1, 60), enemy(2, 99));
    tickCombat(s, 0.1, false);
    for (const target of s.enemies) expect(target.hp).toBeCloseTo(1000 - WEAPONS[kind][2].damage);
  }
});

it('tags a directional Riot Shielder impact as metal', () => {
  const s = createGame();
  s.player.weapons = [];
  s.events = [];
  const guard = enemy(1, 50);
  guard.kind = 'shielder';
  s.enemies.push(guard);
  s.projectiles.push(projectile());
  tickCombat(s, 0.1, false);
  expect(s.events).toContainEqual(expect.objectContaining({ type: 'impact', surface: 'metal' }));
});
