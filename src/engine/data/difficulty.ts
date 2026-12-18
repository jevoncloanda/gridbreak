import type { Difficulty, WeaponId } from '../types';

export interface DifficultyDefinition {
  name: string;
  /** Multiplies every enemy's spawn HP, on top of the wave scale. */
  hpScale: number;
  /** Multiplies the regular spawn rate (the interval is divided by it). */
  spawnRate: number;
  /** Multiplies Scrap per kill, rounded to whole Scrap per drop. Hardcore keeps 1: its +20% spawns already add about +20% Scrap per wave, and a per-kill bonus on top left late-wave Scrap unspendable. */
  scrapScale: number;
}

export const DIFFICULTIES: Record<Difficulty, DifficultyDefinition> = {
  standard: { name: 'Standard', hpScale: 1, spawnRate: 1, scrapScale: 1 },
  hardcore: { name: 'Hardcore', hpScale: 1.35, spawnRate: 1.2, scrapScale: 1 },
};

/** Weapons offered as a starting loadout, in menu order. */
export const STARTING_WEAPONS = ['pulse', 'scatter', 'arc', 'rail'] as const satisfies readonly WeaponId[];
export type StartingWeapon = typeof STARTING_WEAPONS[number];

export const isDifficulty = (value: unknown): value is Difficulty =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(DIFFICULTIES, value);
export const isStartingWeapon = (value: unknown): value is StartingWeapon =>
  (STARTING_WEAPONS as readonly unknown[]).includes(value);
