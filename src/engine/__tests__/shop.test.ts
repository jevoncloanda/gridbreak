import { describe, expect, it } from 'vitest';
import { ITEMS } from '../data/items';
import { buyOffer, chooseUpgrade, leaveShop, openShop, rerollCost, rerollShop, toggleLock } from '../shop';
import { createGame } from '../sim';

describe('shop', () => {
  it('rolls four deterministic offers and requires one pick per pending level', () => {
    const state = createGame(42);
    const replay = createGame(42);
    state.shop.pendingLevels = replay.shop.pendingLevels = 2;
    state.time = 15;
    state.spawnClock = 0.5;
    openShop(state);
    openShop(replay);
    expect(state.shop).toEqual(replay.shop);
    expect(state.shop.slots).toHaveLength(4);
    expect(new Set(state.shop.picks).size).toBe(3);
    expect(leaveShop(state)).toBe(false);
    expect(chooseUpgrade(state, 3)).toBe(false);
    const stats = { ...state.player.stats };
    const changes = ITEMS[state.shop.picks[0]].stats;
    expect(chooseUpgrade(state, 0)).toBe(true);
    for (const stat of Object.keys(changes) as (keyof typeof stats)[]) {
      expect(state.player.stats[stat]).toBe(stats[stat] + changes[stat]!);
    }
    expect(state.shop.pendingLevels).toBe(1);
    expect(leaveShop(state)).toBe(false);
    expect(chooseUpgrade(state, 0)).toBe(true);
    expect(state.shop.picks).toEqual([]);
    expect(leaveShop(state)).toBe(true);
    expect(state).toMatchObject({ wave: 2, phase: 'wave', time: 0, spawnClock: 0 });
    expect(leaveShop(state)).toBe(false);
  });

  it('charges only for successful purchases and applies item stats', () => {
    const state = createGame();
    openShop(state);
    state.shop.slots[0] = { kind: 'item', item: 'plating', price: 18 };
    expect(buyOffer(state, 0)).toBe(false);
    expect(state.shop.slots[0]).not.toBeNull();
    state.player.scrap = 20;
    state.player.hp = 80;
    expect(buyOffer(state, 0)).toBe(true);
    expect(state.player).toMatchObject({ scrap: 2, hp: 92, stats: { maxHp: 112 } });
    expect(buyOffer(state, 0)).toBe(false);
  });

  it('rejects a seventh unmatched weapon but allows cascading merges at capacity', () => {
    const state = createGame();
    state.player.scrap = 100;
    state.player.weapons = [
      { kind: 'pulse', tier: 2, cooldown: 0 }, { kind: 'pulse', tier: 3, cooldown: 0 },
      { kind: 'pulse', tier: 1, cooldown: 1 }, { kind: 'coil', tier: 1, cooldown: 0 },
      { kind: 'cryo', tier: 1, cooldown: 0 }, { kind: 'rail', tier: 1, cooldown: 0 },
    ];
    openShop(state);
    state.shop.slots[0] = { kind: 'weapon', weapon: 'arc', tier: 1, price: 20 };
    state.shop.slots[1] = { kind: 'weapon', weapon: 'pulse', tier: 1, price: 20 };
    expect(buyOffer(state, 0)).toBe(false);
    expect(state.player.scrap).toBe(100);
    expect(buyOffer(state, 1)).toBe(true);
    expect(state.player.weapons).toHaveLength(4);
    expect(state.player.weapons[0]).toEqual({ kind: 'pulse', tier: 4, cooldown: 0 });
    expect(state.player.scrap).toBe(80);
    expect(buyOffer(state, 0)).toBe(true);
  });

  it('scales paid rerolls and carries unsold locked slots into the next shop', () => {
    const state = createGame();
    openShop(state);
    expect(rerollShop(state)).toBe(false);
    state.player.scrap = 100;
    const cost = rerollCost(state);
    expect(rerollShop(state)).toBe(true);
    expect(state.player.scrap).toBe(100 - cost);
    expect(rerollCost(state)).toBeGreaterThan(cost);
    expect(buyOffer(state, 0)).toBe(true);
    const preserved = state.shop.slots.slice(1);
    expect(toggleLock(state)).toBe(true);
    expect(rerollShop(state)).toBe(false);
    expect(leaveShop(state)).toBe(true);
    openShop(state);
    expect(state.shop.slots[0]).not.toBeNull();
    expect(state.shop.slots.slice(1)).toEqual(preserved);
    expect(state.shop).toMatchObject({ locked: false, rerolls: 0 });
  });
});
