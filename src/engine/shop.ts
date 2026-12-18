import { ITEMS } from './data/items';
import { WEAPONS } from './data/weapons';
import type { GameState, ItemId, Offer, Stats, Tier, Weapon, WeaponId } from './types';

const SLOT_COUNT = 4;
export const WEAPON_LIMIT = 6;
const itemIds = Object.keys(ITEMS) as ItemId[];
const weaponIds = Object.keys(WEAPONS) as WeaponId[];
const nextTier = { 1: 2, 2: 3, 3: 4 } as const;

function sample<T>(state: GameState, pool: readonly T[]): T {
  return pool[Math.floor(state.rng.next() * pool.length)];
}

function rollOffer(state: GameState): Offer {
  if (state.rng.next() < 0.4) {
    const item = sample(state, itemIds);
    return { kind: 'item', item, price: ITEMS[item].price };
  }
  const weapon = sample(state, weaponIds);
  const roll = state.rng.next();
  const tier: Tier = state.wave >= 12 && roll < 0.05 ? 4
    : state.wave >= 8 && roll < 0.13 ? 3
    : state.wave >= 4 && roll < 0.3 ? 2 : 1;
  return { kind: 'weapon', weapon, tier, price: 12 + tier * 8 };
}

function rollPicks(state: GameState): void {
  const pool = [...itemIds];
  state.shop.picks = state.shop.pendingLevels > 0 ? Array.from({ length: 3 }, () => {
    const index = Math.floor(state.rng.next() * pool.length);
    return pool.splice(index, 1)[0];
  }) : [];
}

function applyItem(state: GameState, item: ItemId): void {
  const { player } = state;
  const changes = ITEMS[item].stats;
  for (const stat of Object.keys(changes) as (keyof Stats)[]) {
    player.stats[stat] += changes[stat] ?? 0;
  }
  player.stats.maxHp = Math.max(1, player.stats.maxHp);
  player.stats.speed = Math.max(1, player.stats.speed);
  if (changes.maxHp) player.hp = Math.max(1, Math.min(player.stats.maxHp, player.hp + Math.max(0, changes.maxHp)));
}

function addWeapon(weapons: Weapon[], kind: WeaponId, tier: Tier): boolean {
  let index = tier < 4 ? weapons.findIndex(w => w.kind === kind && w.tier === tier) : -1;
  if (index < 0 && weapons.length >= WEAPON_LIMIT) return false;
  if (index < 0 || tier === 4) {
    weapons.push({ kind, tier, cooldown: 0 });
    return true;
  }

  // Keep the original slot and merge through any subsequent matching tiers.
  let merged: Tier = nextTier[tier];
  weapons[index] = { kind, tier: merged, cooldown: 0 };
  while (merged < 4) {
    const match = weapons.findIndex((w, i) => i !== index && w.kind === kind && w.tier === merged);
    if (match < 0) break;
    merged = nextTier[merged as Exclude<Tier, 4>];
    weapons[index].tier = merged;
    weapons.splice(match, 1);
    if (match < index) index--;
  }
  return true;
}

export function openShop(state: GameState): void {
  if (state.phase !== 'wave' && state.phase !== 'victory') return;
  const { shop } = state;
  shop.slots = Array.from({ length: SLOT_COUNT }, (_, i) =>
    (shop.locked ? shop.slots[i] : null) ?? rollOffer(state));
  shop.locked = false;
  shop.rerolls = 0;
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
  if (offer.kind === 'item' || state.player.weapons.length < WEAPON_LIMIT) return true;
  return offer.tier < 4 && state.player.weapons.some(w => w.kind === offer.weapon && w.tier === offer.tier);
}

export function buyOffer(state: GameState, index: number): boolean {
  if (!canBuyOffer(state, index)) return false;
  const offer = state.shop.slots[index]!;
  if (offer.kind === 'item') applyItem(state, offer.item);
  else if (!addWeapon(state.player.weapons, offer.weapon, offer.tier)) return false;
  state.player.scrap -= offer.price;
  state.shop.slots[index] = null;
  return true;
}

export function toggleLock(state: GameState): boolean {
  if (state.phase !== 'shop') return false;
  return state.shop.locked = !state.shop.locked;
}

export function rerollCost(state: GameState): number {
  return 5 + Math.floor((state.wave - 1) / 2) + state.shop.rerolls * 3;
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
  state.spawnClock = 0;
  state.phase = 'wave';
  return true;
}
