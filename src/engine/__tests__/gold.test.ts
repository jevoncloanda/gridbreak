import { describe, expect, it } from 'vitest';
import { damagePlayer, hasteScale, hit, pointBlankScale, spawnThermite, tickCombat } from '../combat';
import { earnedBadges } from '../data/badges';
import {
  BOND_HEAL, bossHpScale, BREACHER_FRONT_MULT, MORTAR_PUSH_COOLDOWN, PACK_TETHER_MULT, PHASE_TELL, SCORCH_DURATION,
} from '../data/bosses';
import { ITEM_TRIGGERS } from '../data/items';
import { MAX_THERMITE, WEAPONS } from '../data/weapons';
import { createGame, FIXED_DT, step } from '../sim';
import { damageProp, propHp } from '../world';
import { worldFor } from '../worldgen';
import type { Destructible } from '../data/structures';
import type { BossArchetype, Enemy, EnemyId, GameState, ItemId } from '../types';

const still = { move: { x: 0, y: 0 } };
const run = (s: GameState, seconds: number, input = still) => { for (let t = 0; t < seconds; t += FIXED_DT) step(s, input); };

function enemy(s: GameState, kind: EnemyId, dx: number, dy = 0, extra: Partial<Enemy> = {}): Enemy {
  const e: Enemy = {
    id: s.nextId++, kind, x: s.player.x + dx, y: s.player.y + dy, radius: kind === 'apex' ? 36 : 14,
    hp: 1000, maxHp: 1000, damage: 0, speed: 0, spawnTime: 0, slow: 0, impulse: { x: 0, y: 0 },
    actionTime: 99, chargeTell: 0, chargeTime: 0, chargeHeading: { x: -1, y: 0 }, ...extra,
  };
  s.enemies.push(e);
  return e;
}
const boss = (s: GameState, archetype: BossArchetype, dx: number, extra: Partial<Enemy> = {}) =>
  enemy(s, 'apex', dx, 0, { bossArchetype: archetype, bossName: archetype, ...extra });
/** First breakable door leaf in the 3 x 3 cells around the player. */
function findDoor(s: GameState): Destructible | undefined {
  const world = worldFor(s.worldSeed);
  for (let cy = -1; cy <= 1; cy++) for (let cx = -1; cx <= 1; cx++) {
    for (const st of world.cellAt(s.player.x + cx * 2000, s.player.y + cy * 2000).structures) {
      for (const d of st.doors) if (d.leaf) return d.leaf;
    }
  }
  return undefined;
}
/** A quiet wave: long timer, no spawns, no weapons. */
function quiet(seed = 4): GameState {
  const s = createGame(seed, 600);
  s.spawnClock = 1e9;
  s.player.weapons = [];
  s.pickups.length = 0;
  s.barrels.length = 0;
  s.objective = undefined;
  s.events = [];
  return s;
}

describe('boss Phase 2', () => {
  it('triggers once at 50% HP, telegraphs for 0.35 s, then shoves a hugging player without damage', () => {
    const s = quiet();
    const b = boss(s, 'juggernaut', 60, { hp: 499 });
    step(s, still);
    expect(b.phase2).toBe(true);
    expect(s.events!.some(e => e.type === 'phase2')).toBe(true);
    expect(b.phaseTell).toBeGreaterThan(0);
    const hp = s.player.hp, before = Math.hypot(s.player.x - b.x, s.player.y - b.y);
    run(s, PHASE_TELL + 0.05);
    expect(s.hazards.some(h => h.kind === 'push')).toBe(true);
    expect(Math.hypot(s.player.x - b.x, s.player.y - b.y)).toBeGreaterThan(before + 20);
    expect(s.player.hp).toBe(hp);
    // It never re-triggers.
    b.hp = 100;
    s.events = [];
    step(s, still);
    expect(s.events.some(e => e.type === 'phase2')).toBe(false);
  });

  it('leaves bosses above 50% HP in Phase 1', () => {
    const s = quiet();
    const b = boss(s, 'juggernaut', 200, { hp: 501 });
    step(s, still);
    expect(b.phase2).toBeFalsy();
  });

  it('scales later boss HP up while keeping W10 at the base', () => {
    expect(bossHpScale(10)).toBeGreaterThan(1);
    expect(bossHpScale(15)).toBeGreaterThan(1.4);
    expect(bossHpScale(30)).toBeGreaterThan(bossHpScale(25));
    expect(bossHpScale(35)).toBeGreaterThan(bossHpScale(30));
    expect(bossHpScale(60)).toBeGreaterThan(bossHpScale(35));
  });

  it('takes only a fraction of weapon knockback', () => {
    const s = quiet();
    const b = boss(s, 'juggernaut', 100);
    const grunt = enemy(s, 'brute', 100, 80);
    hit(s, b, 1, false, 0, 100, 1, 0);
    hit(s, grunt, 1, false, 0, 100, 1, 0);
    expect(b.impulse.x).toBeLessThan(grunt.impulse.x * 0.25);
  });
});

describe('Mortar Chief', () => {
  it('spawns with 2 Riot Shielder escorts and calls 2 more at Phase 2', () => {
    const s = createGame(7, 600);
    s.wave = 20;
    s.spawnClock = 1e9;
    step(s, still);
    const chief = s.enemies.find(e => e.kind === 'apex')!;
    expect(chief.bossArchetype).toBe('mortar_chief');
    const escorts = () => s.enemies.filter(e => e.kind === 'shielder' && e.escortOf === chief.id).length;
    expect(escorts()).toBe(2);
    chief.hp = chief.maxHp! * 0.4;
    chief.spawnTime = 0;
    step(s, still);
    expect(escorts()).toBe(4);
  });

  it('fires 3-ring staggered salvos led along the player velocity (5 in Phase 2)', () => {
    const s = quiet();
    const chief = boss(s, 'mortar_chief', 400, { actionTime: 0, damage: 40 });
    const right = { move: { x: 1, y: 0 } };
    step(s, right);
    const rings = s.hazards.filter(h => h.kind === 'mortar');
    expect(rings).toHaveLength(3);
    expect(rings.every(h => h.scorch)).toBe(true);
    expect(new Set(rings.map(h => h.timer.toFixed(2))).size).toBe(3);
    // At least one ring leads ahead of the player along +x.
    expect(Math.max(...rings.map(h => h.x))).toBeGreaterThan(s.player.x + 60);
    s.hazards.length = 0;
    chief.phase2 = true;
    chief.actionTime = 0;
    step(s, right);
    expect(s.hazards.filter(h => h.kind === 'mortar')).toHaveLength(5);
  });

  it('leaves a 3 s burning scorch crater that ticks light damage and then expires', () => {
    const s = quiet();
    s.hazards.push({ id: 1, kind: 'mortar', scorch: true, x: s.player.x + 200, y: s.player.y, radius: 72, timer: 0.02, maxTimer: 1, damage: 40 });
    run(s, 0.05);
    const crater = s.hazards.find(h => h.kind === 'scorch');
    expect(crater).toBeDefined();
    expect(crater!.timer).toBeGreaterThan(SCORCH_DURATION - 0.1);
    s.player.x = crater!.x; s.player.y = crater!.y;
    const hp = s.player.hp;
    run(s, 1);
    expect(s.player.hp).toBeLessThan(hp);
    expect(hp - s.player.hp).toBeLessThan(15);
    run(s, SCORCH_DURATION);
    expect(s.hazards.some(h => h.kind === 'scorch')).toBe(false);
  });

  it('shoves a hugging player away on a 5 s cooldown', () => {
    const s = quiet();
    const chief = boss(s, 'mortar_chief', 70);
    step(s, still);
    expect(chief.pushCooldown).toBeGreaterThan(MORTAR_PUSH_COOLDOWN - 0.1);
    expect(Math.hypot(s.player.x - chief.x, s.player.y - chief.y)).toBeGreaterThan(120);
  });
});

describe('Breacher, Packmaster and Twin Enforcers', () => {
  it('Breacher front shield cuts frontal damage during windup but not backshots', () => {
    const s = quiet();
    const b = boss(s, 'breacher', 200, { chargeTell: 0.5, chargeHeading: { x: -1, y: 0 } });
    const before = b.hp;
    hit(s, b, 100, false, 0, 0, 1, 0);
    const frontal = before - b.hp;
    hit(s, b, 100, false, 0, 0, -1, 0);
    const back = before - frontal - b.hp;
    expect(frontal).toBeCloseTo(100 * BREACHER_FRONT_MULT);
    expect(back).toBeCloseTo(100);
    // Shield is down when it is neither winding up nor recovering.
    b.chargeTell = 0;
    const idle = b.hp;
    hit(s, b, 100, false, 0, 0, 1, 0);
    expect(idle - b.hp).toBeCloseTo(100);
  });

  it('Breacher chains a second charge in Phase 2', () => {
    const s = quiet();
    const b = boss(s, 'breacher', 300, { phase2: true, chargeTime: 0.01, chainLeft: 1 });
    step(s, still);
    expect(b.chargeTell).toBeGreaterThan(0);
    expect(b.chainLeft).toBe(0);
  });

  it('Packmaster takes 40% less damage while a tethered escort lives', () => {
    const s = quiet();
    const pack = boss(s, 'packmaster', 400);
    const escort = enemy(s, 'shielder', 400, 90, { escortOf: pack.id });
    step(s, still);
    expect(pack.tether).toBe(1);
    let hp = pack.hp;
    hit(s, pack, 100, false, 0, 0, 1, 0);
    expect(hp - pack.hp).toBeCloseTo(100 * PACK_TETHER_MULT);
    escort.hp = 0;
    step(s, still);
    expect(pack.tether).toBe(0);
    hp = pack.hp;
    hit(s, pack, 100, false, 0, 0, 1, 0);
    expect(hp - pack.hp).toBeCloseTo(100);
  });

  it('Packmaster summons mixed shielder and medic escorts', () => {
    const s = quiet();
    const pack = boss(s, 'packmaster', 400, { actionTime: 0 });
    step(s, still);
    const kinds = s.enemies.filter(e => e.escortOf === pack.id).map(e => e.kind).sort();
    expect(kinds).toEqual(['medic', 'shielder']);
  });

  it('Twin Enforcers bond: the survivor heals 20% and enrages', () => {
    const s = quiet();
    const a = boss(s, 'twin_enforcers', 300, { bossRole: 'flanker', hp: 0 });
    const b = boss(s, 'twin_enforcers', -300, { bossRole: 'gunner', hp: 400 });
    s.events = [];
    step(s, still);
    expect(s.enemies.includes(a)).toBe(false);
    expect(b.bonded).toBe(true);
    expect(b.hp).toBeCloseTo(400 + 1000 * BOND_HEAL, 0);
    expect(s.events.some(e => e.type === 'phase2' && e.bonded)).toBe(true);
    expect(s.bossDefeated).toBe(false);
  });
});

describe('new weapons', () => {
  it('Thermite leaves a bounded burning patch that bypasses Riot Shield fronts', () => {
    const s = quiet();
    s.player.weapons = [{ kind: 'thermite', tier: 1, cooldown: 0 }];
    s.player.stats.crit = 0;
    const shield = enemy(s, 'shielder', 120);
    for (let i = 0; i < 40; i++) tickCombat(s, FIXED_DT, false);
    const patch = s.hazards.find(h => h.kind === 'thermite');
    expect(patch).toBeDefined();
    const hp = shield.hp;
    s.player.weapons = [];
    for (let i = 0; i < 60; i++) tickCombat(s, FIXED_DT, false);
    // About one second in the patch: close to the full burn rate, not shield-reduced.
    expect(hp - shield.hp).toBeGreaterThan(WEAPONS.thermite[1].damage * 0.8);
    for (let i = 0; i < 20; i++) spawnThermite(s, s.player.x + i, s.player.y, 60, 10);
    expect(s.hazards.filter(h => h.kind === 'thermite').length).toBeLessThanOrEqual(MAX_THERMITE);
  });

  it('Breaching Axe cleaves several flankers through shields and ignores enemies behind', () => {
    const s = quiet();
    s.player.weapons = [{ kind: 'axe', tier: 1, cooldown: 0 }];
    s.player.stats.crit = 0;
    const front = enemy(s, 'shielder', 70, 0, { chargeHeading: { x: -1, y: 0 } });
    const side = enemy(s, 'swarmer', 50, 55);
    const behind = enemy(s, 'swarmer', -90, 0);
    s.events = [];
    tickCombat(s, FIXED_DT, false);
    const dmg = WEAPONS.axe[1].damage;
    // A Riot Shielder facing the swing takes the full hit.
    expect(1000 - front.hp).toBeCloseTo(dmg);
    expect(1000 - side.hp).toBeCloseTo(dmg);
    expect(behind.hp).toBe(1000);
    expect(s.events.some(e => e.type === 'cleave')).toBe(true);
  });

  it('Breaching Axe instantly smashes a wooden door in its arc', () => {
    const s = quiet();
    const leaf = findDoor(s);
    expect(leaf).toBeDefined();
    const r = leaf!.rect, cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
    s.player.x = cx - 40; s.player.y = cy;
    s.player.weapons = [{ kind: 'axe', tier: 1, cooldown: 0 }];
    enemy(s, 'swarmer', 60, 0);
    tickCombat(s, FIXED_DT, false);
    expect(propHp(s, leaf!)).toBe(0);
    expect(s.propsBroken).toBeGreaterThanOrEqual(1);
  });

  it('Auto-Turret deploys at most one sentry per rig, shoots, and folds up after its life and at wave end', () => {
    const s = quiet();
    s.player.weapons = [{ kind: 'turret', tier: 1, cooldown: 0 }, { kind: 'turret', tier: 1, cooldown: 0 }];
    const target = enemy(s, 'brute', 200);
    for (let i = 0; i < 90; i++) tickCombat(s, FIXED_DT, false);
    expect(s.turrets).toHaveLength(2);
    expect(target.hp).toBeLessThan(1000);
    for (let i = 0; i < 60 * 4; i++) tickCombat(s, FIXED_DT, false);
    expect(s.turrets.length).toBeLessThanOrEqual(2);
    s.player.weapons = [];
    for (let i = 0; i < 60 * 11; i++) tickCombat(s, FIXED_DT, false);
    expect(s.turrets).toHaveLength(0);
    s.player.weapons = [{ kind: 'turret', tier: 1, cooldown: 0 }];
    for (let i = 0; i < 5; i++) tickCombat(s, FIXED_DT, false);
    expect(s.turrets).toHaveLength(1);
    s.waveDurationOverride = s.time + FIXED_DT;
    s.enemies.length = 0;
    run(s, 0.05);
    expect(s.phase).toBe('shop');
    expect(s.turrets).toHaveLength(0);
    expect(s.hazards).toHaveLength(0);
  });
});

describe('trigger items and Recon Uplink', () => {
  const withItem = (s: GameState, item: ItemId) => { s.player.items.push(item); return s; };

  it('Flashbang Belt staggers and slows enemies behind a dash', () => {
    const s = withItem(quiet(), 'flashbang_belt');
    const e = enemy(s, 'swarmer', -40, 0);
    step(s, { move: { x: 1, y: 0 }, dash: true });
    expect(e.stun).toBeGreaterThan(0);
    expect(e.slow).toBeGreaterThan(1);
    expect(s.hazards.some(h => h.kind === 'flash')).toBe(true);
  });

  it('Breacher Boots grant a speed and fire-rate burst after kicking a door', () => {
    const s = withItem(quiet(), 'breacher_boots');
    const door = findDoor(s);
    expect(door).toBeDefined();
    damageProp(s, door!, 999, 0, 0, false);
    expect(s.player.breachTime).toBe(ITEM_TRIGGERS.breacherBoots.duration);
    expect(hasteScale(s)).toBeCloseTo(ITEM_TRIGGERS.breacherBoots.haste);
    run(s, 2.6);
    expect(s.player.breachTime).toBe(0);
  });

  it('EOD Blast Padding cuts explosive damage by 45% only', () => {
    const a = quiet(), b = withItem(quiet(), 'eod_padding');
    for (const s of [a, b]) { s.player.stats.dodge = 0; s.player.stats.armor = 0; }
    expect(damagePlayer(b, 40, false, true)).toBeCloseTo(damagePlayer(a, 40, false, true) * 0.55);
    expect(damagePlayer(b, 10, false, false)).toBeCloseTo(10);
  });

  it('Adrenaline Rig: +25% fire rate below 35% HP and a throttled 1 HP heal on kills', () => {
    const s = withItem(quiet(), 'adrenaline_rig');
    expect(hasteScale(s)).toBe(1);
    s.player.hp = 30;
    expect(hasteScale(s)).toBeCloseTo(1.25);
    s.rng = { next: () => 0 };
    for (let i = 0; i < 3; i++) enemy(s, 'swarmer', 400 + i * 30, 0, { hp: 0 });
    step(s, still);
    expect(s.player.hp).toBeCloseTo(31, 1);
  });

  it('Point-Blank Choke: +25% close, -15% far', () => {
    expect(pointBlankScale(100)).toBe(1.25);
    expect(pointBlankScale(250)).toBe(1);
    expect(pointBlankScale(400)).toBe(0.85);
    const s = withItem(quiet(), 'point_blank');
    const e = enemy(s, 'swarmer', 100);
    hit(s, e, 100, false, 0, 0, 1, 0, false, 100);
    expect(1000 - e.hp).toBeCloseTo(125);
  });

  it('Recon Uplink marks the nearest medic, elite or boss for bonus damage', () => {
    const s = quiet();
    s.player.relics.recon_uplink = 2;
    const grunt = enemy(s, 'swarmer', 80);
    const medic = enemy(s, 'medic', 300);
    step(s, still);
    expect(medic.marked).toBeGreaterThan(0);
    expect(grunt.marked).toBeFalsy();
    hit(s, medic, 100, false, 0, 0, 1, 0);
    expect(1000 - medic.hp).toBeCloseTo(125);
  });
});

describe('milestone badges', () => {
  it('unlocks each medal from its run condition', () => {
    const s = createGame(1);
    expect(earnedBadges(s, false)).toEqual([]);
    s.won = true; s.difficulty = 'hardcore';
    s.bossWaves = [10, 20, 30];
    s.player.weapons = Array.from({ length: 8 }, () => ({ kind: 'pulse' as const, tier: 1 as const, cooldown: 0 }));
    s.player.relics = { ap_ammo: 4 };
    s.propsBroken = 12;
    expect(earnedBadges(s, true).sort()).toEqual(
      ['daily_op', 'door_kicker', 'first_clear', 'full_kit', 'hardcore_vet', 'mortar_breaker', 'relic_master', 'twin_slayer']);
    s.difficulty = 'standard'; s.propsBroken = 11; s.bossWaves = [10, 15];
    expect(earnedBadges(s, false).sort()).toEqual(['first_clear', 'full_kit', 'relic_master']);
  });
});
