import { describe, expect, it } from 'vitest';
import { createGame } from '../../engine/sim';
import { defaultSave, parseSave, recordRun, runScore, unlockBadges } from '../save';

describe('save migration', () => {
  it('upgrades a Phase 6 save without losing records or settings', () => {
    const save = parseSave(JSON.stringify({ highScore: 640, bestWave: 4, muted: true, shake: false }));
    expect(save).toEqual({
      ...defaultSave(), highScore: 640, bestWave: 4, muted: true, shake: false,
      bestWaveByDifficulty: { standard: 4, hardcore: 0 },
    });
  });

  it('round-trips the current shape', () => {
    const save = { ...defaultSave(), runs: 9, victories: 2, kills: 812, bestWave: 12,
      bestWaveByDifficulty: { standard: 12, hardcore: 6 }, weapon: 'rail' as const, difficulty: 'hardcore' as const,
      bestBoss: { standard: 35, hardcore: 10 }, dailyBest: { date: '2026-12-18', wave: 7 } };
    expect(parseSave(JSON.stringify(save))).toEqual(save);
  });

  it('gives a legacy v1 save no badges and default volumes, and keeps valid ones', () => {
    const legacy = parseSave(JSON.stringify({ highScore: 120, bestWave: 3 }));
    expect(legacy).toMatchObject({ badges: [], sfxVolume: 0.8, musicVolume: 0.45 });
    const kept = parseSave(JSON.stringify({ badges: ['first_clear', 'door_kicker', 'first_clear'], sfxVolume: 0.3, musicVolume: 0 }));
    expect(kept).toMatchObject({ badges: ['first_clear', 'door_kicker'], sfxVolume: 0.3, musicVolume: 0 });
    const corrupt = parseSave(JSON.stringify({ badges: 'all', sfxVolume: 'loud', musicVolume: 7 }));
    expect(corrupt).toMatchObject({ badges: [], sfxVolume: 0.8, musicVolume: 1 });
    expect(parseSave(JSON.stringify({ badges: ['__proto__', 42, null, 'twin_slayer'] })).badges).toEqual(['twin_slayer']);
  });

  it('restores a saved Operator Class and falls back to Pointman', () => {
    expect(parseSave(JSON.stringify({ highScore: 5 })).operator).toBe('pointman');
    expect(parseSave(JSON.stringify({ operator: 'marksman' })).operator).toBe('marksman');
    expect(parseSave(JSON.stringify({ operator: 'breacher' })).operator).toBe('breacher');
    for (const operator of ['sniper', 7, null, '__proto__']) expect(parseSave(JSON.stringify({ operator })).operator).toBe('pointman');
  });

  it('unlocks a badge once and reports only new ones', () => {
    const save = defaultSave();
    expect(unlockBadges(save, ['full_kit'])).toEqual(['full_kit']);
    expect(unlockBadges(save, ['full_kit', 'daily_op'])).toEqual(['daily_op']);
    expect(save.badges).toEqual(['full_kit', 'daily_op']);
  });

  it('gives a legacy v1 save empty boss and Daily records', () => {
    const legacy = { highScore: 900, bestWave: 11, muted: false, shake: true, runs: 4, victories: 1, kills: 300,
      bestWaveByDifficulty: { standard: 11, hardcore: 3 }, weapon: 'arc', difficulty: 'standard' };
    const save = parseSave(JSON.stringify(legacy));
    expect(save).toEqual({ ...legacy, bestBoss: { standard: 0, hardcore: 0 }, dailyBest: null, badges: [], sfxVolume: 0.8, musicVolume: 0.45, operator: 'pointman' });
  });

  it('drops corrupt boss and Daily records without throwing', () => {
    for (const bestBoss of [null, 'W10', [10], { standard: 12, hardcore: -5 }, { standard: Infinity, hardcore: '10' }]) {
      expect(parseSave(JSON.stringify({ bestBoss })).bestBoss).toEqual({ standard: 0, hardcore: 0 });
    }
    expect(parseSave(JSON.stringify({ bestBoss: { standard: 60.9, hardcore: 15 } })).bestBoss).toEqual({ standard: 60, hardcore: 15 });
    for (const dailyBest of [null, 'today', { date: '2026-13-01', wave: 5 }, { date: '2026-12-18', wave: -1 }, { date: 20261218, wave: 4 }]) {
      expect(parseSave(JSON.stringify({ dailyBest })).dailyBest).toBeNull();
    }
  });

  it('rejects corrupt, hostile and out-of-range values', () => {
    expect(parseSave('{nope')).toEqual(defaultSave());
    expect(parseSave('[1,2]')).toEqual(defaultSave());
    expect(parseSave(null)).toEqual(defaultSave());
    const save = parseSave(JSON.stringify({ runs: -3, kills: 'many', victories: 2.9, weapon: 'coil',
      difficulty: '__proto__', bestWaveByDifficulty: { standard: Infinity, hardcore: 5 } }));
    expect(save).toMatchObject({ runs: 0, kills: 0, victories: 2, weapon: 'pulse', difficulty: 'standard',
      bestWave: 5, bestWaveByDifficulty: { standard: 0, hardcore: 5 } });
  });
});

describe('lifetime records', () => {
  it('counts kills and victories once and keeps best waves per difficulty', () => {
    const save = defaultSave();
    const state = createGame(1, undefined, { difficulty: 'hardcore' });
    const tally = { kills: 0, won: false };
    state.kills = 12; state.wave = 3;
    recordRun(save, state, tally, true);
    recordRun(save, state, tally, true);
    expect(save).toMatchObject({ kills: 12, victories: 0, bestWave: 3, bestWaveByDifficulty: { standard: 0, hardcore: 3 } });
    expect(save.highScore).toBe(runScore(state));
    state.kills = 20; state.wave = 10; state.won = true;
    recordRun(save, state, tally, true);
    recordRun(save, state, tally, true);
    expect(save).toMatchObject({ kills: 20, victories: 1, bestWaveByDifficulty: { hardcore: 10 } });
  });

  it('keeps the best boss per difficulty and one Daily best per date', () => {
    const save = defaultSave();
    const state = createGame(1, undefined, { difficulty: 'hardcore' });
    const tally = { kills: 0, won: false };
    state.wave = 16; state.bestBossWave = 15;
    recordRun(save, state, tally, false);
    expect(save.bestBoss).toEqual({ standard: 0, hardcore: 15 });
    state.bestBossWave = 10;
    recordRun(save, state, tally, true, '2026-12-18');
    expect(save.bestBoss).toEqual({ standard: 0, hardcore: 15 });
    expect(save.dailyBest).toEqual({ date: '2026-12-18', wave: 16 });
    state.wave = 4;
    recordRun(save, state, tally, true, '2026-12-18');
    expect(save.dailyBest).toEqual({ date: '2026-12-18', wave: 16 });
    recordRun(save, state, tally, true, '2026-12-19');
    expect(save.dailyBest).toEqual({ date: '2026-12-19', wave: 4 });
    recordRun(save, state, tally, true);
    expect(save.dailyBest).toEqual({ date: '2026-12-19', wave: 4 });
  });

  it('only banks kills from an abandoned mid-wave run', () => {
    const save = defaultSave();
    const state = createGame();
    state.kills = 4; state.wave = 6;
    recordRun(save, state, { kills: 0, won: false }, false);
    expect(save).toMatchObject({ kills: 4, bestWave: 0, highScore: 0 });
  });
});
