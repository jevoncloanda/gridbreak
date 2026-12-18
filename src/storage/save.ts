import { DIFFICULTIES, isDifficulty, isStartingWeapon, type StartingWeapon } from '../engine/data/difficulty';
import type { Difficulty, GameState } from '../engine/types';

export interface SaveData {
  highScore: number;
  /** Best wave across all difficulties, kept for saves written before per-difficulty records. */
  bestWave: number;
  muted: boolean;
  shake: boolean;
  runs: number;
  victories: number;
  kills: number;
  bestWaveByDifficulty: Record<Difficulty, number>;
  /** Last chosen loadout, restored on the title screen. */
  weapon: StartingWeapon;
  difficulty: Difficulty;
}

/** The key keeps its v1 name; new fields are additive and missing ones read as defaults. */
export const SAVE_KEY = 'gridbreak_save_v1';
const difficulties = Object.keys(DIFFICULTIES) as Difficulty[];
const record = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;

export function defaultSave(): SaveData {
  return {
    highScore: 0, bestWave: 0, muted: false, shake: true, runs: 0, victories: 0, kills: 0,
    bestWaveByDifficulty: { standard: 0, hardcore: 0 }, weapon: 'pulse', difficulty: 'standard',
  };
}

/** Reads any earlier save shape. Pre-Phase 7 saves only had Standard, so their best wave seeds it. */
export function parseSave(raw: string | null): SaveData {
  let value: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(raw ?? 'null');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) value = parsed as Record<string, unknown>;
  } catch { /* Corrupt saves start fresh. */ }
  const save = defaultSave();
  if (!value) return save;
  const byDifficulty = value.bestWaveByDifficulty && typeof value.bestWaveByDifficulty === 'object'
    ? value.bestWaveByDifficulty as Record<string, unknown> : {};
  save.highScore = record(value.highScore);
  save.muted = value.muted === true;
  save.shake = value.shake !== false;
  save.runs = record(value.runs);
  save.victories = record(value.victories);
  save.kills = record(value.kills);
  for (const difficulty of difficulties) save.bestWaveByDifficulty[difficulty] = record(byDifficulty[difficulty]);
  save.bestWaveByDifficulty.standard = Math.max(save.bestWaveByDifficulty.standard, 'bestWaveByDifficulty' in value ? 0 : record(value.bestWave));
  save.bestWave = Math.max(record(value.bestWave), ...difficulties.map(d => save.bestWaveByDifficulty[d]));
  if (isStartingWeapon(value.weapon)) save.weapon = value.weapon;
  if (isDifficulty(value.difficulty)) save.difficulty = value.difficulty;
  return save;
}

export function loadSave(): SaveData {
  try { return parseSave(localStorage.getItem(SAVE_KEY)); } catch { return defaultSave(); }
}

export function writeSave(save: SaveData): void {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* Storage may be unavailable. */ }
}

export const runScore = (state: GameState) => state.wave * 100 + state.player.level * 25 + state.player.scrap;

/** What a run has already contributed to the lifetime totals, so repeated records never double-count. */
export interface RunTally { kills: number; won: boolean }

/**
 * Folds a run's progress into the lifetime save. `finished` is true at a wave end,
 * death or victory; an abandoned mid-wave run only contributes its kills.
 */
export function recordRun(save: SaveData, state: GameState, tally: RunTally, finished: boolean): void {
  save.kills += Math.max(0, state.kills - tally.kills);
  tally.kills = state.kills;
  if (state.won && !tally.won) { save.victories++; tally.won = true; }
  if (!finished) return;
  save.highScore = Math.max(save.highScore, runScore(state));
  save.bestWave = Math.max(save.bestWave, state.wave);
  save.bestWaveByDifficulty[state.difficulty] = Math.max(save.bestWaveByDifficulty[state.difficulty], state.wave);
}
