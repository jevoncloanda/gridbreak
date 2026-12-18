import type { RelicId, Tier } from '../types';

export const BASE_WEAPON_LIMIT = 6;
export const MAX_WEAPON_LIMIT = 8;

export const RELIC_TIER_COLOR: Record<Tier, string> = {
  1: '#cbd5e1',
  2: '#38bdf8',
  3: '#c084fc',
  4: '#facc15',
};

export interface RelicTierBonus {
  maxHp?: number;
  armor?: number;
  shield?: number;
  crit?: number;
  haste?: number;
  dashTrim?: number;
  magnet?: number;
  rareBonus?: number;
  eliteDamage?: number;
  pierce?: number;
  waveHeal?: number;
  /** Recon Uplink: extra damage taken by the marked target. */
  mark?: number;
}

/** Recon Uplink re-marks every this many seconds; a mark lasts MARK_DURATION. */
export const RECON_INTERVAL = 2.5;
export const MARK_DURATION = 3;
export const RECON_RANGE = 900;

export interface RelicDefinition {
  id: RelicId;
  name: string;
  short: string;
  summary: string;
  tiers: Record<Tier, RelicTierBonus>;
}

export const RELICS: Record<RelicId, RelicDefinition> = {
  sling: {
    id: 'sling',
    name: 'Tactical Sling',
    short: 'SLING',
    summary: '+1 max weapon slot (up to 8)',
    tiers: { 1: {}, 2: {}, 3: {}, 4: {} },
  },
  kevlar_rig: {
    id: 'kevlar_rig',
    name: 'Kevlar Rig',
    short: 'KEVLAR',
    summary: 'Max HP, armor & wave-start shield',
    tiers: {
      1: { maxHp: 8, armor: 2, shield: 10 },
      2: { maxHp: 14, armor: 4, shield: 18 },
      3: { maxHp: 22, armor: 6, shield: 28 },
      4: { maxHp: 32, armor: 9, shield: 40 },
    },
  },
  reflex_chip: {
    id: 'reflex_chip',
    name: 'Reflex Chip',
    short: 'REFLEX',
    summary: 'Crit, haste & faster dash recharge',
    tiers: {
      1: { crit: 0.03, haste: 0.05, dashTrim: 0.08 },
      2: { crit: 0.06, haste: 0.1, dashTrim: 0.14 },
      3: { crit: 0.09, haste: 0.15, dashTrim: 0.2 },
      4: { crit: 0.13, haste: 0.22, dashTrim: 0.26 },
    },
  },
  salvage_scanner: {
    id: 'salvage_scanner',
    name: 'Salvage Scanner',
    short: 'SCAN',
    summary: 'Wider gem magnet & rare-drop chance',
    tiers: {
      1: { magnet: 35, rareBonus: 0.06 },
      2: { magnet: 65, rareBonus: 0.12 },
      3: { magnet: 100, rareBonus: 0.18 },
      4: { magnet: 140, rareBonus: 0.25 },
    },
  },
  ap_ammo: {
    id: 'ap_ammo',
    name: 'AP Ammo Box',
    short: 'AP',
    summary: 'Bonus elite/boss damage & pierce',
    tiers: {
      1: { eliteDamage: 0.12, pierce: 0 },
      2: { eliteDamage: 0.22, pierce: 1 },
      3: { eliteDamage: 0.34, pierce: 1 },
      4: { eliteDamage: 0.48, pierce: 2 },
    },
  },
  auto_injector: {
    id: 'auto_injector',
    name: 'Auto-Injector',
    short: 'INJECT',
    summary: 'Restores health on wave clear',
    tiers: {
      1: { waveHeal: 0.1 },
      2: { waveHeal: 0.16 },
      3: { waveHeal: 0.22 },
      4: { waveHeal: 0.3 },
    },
  },
  recon_uplink: {
    id: 'recon_uplink',
    name: 'Recon Uplink',
    short: 'RECON',
    summary: 'Marks the nearest elite, medic or boss for bonus damage',
    tiers: {
      1: { mark: 0.2 },
      2: { mark: 0.25 },
      3: { mark: 0.3 },
      4: { mark: 0.35 },
    },
  },
};

export const RELIC_IDS: readonly RelicId[] = [
  'sling', 'kevlar_rig', 'reflex_chip', 'salvage_scanner', 'ap_ammo', 'auto_injector', 'recon_uplink',
];

/** Convenience lookup for an owned relic's current tier bonus. */
export function relicBonus(relics: Partial<Record<RelicId, Tier>>, id: RelicId): RelicTierBonus | undefined {
  const tier = relics[id];
  return tier ? RELICS[id].tiers[tier] : undefined;
}
