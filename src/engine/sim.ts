import { damageBarrelsInRadius, tickCombat, damagePlayer } from "./combat";
import { bossEncounter, isBossWave } from "./data/bosses";
import { ENEMIES, CHARGE_TELEGRAPH, GRENADE_FUSE, MARKSMAN_LOCK, SPAWN_TELEGRAPH } from "./data/enemies";
import { DIFFICULTIES, isDifficulty, isStartingWeapon, type StartingWeapon } from './data/difficulty';
import { BASE_WEAPON_LIMIT, MAX_WEAPON_LIMIT, RELIC_IDS, relicBonus, RELICS } from './data/relics';
import { ELITE_TRAITS, modifiedRoster } from './data/twists';
import { CAMPAIGN_WAVES, waveDefinition, waveScrapScale, type WaveDefinition } from "./data/waves";
import { openShop } from "./shop";
import { chaseDirection, cullStragglers, lineBlocked, resolveWorld, spawnPoint, spawnWaveFeatures, worldOf } from './world';
import { worldFor } from './worldgen';
import type { Body, Difficulty, Enemy, EnemyId, GameState, InputSnapshot, RelicId, Tier, Vec } from "./types";
import { mulberry32 } from './rng';

export const FIXED_DT = 1 / 60;
export const DASH_DURATION = 0.18;
export const DASH_COOLDOWN = 2.5;
export const OVERCLOCK_DURATION = 7;

export interface RunSetup { weapon?: StartingWeapon; difficulty?: Difficulty }

/** Unknown weapons or difficulties (for example from an old save) fall back to Pulse on Standard. */
export function createGame(seed = 1, waveDurationOverride?: number, setup: RunSetup = {}): GameState {
  const weapon = isStartingWeapon(setup.weapon) ? setup.weapon : 'pulse';
  const difficulty = isDifficulty(setup.difficulty) ? setup.difficulty : 'standard';
  // The run seed also seeds the world, so a given seed always plays the same map.
  const worldSeed = seed >>> 0;
  const start = worldFor(worldSeed).start;
  const state: GameState = {
    rng: mulberry32(seed), worldSeed,
    player: {
      x: start.x, y: start.y, radius: 14, hp: 100,
      stats: { maxHp: 100, speed: 240, armor: 0, dodge: 0, crit: 0.05, damage: 1, haste: 1, regen: 0 },
      dashTime: 0, dashCooldown: 0, overclockTime: 0, shield: 0, maxWeaponSlots: BASE_WEAPON_LIMIT,
      heading: { x: 1, y: 0 }, weapons: [{ kind: weapon, tier: 1, cooldown: 0 }], items: [], relics: {},
      scrap: 0, xp: 0, level: 1,
    },
    enemies: [], projectiles: [], gems: [], pickups: [], barrels: [], hazards: [], propDamage: new Map(), crateSalvage: 0,
    shop: { slots: [], locked: false, rerolls: 0, repairs: 0, overcharges: 0, picks: [], pendingLevels: 0 },
    phase: 'wave', waveDurationOverride, wave: 1, time: 0, spawnClock: 0, nextId: 1, won: false, bossDefeated: false,
    bossSpawned: false, difficulty, kills: 0, bestBossWave: 0,
  };
  spawnWaveFeatures(state);
  return state;
}

/** Spawn HP for an enemy on the current wave and difficulty; also the boss meter's baseline maximum. */
export function enemyMaxHp(state: GameState, kind: EnemyId): number {
  return ENEMIES[kind].hp * waveDefinition(state.wave).hpScale * DIFFICULTIES[state.difficulty].hpScale;
}

/** Scrap dropped by one kill, after the wave taper and the difficulty bonus; never below 1. */
export function killScrap(state: GameState, kind: EnemyId): number {
  return Math.max(1, Math.round(ENEMIES[kind].scrap * waveScrapScale(state.wave) * DIFFICULTIES[state.difficulty].scrapScale));
}

/** Keeps a body inside the bounding box, the fence, and out of walls and cover. */
export function clampBody(state: GameState, b: Body): void {
  resolveWorld(worldOf(state), b, undefined, state, b === state.player ? Infinity : 0);
}

export function direction(x: number, y: number): Vec {
  const n = Math.sqrt(x * x + y * y);
  return n ? { x: x / n, y: y / n } : { x: 0, y: 0 };
}

/** Applies or upgrades a found-only Special Relic on the player, returning its floating callout label. */
export function applyRelic(state: GameState, id: RelicId, tier: Tier = 1): string {
  const p = state.player;
  const def = RELICS[id];
  if (id === 'sling') {
    if (p.maxWeaponSlots < MAX_WEAPON_LIMIT) {
      p.maxWeaponSlots = Math.min(MAX_WEAPON_LIMIT, p.maxWeaponSlots + 1);
      p.relics.sling = Math.min(4, (p.relics.sling ?? 0) + 1) as Tier;
      return `+1 WEAPON SLOT (${p.maxWeaponSlots}/${MAX_WEAPON_LIMIT})`;
    }
    p.scrap += 12;
    return 'SLING MAX +12';
  }
  const current = p.relics[id];
  if (current === 4) {
    const heal = Math.max(6, Math.round(p.stats.maxHp * 0.1));
    p.hp = Math.min(p.stats.maxHp, p.hp + heal);
    p.scrap += 8;
    return `${def.name.toUpperCase()} MAX +8`;
  }
  const next: Tier = current ? (Math.min(4, Math.max(current + 1, tier)) as Tier) : tier;
  const prevBonus = current ? def.tiers[current] : undefined;
  const nextBonus = def.tiers[next];
  p.relics[id] = next;

  const dHp = (nextBonus.maxHp ?? 0) - (prevBonus?.maxHp ?? 0);
  const dArmor = (nextBonus.armor ?? 0) - (prevBonus?.armor ?? 0);
  const dCrit = (nextBonus.crit ?? 0) - (prevBonus?.crit ?? 0);
  const dHaste = (nextBonus.haste ?? 0) - (prevBonus?.haste ?? 0);
  const dShield = (nextBonus.shield ?? 0) - (prevBonus?.shield ?? 0);
  if (dHp) { p.stats.maxHp += dHp; p.hp = Math.min(p.stats.maxHp, p.hp + Math.max(0, dHp)); }
  if (dArmor) p.stats.armor += dArmor;
  if (dCrit) p.stats.crit += dCrit;
  if (dHaste) p.stats.haste += dHaste;
  if (dShield > 0) p.shield += dShield;

  return current ? `${def.name.toUpperCase()} → T${next}` : `${def.name.toUpperCase()} T${next}`;
}

/** Advance one fixed tick in place. */
export function step(state: GameState, input: InputSnapshot, dt = FIXED_DT): void {
  if (state.phase !== 'wave' || !Number.isFinite(dt) || dt <= 0) return;
  if (state.events) state.events.length = 0;
  state.time += dt;
  const wave = waveDefinition(state.wave);
  const duration = state.waveDurationOverride ?? wave.duration;
  spawnWave(state, wave, dt);
  const p = state.player;
  const length = Math.sqrt(input.move.x ** 2 + input.move.y ** 2);
  const move = length > 1 ? direction(input.move.x, input.move.y) : input.move;
  if (p.dashTime === 0 && length) p.heading = direction(move.x, move.y);
  if (input.dash && p.dashCooldown === 0) {
    const dashTrim = relicBonus(p.relics, 'reflex_chip')?.dashTrim ?? 0;
    p.dashTime = DASH_DURATION;
    p.dashCooldown = DASH_COOLDOWN * (1 - dashTrim);
    state.events?.push({ type: 'dash', x: p.x, y: p.y, heading: { ...p.heading } });
  }
  const dash = Math.min(dt, p.dashTime);
  const moveSpeed = p.stats.speed * (p.overclockTime > 0 ? 1.12 : 1);
  p.x += p.heading.x * 830 * dash + move.x * moveSpeed * (dt - dash);
  p.y += p.heading.y * 830 * dash + move.y * moveSpeed * (dt - dash);
  clampBody(state, p);
  tickEnemies(state, dt);
  tickHazards(state, dt, dash >= dt);
  tickObjective(state, dt);
  // Straggler checks run four times a second; nobody needs frame-exact culling.
  if (Math.floor(state.time * 4) !== Math.floor((state.time - dt) * 4)) cullStragglers(state, 0.25);
  for (const e of state.enemies) {
    if (e.spawnTime > 0 || e.hp <= 0) continue;
    const dx = p.x - e.x, dy = p.y - e.y;
    if (dx * dx + dy * dy >= (p.radius + e.radius) ** 2) continue;
    if (e.kind === 'bomber') {
      // Contact detonation: kills bomber (triggering blast in collectDrops) and damages player if not dashing.
      e.hp = 0;
      if (dash < dt) damagePlayer(state, e.damage, false);
      continue;
    }
    const distance = Math.sqrt(dx * dx + dy * dy);
    const overlap = p.radius + e.radius - distance;
    if (overlap <= 0) continue;
    p.x += (distance ? dx / distance : 1) * overlap;
    p.y += (distance ? dy / distance : 0) * overlap;
    if (dash < dt) damagePlayer(state, e.damage * (dt - dash));
    clampBody(state, p);
  }
  tickCombat(state, dt, dash >= dt);
  collectDrops(state, dt);
  collectPickups(state);
  p.dashTime = Math.max(0, p.dashTime - dt - 1e-12);
  p.dashCooldown = Math.max(0, p.dashCooldown - dt - 1e-12);
  p.overclockTime = Math.max(0, p.overclockTime - dt - 1e-12);
  const bossWave = isBossWave(state.wave);
  if (!p.hp) state.phase = 'dead';
  else if (state.time >= duration && (!bossWave || state.bossDefeated)) finishWave(state);
  else if (bossWave && state.time >= duration + 25) state.phase = "dead";
}

export const ENTITY_LIMITS = { enemies: 96, projectiles: 512, gems: 192 } as const;

function spawn(state: GameState, kind: EnemyId, x: number, y: number, wave: WaveDefinition): Enemy | undefined {
  if (state.enemies.length >= ENTITY_LIMITS.enemies) return undefined;
  const def = ENEMIES[kind];
  const swarmMult = state.waveModifier === 'swarm_surge' && kind !== 'apex' ? 0.78 : 1;
  const hp = def.hp * wave.hpScale * DIFFICULTIES[state.difficulty].hpScale * swarmMult;
  const e: Enemy = {
    id: state.nextId++, kind, x, y, radius: def.radius, hp, maxHp: hp,
    damage: def.damage * wave.damageScale, speed: def.speed, spawnTime: SPAWN_TELEGRAPH,
    slow: 0, impulse: { x: 0, y: 0 }, chargeHeading: { x: 0, y: 0 }, actionTime: 1.4, chargeTime: 0, chargeTell: 0,
  };
  // Wave 12+ occasional Trait-Tagged Elite (~12% on standard enemies).
  if (state.wave >= 12 && kind !== 'apex' && state.rng.next() < 0.12) {
    const trait = ELITE_TRAITS[Math.floor(state.rng.next() * ELITE_TRAITS.length)];
    e.eliteTrait = trait;
    if (trait === 'armored') { e.hp *= 1.45; e.maxHp = e.hp; }
    else if (trait === 'hasted') e.speed *= 1.25;
  }
  clampBody(state, e);
  state.enemies.push(e);
  return e;
}

const spawnAt: Vec = { x: 0, y: 0 };

function spawnBossWave(s: GameState, wave: WaveDefinition): void {
  const enc = bossEncounter(s.wave);
  if (!enc) return;
  s.bossSpawned = true;
  const count = enc.dual ? 2 : 1;
  const hpFraction = enc.dual ? 0.6 : 1;
  for (let i = 0; i < count; i++) {
    spawnPoint(s, ENEMIES.apex.radius, spawnAt);
    const boss = spawn(s, 'apex', spawnAt.x, spawnAt.y, wave);
    if (!boss) continue;
    boss.bossArchetype = enc.archetype;
    boss.bossName = enc.displayName;
    boss.bossModifiers = enc.modifiers;
    boss.bossCrown = enc.crown;
    boss.bossRole = enc.dual ? (i === 0 ? 'flanker' : 'gunner') : undefined;
    const scaledHp = Math.round(boss.hp * enc.hpMult * hpFraction);
    boss.hp = boss.maxHp = scaledHp;
    boss.damage *= enc.damageMult;
    boss.speed *= enc.speedMult * (enc.archetype === 'breacher' || boss.bossRole === 'flanker' ? 1.15 : 1);
    if (enc.dual) boss.radius = 28;
    else if (enc.archetype === 'breacher') boss.radius = 38;
    boss.actionTime = 1.2 + i * 0.5;
  }
  s.events?.push({ type: 'boss' });
}

function spawnWave(s: GameState, wave: WaveDefinition, dt: number): void {
  if (isBossWave(s.wave) && !s.bossSpawned && !s.bossDefeated && s.time <= dt + 1e-6) {
    spawnBossWave(s, wave);
  }
  // Spawn optional HVT officer inside its landmark room at wave start.
  if (s.objective?.kind === 'hvt' && !s.objective.completed && !s.objective.targetId && s.time <= dt + 1e-6) {
    const hvt = spawn(s, 'brute', s.objective.x, s.objective.y, wave);
    if (hvt) {
      hvt.isHvt = true;
      hvt.hp *= 1.65;
      hvt.maxHp = hvt.hp;
      hvt.speed *= 1.1;
      hvt.spawnTime = 0.2;
      s.objective.targetId = hvt.id;
    }
  }
  if (s.time >= (s.waveDurationOverride ?? wave.duration)) return;
  s.spawnClock -= dt;
  if (s.spawnClock > 0) return;
  s.spawnClock += wave.interval / DIFFICULTIES[s.difficulty].spawnRate;
  const roster = modifiedRoster(wave.roster, s.wave, s.waveModifier);
  const kind = roster[Math.floor(s.rng.next() * roster.length)];
  spawnPoint(s, ENEMIES[kind].radius, spawnAt);
  spawn(s, kind, spawnAt.x, spawnAt.y, wave);
}

const chase: Vec = { x: 0, y: 0 };

function tickEnemies(s: GameState, dt: number): void {
  const p = s.player;
  const world = worldOf(s);
  const wave = waveDefinition(s.wave);
  for (const e of s.enemies) {
    if (e.hp <= 0) continue;
    if (e.spawnTime > 0) { e.spawnTime = Math.max(0, e.spawnTime - dt); continue; }
    if (e.eliteTrait === 'regenerating' && e.maxHp && e.hp < e.maxHp) {
      e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.03 * dt);
    }
    const dx = p.x - e.x, dy = p.y - e.y, dist = Math.sqrt(dx * dx + dy * dy);
    chaseDirection(s, e, chase);
    let dir: Vec = { x: chase.x, y: chase.y };
    const isBreacher = e.kind === 'apex' && (e.bossArchetype === 'breacher' || e.bossRole === 'flanker');
    const isMortar = e.kind === 'apex' && e.bossArchetype === 'mortar_chief';
    const isPackmaster = e.kind === 'apex' && e.bossArchetype === 'packmaster';
    const hasMod = (m: 'armored' | 'hasted' | 'incendiary' | 'reinforced') => Boolean(e.bossModifiers?.includes(m));
    const cdScale = hasMod('hasted') ? 0.78 : 1;

    const ranged = e.kind === 'spitter' || e.kind === 'apex' || e.kind === 'charger'
      || e.kind === 'marksman' || e.kind === 'suppressor';
    const needSight = e.actionTime - dt <= 0
      || (e.kind === 'spitter' && dist < 285)
      || (e.kind === 'marksman' && (e.laserTime ?? 0) > 0)
      || (e.kind === 'suppressor' && (e.burstLeft ?? 0) > 0);
    const sight = ranged && dist < 640 && needSight && !lineBlocked(world, e.x, e.y, p.x, p.y, false, s);
    const aim = dist ? { x: dx / dist, y: dy / dist } : { x: 0, y: 0 };
    let speed = e.speed;
    if (e.rallyTime && e.rallyTime > 0) { speed *= 1.25; e.rallyTime = Math.max(0, e.rallyTime - dt); }
    e.actionTime -= dt;

    if (e.kind === 'charger' || isBreacher) {
      if (e.chargeTell > 0) {
        e.chargeTell = Math.max(0, e.chargeTell - dt);
        if (!e.chargeTell) e.chargeTime = isBreacher ? 0.42 : 0.32;
        speed = 0;
      } else if (e.chargeTime > 0) {
        e.chargeTime = Math.max(0, e.chargeTime - dt);
        dir = e.chargeHeading;
        speed *= isBreacher ? 4.2 : 4.6;
      } else if (e.actionTime <= 0 && dist < (isBreacher ? 480 : 430) && sight) {
        e.chargeTell = isBreacher ? 0.75 : CHARGE_TELEGRAPH;
        e.chargeHeading = aim;
        e.actionTime = (isBreacher ? 2.6 : 2.4) * cdScale;
        speed = 0;
        if (isBreacher && hasMod('incendiary')) {
          s.hazards.push({ id: s.nextId++, kind: 'mortar', x: p.x, y: p.y, radius: 66, timer: 1.15, maxTimer: 1.15, damage: e.damage * 0.7 });
        }
      }
    } else if (e.kind === 'marksman') {
      if ((e.laserTime ?? 0) > 0) {
        if (!sight) {
          // Solid wall broke LOS: cancel laser lock cleanly.
          e.laserTime = 0;
          e.actionTime = 0.8;
        } else {
          speed = 0;
          e.laserHeading = aim;
          e.laserTime = Math.max(0, (e.laserTime ?? 0) - dt);
          if (e.laserTime === 0) {
            e.actionTime = 2.4;
            if (s.projectiles.length < ENTITY_LIMITS.projectiles) {
              s.projectiles.push({
                x: e.x, y: e.y, radius: 4.5,
                velocity: { x: aim.x * 760, y: aim.y * 760 }, damage: e.damage, life: 1.4,
                pierce: 0, slow: 0, hostile: true, hit: [],
              });
            }
          }
        }
      } else if (dist < 560 && e.actionTime <= 0 && sight) {
        e.laserTime = MARKSMAN_LOCK;
        e.laserHeading = aim;
        speed = 0;
      }
    } else if (e.kind === 'grenadier') {
      if (dist < 460 && e.actionTime <= 0) {
        e.actionTime = 3.1;
        s.hazards.push({
          id: s.nextId++, kind: 'grenade',
          x: p.x, y: p.y, radius: 68, timer: GRENADE_FUSE, maxTimer: GRENADE_FUSE, damage: e.damage,
        });
      }
    } else if (e.kind === 'medic') {
      if (e.actionTime <= 0) {
        e.actionTime = 1.8;
        s.hazards.push({ id: s.nextId++, kind: 'heal', x: e.x, y: e.y, radius: 175, timer: 0.65, maxTimer: 0.65, damage: 0 });
        for (const ally of s.enemies) {
          if (ally === e || ally.kind === 'apex' || ally.hp <= 0 || ally.spawnTime > 0 || !ally.maxHp) continue;
          if ((ally.x - e.x) ** 2 + (ally.y - e.y) ** 2 <= 175 ** 2) {
            const heal = Math.min(35, Math.round(ally.maxHp * 0.12));
            ally.hp = Math.min(ally.maxHp, ally.hp + heal);
          }
        }
      }
    } else if (e.kind === 'suppressor') {
      if ((e.burstLeft ?? 0) > 0) {
        speed = 0;
        e.burstClock = (e.burstClock ?? 0) - dt;
        if (e.burstClock <= 0) {
          e.burstLeft = (e.burstLeft ?? 1) - 1;
          e.burstClock = 0.11;
          if (sight && s.projectiles.length < ENTITY_LIMITS.projectiles) {
            const spread = (s.rng.next() - 0.5) * 0.12;
            const a = Math.atan2(aim.y, aim.x) + spread;
            s.projectiles.push({
              x: e.x, y: e.y, radius: 5,
              velocity: { x: Math.cos(a) * 370, y: Math.sin(a) * 370 }, damage: e.damage, life: 1.8,
              pierce: 0, slow: 0, hostile: true, hit: [],
            });
          }
          if (!e.burstLeft) e.actionTime = 2.3;
        }
      } else if (dist < 520 && e.actionTime <= 0 && sight) {
        e.burstLeft = 4;
        e.burstClock = 0.08;
        speed = 0;
      }
    } else if (isMortar) {
      if (dist < 620 && e.actionTime <= 0) {
        e.actionTime = 2.1 * cdScale;
        const shots = hasMod('incendiary') ? 3 : 2;
        for (let k = 0; k < shots; k++) {
          const jitter = k === 0 ? 0 : 75;
          const a = k * 2.4 + s.time;
          s.hazards.push({
            id: s.nextId++, kind: 'mortar',
            x: p.x + Math.cos(a) * jitter, y: p.y + Math.sin(a) * jitter,
            radius: 76, timer: 1.25, maxTimer: 1.25, damage: e.damage * 0.85,
          });
        }
      }
    } else if (isPackmaster) {
      if (e.actionTime <= 0) {
        e.actionTime = 3.2 * cdScale;
        s.hazards.push({ id: s.nextId++, kind: 'rally', x: e.x, y: e.y, radius: 220, timer: 0.75, maxTimer: 0.75, damage: 0 });
        for (const ally of s.enemies) {
          if (ally === e || ally.hp <= 0 || ally.spawnTime > 0) continue;
          if ((ally.x - e.x) ** 2 + (ally.y - e.y) ** 2 <= 240 ** 2) ally.rallyTime = 2.6;
        }
        const summons = hasMod('reinforced') ? 3 : 2;
        for (let k = 0; k < summons; k++) {
          const a = s.time + k * (Math.PI * 2 / summons);
          spawn(s, k === 0 ? 'charger' : 'swarmer', e.x + Math.cos(a) * 58, e.y + Math.sin(a) * 58, wave);
        }
      }
    } else if (e.kind === 'spitter' || e.kind === 'apex') {
      if (e.kind === 'spitter' && dist < 285 && sight) { speed *= dist < 175 ? -0.65 : 0; dir = aim; }
      if (dist < 560 && e.actionTime <= 0 && sight) {
        e.actionTime = (e.kind === 'apex' ? 0.85 : 1.7) * cdScale;
        if (s.projectiles.length < ENTITY_LIMITS.projectiles) {
          s.projectiles.push({
            x: e.x, y: e.y, radius: 6,
            velocity: { x: aim.x * 290, y: aim.y * 290 }, damage: e.damage * 0.65, life: 2,
            pierce: 0, slow: 0, hostile: true, hit: [],
          });
        }
        if (e.kind === 'apex' && hasMod('incendiary')) {
          s.hazards.push({ id: s.nextId++, kind: 'mortar', x: p.x, y: p.y, radius: 64, timer: 1.2, maxTimer: 1.2, damage: e.damage * 0.65 });
        }
      }
    }

    if (e.slow > 0) { speed *= 0.55; e.slow = Math.max(0, e.slow - dt); }
    e.x += (dir.x * speed + e.impulse.x) * dt; e.y += (dir.y * speed + e.impulse.y) * dt;
    const decay = Math.max(0, 1 - 8 * dt);
    e.impulse.x *= decay; e.impulse.y *= decay;
    if (resolveWorld(world, e, contact, s, (e.kind === 'apex' ? 160 : 72) * dt)) {
      const tx = -contact.y, ty = contact.x;
      if (!e.slide) {
        const toward = tx * dir.x + ty * dir.y;
        e.slide = Math.abs(toward) > 1e-3 ? Math.sign(toward) : e.id % 2 ? 1 : -1;
      }
      const slide = Math.max(Math.abs(speed), e.speed * 0.5) * 0.9 * dt;
      e.x += tx * e.slide * slide; e.y += ty * e.slide * slide;
    } else if (e.slide) e.slide = 0;
    clampBody(s, e);
  }
}

function tickHazards(s: GameState, dt: number, invulnerable: boolean): void {
  if (!s.hazards.length) return;
  const p = s.player;
  let kept = 0;
  for (const h of s.hazards) {
    h.timer -= dt;
    if (h.timer > 0) { s.hazards[kept++] = h; continue; }
    if (h.kind === 'mortar' || h.kind === 'grenade') {
      const dx = p.x - h.x, dy = p.y - h.y;
      if (dx * dx + dy * dy <= (h.radius + p.radius) ** 2) {
        damagePlayer(s, h.damage, invulnerable);
      }
      if (h.kind === 'grenade') damageBarrelsInRadius(s, h.x, h.y, h.radius + 16, 30);
      s.events?.push({ type: 'barrel_boom', x: h.x, y: h.y, radius: h.radius });
    }
  }
  s.hazards.length = kept;
}

function tickObjective(s: GameState, dt: number): void {
  const obj = s.objective;
  if (!obj || obj.completed) return;
  if (obj.kind === 'supply_flare') {
    obj.timer = Math.max(0, obj.timer - dt);
    if (obj.timer === 0) { s.objective = undefined; return; }
    const dx = s.player.x - obj.x, dy = s.player.y - obj.y;
    if (dx * dx + dy * dy <= 46 ** 2) {
      obj.completed = true;
      const grantRelic = s.wave >= 8 && s.rng.next() < 0.5;
      if (grantRelic) {
        dropSpecialRelic(s, obj.x, obj.y, 2);
      } else {
        s.pickups.push({ id: s.wave * 1000 + s.pickups.length + 1, kind: 'supply_crate', x: obj.x, y: obj.y, radius: 13 });
      }
      s.events?.push({ type: 'pickup', kind: 'supply_crate', x: obj.x, y: obj.y, text: 'FLARE SECURED!' });
    }
  }
}

const contact: Vec = { x: 0, y: 0 };

function reward(s: GameState, scrap: number, xp: number): void {
  const p = s.player;
  p.scrap += scrap; p.xp += xp;
  if (scrap > 0) s.events?.push({ type: 'scrap' });
  while (p.xp >= 8 + p.level * 5) { p.xp -= 8 + p.level * 5; p.level++; s.shop.pendingLevels++; s.events?.push({ type: 'level' }); }
}

function dropSpecialRelic(s: GameState, x: number, y: number, minTier: Tier = 3): void {
  const p = s.player;
  const needSling = p.maxWeaponSlots < MAX_WEAPON_LIMIT;
  let relic: RelicId;
  if (needSling) {
    relic = 'sling';
  } else {
    const pool = RELIC_IDS.filter(id => id !== 'sling');
    relic = pool[Math.floor(s.rng.next() * pool.length)];
  }
  const tier: Tier = relic === 'sling' ? 1 : (s.wave >= 20 || s.rng.next() < 0.4 ? 4 : Math.max(minTier, 3) as Tier);
  s.pickups.push({ id: s.wave * 1000 + s.pickups.length + 1, kind: 'relic', relic, tier, x, y, radius: 15 });
}

function collectDrops(s: GameState, dt: number): void {
  const p = s.player;
  if (p.hp > 0 && p.stats.regen > 0) p.hp = Math.min(p.stats.maxHp, p.hp + p.stats.regen * dt);
  let alive = 0;
  let splitters: Enemy[] | undefined;
  let bossKills: Enemy[] | undefined;
  let blasters: Enemy[] | undefined;
  const initial = s.enemies.length;
  for (let i = 0; i < initial; i++) {
    const e = s.enemies[i];
    if (e.hp > 0) { s.enemies[alive++] = e; continue; }
    s.events?.push({ type: 'kill', kind: e.kind, x: e.x, y: e.y });
    s.kills++;
    const def = ENEMIES[e.kind];
    const eliteBonusScrap = e.eliteTrait ? 2 : 0;
    const eliteBonusXp = e.eliteTrait ? 3 : 0;
    const scrap = killScrap(s, e.kind) + eliteBonusScrap;
    if (s.gems.length < ENTITY_LIMITS.gems) s.gems.push({ x: e.x, y: e.y, radius: 5, scrap, xp: def.xp + eliteBonusXp });
    else reward(s, scrap, def.xp + eliteBonusXp);
    if (e.kind === 'apex') (bossKills ??= []).push(e);
    if (e.kind === 'splitter') (splitters ??= []).push(e);
    if (e.kind === 'bomber' || e.eliteTrait === 'reactive') (blasters ??= []).push(e);
    if (e.isHvt && s.objective?.kind === 'hvt' && !s.objective.completed) {
      s.objective.completed = true;
      const bonus = Math.round(5 + s.wave * 0.5);
      p.scrap += bonus;
      dropSpecialRelic(s, e.x, e.y, 2);
      s.events?.push({ type: 'pickup', kind: 'relic', x: e.x, y: e.y, text: `HVT DOWN +${bonus}` });
    }
  }
  // Compact first so splitting and blasts operate cleanly on live enemies.
  s.enemies.length = alive;
  if (blasters) {
    const blastDmg = Math.round(32 + s.wave * 6);
    const blastR = 96;
    for (const b of blasters) {
      for (const ally of s.enemies) {
        if (ally.hp <= 0 || ally.spawnTime > 0) continue;
        const dx = ally.x - b.x, dy = ally.y - b.y;
        if (dx * dx + dy * dy <= (blastR + ally.radius) ** 2) ally.hp -= blastDmg;
      }
      const pdx = p.x - b.x, pdy = p.y - b.y;
      if (pdx * pdx + pdy * pdy <= (blastR * 0.72 + p.radius) ** 2) {
        damagePlayer(s, b.damage * 0.75, p.dashTime > 0);
      }
      damageBarrelsInRadius(s, b.x, b.y, blastR, 30);
      s.events?.push({ type: 'barrel_boom', x: b.x, y: b.y, radius: blastR });
    }
  }
  if (bossKills) {
    const remainingBosses = s.enemies.some(e => e.kind === 'apex' && e.hp > 0);
    if (!remainingBosses) {
      s.bossDefeated = true;
      if (isBossWave(s.wave)) s.bestBossWave = Math.max(s.bestBossWave, s.wave);
      const last = bossKills[bossKills.length - 1];
      dropSpecialRelic(s, last.x, last.y, 3);
    }
  }
  if (splitters) for (const e of splitters) for (const offset of [-15, 15]) spawn(s, 'swarmer', e.x + offset, e.y, waveDefinition(s.wave));
  const magnetRadius = 100 + (relicBonus(p.relics, 'salvage_scanner')?.magnet ?? 0);
  const magnet2 = magnetRadius * magnetRadius;
  let kept = 0;
  for (const g of s.gems) {
    const dx = p.x - g.x, dy = p.y - g.y, d2 = dx * dx + dy * dy;
    if (d2 <= (p.radius + g.radius) ** 2) reward(s, g.scrap, g.xp);
    else {
      if (d2 < magnet2) { const f = Math.min(1, 400 * dt / Math.sqrt(d2)); g.x += dx * f; g.y += dy * f; }
      s.gems[kept++] = g;
    }
  }
  s.gems.length = kept;
  if (s.projectiles.length > ENTITY_LIMITS.projectiles) s.projectiles.length = ENTITY_LIMITS.projectiles;
}

function collectPickups(s: GameState): void {
  const p = s.player;
  if (p.hp <= 0 || !s.pickups.length) return;
  let kept = 0;
  for (const item of s.pickups) {
    const dx = p.x - item.x, dy = p.y - item.y;
    const reach = p.radius + item.radius + 8;
    if (dx * dx + dy * dy > reach * reach) { s.pickups[kept++] = item; continue; }
    let label = '';
    switch (item.kind) {
      case 'medkit': {
        const heal = Math.max(10, Math.round(p.stats.maxHp * 0.25));
        const gained = Math.min(p.stats.maxHp - p.hp, heal);
        p.hp = Math.min(p.stats.maxHp, p.hp + heal);
        label = `+${Math.max(1, Math.round(gained || heal))} HP`;
        break;
      }
      case 'overclock':
        p.overclockTime = Math.max(p.overclockTime, OVERCLOCK_DURATION);
        label = `OVERCLOCK ${OVERCLOCK_DURATION}s`;
        break;
      case 'salvage_cache': {
        const bonus = Math.round(3 + s.wave * 0.6);
        p.scrap += bonus;
        label = `+${bonus} SALVAGE`;
        break;
      }
      case 'supply_crate': {
        const heal = Math.max(6, Math.round(p.stats.maxHp * 0.15));
        p.hp = Math.min(p.stats.maxHp, p.hp + heal);
        const bonus = Math.round(2 + s.wave * 0.5);
        p.scrap += bonus;
        p.overclockTime = Math.max(p.overclockTime, 5);
        label = `SUPPLY +${bonus}`;
        break;
      }
      case 'relic':
        if (item.relic) label = applyRelic(s, item.relic, item.tier ?? 1);
        break;
    }
    s.events?.push({ type: 'pickup', kind: item.kind, x: item.x, y: item.y, text: label, tier: item.tier });
  }
  s.pickups.length = kept;
}

function finishWave(s: GameState): void {
  for (const g of s.gems) reward(s, g.scrap, g.xp);
  const waveHeal = relicBonus(s.player.relics, 'auto_injector')?.waveHeal ?? 0;
  if (waveHeal > 0 && s.player.hp > 0) {
    s.player.hp = Math.min(s.player.stats.maxHp, s.player.hp + Math.round(s.player.stats.maxHp * waveHeal));
  }
  // Interior pickups are manual-only: never auto-vacuumed at wave end.
  s.gems.length = s.enemies.length = s.projectiles.length = s.pickups.length = s.barrels.length = s.hazards.length = 0;
  s.objective = undefined;
  s.waveModifier = undefined;
  if (s.wave === CAMPAIGN_WAVES) { s.won = true; s.phase = 'victory'; }
  else openShop(s);
}

/** Continue a completed campaign into Endless, via the normal between-wave shop. */
export function continueEndless(s: GameState): boolean {
  if (s.phase !== 'victory') return false;
  openShop(s);
  return true;
}
