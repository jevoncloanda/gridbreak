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
};
