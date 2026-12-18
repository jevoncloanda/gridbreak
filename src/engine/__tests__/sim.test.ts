import { expect, it } from 'vitest';
import { runBot } from '../bot';
import { continueEndless, createGame, ENTITY_LIMITS, step } from '../sim';
import type { GameState } from '../types';
import { blocked, worldOf } from '../world';
function finite(s: GameState): boolean {
  // Sum numeric fields to avoid reflection/allocations in the timed per-tick gate.
  // A NaN or either infinity makes the sum non-finite, even with mixed signs.
  const p = s.player, t = p.stats;
  let sum = s.wave + s.time + s.spawnClock + s.nextId + p.x + p.y + p.radius + p.hp +
    p.dashTime + p.dashCooldown + p.heading.x + p.heading.y + p.scrap + p.xp + p.level +
    t.maxHp + t.speed + t.armor + t.dodge + t.crit + t.damage + t.haste + t.regen +
    s.shop.rerolls + s.shop.pendingLevels;
  for (const w of p.weapons) {
    sum += w.tier + w.cooldown + (w.recoilIndex ?? 0);
    if (w.burst) sum += w.burst.left + w.burst.clock + w.burst.angle;
  }
  for (const prop of s.propDamage.values()) sum += prop.hp + prop.time;
  for (const o of s.shop.slots) if (o) sum += o.price + (o.kind === 'weapon' ? o.tier : 0);
  for (const e of s.enemies) sum += e.x + e.y + e.radius + e.id + e.hp + e.damage + e.speed +
    e.spawnTime + e.slow + e.impulse.x + e.impulse.y + e.actionTime + e.chargeTell +
    e.chargeTime + e.chargeHeading.x + e.chargeHeading.y;
  for (const q of s.projectiles) {
    sum += q.x + q.y + q.radius + q.velocity.x + q.velocity.y + q.damage + q.life + q.pierce + q.slow;
    if ('knockback' in q) sum += q.knockback as number;
    for (const id of q.hit) sum += id;
  }
  for (const g of s.gems) sum += g.x + g.y + g.radius + g.scrap + g.xp;
  return Number.isFinite(sum);
}
it('completes 50 deterministic campaign runs within balance bounds', () => {
  const start = performance.now();
  let pastThree = 0, waveTotal = 0, wins = 0;
  const check = (s: GameState, tick: number) => {
    if (s.enemies.length > ENTITY_LIMITS.enemies || s.projectiles.length > ENTITY_LIMITS.projectiles || s.gems.length > ENTITY_LIMITS.gems) {
      throw new Error(`Entity cap exceeded on wave ${s.wave}, tick ${tick}`);
    }
    if (!finite(s)) throw new Error(`Non-finite state on wave ${s.wave}, tick ${tick}`);
    const world = worldOf(s);
    const p = s.player;
    if (blocked(world, p.x, p.y, p.radius - 0.5, true, s)) {
      throw new Error(`Player trapped on wave ${s.wave}, tick ${tick}`);
    }
    for (const e of s.enemies) {
      if (e.hp > 0 && blocked(world, e.x, e.y, e.radius - 0.5, true, s)) {
        throw new Error(`Enemy ${e.id} trapped on wave ${s.wave}, tick ${tick}`);
      }
    }
  };
  for (let seed = 1; seed <= 50; seed++) {
    const result = runBot(seed, check);
    pastThree += Number(result.wave > 3); waveTotal += result.wave; wins += Number(result.won);
  }
  const elapsed = performance.now() - start;
  console.info(`50-run balance: average wave ${(waveTotal / 50).toFixed(2)}, Wave 10 wins ${wins}/50, past Wave 3 ${pastThree}/50, ${elapsed.toFixed(0)} ms`);
  expect(pastThree).toBeGreaterThanOrEqual(40);
  expect(elapsed).toBeLessThan(15000);
}, 20000);
it('vacuums remaining scrap and XP at wave end', () => {
  const s = createGame(); s.time = 13;
  s.gems.push({ x: 50, y: 50, radius: 5, scrap: 12, xp: 20 });
  step(s, { move: { x: 0, y: 0 } });
  expect(s.phase).toBe('shop'); expect(s.player.scrap).toBe(12);
  expect(s.gems).toHaveLength(0); expect(s.shop.pendingLevels).toBe(1);
});
it('retains a campaign victory when opening the Endless shop', () => {
  const s = createGame(); s.wave = 10; s.time = 27; s.bossDefeated = true;
  step(s, { move: { x: 0, y: 0 } });
  expect(s.phase).toBe('victory'); expect(continueEndless(s)).toBe(true);
  expect(s.phase).toBe('shop'); expect(s.won).toBe(true);
});
