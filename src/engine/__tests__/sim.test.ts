import { expect, it } from 'vitest';
import { waveDefinition, WAVE_CLEAR_DURATION } from '../data/waves';
import { runBot } from '../bot';
import { continueEndless, createGame, ENTITY_LIMITS, step } from '../sim';
import type { GameState } from '../types';
import { blocked, worldOf } from '../world';

const CAMPAIGN_CPU_BUDGET_MS = 90_000;
const CAMPAIGN_TEST_TIMEOUT_MS = 120_000;

function finite(s: GameState): boolean {
  // Sum numeric fields to avoid reflection/allocations in the timed per-tick gate.
  // A NaN or either infinity makes the sum non-finite, even with mixed signs.
  const p = s.player, t = p.stats;
  let sum = s.wave + s.time + s.spawnClock + s.nextId + (s.waveClearRemaining ?? 0) + p.x + p.y + p.radius + p.hp +
    p.dashTime + p.dashCooldown + p.heading.x + p.heading.y + p.scrap + p.xp + p.level +
    t.maxHp + t.speed + t.armor + t.dodge + t.crit + t.damage + t.haste + t.regen +
    s.shop.rerolls + s.shop.pendingLevels + s.biome.elapsed + s.biome.acidExposure +
    s.biome.motion.x + s.biome.motion.y + (s.biome.nextHazardAt ?? 0);
  const pulse = s.biome.hazard;
  if (pulse) {
    sum += pulse.activatesAt + pulse.expiresAt;
    for (const tile of pulse.tiles) sum += tile.x0 + tile.y0 + tile.x1 + tile.y1;
  }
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
  const cpuStart = process.cpuUsage();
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
  // The worker's CPU budget excludes time waiting to be scheduled beside other suites.
  const cpu = process.cpuUsage(cpuStart);
  const cpuMs = (cpu.user + cpu.system) / 1_000;
  console.info(
    `50-run balance: average wave ${(waveTotal / 50).toFixed(2)}, Wave 10 wins ${wins}/50, `
    + `past Wave 3 ${pastThree}/50, ${cpuMs.toFixed(0)} ms CPU / ${elapsed.toFixed(0)} ms wall`,
  );
  expect(pastThree).toBeGreaterThanOrEqual(45);
  expect(wins).toBeGreaterThanOrEqual(18);
  expect(wins).toBeLessThanOrEqual(26);
  expect(cpuMs).toBeLessThan(CAMPAIGN_CPU_BUDGET_MS);
}, CAMPAIGN_TEST_TIMEOUT_MS);
const still = { move: { x: 0, y: 0 } };

it('uses the full campaign duration curve', () => {
  expect(Array.from({ length: 10 }, (_, i) => waveDefinition(i + 1).duration))
    .toEqual([25, 30, 35, 40, 44, 46, 48, 50, 52, 90]);
});

it('clears combat and visibly vacuums remaining gems before the Armory', () => {
  const s = createGame();
  const gem = { x: s.player.x + 100, y: s.player.y, radius: 5, scrap: 12, xp: 20 };
  s.gems.push(gem);
  s.time = 24.99;
  step(s, still);
  expect(s.phase).toBe('wave');
  expect(s.waveClearRemaining).toBe(WAVE_CLEAR_DURATION);
  expect(s.enemies).toHaveLength(0);
  expect(s.projectiles).toHaveLength(0);
  expect(s.player.scrap).toBe(0);
  step(s, still, 0.2);
  expect(gem.x - s.player.x).toBeGreaterThan(0);
  expect(gem.x - s.player.x).toBeLessThan(100);
  step(s, still, 0.35);
  expect(s.phase).toBe('shop');
  expect(s.player.scrap).toBe(12);
  expect(s.gems).toHaveLength(0);
  expect(s.shop.pendingLevels).toBe(1);
});

it('emits one countdown cue for each of the last five seconds and respects the override', () => {
  const s = createGame(1, 6);
  s.events = [];
  s.spawnClock = Infinity;
  const cues: number[] = [];
  for (let tick = 0; tick < 360; tick++) {
    step(s, still);
    if (s.events.some(event => event.type === 'countdown')) cues.push(Math.ceil(6 - s.time - 1e-9));
  }
  expect(cues).toEqual([5, 4, 3, 2, 1]);
  expect(s.phase).toBe('shop');
  expect(s.waveClearRemaining).toBeUndefined();
});

it('ends boss combat on defeat and retains the campaign victory when opening Endless', () => {
  const s = createGame(); s.wave = 10; s.time = 12; s.bossDefeated = true;
  step(s, still);
  expect(s.waveClearRemaining).toBe(WAVE_CLEAR_DURATION);
  step(s, still, WAVE_CLEAR_DURATION);
  expect(s.phase).toBe('victory'); expect(continueEndless(s)).toBe(true);
  expect(s.phase).toBe('shop'); expect(s.won).toBe(true);
});
