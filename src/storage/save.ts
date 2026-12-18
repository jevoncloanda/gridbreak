import { isBadgeId, type BadgeId } from '../engine/data/badges';
import { isOperatorClass } from '../engine/data/classes';
import { bossMilestoneRank } from '../engine/data/bosses';
import { DIFFICULTIES, isDifficulty, isStartingWeapon, type StartingWeapon } from '../engine/data/difficulty';
import { isDateKey } from '../engine/seed';
import type { Difficulty, GameState, OperatorClass } from '../engine/types';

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
  /** Highest boss wave defeated per difficulty (0 for none), labelled by `bossMilestoneLabel`. */
  bestBoss: Record<Difficulty, number>;
  /** Best Daily Challenge wave for one UTC date; a newer date replaces it, so it never grows. */
  dailyBest: DailyBest | null;
  /** Last chosen Operator Class; older saves read as Pointman. */
  operator: OperatorClass;
  /** Permanently unlocked milestone medals, in unlock order. */
  badges: BadgeId[];
  /** Bus volumes in [0, 1]; `muted` still silences both. */
  sfxVolume: number;
  musicVolume: number;
}

export interface DailyBest { date: string; wave: number }
export const DEFAULT_VOLUMES = { sfxVolume: 0.8, musicVolume: 0.45 } as const;
const volume = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.max(0, Math.min(1, value)) * 100) / 100 : fallback;

/** Adds any not-yet-unlocked badges to the save and returns just the new ones. */
export function unlockBadges(save: SaveData, earned: readonly BadgeId[]): BadgeId[] {
  const fresh = earned.filter(id => !save.badges.includes(id));
  save.badges.push(...fresh);
  return fresh;
}

/** The key keeps its v1 name; new fields are additive and missing ones read as defaults. */
export const SAVE_KEY = 'gridbreak_save_v1';
const difficulties = Object.keys(DIFFICULTIES) as Difficulty[];
const record = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;

export function defaultSave(): SaveData {
  return {
    highScore: 0, bestWave: 0, muted: false, shake: true, runs: 0, victories: 0, kills: 0,
    bestWaveByDifficulty: { standard: 0, hardcore: 0 }, weapon: 'pulse', difficulty: 'standard',
    bestBoss: { standard: 0, hardcore: 0 }, dailyBest: null,
    badges: [], ...DEFAULT_VOLUMES, operator: 'pointman',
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
  if (isOperatorClass(value.operator)) save.operator = value.operator;
  const bestBoss = value.bestBoss && typeof value.bestBoss === 'object' ? value.bestBoss as Record<string, unknown> : {};
  for (const difficulty of difficulties) save.bestBoss[difficulty] = bossMilestoneRank(record(bestBoss[difficulty]));
  const daily = value.dailyBest && typeof value.dailyBest === 'object' ? value.dailyBest as Record<string, unknown> : null;
  if (daily && isDateKey(daily.date) && record(daily.wave) > 0) save.dailyBest = { date: daily.date, wave: record(daily.wave) };
  if (Array.isArray(value.badges)) {
    for (const id of value.badges) if (isBadgeId(id) && !save.badges.includes(id)) save.badges.push(id);
  }
  save.sfxVolume = volume(value.sfxVolume, DEFAULT_VOLUMES.sfxVolume);
  save.musicVolume = volume(value.musicVolume, DEFAULT_VOLUMES.musicVolume);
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
 * death or victory; an abandoned mid-wave run only contributes its kills. `daily` is the
 * run's Daily Challenge date, if it is one. Boss records count as soon as the boss falls.
 */
export function recordRun(save: SaveData, state: GameState, tally: RunTally, finished: boolean, daily?: string): void {
  save.bestBoss[state.difficulty] = Math.max(save.bestBoss[state.difficulty], bossMilestoneRank(state.bestBossWave));
  save.kills += Math.max(0, state.kills - tally.kills);
  tally.kills = state.kills;
  if (state.won && !tally.won) { save.victories++; tally.won = true; }
  if (!finished) return;
  save.highScore = Math.max(save.highScore, runScore(state));
  save.bestWave = Math.max(save.bestWave, state.wave);
  save.bestWaveByDifficulty[state.difficulty] = Math.max(save.bestWaveByDifficulty[state.difficulty], state.wave);
  if (daily && isDateKey(daily)) {
    save.dailyBest = { date: daily, wave: Math.max(save.dailyBest?.date === daily ? save.dailyBest.wave : 0, state.wave) };
  }
}
