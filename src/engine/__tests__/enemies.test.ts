import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ENEMIES, GRENADE_FUSE, MARKSMAN_LOCK, SHIELDER_FRONT_MULT } from '../data/enemies';
import { ELITE_TRAITS, modifiedRoster, rollWaveModifier, rollWaveObjective, WAVE_MODIFIERS } from '../data/twists';
import { ENDLESS_DURATION_CAP, waveDefinition } from '../data/waves';
import { createGame, FIXED_DT, step } from '../sim';
import { blocked, spawnWaveFeatures, worldOf } from '../world';
import type { Enemy, EnemyId, WaveModifier } from '../types';

const IDLE = { move: { x: 0, y: 0 } };

function makeEnemy(id: number, kind: EnemyId, x: number, y: number, extra: Partial<Enemy> = {}): Enemy {
  const def = ENEMIES[kind];
  return {
    id,
    kind,
    x,
    y,
    radius: def.radius,
    hp: def.hp,
    maxHp: def.hp,
    speed: def.speed,
    damage: def.damage,
    spawnTime: 0,
    slow: 0,
    impulse: { x: 0, y: 0 },
    actionTime: 0,
    chargeTell: 0,
    chargeTime: 0,
    chargeHeading: { x: -1, y: 0 },
    ...extra,
  };
}

describe('tactical enemy roster and wave duration cap', () => {
  it('unlocks all 6 new tactical enemies at their scheduled waves', () => {
    const has = (wave: number, kind: EnemyId) => waveDefinition(wave).roster.includes(kind);
    expect(has(6, 'shielder')).toBe(false);
    expect(has(7, 'shielder')).toBe(true);
    expect(has(7, 'marksman')).toBe(false);
    expect(has(8, 'marksman')).toBe(true);
    expect(has(10, 'grenadier')).toBe(false);
    expect(has(11, 'grenadier')).toBe(true);
    expect(has(11, 'medic')).toBe(false);
    expect(has(12, 'medic')).toBe(true);
    expect(has(12, 'bomber')).toBe(false);
    expect(has(13, 'bomber')).toBe(true);
    expect(has(15, 'suppressor')).toBe(false);
    expect(has(16, 'suppressor')).toBe(true);
  });

  it('caps Endless non-boss waves at 50 seconds and gives bosses 90 seconds', () => {
    expect(ENDLESS_DURATION_CAP).toBeLessThanOrEqual(55);
    for (const w of [11, 15, 20, 30, 50, 100]) {
      if (w % 5 === 0) expect(waveDefinition(w).duration).toBe(90);
      else expect(waveDefinition(w).duration).toBeLessThanOrEqual(50);
    }
  });
});

describe('tactical enemy mechanics', () => {
  it('Riot Shielder reduces frontal projectile damage (~72%) but takes full damage from behind', () => {
    const s = createGame(101);
    s.player.weapons = [];
    s.enemies = [];
    // Shielder's front faces chargeHeading (normalized aim toward player).
    const front = makeEnemy(1, 'shielder', s.player.x + 120, s.player.y, { chargeHeading: { x: -1, y: 0 }, hp: 200, maxHp: 200 });
    const rear = makeEnemy(2, 'shielder', s.player.x + 120, s.player.y + 80, { chargeHeading: { x: 1, y: 0 }, hp: 200, maxHp: 200 });
    s.enemies.push(front, rear);
    // Bullet flying +X hits `front` on its shield (-X facing toward player);
    // bullet flying -X hits `rear` from behind (rear also faces -X toward player).
    s.projectiles.push(
      { x: front.x - 10, y: front.y, velocity: { x: 600, y: 0 }, radius: 4, damage: 100, life: 1, pierce: 0, slow: 0, hostile: false, hit: [] },
      { x: rear.x + 10, y: rear.y, velocity: { x: -600, y: 0 }, radius: 4, damage: 100, life: 1, pierce: 0, slow: 0, hostile: false, hit: [] },
    );
    step(s, IDLE, FIXED_DT);
    expect(200 - front.hp).toBeCloseTo(100 * SHIELDER_FRONT_MULT, 1);
    expect(200 - rear.hp).toBeCloseTo(100, 1);
  });

  it('Marksman paints a red laser lock in open LOS and fires a fast sniper round', () => {
    const s = createGame(102);
    s.player.weapons = [];
    s.player.hp = 9999;
    s.player.stats.maxHp = 9999;
    s.enemies = [makeEnemy(1, 'marksman', s.player.x + 260, s.player.y, { actionTime: 0, laserTime: 0 })];
    // Step halfway through lock time: laser countdown should be active, no shot yet.
    for (let i = 0; i < 20; i++) step(s, IDLE, FIXED_DT);
    const marksman = s.enemies[0];
    expect(marksman.laserTime ?? 0).toBeGreaterThan(0);
    expect(s.projectiles.some(p => p.hostile)).toBe(false);
    // Continue past MARKSMAN_LOCK: fast sniper round should fire.
    let fired = false;
    for (let i = 0; i < Math.ceil(MARKSMAN_LOCK * 60) + 15; i++) {
      step(s, IDLE, FIXED_DT);
      if (s.projectiles.some(p => p.hostile && Math.hypot(p.velocity.x, p.velocity.y) > 450)) { fired = true; break; }
    }
    expect(fired).toBe(true);
  });

  it('Sapper / Grenadier lobs a timed frag grenade that detonates and can trigger red barrels', () => {
    const s = createGame(103);
    s.player.weapons = [];
    s.player.hp = 9999;
    s.player.stats.maxHp = 9999;
    s.barrels = [{ id: 901, x: s.player.x + 25, y: s.player.y, radius: 16, hp: 25, maxHp: 25, fuse: 0, exploded: false }];
    s.enemies = [makeEnemy(1, 'grenadier', s.player.x + 220, s.player.y, { actionTime: 0 })];
    let sawGrenade = false;
    for (let i = 0; i < Math.ceil((GRENADE_FUSE + 0.6) * 60); i++) {
      step(s, IDLE, FIXED_DT);
      if (s.hazards.some(h => h.kind === 'grenade')) sawGrenade = true;
    }
    expect(sawGrenade).toBe(true);
    expect(!s.barrels.length || s.barrels[0].hp < 25 || s.barrels[0].fuse > 0 || s.barrels[0].exploded).toBe(true);
  });

  it('Field Medic heals injured nearby allies up to maxHp without healing bosses', () => {
    const s = createGame(104);
    s.player.weapons = [];
    s.player.hp = 9999;
    s.player.stats.maxHp = 9999;
    const medic = makeEnemy(1, 'medic', s.player.x + 240, s.player.y, { actionTime: 0 });
    const ally = makeEnemy(2, 'brute', s.player.x + 290, s.player.y, { hp: 30, maxHp: 100 });
    const boss = makeEnemy(3, 'apex', s.player.x + 280, s.player.y + 30, { hp: 400, maxHp: 1000 });
    s.enemies = [medic, ally, boss];
    step(s, IDLE, FIXED_DT);
    expect(ally.hp).toBeGreaterThan(30);
    expect(ally.hp).toBeLessThanOrEqual(100);
    expect(boss.hp).toBe(400);
  });

  it('Breacher Bomber detonates on death and damages nearby enemies', () => {
    const s = createGame(105);
    s.player.weapons = [];
    s.player.hp = 9999;
    s.player.stats.maxHp = 9999;
    const bomber = makeEnemy(1, 'bomber', s.player.x + 260, s.player.y, { hp: 1, maxHp: 32 });
    const bystander = makeEnemy(2, 'brute', s.player.x + 295, s.player.y, { hp: 100, maxHp: 100 });
    s.enemies = [bomber, bystander];
    s.projectiles.push({
      x: bomber.x - 5, y: bomber.y, velocity: { x: 500, y: 0 }, radius: 6, damage: 20, life: 1, pierce: 0, slow: 0, hostile: false, hit: [],
    });
    step(s, IDLE, FIXED_DT);
    expect(bystander.hp).toBeLessThan(100);
  });

  it('LMG Suppressor fires a multi-round controlled burst when in LOS', () => {
    const s = createGame(106);
    s.player.weapons = [];
    s.player.hp = 9999;
    s.player.stats.maxHp = 9999;
    s.enemies = [makeEnemy(1, 'suppressor', s.player.x + 240, s.player.y, { actionTime: 0 })];
    let maxEnemyShots = 0;
    for (let i = 0; i < 45; i++) {
      step(s, IDLE, FIXED_DT);
      const count = s.projectiles.filter(p => p.hostile).length;
      if (count > maxEnemyShots) maxEnemyShots = count;
    }
    expect(maxEnemyShots).toBeGreaterThanOrEqual(3);
  });
});

describe('wave modifiers, mini-objectives, and elite traits', () => {
  it('rolls all 4 Endless wave modifiers deterministically on non-boss waves 11+', () => {
    expect(rollWaveModifier(1, 5)).toBeUndefined();
    expect(rollWaveModifier(1, 10)).toBeUndefined();
    expect(rollWaveModifier(1, 15)).toBeUndefined();
    const seen = new Set<WaveModifier>();
    for (let w = 11; w <= 40; w++) {
      const m = rollWaveModifier(42, w);
      if (w % 5 === 0) expect(m).toBeUndefined();
      else if (m) seen.add(m);
    }
    expect(seen.size).toBe(Object.keys(WAVE_MODIFIERS).length);
  });

  it('Volatile Stockpile increases barrel count and Swarm Surge shifts roster toward rushers', () => {
    const s = createGame(201);
    const wDef = waveDefinition(13);
    const surge = modifiedRoster(wDef.roster, 13, 'swarm_surge');
    const swarmerCount = surge.filter(k => k === 'swarmer').length;
    expect(swarmerCount).toBeGreaterThanOrEqual(3);
    expect(surge.includes('bomber')).toBe(true);

    let foundVolatile = false;
    for (let w = 11; w <= 30; w++) {
      if (rollWaveModifier(s.worldSeed, w) === 'volatile_stockpile') {
        s.wave = w;
        spawnWaveFeatures(s);
        expect(s.waveModifier).toBe('volatile_stockpile');
        expect(s.barrels.length).toBeGreaterThanOrEqual(8);
        foundVolatile = true;
        break;
      }
    }
    expect(foundVolatile).toBe(true);
  });

  it('spawns HVT and Supply Flare objectives inside reachable landmark interiors and rewards completion', () => {
    const s = createGame(303);
    const world = worldOf(s);
    const seenKinds = new Set<string>();
    for (let w = 4; w <= 24; w += 4) {
      const kind = rollWaveObjective(s.worldSeed, w);
      if (!kind) continue;
      s.wave = w;
      spawnWaveFeatures(s);
      expect(s.objective).toBeDefined();
      expect(s.objective!.kind).toBe(kind);
      expect(blocked(world, s.objective!.x, s.objective!.y, 18, true)).toBe(false);
      seenKinds.add(kind);
    }
    expect(seenKinds.has('hvt')).toBe(true);
    expect(seenKinds.has('supply_flare')).toBe(true);

    // Reaching a Supply Flare completes it and grants an instant reward.
    s.wave = 8;
    s.objective = { kind: 'supply_flare', x: s.player.x, y: s.player.y, timer: 18, maxTimer: 18, completed: false };
    const pickupsBefore = s.pickups.length;
    const scrapBefore = s.player.scrap;
    step(s, IDLE, FIXED_DT);
    expect(s.objective?.completed).toBe(true);
    expect(s.pickups.length > pickupsBefore || s.player.scrap > scrapBefore).toBe(true);
  });

  it('defines all 4 elite traits cleanly', () => {
    expect([...ELITE_TRAITS].sort()).toEqual(['armored', 'hasted', 'reactive', 'regenerating']);
  });
});

describe('app icons and PWA manifest', () => {
  const pubDir = resolve(process.cwd(), 'public');
  const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  it('ships valid SVG and PNG icon assets referenced by manifest.webmanifest', () => {
    const manifest = JSON.parse(readFileSync(resolve(pubDir, 'manifest.webmanifest'), 'utf8')) as {
      theme_color: string;
      background_color: string;
      icons: Array<{ src: string; sizes: string; type: string }>;
    };
    expect(manifest.theme_color).toBe('#1b1f24');
    expect(manifest.background_color).toBe('#1b1f24');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

    for (const icon of manifest.icons) {
      const rel = icon.src.replace(/^\.\//, '');
      const full = resolve(pubDir, rel);
      expect(statSync(full).size).toBeGreaterThan(200);
      if (icon.type === 'image/png') {
        const buf = readFileSync(full);
        expect(buf.subarray(0, 8).equals(PNG_SIG)).toBe(true);
      }
    }

    const appleIcon = resolve(pubDir, 'apple-touch-icon.png');
    expect(statSync(appleIcon).size).toBeGreaterThan(200);
    expect(readFileSync(appleIcon).subarray(0, 8).equals(PNG_SIG)).toBe(true);
  });
});
