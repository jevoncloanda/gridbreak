import { describe, expect, it } from 'vitest';
import { hit, spawnThermite, tickCombat } from '../combat';
import { CLOSE_RANGE, OPERATORS } from '../data/classes';
import { ENEMIES } from '../data/enemies';
import { rollWaveModifier, SCENARIO, WAVE_MODIFIERS } from '../data/twists';
import { WEAPONS } from '../data/weapons';
import { runBot } from '../bot';
import { createGame, DASH_COOLDOWN, FIXED_DT, killScrap, step, tickArtillery } from '../sim';
import { DUSK_VISION, FOG_VISION, isLit } from '../vision';
import { damageProp, indoors, MAX_WAVE_PICKUPS, propHp, spawnWaveFeatures } from '../world';
import { worldFor } from '../worldgen';
import type { Destructible } from '../data/structures';
import type { Enemy, EnemyId, GameState, OperatorClass, WaveModifier } from '../types';

const still = { move: { x: 0, y: 0 } };

function enemy(s: GameState, kind: EnemyId, dx: number, dy = 0, extra: Partial<Enemy> = {}): Enemy {
  const e: Enemy = {
    id: s.nextId++, kind, x: s.player.x + dx, y: s.player.y + dy, radius: 14, hp: 1000, maxHp: 1000, damage: 0, speed: 0,
    spawnTime: 0, slow: 0, impulse: { x: 0, y: 0 }, actionTime: 99, chargeTell: 0, chargeTime: 0, chargeHeading: { x: -1, y: 0 }, ...extra,
  };
  s.enemies.push(e);
  return e;
}

/** A Wave 11 state whose deterministic roll gives `mod`, with wave features rebuilt for it. */
function scenario(mod: WaveModifier, setup: Parameters<typeof createGame>[2] = {}): GameState {
  for (let seed = 1; seed < 200; seed++) {
    if (rollWaveModifier(seed, 11) !== mod) continue;
    const s = createGame(seed, 600, setup);
    s.wave = 11;
    spawnWaveFeatures(s);
    s.events = [];
    return s;
  }
  throw new Error(`no seed rolls ${mod}`);
}

/** A quiet state on a forced modifier: no spawns, features left as created. */
function quiet(mod?: WaveModifier): GameState {
  const s = createGame(4, 600);
  s.spawnClock = 1e9;
  s.waveModifier = mod;
  s.pickups.length = 0;
  s.barrels.length = 0;
  s.objective = undefined;
  s.events = [];
  return s;
}

function firstRoomCenter(s: GameState): { x: number; y: number } {
  const world = worldFor(s.worldSeed);
  for (let cy = -1; cy <= 1; cy++) for (let cx = -1; cx <= 1; cx++) {
    for (const st of world.cellAt(s.player.x + cx * 2000, s.player.y + cy * 2000).structures) {
      const r = st.rooms[0]?.rect;
      if (r) return { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 };
    }
  }
  throw new Error('no room nearby');
}

describe('Dusk radial vision', () => {
  it('caps auto-aim to the lit radius but locks onto targets inside a fire pocket or muzzle flash', () => {
    const fire = (s: GameState) => { tickCombat(s, FIXED_DT, false); return s.projectiles.length; };
    const lit = quiet('dusk');
    enemy(lit, 'brute', DUSK_VISION - 40);
    expect(fire(lit)).toBeGreaterThan(0);

    const dark = quiet('dusk');
    enemy(dark, 'brute', DUSK_VISION + 60);
    expect(WEAPONS.pulse[1].range).toBeGreaterThan(DUSK_VISION + 60);
    expect(fire(dark)).toBe(0);
    // Daylight: the same shot is taken.
    dark.waveModifier = undefined;
    expect(fire(dark)).toBeGreaterThan(0);

    const pocket = quiet('dusk');
    const target = enemy(pocket, 'brute', DUSK_VISION + 60);
    spawnThermite(pocket, target.x, target.y, 66, 1);
    expect(fire(pocket)).toBeGreaterThan(0);

    const flash = quiet('dusk');
    enemy(flash, 'brute', DUSK_VISION + 60, 0, { revealed: 0.4 });
    expect(fire(flash)).toBeGreaterThan(0);
  });

  it('pays +15% Salvage and XP on Dusk kills', () => {
    const drop = (mod?: WaveModifier) => {
      const s = quiet(mod);
      s.wave = 11;
      enemy(s, 'brute', 300, 0, { hp: 0 });
      step(s, still);
      return s.gems[0];
    };
    const day = drop(), dusk = drop('dusk');
    expect(dusk.scrap).toBe(Math.round(day.scrap * SCENARIO.duskBonus));
    expect(dusk.xp).toBe(Math.round(ENEMIES.brute.xp * SCENARIO.duskBonus));
    expect(dusk.xp).toBeGreaterThan(day.xp);
  });
});

describe('wave scenarios', () => {
  it('lists 9 named scenarios with banners', () => {
    expect(Object.keys(WAVE_MODIFIERS)).toHaveLength(9);
    for (const info of Object.values(WAVE_MODIFIERS)) expect(info.blurb.length).toBeGreaterThan(10);
    const rolled = new Set<WaveModifier>();
    for (let seed = 0; seed < 60; seed++) for (let w = 11; w < 30; w++) { const m = rollWaveModifier(seed, w); if (m) rolled.add(m); }
    expect(rolled.size).toBe(9);
  });

  it('Artillery Barrage drops telegraphed shells only on outdoor ground', () => {
    const s = quiet('artillery');
    for (let i = 0; i < 40; i++) { s.artilleryClock = 0; tickArtillery(s, FIXED_DT); }
    const shells = s.hazards.filter(h => h.kind === 'mortar');
    expect(shells.length).toBeGreaterThan(30);
    expect(shells.every(h => !indoors(s, h.x, h.y) && h.timer > 1)).toBe(true);
    // Room interiors near the player really exist, so the test is meaningful.
    const room = firstRoomCenter(s);
    expect(indoors(s, room.x, room.y)).toBe(true);
  });

  it('Breach & Clear reinforces doors and adds loot crates and stocked rooms', () => {
    const s = scenario('breach_clear');
    const crates = s.barrels.filter(b => b.crate);
    expect(crates.length).toBeGreaterThanOrEqual(3);
    expect(s.pickups.length).toBeGreaterThan(MAX_WAVE_PICKUPS - 2);
    const world = worldFor(s.worldSeed);
    let door: Destructible | undefined;
    for (let cy = -1; cy <= 1 && !door; cy++) for (let cx = -1; cx <= 1 && !door; cx++) {
      for (const st of world.cellAt(s.player.x + cx * 2000, s.player.y + cy * 2000).structures) for (const d of st.doors) door ??= d.leaf;
    }
    expect(propHp(s, door!)).toBe(door!.maxHp * SCENARIO.breachDoorHp);
    // A crate splinters into Salvage and counts toward Door Kicker.
    const crate = crates[0];
    crate.hp = 0;
    const gems = s.gems.length;
    tickCombat(s, FIXED_DT, false);
    expect(s.barrels.includes(crate)).toBe(false);
    expect(s.gems.length).toBe(gems + 1);
    expect(s.propsBroken).toBe(1);
  });

  it('Bounty Rush surges elites and pays +25% Salvage', () => {
    const s = scenario('bounty_rush');
    s.spawnClock = 0;
    for (let t = 0; t < 20; t += FIXED_DT) { step(s, still); s.player.hp = s.player.stats.maxHp; if (s.phase !== 'wave') break; }
    const spawned = s.enemies.filter(e => e.kind !== 'apex');
    expect(spawned.length).toBeGreaterThan(20);
    expect(spawned.filter(e => e.eliteTrait).length / spawned.length).toBeGreaterThan(0.2);
    const pay = quiet('bounty_rush');
    pay.wave = 11;
    enemy(pay, 'brute', 300, 0, { hp: 0 });
    step(pay, still);
    expect(pay.gems[0].scrap).toBe(Math.round(killScrap(pay, 'brute') * SCENARIO.bountyScrap));
  });

  it('Heavy Rain speeds up regular packs by 9%', () => {
    const s = scenario('heavy_rain');
    s.spawnClock = 0;
    for (let t = 0; t < 6; t += FIXED_DT) { step(s, still); s.player.hp = s.player.stats.maxHp; }
    const plain = s.enemies.filter(e => !e.eliteTrait && e.kind !== 'apex');
    expect(plain.length).toBeGreaterThan(3);
    for (const e of plain) expect(e.speed).toBeCloseTo(ENEMIES[e.kind].speed * SCENARIO.rainSpeed);
  });

  it('Smoke / Fog hides far outdoor ground but keeps interiors clear', () => {
    const s = quiet('fog');
    const room = firstRoomCenter(s);
    expect(isLit(s, s.player.x + FOG_VISION - 20, s.player.y)).toBe(true);
    // Move the player far away: outdoor points beyond the haze are hidden, the room stays clear.
    s.player.x = room.x + 2400; s.player.y = room.y;
    expect(isLit(s, room.x, room.y)).toBe(true);
    let outdoor = { x: s.player.x - FOG_VISION - 200, y: s.player.y };
    for (let k = 0; indoors(s, outdoor.x, outdoor.y) && k < 20; k++) outdoor = { x: outdoor.x, y: outdoor.y + 60 };
    expect(isLit(s, outdoor.x, outdoor.y)).toBe(false);
    s.waveModifier = undefined;
    expect(isLit(s, outdoor.x, outdoor.y)).toBe(true);
  });
});

describe('Operator Classes', () => {
  it('apply their stats through createGame and fall back to Pointman', () => {
    const point = createGame(1, undefined, { operator: 'pointman' });
    expect(point.player.stats.speed).toBeCloseTo(240 * 1.1);
    const breacher = createGame(1, undefined, { operator: 'breacher' });
    expect(breacher.player.stats).toMatchObject({ armor: 2, maxHp: 115 });
    expect(breacher.player.hp).toBe(115);
    const marksman = createGame(1, undefined, { operator: 'marksman' });
    expect(marksman.player.stats.crit).toBeCloseTo(0.15);
    expect(createGame(1, undefined, { operator: 'sniper' as OperatorClass }).operator).toBe('pointman');
    expect(createGame().operator).toBe('pointman');
  });

  it('Pointman dashes 18% sooner', () => {
    const s = createGame(1, 600);
    s.spawnClock = 1e9;
    step(s, { move: { x: 1, y: 0 }, dash: true });
    expect(s.player.dashCooldown).toBeCloseTo(DASH_COOLDOWN * OPERATORS.pointman.dashScale, 1);
  });

  it('Marksman rounds fly 18% farther', () => {
    const lives: number[] = [];
    for (const operator of ['pointman', 'marksman'] as const) {
      const s = createGame(1, 600, { operator });
      s.spawnClock = 1e9;
      s.enemies.push({ ...enemy(s, 'brute', 200), hp: 1000 });
      tickCombat(s, FIXED_DT, false);
      lives.push(s.projectiles[0].life);
    }
    // Each round has already travelled one tick, so add it back before comparing.
    expect((lives[1] + FIXED_DT) / (lives[0] + FIXED_DT)).toBeCloseTo(OPERATORS.marksman.rangeScale, 3);
  });

  it('Breacher hits harder up close and its door kick shoves nearby enemies', () => {
    const s = createGame(1, 600, { operator: 'breacher' });
    s.spawnClock = 1e9;
    const e = enemy(s, 'brute', 120);
    hit(s, e, 100, false, 0, 0, 1, 0, false, CLOSE_RANGE - 10);
    expect(1000 - e.hp).toBeCloseTo(115);
    const far = enemy(s, 'brute', 300);
    hit(s, far, 100, false, 0, 0, 1, 0, false, 300);
    expect(1000 - far.hp).toBeCloseTo(100);
    const world = worldFor(s.worldSeed);
    let door: Destructible | undefined;
    for (let cy = -1; cy <= 1 && !door; cy++) for (let cx = -1; cx <= 1 && !door; cx++) {
      for (const st of world.cellAt(s.player.x + cx * 2000, s.player.y + cy * 2000).structures) for (const d of st.doors) door ??= d.leaf;
    }
    const r = door!.rect;
    const guard = enemy(s, 'swarmer', 0, 0, { x: (r.x0 + r.x1) / 2 + 30, y: (r.y0 + r.y1) / 2 + 30 });
    damageProp(s, door!, 999, 0, 0, false);
    expect(Math.hypot(guard.impulse.x, guard.impulse.y)).toBeGreaterThan(200);
    expect(guard.stun).toBeGreaterThan(0);
  });

  it.each(['pointman', 'breacher', 'marksman'] as const)('%s runs bot campaigns cleanly', operator => {
    for (const seed of [3, 8]) {
      const s = runBot(seed, state => {
        const p = state.player;
        if (![p.x, p.y, p.hp, p.scrap].every(Number.isFinite)) throw new Error('non-finite player');
      }, { operator });
      expect(s.operator).toBe(operator);
      expect(['dead', 'victory']).toContain(s.phase);
      expect(s.wave).toBeGreaterThanOrEqual(3);
    }
  }, 30_000);
});

describe('per-weapon damage tracking', () => {
  it('credits each weapon with the HP it removed and resets on a new run', () => {
    const s = createGame(2, 600);
    s.spawnClock = 1e9;
    s.player.stats.crit = 0;
    s.player.weapons = [{ kind: 'pulse', tier: 1, cooldown: 0 }, { kind: 'rail', tier: 1, cooldown: 0 }];
    const target = enemy(s, 'brute', 150, 0, { hp: 60 });
    for (let i = 0; i < 120 && target.hp > 0; i++) tickCombat(s, FIXED_DT, false);
    const total = (s.damageByWeapon.pulse ?? 0) + (s.damageByWeapon.rail ?? 0);
    expect(total).toBeCloseTo(60);
    expect(s.damageByWeapon.rail).toBeGreaterThan(0);
    // Thermite burns are credited to the launcher.
    spawnThermite(s, s.player.x + 400, s.player.y, 66, 50);
    enemy(s, 'brute', 400);
    for (let i = 0; i < 40; i++) tickCombat(s, FIXED_DT, false);
    expect(s.damageByWeapon.thermite).toBeGreaterThan(0);
    expect(createGame(2).damageByWeapon).toEqual({});
  });
});
