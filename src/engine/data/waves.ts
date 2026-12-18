import type { EnemyId } from '../types';
export interface WaveDefinition { duration: number; interval: number; roster: readonly EnemyId[]; hpScale: number; damageScale: number }
export const CAMPAIGN_WAVES = 10;
const light = ['swarmer'] as const;
const early = [...light, 'brute'] as const;
const mid = [...early, 'spitter', 'swarmer'] as const;
const late = [...mid, 'charger', 'splitter'] as const;
export const WAVES: readonly WaveDefinition[] = Array.from({ length: CAMPAIGN_WAVES }, (_, i) => ({
  duration: 13 + i * 1.5, interval: 1.45 - i * 0.095, roster: i < 1 ? light : i < 3 ? early : i < 5 ? mid : late,
  hpScale: 1 + i * 0.085, damageScale: 1 + i * 0.06,
}));
export function waveDefinition(wave: number): WaveDefinition {
  if (wave <= CAMPAIGN_WAVES) return WAVES[Math.max(0, wave - 1)];
  const extra = wave - CAMPAIGN_WAVES;
  return { duration: 28 + Math.min(17, extra), interval: Math.max(0.24, 0.595 - extra * 0.025), roster: late,
    hpScale: 1.765 + extra * 0.19, damageScale: 1.54 + extra * 0.11 };
}
/**
 * Scrap per kill shrinks as waves get denser: later waves spawn several times more
 * enemies, so without this late-wave income outruns every price in the depot.
 */
export function waveScrapScale(wave: number): number {
  return 1 / (1 + 0.06 * (Math.max(1, wave) - 1));
}
