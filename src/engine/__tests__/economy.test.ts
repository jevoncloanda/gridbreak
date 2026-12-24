import { CAMPAIGN_TIME_LIMIT } from '../data/waves';
import { describe, expect, it } from 'vitest';
import { botInput, botShop } from '../bot';
import {
  buyOffer, canSellWeapon, openShop, overchargeCost, overchargeWeapon, priceScale, repairCost, repairHull,
  rerollCost, sellRefund, sellWeapon, WEAPON_LIMIT, weaponPrice,
} from '../shop';
import { continueEndless, createGame, FIXED_DT, step } from '../sim';
import type { Difficulty, GameState, Weapon } from '../types';

const weapon = (kind: Weapon['kind'], tier: Weapon['tier']): Weapon => ({ kind, tier, cooldown: 0 });

function shopState(): GameState {
  const s = createGame(5);
  openShop(s);
  return s;
}

describe('selling weapons', () => {
  it('refunds 35% of tier value, independent of wave', () => {
    expect([1, 2, 3, 4].map(tier => sellRefund(weapon('rail', tier as Weapon['tier'])))).toEqual([7, 14, 28, 56]);
  });

  it('sells at full inventory, freeing the slot for an unmatched weapon', () => {
    const s = shopState();
    s.player.weapons = [weapon('pulse', 2), weapon('coil', 1), weapon('cryo', 1), weapon('rail', 3), weapon('scatter', 1), weapon('pulse', 1)];
    s.shop.slots[0] = { kind: 'weapon', weapon: 'arc', tier: 1, price: 20 };
    s.player.scrap = 0;
    expect(s.player.weapons).toHaveLength(WEAPON_LIMIT);
    expect(buyOffer(s, 0)).toBe(false);
    expect(sellWeapon(s, 3)).toBe(true);
    expect(s.player.scrap).toBe(28);
    expect(s.player.weapons.map(w => w.kind)).toEqual(['pulse', 'coil', 'cryo', 'scatter', 'pulse']);
    expect(buyOffer(s, 0)).toBe(true);
    expect(s.player.weapons).toHaveLength(WEAPON_LIMIT);
    expect(s.player.scrap).toBe(8);
  });

  it('keeps the last weapon and only sells in the shop', () => {
    const s = shopState();
    expect(canSellWeapon(s, 0)).toBe(false);
    expect(sellWeapon(s, 0)).toBe(false);
    s.player.weapons.push(weapon('arc', 1));
    expect(sellWeapon(s, 5)).toBe(false);
    expect(sellWeapon(s, 0.5)).toBe(false);
    const live = createGame();
    live.player.weapons.push(weapon('arc', 1));
    expect(sellWeapon(live, 0)).toBe(false);
    expect(sellWeapon(s, 1)).toBe(true);
    expect(s.player.weapons).toEqual([weapon('pulse', 1)]);
  });
});

describe('scrap sinks', () => {
  it('overcharges a weapon a tier, merges matches, escalates and stops at Tier 4', () => {
    const s = shopState();
    s.player.weapons = [weapon('pulse', 1), weapon('pulse', 2), weapon('arc', 3)];
    s.player.scrap = 1000;
    const first = overchargeCost(s, 0)!;
    expect(first).toBe(28);
    expect(overchargeWeapon(s, 0)).toBe(true);
    // Pulse T1 -> T2 merges with the other Pulse T2 into a T3 in the first slot.
    expect(s.player.weapons).toEqual([weapon('pulse', 3), weapon('arc', 3)]);
    expect(s.player.scrap).toBe(1000 - first);
    expect(overchargeCost(s, 1)!).toBeGreaterThan(Math.round(80 * 1.4));
    expect(overchargeWeapon(s, 1)).toBe(true);
    expect(overchargeCost(s, 1)).toBeNull();
    expect(overchargeWeapon(s, 1)).toBe(false);
  });

  it('refuses an unaffordable overcharge without side effects', () => {
    const s = shopState();
    s.player.scrap = 5;
    expect(overchargeWeapon(s, 0)).toBe(false);
    expect(s.player).toMatchObject({ scrap: 5, weapons: [weapon('pulse', 1)] });
  });

  it('repairs 35% of max HP with escalating cost, and not at full HP', () => {
    const s = shopState();
    s.player.scrap = 100;
    expect(repairHull(s)).toBe(false);
    s.player.hp = 20;
    const cost = repairCost(s);
    expect(cost).toBe(8);
    expect(repairHull(s)).toBe(true);
    expect(s.player).toMatchObject({ hp: 55, scrap: 92 });
    expect(repairCost(s)).toBe(12);
    repairHull(s); repairHull(s);
    expect(s.player.hp).toBe(100);
    expect(repairHull(s)).toBe(false);
  });

  it('inflates prices and reroll escalation with the wave', () => {
    expect(priceScale(1)).toBe(1);
    expect(weaponPrice(1, 1)).toBe(20);
    expect(weaponPrice(1, 10)).toBeGreaterThan(40);
    const s = shopState();
    const early = rerollCost(s);
    s.wave = 9; s.shop.rerolls = 2;
    expect(rerollCost(s)).toBe(4 + 9 + 2 * 5);
    expect(rerollCost(s)).toBeGreaterThan(early * 3);
  });
});

/**
 * A late-wave shop is a "surplus" when the Scrap on entry could buy every offer and
 * still pay for a reroll. The headless bot shops greedily, including overcharges.
 */
function lateSurplus(difficulty: Difficulty): { surplus: number; shops: number } {
  let surplus = 0, shops = 0;
  for (let seed = 1; seed <= 50; seed++) {
    const s = createGame(seed, undefined, { difficulty });
    let input = { move: { x: 0, y: 0 } };
    for (let tick = 0; tick < Math.ceil(CAMPAIGN_TIME_LIMIT / FIXED_DT) && s.phase !== 'dead' && s.phase !== 'victory'; tick++) {
      if (s.phase === 'shop') {
        if (s.wave >= 6) {
          shops++;
          const buyout = s.shop.slots.reduce((sum, o) => sum + (o?.price ?? 0), 0) + rerollCost(s);
          if (s.player.scrap >= buyout) surplus++;
        }
        botShop(s);
      }
      if (tick % 6 === 0) input = botInput(s);
      step(s, input, FIXED_DT);
    }
  }
  return { surplus, shops };
}

/**
 * Endless bot runs through Waves 11-18 so every scenario is exercised end to end. The surplus
 * is logged, not gated: the < 10% guardrail covers campaign shops (Waves 6-10), and Endless
 * shops already ran above it before the scenario bonuses existed (about 53% in this sample).
 */
it('plays every Endless scenario cleanly and reports the Endless shop surplus', () => {
  let surplus = 0, shops = 0;
  const seen = new Set<string>();
  for (let seed = 1; seed <= 40; seed++) {
    const s = createGame(seed);
    let input = { move: { x: 0, y: 0 } };
    for (let tick = 0; tick < Math.ceil((CAMPAIGN_TIME_LIMIT + 500) / FIXED_DT) && s.phase !== 'dead' && s.wave <= 18; tick++) {
      if (s.phase === 'victory') continueEndless(s);
      if (s.phase === 'shop') {
        if (s.wave >= 11) {
          shops++;
          const buyout = s.shop.slots.reduce((sum, o) => sum + (o?.price ?? 0), 0) + rerollCost(s);
          if (s.player.scrap >= buyout) surplus++;
        }
        botShop(s);
      }
      if (s.waveModifier) seen.add(s.waveModifier);
      if (tick % 6 === 0) input = botInput(s);
      step(s, input, FIXED_DT);
      const p = s.player;
      if (![p.x, p.y, p.hp, p.scrap].every(Number.isFinite)) throw new Error(`non-finite state on ${s.waveModifier}`);
    }
  }
  console.info(`endless scenarios: ${surplus}/${shops} shops with a buy-out surplus, ${seen.size} scenarios seen`);
  expect(shops).toBeGreaterThan(10);
  expect(seen.size).toBe(9);
}, 120_000);

it.each(['standard', 'hardcore'] as Difficulty[])('keeps late-wave Scrap surpluses rare on %s', difficulty => {
  const { surplus, shops } = lateSurplus(difficulty);
  console.info(`${difficulty}: ${surplus}/${shops} late shops with a buy-out surplus`);
  expect(shops).toBeGreaterThan(80);
  expect(surplus / shops).toBeLessThan(0.1);
}, 120_000);
