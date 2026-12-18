import { describe, expect, it } from 'vitest';
import { createGame } from '../../engine/sim';
import { defaultSave, parseSave, recordRun, runScore } from '../save';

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
      bestWaveByDifficulty: { standard: 12, hardcore: 6 }, weapon: 'rail' as const, difficulty: 'hardcore' as const };
    expect(parseSave(JSON.stringify(save))).toEqual(save);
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

  it('only banks kills from an abandoned mid-wave run', () => {
    const save = defaultSave();
    const state = createGame();
    state.kills = 4; state.wave = 6;
    recordRun(save, state, { kills: 0, won: false }, false);
    expect(save).toMatchObject({ kills: 4, bestWave: 0, highScore: 0 });
  });
});
