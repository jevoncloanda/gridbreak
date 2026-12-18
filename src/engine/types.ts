import type { Random } from './rng';
export interface Vec { x: number; y: number }
export interface Body extends Vec { radius: number }
export interface Stats { maxHp: number; speed: number; armor: number; dodge: number; crit: number; damage: number; haste: number; regen: number }
export type WeaponId = 'pulse' | 'scatter' | 'arc' | 'rail' | 'cryo' | 'coil';
export type Tier = 1 | 2 | 3 | 4;
export interface Weapon { kind: WeaponId; tier: Tier; cooldown: number }
export interface Player extends Body { hp: number; stats: Stats; dashTime: number; dashCooldown: number; overclockTime: number; heading: Vec; weapons: Weapon[]; items: ItemId[]; scrap: number; xp: number; level: number }
export type EnemyId = 'swarmer' | 'brute' | 'spitter' | 'charger' | 'splitter' | 'apex';
export interface Enemy extends Body { id: number; kind: EnemyId; hp: number; damage: number; speed: number; spawnTime: number; slow: number; impulse: Vec; actionTime: number; chargeTell: number; chargeTime: number; chargeHeading: Vec; /** Committed slide direction (-1 or 1) while pressed against cover; 0 when free. */ slide?: number }
export interface Projectile extends Body { velocity: Vec; damage: number; life: number; pierce: number; slow: number; hostile: boolean; hit: number[] }
export interface Gem extends Body { scrap: number; xp: number }
export type PickupKind = 'medkit' | 'overclock' | 'salvage_cache' | 'supply_crate';
export interface Pickup extends Body { id: number; kind: PickupKind }
export interface Barrel extends Body { id: number; hp: number; maxHp: number; fuse: number; exploded: boolean }
export type Offer = { kind: 'weapon'; weapon: WeaponId; tier: Tier; price: number } | { kind: 'item'; item: ItemId; price: number };
export interface Shop { slots: (Offer | null)[]; locked: boolean; rerolls: number; repairs: number; overcharges: number; picks: ItemId[]; pendingLevels: number }
export interface InputSnapshot { move: Vec; dash?: boolean }
export type RunPhase = 'wave' | 'shop' | 'victory' | 'dead';
export type Difficulty = 'standard' | 'hardcore';
export interface GameState { rng: Random; /** Seeds the procedural world; equal to the run seed. */ worldSeed: number; player: Player; enemies: Enemy[]; projectiles: Projectile[]; gems: Gem[]; pickups: Pickup[]; barrels: Barrel[]; shop: Shop; phase: RunPhase; waveDurationOverride?: number; events?: FrameEvent[]; wave: number; time: number; spawnClock: number; nextId: number; won: boolean; bossDefeated: boolean; difficulty: Difficulty; kills: number; /** Camera half-extents in world units, reported by the host; spawns land just outside this. */ view?: { halfWidth: number; halfHeight: number } }
export type ItemId = 'plating' | 'thrusters' | 'shield' | 'phase' | 'scope' | 'amplifier' | 'capacitor' | 'repair' | 'overclock' | 'bulwark' | 'glassLens' | 'lightFrame';
export interface ItemDefinition { name: string; price: number; stats: Partial<Stats> }

export type FrameEvent =
  | { type: 'hit'; id: number; x: number; y: number; damage: number; crit: boolean }
  | { type: 'kill'; kind: EnemyId; x: number; y: number }
  | { type: 'dash'; x: number; y: number; heading: Vec }
  | { type: 'hurt'; damage: number }
  | { type: 'fire'; weapon: WeaponId; x: number; y: number; slot?: number; angle?: number }
  | { type: 'beam'; weapon: WeaponId; from: Vec; to: Vec }
  | { type: 'impact'; x: number; y: number; hostile: boolean }
  | { type: 'pickup'; kind: PickupKind; x: number; y: number; text: string }
  | { type: 'barrel_boom'; x: number; y: number; radius: number }
  | { type: 'scrap' | 'level' | 'boss' };
