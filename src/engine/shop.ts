import { beginBiomeWave } from './biomes';
import { ITEM_EFFECT, ITEMS } from './data/items';
import { relicBonus } from './data/relics';
import { WEAPONS } from './data/weapons';
import type { GameState, ItemId, Offer, Stats, Tier, Weapon, WeaponId } from './types';
import { spawnWaveFeatures } from './world';

const SLOT_COUNT = 4;
export const WEAPON_LIMIT = 6;
const itemIds = Object.keys(ITEMS) as ItemId[];
/** Level-up picks are the flat stat upgrades; trigger items are bought at the Armory. */
const pickIds = itemIds.filter(id => !ITEM_EFFECT[id]);
const weaponIds = Object.keys(WEAPONS) as WeaponId[];
const nextTier = { 1: 2, 2: 3, 3: 4 } as const;

// Economy. Kill income grows faster than linearly with wave (shorter spawn intervals,
// longer waves), so prices inflate per wave and the depot offers repeatable sinks.
/** Price multiplier for a wave: +13% per wave after the first. */
export const priceScale = (wave: number) => 1 + 0.13 * (Math.max(1, wave) - 1);
const scaled = (base: number, wave: number) => Math.round(base * priceScale(wave));
/** Base value of a weapon tier: a Tier N weapon is worth two Tier N-1 weapons. */
const weaponValue = (tier: Tier) => 20 * 2 ** (tier - 1);
/** Fraction of a weapon's base value refunded on sale; deliberately unscaled by wave. */
export const SELL_RATE = 0.35;
/** Fraction of max HP restored per repair. */
export const REPAIR_FRACTION = 0.35;

export const weaponPrice = (tier: Tier, wave: number) => scaled(12 + tier * 8, wave);
export const itemPrice = (item: ItemId, wave: number) => scaled(ITEMS[item].price, wave);
export const sellRefund = (weapon: Weapon) => Math.round(weaponValue(weapon.tier) * SELL_RATE);

function sample<T>(state: GameState, pool: readonly T[]): T {
  return pool[Math.floor(state.rng.next() * pool.length)];
}

function rollOffer(state: GameState): Offer {
  if (state.rng.next() < 0.4) {
    const item = sample(state, itemIds);
    return { kind: 'item', item, price: itemPrice(item, state.wave) };
  }
  const weapon = sample(state, weaponIds);
  const roll = state.rng.next();
  const tier: Tier = state.wave >= 12 && roll < 0.05 ? 4
    : state.wave >= 8 && roll < 0.13 ? 3
    : state.wave >= 4 && roll < 0.3 ? 2 : 1;
  return { kind: 'weapon', weapon, tier, price: weaponPrice(tier, state.wave) };
}

function rollPicks(state: GameState): void {
  const pool = [...pickIds];
  state.shop.picks = state.shop.pendingLevels > 0 ? Array.from({ length: 3 }, () => {
    const index = Math.floor(state.rng.next() * pool.length);
    return pool.splice(index, 1)[0];
  }) : [];
}

function applyItem(state: GameState, item: ItemId): void {
  const { player } = state;
  player.items.push(item);
  const changes = ITEMS[item].stats;
  for (const stat of Object.keys(changes) as (keyof Stats)[]) {
    player.stats[stat] += changes[stat] ?? 0;
  }
  player.stats.maxHp = Math.max(1, player.stats.maxHp);
  player.stats.speed = Math.max(1, player.stats.speed);
  if (changes.maxHp) player.hp = Math.max(1, Math.min(player.stats.maxHp, player.hp + Math.max(0, changes.maxHp)));
}

function addWeapon(weapons: Weapon[], kind: WeaponId, tier: Tier, limit: number): boolean {
  const index = tier < 4 ? weapons.findIndex(w => w.kind === kind && w.tier === tier) : -1;
  if (index < 0 && weapons.length >= limit) return false;
  if (index < 0 || tier === 4) {
    weapons.push({ kind, tier, cooldown: 0 });
    return true;
  }
  weapons[index] = { kind, tier: nextTier[tier], cooldown: 0 };
  mergeFrom(weapons, index);
  return true;
}

/** Keep the slot at `index` and merge through any subsequent matching tiers. */
function mergeFrom(weapons: Weapon[], index: number): void {
  const { kind } = weapons[index];
  while (weapons[index].tier < 4) {
    const merged = weapons[index].tier;
    const match = weapons.findIndex((w, i) => i !== index && w.kind === kind && w.tier === merged);
    if (match < 0) break;
    weapons[index].tier = nextTier[merged as Exclude<Tier, 4>];
    weapons.splice(match, 1);
    if (match < index) index--;
  }
}

export function openShop(state: GameState): void {
  if (state.phase !== 'wave' && state.phase !== 'victory') return;
  const { shop } = state;
  shop.slots = Array.from({ length: SLOT_COUNT }, (_, i) =>
    (shop.locked ? shop.slots[i] : null) ?? rollOffer(state));
  shop.locked = false;
  shop.rerolls = 0;
  shop.repairs = 0;
  shop.overcharges = 0;
  rollPicks(state);
  state.phase = 'shop';
}

export function rerollUpgrades(state: GameState): boolean {
  if (state.phase !== 'shop' || state.shop.pendingLevels <= 0 || state.player.scrap < 3) return false;
  state.player.scrap -= 3;
  rollPicks(state);
  return true;
}

export function chooseUpgrade(state: GameState, index: number): boolean {
  const { shop } = state;
  if (state.phase !== 'shop' || shop.pendingLevels <= 0 || !Number.isInteger(index)) return false;
  const item = shop.picks[index];
  if (!item) return false;
  applyItem(state, item);
  shop.pendingLevels--;
  rollPicks(state);
  return true;
}

/** Whether the current offer is affordable and can fit or merge into the loadout. */
export function canBuyOffer(state: GameState, index: number): boolean {
  if (state.phase !== 'shop' || !Number.isInteger(index)) return false;
  const offer = state.shop.slots[index];
  if (!offer || state.player.scrap < offer.price) return false;
  const limit = state.player.maxWeaponSlots || WEAPON_LIMIT;
  if (offer.kind === 'item' || state.player.weapons.length < limit) return true;
  return offer.tier < 4 && state.player.weapons.some(w => w.kind === offer.weapon && w.tier === offer.tier);
}

export function buyOffer(state: GameState, index: number): boolean {
  if (!canBuyOffer(state, index)) return false;
  const offer = state.shop.slots[index]!;
  const limit = state.player.maxWeaponSlots || WEAPON_LIMIT;
  if (offer.kind === 'item') applyItem(state, offer.item);
  else if (!addWeapon(state.player.weapons, offer.weapon, offer.tier, limit)) return false;
  state.player.scrap -= offer.price;
  state.shop.slots[index] = null;
  return true;
}

export function toggleLock(state: GameState): boolean {
  if (state.phase !== 'shop') return false;
  return state.shop.locked = !state.shop.locked;
}

/** Rerolls start at 4 + wave and each one in the same shop adds 3, plus 1 more per four waves. */
export function rerollCost(state: GameState): number {
  return 4 + state.wave + state.shop.rerolls * (3 + Math.floor(state.wave / 4));
}

export function rerollShop(state: GameState): boolean {
  if (state.phase !== 'shop' || state.shop.locked) return false;
  const cost = rerollCost(state);
  if (state.player.scrap < cost) return false;
  state.shop.slots = Array.from({ length: SLOT_COUNT }, () => rollOffer(state));
  state.player.scrap -= cost;
  state.shop.rerolls++;
  return true;
}

export function leaveShop(state: GameState): boolean {
  if (state.phase !== 'shop' || state.shop.pendingLevels > 0) return false;
  state.wave++;
  state.time = 0;
  state.waveClearRemaining = undefined;
  state.spawnClock = 0;
  state.bossDefeated = false;
  state.bossSpawned = false;
  state.hazards.length = 0;
  state.player.shield = relicBonus(state.player.relics, 'kevlar_rig')?.shield ?? 0;
  state.phase = 'wave';
  beginBiomeWave(state);
  spawnWaveFeatures(state);
  return true;
}

/** Whether the weapon in this slot can be sold. The last weapon stays, so a run can't be disarmed. */
export function canSellWeapon(state: GameState, index: number): boolean {
  return state.phase === 'shop' && Number.isInteger(index) && index >= 0
    && index < state.player.weapons.length && state.player.weapons.length > 1;
}

/** Sells an equipped weapon for `sellRefund`, at any inventory size. Later slots shift down. */
export function sellWeapon(state: GameState, index: number): boolean {
  if (!canSellWeapon(state, index)) return false;
  const [weapon] = state.player.weapons.splice(index, 1);
  state.player.scrap += sellRefund(weapon);
  return true;
}

/**
 * Overcharge: pay to raise one weapon a tier directly, then merge it with any matching
 * weapon. Each overcharge in the same shop costs 30% more. Null when already Tier 4.
 */
export function overchargeCost(state: GameState, index: number): number | null {
  const weapon = state.player.weapons[index];
  if (!weapon || weapon.tier >= 4) return null;
  return Math.round(weaponValue(weapon.tier) * 1.4 * priceScale(state.wave) * (1 + 0.3 * state.shop.overcharges));
}

export function overchargeWeapon(state: GameState, index: number): boolean {
  if (state.phase !== 'shop' || !Number.isInteger(index)) return false;
  const cost = overchargeCost(state, index);
  if (cost === null || state.player.scrap < cost) return false;
  const weapons = state.player.weapons;
  weapons[index] = { ...weapons[index], tier: nextTier[weapons[index].tier as Exclude<Tier, 4>] };
  mergeFrom(weapons, index);
  state.player.scrap -= cost;
  state.shop.overcharges++;
  return true;
}

/** Field repair: restores REPAIR_FRACTION of max HP. Costs 6 + 2 per wave, +50% per repair in the same shop. */
export function repairCost(state: GameState): number {
  return Math.round((6 + 2 * state.wave) * (1 + 0.5 * state.shop.repairs));
}

export function canRepair(state: GameState): boolean {
  const { player } = state;
  return state.phase === 'shop' && player.hp > 0 && player.hp < player.stats.maxHp && player.scrap >= repairCost(state);
}

export function repairHull(state: GameState): boolean {
  if (!canRepair(state)) return false;
  const { player } = state;
  player.scrap -= repairCost(state);
  player.hp = Math.min(player.stats.maxHp, player.hp + player.stats.maxHp * REPAIR_FRACTION);
  state.shop.repairs++;
  return true;
}
