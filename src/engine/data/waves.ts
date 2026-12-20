import { isBossWave } from './bosses';
import type { EnemyId } from '../types';
export interface WaveDefinition { duration: number; interval: number; roster: readonly EnemyId[]; hpScale: number; damageScale: number }
export const CAMPAIGN_WAVES = 10;
export const ENDLESS_DURATION_CAP = 50;
export const BOSS_DURATION = 90;
export const WAVE_CLEAR_DURATION = 0.55;
export const COUNTDOWN_SECONDS = 5;
const CAMPAIGN_DURATIONS = [25, 30, 35, 40, 44, 46, 48, 50, 52, BOSS_DURATION] as const;
// Stretch the previous spawn budgets across the longer rounds to protect the shop economy.
const CAMPAIGN_INTERVALS = [2.79, 2.80, 2.76, 2.66, 2.48, 2.19, 1.92, 1.67, 1.44, 0.85] as const;

const light = ['swarmer'] as const;
const early = [...light, 'brute'] as const;
const mid = [...early, 'spitter', 'swarmer'] as const;
const late = [...mid, 'charger', 'splitter'] as const;
const w7 = [...late, 'shielder'] as const;
const w8 = [...w7, 'marksman'] as const;

export const WAVES: readonly WaveDefinition[] = Array.from({ length: CAMPAIGN_WAVES }, (_, i) => ({
  duration: CAMPAIGN_DURATIONS[i],
  interval: CAMPAIGN_INTERVALS[i],
  roster: i < 1 ? light : i < 3 ? early : i < 5 ? mid : i < 6 ? late : i < 7 ? w7 : w8,
  hpScale: 1 + i * 0.085 + Math.max(0, i - 3) * 0.04,
  damageScale: 1 + i * 0.06,
}));

export const CAMPAIGN_TIME_LIMIT = CAMPAIGN_DURATIONS.reduce<number>((total, duration) => total + duration, 0)
  + CAMPAIGN_WAVES * (WAVE_CLEAR_DURATION + 1);

export function waveDefinition(wave: number): WaveDefinition {
  if (wave <= CAMPAIGN_WAVES) return WAVES[Math.max(0, wave - 1)];
  const extra = wave - CAMPAIGN_WAVES;
  const roster: EnemyId[] = [...w8, 'grenadier'];
  if (wave >= 12) roster.push('medic');
  if (wave >= 13) roster.push('bomber');
  if (wave >= 16) roster.push('suppressor');
  return {
    duration: isBossWave(wave) ? BOSS_DURATION : Math.min(ENDLESS_DURATION_CAP, 28 + extra * 1.4),
    interval: Math.max(0.24, 0.595 - extra * 0.025),
    roster,
    hpScale: 1.765 + extra * 0.19,
    damageScale: 1.54 + extra * 0.11,
  };
}

/**
 * Scrap per kill shrinks as waves get denser: later waves spawn several times more
 * enemies, so without this late-wave income outruns every price in the depot.
 */
export function waveScrapScale(wave: number): number {
  const campaignTrim = wave <= CAMPAIGN_WAVES ? 0.08 * Math.max(0, wave - 4) : 0;
  return 1 / (1 + 0.06 * (Math.max(1, wave) - 1) + campaignTrim);
}

/** The extended opening gives players more time to earn each upgrade. */
export function waveXpScale(wave: number): number {
  return wave <= 4 ? 0.72 : 1;
}
