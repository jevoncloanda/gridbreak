import { describe, expect, it } from 'vitest';
import { runBot } from '../bot';
import { DIFFICULTIES, STARTING_WEAPONS } from '../data/difficulty';
import { ENEMIES } from '../data/enemies';
import { createGame, enemyMaxHp, FIXED_DT, killScrap, step } from '../sim';
import type { Difficulty, GameState } from '../types';

const still = { move: { x: 0, y: 0 } };

function healthy(s: GameState): boolean {
  const p = s.player;
  return [p.x, p.y, p.hp, p.scrap, p.xp, s.time, s.kills].every(Number.isFinite)
    && s.enemies.every(e => Number.isFinite(e.x + e.y + e.hp));
}

/** Count regular spawns over a fixed window with the player kept alive and the wave held open. */
function spawnsIn(difficulty: Difficulty, seconds: number): number {
  const s = createGame(7, 999, { difficulty });
  s.player.weapons = [];
  s.player.stats.maxHp = s.player.hp = 1e9;
  for (let t = 0; t < seconds / FIXED_DT; t++) step(s, still);
  return s.nextId - 1;
}

describe('run setup', () => {
  it('defaults to a Tier 1 Pulse on Standard', () => {
    const s = createGame();
    expect(s.difficulty).toBe('standard');
    expect(s.player.weapons).toEqual([{ kind: 'pulse', tier: 1, cooldown: 0 }]);
    expect(s.kills).toBe(0);
  });

  it('falls back for unknown setup values', () => {
    const s = createGame(1, undefined, { weapon: 'coil' as never, difficulty: 'nightmare' as never });
    expect(s.player.weapons[0].kind).toBe('pulse');
    expect(s.difficulty).toBe('standard');
  });

  it.each(STARTING_WEAPONS)('starts with %s and completes bot runs on both difficulties', weapon => {
    for (const difficulty of Object.keys(DIFFICULTIES) as Difficulty[]) {
      const s = createGame(3, undefined, { weapon, difficulty });
      expect(s.player.weapons).toEqual([{ kind: weapon, tier: 1, cooldown: 0 }]);
      for (let seed = 1; seed <= 3; seed++) {
        const result = runBot(seed, (state, tick) => {
          if (!healthy(state)) throw new Error(`Non-finite state: ${weapon}/${difficulty} seed ${seed} tick ${tick}`);
        }, { weapon, difficulty });
        expect(result.difficulty).toBe(difficulty);
        expect(result.wave).toBeGreaterThanOrEqual(1);
        expect(result.kills).toBeGreaterThan(0);
        expect(['dead', 'victory']).toContain(result.phase);
      }
    }
  }, 20_000);
});

describe('hardcore', () => {
  it('raises enemy HP by 35%', () => {
    const standard = createGame(1), hardcore = createGame(1, undefined, { difficulty: 'hardcore' });
    for (const kind of Object.keys(ENEMIES) as (keyof typeof ENEMIES)[]) {
      expect(enemyMaxHp(hardcore, kind)).toBeCloseTo(enemyMaxHp(standard, kind) * 1.35);
    }
    hardcore.player.weapons = [];
    for (let t = 0; t < 2 / FIXED_DT; t++) step(hardcore, still);
    expect(hardcore.enemies.length).toBeGreaterThan(0);
    for (const e of hardcore.enemies) expect(e.hp).toBeCloseTo(enemyMaxHp(standard, e.kind) * 1.35);
  });

  it('spawns about 20% more often', () => {
    const ratio = spawnsIn('hardcore', 60) / spawnsIn('standard', 60);
    expect(ratio).toBeGreaterThan(1.15);
    expect(ratio).toBeLessThan(1.25);
  });

  it('earns about 20% more Scrap per wave through spawn volume, not per-kill bonuses', () => {
    const standard = createGame(), hardcore = createGame(1, undefined, { difficulty: 'hardcore' });
    const kinds = Object.keys(ENEMIES) as (keyof typeof ENEMIES)[];
    expect(kinds.map(kind => killScrap(hardcore, kind))).toEqual(kinds.map(kind => killScrap(standard, kind)));
    expect(kinds.map(kind => killScrap(standard, kind))).toEqual(kinds.map(kind => ENEMIES[kind].scrap));
    expect(DIFFICULTIES.hardcore.spawnRate).toBe(1.2);
  });

  it('tapers Scrap per kill on later waves, never below 1', () => {
    const s = createGame();
    s.wave = 9;
    expect(killScrap(s, 'brute')).toBeLessThan(ENEMIES.brute.scrap);
    s.wave = 400;
    expect(killScrap(s, 'swarmer')).toBe(1);
  });

  it('drops the bonus Scrap and counts the kill', () => {
    const s = createGame(1, undefined, { difficulty: 'hardcore' });
    s.player.weapons = [];
    for (let t = 0; t < 1.2 / FIXED_DT && !s.enemies.some(e => e.spawnTime <= 0); t++) step(s, still);
    const target = s.enemies[0];
    target.hp = 0;
    step(s, still);
    expect(s.kills).toBe(1);
    expect(s.gems[s.gems.length - 1]?.scrap).toBe(killScrap(s, target.kind));
  });
});
