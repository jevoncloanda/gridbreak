import type { EliteTrait, EnemyId, ObjectiveKind, WaveModifier } from '../types';
import { isBossWave } from './bosses';

export interface WaveModifierInfo {
  id: WaveModifier;
  name: string;
  blurb: string;
}

export const WAVE_MODIFIERS: Record<WaveModifier, WaveModifierInfo> = {
  swarm_surge: { id: 'swarm_surge', name: 'Swarm Surge', blurb: 'Lighter enemies, denser rushers & bombers' },
  volatile_stockpile: { id: 'volatile_stockpile', name: 'Volatile Stockpile', blurb: 'Extra red fuel barrels across lanes' },
  dusk: { id: 'dusk', name: 'Dusk', blurb: 'Night falls: fire lights the dark, +15% Salvage & XP' },
  lockdown: { id: 'lockdown', name: 'Lockdown', blurb: 'Heavy Shielders, Marksmen & Suppressors' },
  artillery: { id: 'artillery', name: 'Artillery Barrage', blurb: 'Shells hit open ground: move through buildings' },
  breach_clear: { id: 'breach_clear', name: 'Breach & Clear', blurb: 'Reinforced doors, loot crates, stocked rooms' },
  bounty_rush: { id: 'bounty_rush', name: 'Bounty Rush', blurb: 'Elites everywhere, +25% Salvage' },
  heavy_rain: { id: 'heavy_rain', name: 'Heavy Rain', blurb: 'Downpour hides faster flanking packs' },
  fog: { id: 'fog', name: 'Smoke / Fog', blurb: 'Haze outdoors, interiors stay clear' },
};

/** Scenario tuning shared by the engine and its tests. */
export const SCENARIO = {
  duskBonus: 1.15,
  bountyElite: 0.35,
  bountyScrap: 1.25,
  rainSpeed: 1.09,
  breachDoorHp: 2,
  breachCrates: 8,
  breachPickups: 10,
} as const;
/** Base seconds between Artillery Barrage salvos (plus up to 1 s of hashed jitter). */
export const ARTILLERY_INTERVAL = 3;

const MODIFIER_LIST: readonly WaveModifier[] = [
  'swarm_surge', 'volatile_stockpile', 'dusk', 'lockdown', 'artillery', 'breach_clear', 'bounty_rush', 'heavy_rain', 'fog',
];

export const ELITE_TRAITS: readonly EliteTrait[] = ['armored', 'hasted', 'reactive', 'regenerating'];

/** Deterministic Endless wave modifier on Wave 11+ non-boss waves. */
export function rollWaveModifier(seed: number, wave: number): WaveModifier | undefined {
  if (wave < 11 || isBossWave(wave)) return undefined;
  const idx = Math.abs((seed >>> 0) + wave * 7) % MODIFIER_LIST.length;
  return MODIFIER_LIST[idx];
}

/** Deterministic optional mini-objective every ~3-4 non-boss waves (Wave 4, 8, 12, 16, ...). */
export function rollWaveObjective(seed: number, wave: number): ObjectiveKind | undefined {
  if (wave < 4 || isBossWave(wave)) return undefined;
  if (wave % 4 !== 0) return undefined;
  return ((seed >>> 0) + Math.floor(wave / 4)) % 2 === 0 ? 'hvt' : 'supply_flare';
}

/** Modifies a wave's enemy roster when a tactical Wave Modifier is active. */
export function modifiedRoster(base: readonly EnemyId[], wave: number, mod?: WaveModifier): readonly EnemyId[] {
  if (!mod) return base;
  if (mod === 'swarm_surge') {
    return wave >= 13
      ? ['swarmer', 'swarmer', 'swarmer', 'splitter', 'bomber', 'bomber', 'charger']
      : ['swarmer', 'swarmer', 'swarmer', 'splitter', 'charger'];
  }
  if (mod === 'lockdown') {
    return wave >= 16
      ? ['shielder', 'shielder', 'marksman', 'marksman', 'suppressor', 'suppressor', 'spitter']
      : ['shielder', 'shielder', 'marksman', 'marksman', 'spitter', 'brute'];
  }
  return base;
}
