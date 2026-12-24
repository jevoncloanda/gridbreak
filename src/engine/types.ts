import type { BiomeState } from './biomes';
import type { Destructible, Surface } from './data/structures';
import type { Random } from './rng';
export interface Vec { x: number; y: number }
export interface Body extends Vec { radius: number }
export interface Stats { maxHp: number; speed: number; armor: number; dodge: number; crit: number; damage: number; haste: number; regen: number }
export type WeaponId = 'pulse' | 'scatter' | 'arc' | 'rail' | 'cryo' | 'coil' | 'thermite' | 'axe' | 'turret';
export type Tier = 1 | 2 | 3 | 4;
export interface Weapon { kind: WeaponId; tier: Tier; cooldown: number; burst?: { left: number; clock: number; angle: number }; recoilIndex?: number }
export type RelicId = 'sling' | 'kevlar_rig' | 'reflex_chip' | 'salvage_scanner' | 'ap_ammo' | 'auto_injector' | 'recon_uplink';
export type BossArchetype = 'juggernaut' | 'breacher' | 'mortar_chief' | 'packmaster' | 'twin_enforcers';
export type BossModifier = 'armored' | 'hasted' | 'incendiary' | 'reinforced';
export type WaveModifier = 'swarm_surge' | 'volatile_stockpile' | 'dusk' | 'lockdown'
  | 'artillery' | 'breach_clear' | 'bounty_rush' | 'heavy_rain' | 'fog';
export type OperatorClass = 'pointman' | 'breacher' | 'marksman';
export type EliteTrait = 'armored' | 'hasted' | 'reactive' | 'regenerating';
export type ObjectiveKind = 'hvt' | 'supply_flare';
export interface WaveObjective { kind: ObjectiveKind; x: number; y: number; timer: number; maxTimer: number; completed: boolean; targetId?: number }
export interface Player extends Body { hp: number; stats: Stats; dashTime: number; dashCooldown: number; overclockTime: number; shield: number; maxWeaponSlots: number; heading: Vec; weapons: Weapon[]; items: ItemId[]; relics: Partial<Record<RelicId, Tier>>; scrap: number; xp: number; level: number;
  /** Last tick's movement in units per second (Mortar Chief leads its salvos with it). */
  velocity?: Vec;
  /** Breacher Boots burst after kicking through a door, and the Adrenaline Rig heal throttle. */
  breachTime?: number; adrenalineClock?: number;
}
export type EnemyId =
  | 'swarmer' | 'brute' | 'spitter' | 'charger' | 'splitter' | 'apex'
  | 'shielder' | 'marksman' | 'grenadier' | 'medic' | 'bomber' | 'suppressor';
export interface Enemy extends Body {
  id: number; kind: EnemyId; hp: number; maxHp?: number; damage: number; speed: number; spawnTime: number; slow: number;
  impulse: Vec; actionTime: number; chargeTell: number; chargeTime: number; chargeHeading: Vec;
  /** Committed slide direction (-1 or 1) while pressed against cover; 0 when free. */
  slide?: number;
  bossArchetype?: BossArchetype; bossName?: string; bossModifiers?: BossModifier[]; bossRole?: 'flanker' | 'gunner'; bossCrown?: 0 | 1 | 2;
  rallyTime?: number;
  /** Marksman laser sightline countdown (> 0 while aiming) and locked aim vector. */
  laserTime?: number; laserHeading?: Vec;
  /** Suppressor remaining rounds in current burst and inter-shot timer. */
  burstLeft?: number; burstClock?: number;
  /** Optional Wave 12+ Elite trait or HVT mini-objective marker. */
  eliteTrait?: EliteTrait; isHvt?: boolean;
  /** Boss Phase 2 (at or below 50% HP), its 0.35 s telegraph, and archetype timers. */
  phase2?: boolean; phaseTell?: number; pushCooldown?: number; recoverTime?: number; chainLeft?: number;
  /** Twin Enforcers survivor enrage, Packmaster tether count (live escorts), escort owner id. */
  bonded?: boolean; tether?: number; escortOf?: number;
  /** Recon Uplink mark and Flashbang stagger, in seconds remaining. */
  marked?: number; stun?: number;
  /** Seconds a muzzle flash keeps this enemy visible (and targetable) in the dark. */
  revealed?: number;
}
export interface Projectile extends Body { velocity: Vec; damage: number; life: number; pierce: number; slow: number; hostile: boolean; hit: number[]; weapon?: WeaponId }
export interface Gem extends Body { scrap: number; xp: number }
export type PickupKind = 'medkit' | 'overclock' | 'salvage_cache' | 'supply_crate' | 'relic';
export interface Pickup extends Body { id: number; kind: PickupKind; bossReward?: boolean; relic?: RelicId; tier?: Tier }
/** Red fuel barrels explode; Breach & Clear loot crates (`crate`) splinter and drop Salvage. */
export interface Barrel extends Body { id: number; hp: number; maxHp: number; fuse: number; exploded: boolean; crate?: boolean }
export type HazardKind = 'mortar' | 'rally' | 'grenade' | 'heal' | 'scorch' | 'thermite' | 'flash' | 'push';
/**
 * Ground effects. `scorch` (Mortar Chief craters) burns the player and `thermite` burns enemies,
 * both at `damage` per second. A `mortar` with `scorch` leaves a crater when it lands.
 */
export interface Hazard extends Body { id: number; kind: HazardKind; timer: number; maxTimer: number; damage: number; scorch?: boolean; clock?: number; source?: WeaponId }
/** A deployed Auto-Turret Rig sentry. */
export interface Turret extends Vec { id: number; slot: number; tier: Tier; life: number; clock: number; angle: number }
export type Offer = { kind: 'weapon'; weapon: WeaponId; tier: Tier; price: number } | { kind: 'item'; item: ItemId; price: number };
export interface Shop { slots: (Offer | null)[]; locked: boolean; rerolls: number; repairs: number; overcharges: number; picks: ItemId[]; pendingLevels: number }
export interface InputSnapshot { move: Vec; dash?: boolean }
export type RunPhase = 'wave' | 'shop' | 'victory' | 'dead';
export type Difficulty = 'standard' | 'hardcore';
export interface GameState {
  rng: Random; /** Seeds the procedural world; equal to the run seed. */ worldSeed: number;
  biome: BiomeState;
  player: Player; enemies: Enemy[]; projectiles: Projectile[]; gems: Gem[]; pickups: Pickup[]; barrels: Barrel[]; hazards: Hazard[];
  propDamage: Map<string, { hp: number; time: number; prop: Destructible }>; crateSalvage: number;
  shop: Shop; phase: RunPhase; waveClearRemaining?: number; waveDurationOverride?: number; events?: FrameEvent[];
  wave: number; time: number; spawnClock: number; nextId: number; won: boolean; bossDefeated: boolean; bossSpawned?: boolean;
  waveModifier?: WaveModifier; objective?: WaveObjective;
  difficulty: Difficulty; kills: number;
  operator: OperatorClass;
  /** Damage dealt this run per weapon archetype, for the Run Breakdown. */
  damageByWeapon: Partial<Record<WeaponId, number>>;
  /** Artillery Barrage shell countdown. */
  artilleryClock: number;
  /** Highest boss wave defeated this run (0 for none); see `bossMilestoneLabel`. */
  bestBossWave: number;
  /** Every boss wave defeated this run, in order (badges read archetypes from these). */
  bossWaves: number[];
  /** Wooden doors and crates the player broke this run. */
  propsBroken: number;
  turrets: Turret[];
  /** Recon Uplink re-mark countdown. */
  reconClock: number;
  /** Camera half-extents in world units, reported by the host; spawns land just outside this. */
  view?: { halfWidth: number; halfHeight: number };
}
export type ItemId = 'plating' | 'thrusters' | 'shield' | 'phase' | 'scope' | 'amplifier' | 'capacitor' | 'repair' | 'overclock' | 'bulwark' | 'glassLens' | 'lightFrame'
  | 'flashbang_belt' | 'breacher_boots' | 'eod_padding' | 'adrenaline_rig' | 'point_blank';
export interface ItemDefinition { name: string; price: number; stats: Partial<Stats> }

export type FrameEvent =
  | { type: 'hit'; id: number; x: number; y: number; damage: number; crit: boolean }
  | { type: 'kill'; kind: EnemyId; x: number; y: number; elite?: boolean; dirX?: number; dirY?: number }
  | { type: 'dash'; x: number; y: number; heading: Vec }
  | { type: 'hurt'; damage: number }
  | { type: 'fire'; weapon: WeaponId; x: number; y: number; slot?: number; angle?: number }
  | { type: 'impact'; x: number; y: number; hostile: boolean; surface?: Surface; shattered?: boolean }
  | { type: 'shockwave'; x: number; y: number; radius: number }
  | { type: 'rifle_trace'; x: number; y: number; endX: number; endY: number }
  | { type: 'pickup'; kind: PickupKind; x: number; y: number; text: string; tier?: Tier }
  | { type: 'barrel_boom'; x: number; y: number; radius: number }
  | { type: 'phase2'; x: number; y: number; bonded?: boolean }
  | { type: 'cleave'; x: number; y: number; angle: number; radius: number }
  | { type: 'turret'; x: number; y: number }
  | { type: 'lock' | 'whistle'; x: number; y: number }
  | { type: 'scrap' | 'level' | 'boss' | 'countdown' };
