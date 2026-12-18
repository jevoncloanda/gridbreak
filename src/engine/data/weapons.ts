import type { Tier, WeaponId } from '../types';

export interface WeaponDefinition {
  name: string;
  damage: number;
  cooldown: number;
  range: number;
  speed: number;
  shots: number;
  spread: number;
  pierce: number;
  slow: number;
  chains: number;
  knockback: number;
}

const defaults = { speed: 0, shots: 1, spread: 0, pierce: 0, slow: 0, chains: 0, knockback: 0 };

function tiers(base: Pick<WeaponDefinition, 'name' | 'range'> & Partial<typeof defaults>,
  damage: readonly [number, number, number, number], cooldown: readonly [number, number, number, number],
  upgrades: Partial<Record<Tier, Partial<typeof defaults>>> = {},
): Record<Tier, WeaponDefinition> {
  const at = (tier: Tier): WeaponDefinition => ({
    ...defaults, ...base, ...upgrades[tier], damage: damage[tier - 1], cooldown: cooldown[tier - 1],
  });
  return { 1: at(1), 2: at(2), 3: at(3), 4: at(4) };
}

export const WEAPONS: Record<WeaponId, Record<Tier, WeaponDefinition>> = {
  pulse: tiers({ name: 'Glock 17', range: 440, speed: 680, knockback: 35 }, [12, 17, 24, 34], [0.48, 0.44, 0.4, 0.35]),
  scatter: tiers({ name: 'M870', range: 245, speed: 570, shots: 4, spread: 0.17, knockback: 50 },
    [6, 8, 10, 14], [0.9, 0.84, 0.76, 0.68], { 3: { shots: 5 }, 4: { shots: 6 } }),
  arc: tiers({ name: 'MP5', range: 230, chains: 2 }, [10, 14, 20, 28], [0.85, 0.8, 0.72, 0.64],
    { 3: { chains: 3 }, 4: { chains: 4 } }),
  rail: tiers({ name: 'M24 DMR', range: 620, speed: 1050, pierce: 2, knockback: 75 },
    [26, 36, 50, 70], [1.42, 1.32, 1.22, 1.1], { 3: { pierce: 3 }, 4: { pierce: 4 } }),
  cryo: tiers({ name: 'Riot Launcher', range: 360, speed: 520, slow: 0.85 }, [8, 12, 17, 24], [0.67, 0.62, 0.57, 0.51],
    { 2: { slow: 1 }, 3: { slow: 1.2 }, 4: { slow: 1.45 } }),
  coil: tiers({ name: 'AK-47', range: 95, knockback: 120 }, [22, 31, 44, 62], [0.72, 0.66, 0.59, 0.52]),
};
