import type { ItemDefinition, ItemId } from '../types';

export const ITEMS: Record<ItemId, ItemDefinition> = {
  plating: { name: 'Body Armor', price: 18, stats: { maxHp: 12 } },
  thrusters: { name: 'Sprint Shoes', price: 16, stats: { speed: 18 } },
  shield: { name: 'Ballistic Plates', price: 20, stats: { armor: 2 } },
  phase: { name: 'Evasion Drills', price: 20, stats: { dodge: 0.04 } },
  scope: { name: 'Red Dot Sight', price: 18, stats: { crit: 0.05 } },
  amplifier: { name: 'Hollow Points', price: 22, stats: { damage: 0.12 } },
  capacitor: { name: 'Speed Loader', price: 22, stats: { haste: 0.1 } },
  repair: { name: 'Field Dressing', price: 18, stats: { regen: 0.5 } },
  overclock: { name: 'Hair Trigger', price: 24, stats: { haste: 0.18, maxHp: -6 } },
  bulwark: { name: 'Heavy Plates', price: 22, stats: { armor: 10, speed: -12 } },
  glassLens: { name: 'Match Ammo', price: 24, stats: { crit: 0.1, maxHp: -8 } },
  lightFrame: { name: 'Light Kit', price: 21, stats: { speed: 26, armor: -3 } },
  // Trigger items: no flat stats; their effects live in sim.ts and combat.ts (see ITEM_TRIGGERS).
  flashbang_belt: { name: 'Flashbang Belt', price: 23, stats: {} },
  breacher_boots: { name: 'Breacher Boots', price: 19, stats: {} },
  eod_padding: { name: 'EOD Blast Padding', price: 21, stats: {} },
  adrenaline_rig: { name: 'Adrenaline Rig', price: 22, stats: {} },
  point_blank: { name: 'Point-Blank Choke', price: 22, stats: {} },
};

/** Tuning for the trigger-based items. */
export const ITEM_TRIGGERS = {
  flashbang: { radius: 125, slow: 1.2, stun: 0.45 },
  breacherBoots: { duration: 2.5, speed: 1.25, haste: 1.25 },
  eodPadding: { explosiveMult: 0.55 },
  adrenaline: { threshold: 0.35, haste: 1.25, healChance: 0.18, heal: 1, throttle: 0.6 },
  pointBlank: { near: 190, far: 360, nearMult: 1.25, farMult: 0.85 },
} as const;

/** Short effect chips for the trigger items, shown on Armory cards in place of stat chips. */
export const ITEM_EFFECT: Partial<Record<ItemId, readonly string[]>> = {
  flashbang_belt: ['Dash: flash stun', 'slow 1.2s'],
  breacher_boots: ['Door kick: +25% speed', '+25% fire rate 2.5s'],
  eod_padding: ['-45% explosive dmg'],
  adrenaline_rig: ['<35% HP: +25% fire rate', 'kills may heal'],
  point_blank: ['+25% dmg up close', '-15% dmg far'],
};
