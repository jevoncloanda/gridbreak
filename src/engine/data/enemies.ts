import type { EnemyId } from '../types';
export const SPAWN_TELEGRAPH = 0.8;
export const CHARGE_TELEGRAPH = 0.65;
export const MARKSMAN_LOCK = 1.1;
export const GRENADE_FUSE = 1.3;
export const SHIELDER_FRONT_MULT = 0.28;

export interface EnemyDefinition { name: string; hp: number; damage: number; speed: number; radius: number; scrap: number; xp: number }
export const ENEMIES: Record<EnemyId, EnemyDefinition> = {
  swarmer: { name: 'Swarmer', hp: 16, damage: 18, speed: 127, radius: 11, scrap: 3, xp: 2 },
  brute: { name: 'Brute', hp: 55, damage: 33, speed: 68, radius: 22, scrap: 6, xp: 5 },
  spitter: { name: 'Spitter', hp: 25, damage: 11, speed: 93, radius: 13, scrap: 5, xp: 4 },
  charger: { name: 'Charger', hp: 37, damage: 27, speed: 95, radius: 15, scrap: 5, xp: 4 },
  splitter: { name: 'Splitter', hp: 36, damage: 23, speed: 105, radius: 17, scrap: 5, xp: 4 },
  apex: { name: 'Juggernaut', hp: 950, damage: 32, speed: 80, radius: 36, scrap: 25, xp: 20 },
  shielder: { name: 'Riot Shielder', hp: 58, damage: 24, speed: 66, radius: 18, scrap: 6, xp: 5 },
  marksman: { name: 'Marksman', hp: 26, damage: 34, speed: 78, radius: 13, scrap: 6, xp: 5 },
  grenadier: { name: 'Grenadier', hp: 34, damage: 28, speed: 84, radius: 14, scrap: 6, xp: 5 },
  medic: { name: 'Field Medic', hp: 28, damage: 14, speed: 88, radius: 13, scrap: 6, xp: 5 },
  bomber: { name: 'Breacher Bomber', hp: 24, damage: 36, speed: 134, radius: 13, scrap: 5, xp: 4 },
  suppressor: { name: 'LMG Suppressor', hp: 62, damage: 15, speed: 62, radius: 18, scrap: 7, xp: 6 },
};
