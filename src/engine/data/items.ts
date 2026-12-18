import type { ItemDefinition, ItemId } from '../types';

export const ITEMS: Record<ItemId, ItemDefinition> = {
  plating: { name: 'Hull Plating', price: 18, stats: { maxHp: 12 } },
  thrusters: { name: 'Thrusters', price: 16, stats: { speed: 18 } },
  shield: { name: 'Shield Module', price: 20, stats: { armor: 2 } },
  phase: { name: 'Phase Drive', price: 20, stats: { dodge: 0.04 } },
  scope: { name: 'Targeting Scope', price: 18, stats: { crit: 0.05 } },
  amplifier: { name: 'Amplifier', price: 22, stats: { damage: 0.12 } },
  capacitor: { name: 'Capacitor', price: 22, stats: { haste: 0.1 } },
  repair: { name: 'Repair Nanites', price: 18, stats: { regen: 0.5 } },
  overclock: { name: "Overclock", price: 24, stats: { haste: 0.18, maxHp: -6 } },
  bulwark: { name: "Bulwark", price: 22, stats: { armor: 10, speed: -12 } },
  glassLens: { name: "Glass Lens", price: 24, stats: { crit: 0.1, maxHp: -8 } },
  lightFrame: { name: "Light Frame", price: 21, stats: { speed: 26, armor: -3 } },
};
