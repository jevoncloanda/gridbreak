import { describe, expect, it } from 'vitest';
import { bossMilestoneLabel, bossMilestoneRank } from '../data/bosses';
import { dailySeedCode, isDateKey, normalizeSeedCode, randomSeedCode, SEED_ALPHABET, seedFromCode, utcDateKey } from '../seed';
import { createGame, FIXED_DT, step } from '../sim';
import { worldFor } from '../worldgen';
import type { GameState } from '../types';

describe('seed codes', () => {
  it('normalizes case, spacing and punctuation, and rejects empty or long codes', () => {
    expect(normalizeSeedCode(' gb7k-2m ')).toBe('GB7K2M');
    expect(normalizeSeedCode('test99')).toBe('TEST99');
    expect(normalizeSeedCode(2026)).toBe('2026');
    expect(normalizeSeedCode('12345678')).toBe('12345678');
    expect(normalizeSeedCode('')).toBeNull();
    expect(normalizeSeedCode('---')).toBeNull();
    expect(normalizeSeedCode('ABCDEFGHI')).toBeNull();
    expect(normalizeSeedCode(null)).toBeNull();
    expect(normalizeSeedCode({})).toBeNull();
  });

  it('hashes equal codes to the same unsigned 32-bit seed and different codes apart', () => {
    expect(seedFromCode('GB7K2M')).toBe(seedFromCode('gb7k2m'));
    expect(seedFromCode('GB7K2M')).toBe(seedFromCode(' GB-7K2M'));
    const seeds = new Set(['GB7K2M', 'GB7K2N', 'TEST99', '1', '2', '01', 'A'].map(seedFromCode));
    expect(seeds.size).toBe(7);
    for (const seed of seeds) expect(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff).toBe(true);
  });

  it('draws random codes from the unambiguous alphabet', () => {
    let n = 0;
    const code = randomSeedCode(() => (n++ * 0.137) % 1);
    expect(code).toHaveLength(6);
    expect([...code].every(ch => SEED_ALPHABET.includes(ch))).toBe(true);
    expect(randomSeedCode(() => 0.999999)).toBe('999999');
    expect(normalizeSeedCode(code)).toBe(code);
  });

  it('derives one stable Daily code per UTC date', () => {
    const code = dailySeedCode('2026-12-18');
    expect(code).toMatch(/^D[A-Z2-9]{6}$/);
    expect(dailySeedCode('2026-12-18')).toBe(code);
    expect(normalizeSeedCode(code)).toBe(code);
    expect(dailySeedCode('2026-12-19')).not.toBe(code);
    expect(utcDateKey(Date.UTC(2026, 11, 18, 23, 59))).toBe('2026-12-18');
    expect(isDateKey('2026-02-30')).toBe(false);
    expect(() => dailySeedCode('18/12/2026')).toThrow(RangeError);
  });
});

/** A compact fingerprint of everything seeded: world layout, wave features and the first spawns. */
function fingerprint(state: GameState) {
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return {
    start: worldFor(state.worldSeed).start,
    player: [round(state.player.x), round(state.player.y), round(state.player.hp)],
    enemies: state.enemies.map(e => [e.kind, round(e.x), round(e.y), round(e.hp)]),
    pickups: state.pickups.map(p => [p.kind, round(p.x), round(p.y), p.relic ?? '']),
    barrels: state.barrels.map(b => [round(b.x), round(b.y)]),
    objective: state.objective ? [state.objective.kind, round(state.objective.x), round(state.objective.y)] : null,
    kills: state.kills, scrap: state.player.scrap,
  };
}

describe('seeded runs', () => {
  it('replay identical worlds and waves for identical codes', () => {
    const run = (code: string) => {
      const state = createGame(seedFromCode(code), 12);
      state.view = { halfWidth: 400, halfHeight: 225 };
      const snapshots = [fingerprint(state)];
      for (let tick = 0; tick < 600; tick++) {
        step(state, { move: { x: Math.sin(tick / 40), y: Math.cos(tick / 55) }, dash: tick % 150 === 0 }, FIXED_DT);
        if (tick % 120 === 0) snapshots.push(fingerprint(state));
      }
      return snapshots;
    };
    const a = run('GB7K2M');
    expect(run('gb7k2m')).toEqual(a);
    expect(a[a.length - 1].enemies.length).toBeGreaterThan(0);
    expect(run('GB7K2N')).not.toEqual(a);
    const world = worldFor(seedFromCode('GB7K2M'));
    expect(JSON.stringify(worldFor(seedFromCode('GB7K2M')).start)).toBe(JSON.stringify(world.start));
  });
});

describe('boss milestones', () => {
  it('rank by wave and label crowns for Endless cycles', () => {
    const waves = [10, 15, 35, 60];
    expect(waves.map(bossMilestoneRank)).toEqual(waves);
    expect([...waves].sort((a, b) => bossMilestoneRank(a) - bossMilestoneRank(b))).toEqual(waves);
    expect(bossMilestoneRank(12)).toBe(0);
    expect(bossMilestoneRank(0)).toBe(0);
    expect(bossMilestoneRank(10.5)).toBe(0);
    // The roster cycles every 25 waves, so W60 is a Juggernaut and the Breacher returns at W65.
    expect([10, 15, 20, 25, 30, 35, 60, 65].map(bossMilestoneLabel)).toEqual([
      'W10 Juggernaut', 'W15 Breacher', 'W20 Mortar Chief', 'W25 Packmaster', 'W30 Twin Enforcers',
      'W35 ★ Juggernaut', 'W60 ★★ Juggernaut', 'W65 ★★ Breacher',
    ]);
    expect(bossMilestoneLabel(0)).toBe('');
  });

  it('records the highest boss wave a run defeats', () => {
    const state = createGame(3, 1);
    expect(state.bestBossWave).toBe(0);
    state.wave = 15;
    state.enemies.push({
      id: state.nextId++, kind: 'apex', x: state.player.x + 30, y: state.player.y, radius: 36, hp: 0.001, damage: 0, speed: 0,
      spawnTime: 0, slow: 0, impulse: { x: 0, y: 0 }, actionTime: 9, chargeTell: 0, chargeTime: 0, chargeHeading: { x: 1, y: 0 },
    });
    state.bossSpawned = true;
    for (let i = 0; i < 120 && !state.bossDefeated; i++) step(state, { move: { x: 0, y: 0 } });
    expect(state.bossDefeated).toBe(true);
    expect(state.bestBossWave).toBe(15);
  });
});
