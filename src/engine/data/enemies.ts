import type { EnemyId } from '../types';
export const SPAWN_TELEGRAPH = 0.8;
export const CHARGE_TELEGRAPH = 0.65;
export interface EnemyDefinition { name: string; hp: number; damage: number; speed: number; radius: number; scrap: number; xp: number }
export const ENEMIES: Record<EnemyId, EnemyDefinition> = {
  swarmer: { name: 'Swarmer', hp: 16, damage: 18, speed: 127, radius: 11, scrap: 3, xp: 2 },
  brute: { name: 'Brute', hp: 55, damage: 33, speed: 68, radius: 22, scrap: 6, xp: 5 },
  spitter: { name: 'Spitter', hp: 25, damage: 11, speed: 93, radius: 13, scrap: 5, xp: 4 },
  charger: { name: 'Charger', hp: 37, damage: 27, speed: 95, radius: 15, scrap: 5, xp: 4 },
  splitter: { name: 'Splitter', hp: 36, damage: 23, speed: 105, radius: 17, scrap: 5, xp: 4 },
  apex: { name: 'Juggernaut', hp: 950, damage: 32, speed: 80, radius: 36, scrap: 25, xp: 20 },
};
