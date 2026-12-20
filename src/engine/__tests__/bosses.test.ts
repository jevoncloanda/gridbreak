import { describe, expect, it } from 'vitest';
import { bossEncounter, isBossWave } from '../data/bosses';
import { ITEMS } from '../data/items';
import { MAX_WEAPON_LIMIT, RELIC_IDS } from '../data/relics';
import { buyOffer, leaveShop, openShop } from '../shop';
import { applyRelic, createGame, DASH_COOLDOWN, FIXED_DT, step } from '../sim';
import type { GameState } from '../types';

const still = { move: { x: 0, y: 0 } };

describe('Phase 13 Special Relics & Weapon Slot Expansion', () => {
  it('Tactical Sling expands maxWeaponSlots from 6 up to 8 and never appears in Armory shop offers', () => {
    const s = createGame(42, 999);
    expect(s.player.maxWeaponSlots).toBe(6);
    expect(applyRelic(s, 'sling', 1)).toContain('7/8');
    expect(s.player.maxWeaponSlots).toBe(7);
    expect(applyRelic(s, 'sling', 1)).toContain('8/8');
    expect(s.player.maxWeaponSlots).toBe(MAX_WEAPON_LIMIT);
    // Past 8/8, collecting another Sling grants bonus Salvage without exceeding 8.
    const scrapBefore = s.player.scrap;
    expect(applyRelic(s, 'sling', 1)).toContain('MAX');
    expect(s.player.maxWeaponSlots).toBe(MAX_WEAPON_LIMIT);
    expect(s.player.scrap).toBeGreaterThan(scrapBefore);

    // Buying a 7th and 8th weapon succeeds when maxWeaponSlots === 8.
    s.player.weapons = Array.from({ length: 6 }, () => ({ kind: 'pulse' as const, tier: 4 as const, cooldown: 0 }));
    s.player.scrap = 500;
    openShop(s);
    s.shop.slots[0] = { kind: 'weapon', weapon: 'scatter', tier: 4, price: 20 };
    s.shop.slots[1] = { kind: 'weapon', weapon: 'arc', tier: 4, price: 20 };
    expect(buyOffer(s, 0)).toBe(true);
    expect(buyOffer(s, 1)).toBe(true);
    expect(s.player.weapons).toHaveLength(8);

    // Relics never appear in Armory item catalog.
    for (const id of RELIC_IDS) expect((ITEMS as Record<string, unknown>)[id]).toBeUndefined();
  });

  it('upgrades relics across Tiers 1-4, applies stats cleanly, and grants maxed duplicate bonus', () => {
    const s = createGame(9, 999);
    const baseHp = s.player.stats.maxHp;
    const baseArmor = s.player.stats.armor;
    applyRelic(s, 'kevlar_rig', 1);
    expect(s.player.relics.kevlar_rig).toBe(1);
    expect(s.player.stats.maxHp).toBeGreaterThan(baseHp);
    expect(s.player.stats.armor).toBeGreaterThan(baseArmor);
    expect(s.player.shield).toBe(10);

    // Duplicate upgrades tier to T2, T3, T4.
    applyRelic(s, 'kevlar_rig', 1);
    expect(s.player.relics.kevlar_rig).toBe(2);
    applyRelic(s, 'kevlar_rig', 3);
    expect(s.player.relics.kevlar_rig).toBe(3);
    applyRelic(s, 'kevlar_rig', 1);
    expect(s.player.relics.kevlar_rig).toBe(4);

    // Maxed duplicate grants Salvage without throwing or exceeding T4.
    const scrapBefore = s.player.scrap;
    applyRelic(s, 'kevlar_rig', 4);
    expect(s.player.relics.kevlar_rig).toBe(4);
    expect(s.player.scrap).toBeGreaterThan(scrapBefore);

    // Reflex Chip trims dash cooldown.
    applyRelic(s, 'reflex_chip', 2);
    step(s, { move: { x: 1, y: 0 }, dash: true }, FIXED_DT);
    expect(s.player.dashCooldown).toBeLessThan(DASH_COOLDOWN * 0.9);

    // Auto-Injector heals on wave clear.
    applyRelic(s, 'auto_injector', 2);
    s.player.hp = 40;
    s.time = 999;
    step(s, still, FIXED_DT);
    step(s, still, 0.55);
    expect(s.phase).toBe('shop');
    expect(s.player.hp).toBeGreaterThan(40);
  });
});

describe('Phase 13 Unique Boss Roster & Endless Modifiers', () => {
  it('schedules all 5 unique bosses on Waves 10-30 and cycles Endless modifiers on Waves 35+ and 60+', () => {
    expect(isBossWave(9)).toBe(false);
    expect(bossEncounter(10)?.archetype).toBe('juggernaut');
    expect(bossEncounter(15)?.archetype).toBe('breacher');
    expect(bossEncounter(20)?.archetype).toBe('mortar_chief');
    expect(bossEncounter(25)?.archetype).toBe('packmaster');
    expect(bossEncounter(30)?.archetype).toBe('twin_enforcers');
    expect(bossEncounter(30)?.dual).toBe(true);

    // Waves 35-55: 1 modifier + crown 1.
    const w35 = bossEncounter(35)!;
    expect(w35.archetype).toBe('juggernaut');
    expect(w35.modifiers).toHaveLength(1);
    expect(w35.crown).toBe(1);

    // Wave 60+: 2 stacked modifiers + crown 2.
    const w60 = bossEncounter(60)!;
    expect(w60.modifiers).toHaveLength(2);
    expect(new Set(w60.modifiers).size).toBe(2);
    expect(w60.crown).toBe(2);
  });

  function startBossWave(wave: number): GameState {
    const s = createGame(7, 999);
    s.wave = wave;
    s.player.weapons = [];
    s.player.stats.maxHp = s.player.hp = 1e6;
    step(s, still, FIXED_DT);
    return s;
  }

  it('spawns Twin Enforcers as two coordinated bosses and Mortar Chief hazards cleanly', () => {
    const twins = startBossWave(30);
    const bosses = twins.enemies.filter(e => e.kind === 'apex');
    expect(bosses).toHaveLength(2);
    expect(new Set(bosses.map(b => b.bossRole))).toEqual(new Set(['flanker', 'gunner']));

    const mortar = startBossWave(20);
    const chief = mortar.enemies.find(e => e.kind === 'apex')!;
    expect(chief.bossArchetype).toBe('mortar_chief');
    chief.spawnTime = 0;
    chief.actionTime = 0;
    chief.x = mortar.player.x + 180;
    chief.y = mortar.player.y;
    step(mortar, still, FIXED_DT);
    expect(mortar.hazards.some(h => h.kind === 'mortar')).toBe(true);

    const pack = startBossWave(25);
    const officer = pack.enemies.find(e => e.kind === 'apex')!;
    expect(officer.bossArchetype).toBe('packmaster');
    officer.spawnTime = 0;
    officer.actionTime = 0;
    step(pack, still, FIXED_DT);
    expect(pack.hazards.some(h => h.kind === 'rally')).toBe(true);
  });

  it('drops a guaranteed Tier 3-4 Special Relic (prioritizing Tactical Sling if < 8/8) on Wave 10+ boss defeat', () => {
    const s = startBossWave(10);
    s.waveDurationOverride = undefined;
    const boss = s.enemies.find(e => e.kind === 'apex')!;
    boss.hp = 0;
    s.pickups.length = 0;
    step(s, still, FIXED_DT);
    expect(s.bossDefeated).toBe(true);
    expect(s.pickups).toHaveLength(1);
    expect(s.pickups[0].kind).toBe('relic');
    expect(s.pickups[0].relic).toBe('sling');

    // When already at 8/8 slots, drops a guaranteed Tier 3-4 non-sling relic.
    openShop(s);
    s.player.maxWeaponSlots = 8;
    s.wave = 14;
    leaveShop(s); // wave 15 (Breacher)
    s.player.weapons = [];
    step(s, still, FIXED_DT);
    const breacher = s.enemies.find(e => e.kind === 'apex')!;
    expect(breacher.bossArchetype).toBe('breacher');
    breacher.hp = 0;
    s.pickups.length = 0;
    step(s, still, FIXED_DT);
    expect(s.pickups[0].kind).toBe('relic');
    expect(s.pickups[0].relic).not.toBe('sling');
    expect(s.pickups[0].tier).toBeGreaterThanOrEqual(3);
  });
});
