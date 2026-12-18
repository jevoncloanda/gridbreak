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
  ricochets: number;
  burst: number;
  blast: number;
  knockback: number;
  /** Thermite: radius of the burning floor patch left where the canister lands (damage is per second). */
  burn: number;
  /** Breaching Axe: cleave reach and total arc in radians. */
  meleeRadius: number; meleeArc: number;
  /** Auto-Turret Rig: sentry lifetime, seconds between its rounds, and its round damage. */
  turretLife: number; turretRate: number; turretDamage: number;
}

const defaults = {
  speed: 0, shots: 1, spread: 0, pierce: 0, slow: 0, ricochets: 0, burst: 1, blast: 0, knockback: 0,
  burn: 0, meleeRadius: 0, meleeArc: 0, turretLife: 0, turretRate: 0, turretDamage: 0,
};
/** Thermite patches last this long and are capped so the pool stays bounded. */
export const THERMITE_DURATION = 3.5;
export const MAX_THERMITE = 10;
export const TURRET_RANGE = 380;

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
  pulse: tiers({ name: 'Glock 17', range: 440, speed: 900, knockback: 35 }, [12, 17, 24, 34], [0.48, 0.44, 0.4, 0.35]),
  scatter: tiers({ name: 'M870', range: 245, speed: 570, shots: 4, spread: 0.17, knockback: 68 },
    [6, 8, 10, 14], [0.9, 0.84, 0.76, 0.68], { 3: { shots: 5 }, 4: { shots: 6 } }),
  arc: tiers({ name: 'MP5', range: 245, speed: 1050, burst: 3, spread: 0.022, ricochets: 2, knockback: 12 }, [10, 14, 20, 28], [0.85, 0.8, 0.72, 0.64],
    { 3: { ricochets: 3 }, 4: { ricochets: 4 } }),
  rail: tiers({ name: 'M24 DMR', range: 620, speed: 2300, pierce: 2, knockback: 75 },
    [26, 36, 50, 70], [1.42, 1.32, 1.22, 1.1], { 3: { pierce: 3 }, 4: { pierce: 4 } }),
  cryo: tiers({ name: 'Riot Launcher', range: 360, speed: 620, slow: 0.85, blast: 78, knockback: 30 }, [8, 12, 17, 24], [0.67, 0.62, 0.57, 0.51],
    { 2: { slow: 1 }, 3: { slow: 1.2 }, 4: { slow: 1.45 } }),
  coil: tiers({ name: 'AK-47', range: 170, speed: 1250, spread: 0.035, knockback: 38 },
    [22 / 3, 31 / 3, 44 / 3, 62 / 3], [0.24, 0.22, 0.197, 0.174], { 2: { pierce: 1 }, 3: { pierce: 1 }, 4: { pierce: 2 } }),
  // Damage is the patch's burn per second; the canister itself hits for half of it.
  thermite: tiers({ name: 'Thermite Launcher', range: 340, speed: 520, burn: 66, knockback: 10 },
    [15, 21, 29, 40], [1.7, 1.6, 1.48, 1.36], { 3: { burn: 74 }, 4: { burn: 82 } }),
  axe: tiers({ name: 'Breaching Axe', range: 140, meleeRadius: 128, meleeArc: 140 * Math.PI / 180, knockback: 90 },
    [22, 31, 43, 60], [0.56, 0.52, 0.48, 0.44], { 3: { meleeRadius: 136 }, 4: { meleeRadius: 144 } }),
  // Cooldown is the redeploy timer; one sentry per equipped rig.
  turret: tiers({ name: 'Auto-Turret Rig', range: 300, turretLife: 10, turretRate: 0.3, turretDamage: 9, speed: 980 },
    [9, 12, 16, 22], [10.5, 10, 9.5, 9], { 2: { turretDamage: 12 }, 3: { turretDamage: 16, turretRate: 0.27 }, 4: { turretDamage: 22, turretRate: 0.24 } }),
};
