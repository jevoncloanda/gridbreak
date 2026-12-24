import { advanceBiome, applyBiomeDamage, biomeIceMotion, createBiomeState, pickBiomeEnemy } from './biomes';
import { damageBarrelsInRadius, tickCombat, damagePlayer } from "./combat";
import {
  BOND_HEAL, BOND_RATE, BREACHER_RECOVERY, bossEncounter, isBossWave, MAX_HAZARDS, MORTAR_PUSH_COOLDOWN, MORTAR_PUSH_RANGE,
  PACK_ESCORT_CAP, PHASE2_FRACTION, PHASE_PUSH, PHASE_PUSH_REACH, PHASE_TELL, SCORCH_DPS, SCORCH_DURATION,
} from "./data/bosses";
import { ITEM_TRIGGERS } from './data/items';
import { ENEMIES, CHARGE_TELEGRAPH, GRENADE_FUSE, MARKSMAN_LOCK, SPAWN_TELEGRAPH } from "./data/enemies";
import { DIFFICULTIES, isDifficulty, isStartingWeapon, type StartingWeapon } from './data/difficulty';
import { BASE_WEAPON_LIMIT, MARK_DURATION, MAX_WEAPON_LIMIT, RECON_INTERVAL, RECON_RANGE, RELIC_IDS, relicBonus, RELICS } from './data/relics';
import { ARTILLERY_INTERVAL, ELITE_TRAITS, modifiedRoster, SCENARIO } from './data/twists';
import { CAMPAIGN_WAVES, COUNTDOWN_SECONDS, WAVE_CLEAR_DURATION, waveDefinition, waveScrapScale, waveXpScale, type WaveDefinition } from "./data/waves";
import { openShop } from "./shop";
import { blocked, chaseDirection, cullStragglers, indoors, lineBlocked, resolveWorld, spawnPoint, spawnWaveFeatures, worldOf } from './world';
import { hash4, worldFor } from './worldgen';
import { isOperatorClass, OPERATORS } from './data/classes';
import { REVEAL_TIME } from './vision';
import type { Body, Difficulty, Enemy, EnemyId, GameState, InputSnapshot, OperatorClass, RelicId, Tier, Vec } from "./types";
import { mulberry32 } from './rng';

export const FIXED_DT = 1 / 60;
export const DASH_DURATION = 0.18;
export const DASH_COOLDOWN = 2.5;
export const OVERCLOCK_DURATION = 7;
/** Seconds before a mortar lands when its incoming whistle cue fires. */
export const WHISTLE_LEAD = 0.45;

export interface RunSetup { weapon?: StartingWeapon; difficulty?: Difficulty; operator?: OperatorClass }

/** Unknown weapons, difficulties or operators (for example from an old save) fall back to Pulse, Standard and Pointman. */
export function createGame(seed = 1, waveDurationOverride?: number, setup: RunSetup = {}): GameState {
  const weapon = isStartingWeapon(setup.weapon) ? setup.weapon : 'pulse';
  const difficulty = isDifficulty(setup.difficulty) ? setup.difficulty : 'standard';
  const operator = isOperatorClass(setup.operator) ? setup.operator : 'pointman';
  const op = OPERATORS[operator];
  // The run seed also seeds the world, so a given seed always plays the same map.
  const worldSeed = seed >>> 0;
  const start = worldFor(worldSeed).start;
  const maxHp = Math.round(100 * op.maxHpScale);
  const state: GameState = {
    rng: mulberry32(seed), worldSeed, biome: createBiomeState(),
    player: {
      x: start.x, y: start.y, radius: 14, hp: maxHp,
      stats: { maxHp, speed: 240 * op.speedScale, armor: op.armor, dodge: 0, crit: 0.05 + op.crit, damage: 1, haste: 1, regen: 0 },
      dashTime: 0, dashCooldown: 0, overclockTime: 0, shield: 0, maxWeaponSlots: BASE_WEAPON_LIMIT,
      heading: { x: 1, y: 0 }, weapons: [{ kind: weapon, tier: 1, cooldown: 0 }], items: [], relics: {},
      scrap: 0, xp: 0, level: 1,
    },
    enemies: [], projectiles: [], gems: [], pickups: [], barrels: [], hazards: [], propDamage: new Map(), crateSalvage: 0,
    shop: { slots: [], locked: false, rerolls: 0, repairs: 0, overcharges: 0, picks: [], pendingLevels: 0 },
    phase: 'wave', waveDurationOverride, wave: 1, time: 0, spawnClock: 0, nextId: 1, won: false, bossDefeated: false,
    bossSpawned: false, difficulty, kills: 0, bestBossWave: 0, bossWaves: [], propsBroken: 0, turrets: [], reconClock: 0,
    operator, damageByWeapon: {}, artilleryClock: ARTILLERY_INTERVAL,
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
  if (state.waveClearRemaining !== undefined) {
    tickWaveClear(state, dt);
    return;
  }
  const previousTime = state.time;
  state.time += dt;
  const wave = waveDefinition(state.wave);
  const duration = state.waveDurationOverride ?? wave.duration;
  spawnWave(state, wave, duration, dt);
  const p = state.player;
  const length = Math.sqrt(input.move.x ** 2 + input.move.y ** 2);
  const move = length > 1 ? direction(input.move.x, input.move.y) : input.move;
  if (p.dashTime === 0 && length) p.heading = direction(move.x, move.y);
  if (input.dash && p.dashCooldown === 0) {
    const dashTrim = relicBonus(p.relics, 'reflex_chip')?.dashTrim ?? 0;
    p.dashTime = DASH_DURATION;
    p.dashCooldown = DASH_COOLDOWN * (1 - dashTrim) * OPERATORS[state.operator].dashScale;
    state.events?.push({ type: 'dash', x: p.x, y: p.y, heading: { ...p.heading } });
    if (p.items.includes('flashbang_belt')) flashbang(state, p.x - p.heading.x * 30, p.y - p.heading.y * 30);
  }
  const dash = Math.min(dt, p.dashTime);
  const walk = dt - dash;
  const moveSpeed = p.stats.speed * (p.overclockTime > 0 ? 1.12 : 1) * ((p.breachTime ?? 0) > 0 ? ITEM_TRIGGERS.breacherBoots.speed : 1);
  const slide = state.biome.hazard && biomeIceMotion(state, move, moveSpeed, previousTime, walk);
  const motionX = slide ? slide.x : move.x * moveSpeed;
  const motionY = slide ? slide.y : move.y * moveSpeed;
  const fromX = p.x, fromY = p.y;
  p.x += p.heading.x * 830 * dash + motionX * walk;
  p.y += p.heading.y * 830 * dash + motionY * walk;
  clampBody(state, p);
  const velocity = p.velocity ??= { x: 0, y: 0 };
  velocity.x = (p.x - fromX) / dt; velocity.y = (p.y - fromY) / dt;
  if (p.relics.recon_uplink) tickRecon(state, dt);
  tickEnemies(state, dt);
  if (state.biome.hazard) applyBiomeDamage(state, previousTime, dash);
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
      if (dash < dt) damagePlayer(state, e.damage, false, true);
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
  if (p.breachTime) p.breachTime = Math.max(0, p.breachTime - dt);
  if (p.adrenalineClock) p.adrenalineClock = Math.max(0, p.adrenalineClock - dt);
  if (state.waveModifier === 'artillery' && state.time < duration) tickArtillery(state, dt);
  const bossWave = isBossWave(state.wave);
  if (!p.hp) state.phase = 'dead';
  else if (bossWave ? state.bossDefeated : state.time >= duration - 1e-9) beginWaveClear(state);
  else if (bossWave && state.time >= duration - 1e-9) state.phase = 'dead';
  else if (state.events) {
    const remaining = Math.ceil(duration - state.time - 1e-9);
    if (remaining >= 1 && remaining <= COUNTDOWN_SECONDS
      && (previousTime === 0 || remaining < Math.ceil(duration - previousTime - 1e-9))) {
      state.events.push({ type: 'countdown' });
    }
  }
  if (state.phase === 'wave' && state.waveClearRemaining === undefined) advanceBiome(state, dt);
}

export const ENTITY_LIMITS = { enemies: 96, projectiles: 512, gems: 192 } as const;

const shellAt: Vec = { x: 0, y: 0 };
/**
 * Artillery Barrage: every 3-4 s, two stray shells land on outdoor ground near the player
 * with the usual mortar telegraph. Interiors are never targeted, so buildings are cover.
 */
export function tickArtillery(s: GameState, dt: number): void {
  s.artilleryClock -= dt;
  if (s.artilleryClock > 0) return;
  const salvo = s.nextId;
  s.artilleryClock = ARTILLERY_INTERVAL + hash4(s.worldSeed, s.wave, salvo, 951);
  const world = worldOf(s), wave = waveDefinition(s.wave);
  let placed = 0;
  for (let attempt = 0; attempt < 10 && placed < 2 && s.hazards.length < MAX_HAZARDS; attempt++) {
    const a = hash4(s.worldSeed, salvo, attempt, 952) * Math.PI * 2;
    const d = 110 + hash4(s.worldSeed, salvo, attempt, 953) * 360;
    shellAt.x = s.player.x + Math.cos(a) * d; shellAt.y = s.player.y + Math.sin(a) * d;
    if (indoors(s, shellAt.x, shellAt.y) || blocked(world, shellAt.x, shellAt.y, 20, false)) continue;
    s.hazards.push({ id: s.nextId++, kind: 'mortar', x: shellAt.x, y: shellAt.y, radius: 68, timer: 1.45, maxTimer: 1.45, damage: 16 * wave.damageScale });
    placed++;
  }
}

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
  // Heavy Rain: packs move a little faster under cover of the downpour.
  if (state.waveModifier === 'heavy_rain' && kind !== 'apex') e.speed *= SCENARIO.rainSpeed;
  // Wave 12+ occasional Trait-Tagged Elite (~12% on standard enemies); Bounty Rush raises it to 35%.
  const bounty = state.waveModifier === 'bounty_rush';
  if ((state.wave >= 12 || bounty) && kind !== 'apex' && state.rng.next() < (bounty ? SCENARIO.bountyElite : 0.12)) {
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
    if (enc.archetype === 'mortar_chief') spawnEscorts(s, boss, ['shielder', 'shielder'], wave);
  }
  s.events?.push({ type: 'boss' });
}

/** Escorts spawn around their boss and are tagged so tethers and Phase 2 reinforcements can find them. */
function spawnEscorts(s: GameState, boss: Enemy, kinds: readonly EnemyId[], wave: WaveDefinition): number {
  let live = 0;
  for (const e of s.enemies) if (e.escortOf === boss.id && e.hp > 0) live++;
  let spawned = 0;
  for (let k = 0; k < kinds.length && live + spawned < PACK_ESCORT_CAP; k++) {
    const a = s.time * 1.7 + k * (Math.PI * 2 / kinds.length);
    const escort = spawn(s, kinds[k], boss.x + Math.cos(a) * (boss.radius + 34), boss.y + Math.sin(a) * (boss.radius + 34), wave);
    if (!escort) continue;
    escort.escortOf = boss.id;
    escort.spawnTime = 0.45;
    spawned++;
  }
  return spawned;
}

/** Flashbang Belt: a flash charge that staggers and slows enemies around where the dash started. */
export function flashbang(s: GameState, x: number, y: number): void {
  const { radius, slow, stun } = ITEM_TRIGGERS.flashbang;
  s.hazards.push({ id: s.nextId++, kind: 'flash', x, y, radius, timer: 0.35, maxTimer: 0.35, damage: 0 });
  for (const e of s.enemies) {
    if (e.hp <= 0 || e.spawnTime > 0) continue;
    if ((e.x - x) ** 2 + (e.y - y) ** 2 > (radius + e.radius) ** 2) continue;
    e.slow = Math.max(e.slow, slow);
    if (e.kind !== 'apex') e.stun = Math.max(e.stun ?? 0, stun);
  }
  s.events?.push({ type: 'shockwave', x, y, radius });
}

/** Recon Uplink: every few seconds, mark the nearest elite, Field Medic or boss in range. */
function tickRecon(s: GameState, dt: number): void {
  s.reconClock -= dt;
  if (s.reconClock > 0) return;
  s.reconClock = RECON_INTERVAL;
  const p = s.player;
  let best: Enemy | undefined, bestD = RECON_RANGE * RECON_RANGE;
  for (const e of s.enemies) {
    if (e.hp <= 0 || e.spawnTime > 0) continue;
    if (!(e.kind === 'apex' || e.kind === 'medic' || e.eliteTrait || e.isHvt)) continue;
    const d = (e.x - p.x) ** 2 + (e.y - p.y) ** 2;
    if (d < bestD) { bestD = d; best = e; }
  }
  if (best) best.marked = MARK_DURATION;
}

/** Pushes the player straight away from (x, y) by `distance`, then resolves walls. */
function shove(s: GameState, x: number, y: number, distance: number): void {
  const p = s.player;
  const d = direction(p.x - x, p.y - y);
  p.x += (d.x || 1) * distance;
  p.y += d.y * distance;
  clampBody(s, p);
}

/** Mortar Chief salvo: one ring on the player, the rest leading along their velocity, staggered. */
function mortarSalvo(s: GameState, e: Enemy, rings: number, incendiary: boolean): void {
  const p = s.player, v = p.velocity ?? { x: 0, y: 0 };
  const speed = Math.hypot(v.x, v.y);
  const lead = speed > 30 ? direction(v.x, v.y) : direction(Math.cos(s.time * 2.3), Math.sin(s.time * 2.3));
  const step = Math.min(160, Math.max(85, speed * 0.55));
  for (let k = 0; k < rings && s.hazards.length < MAX_HAZARDS; k++) {
    // k = 0 on the player; then ahead along the lead, alternating to either side of it.
    const along = Math.ceil(k / 2) * step * (k % 2 ? 1 : 0.6);
    const side = k === 0 ? 0 : (k % 2 ? 0 : (k % 4 === 0 ? 1 : -1) * 70);
    const timer = 1.25 + k * 0.2;
    s.hazards.push({
      id: s.nextId++, kind: 'mortar', scorch: true,
      x: p.x + lead.x * along - lead.y * side, y: p.y + lead.y * along + lead.x * side,
      radius: 72, timer, maxTimer: timer, damage: e.damage * (incendiary ? 0.9 : 0.8),
    });
  }
}

function spawnWave(s: GameState, wave: WaveDefinition, duration: number, dt: number): void {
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
  if (s.time >= duration - 1e-9) return;
  s.spawnClock -= dt;
  if (s.spawnClock > 0) return;
  const pressure = s.wave <= 4 && s.waveDurationOverride === undefined && duration - s.time <= 8 ? 0.92 : 1;
  s.spawnClock += wave.interval * pressure / DIFFICULTIES[s.difficulty].spawnRate;
  const roster = modifiedRoster(wave.roster, s.wave, s.waveModifier);
  const kind = pickBiomeEnemy(s.biome.id, roster, s.rng.next());
  spawnPoint(s, ENEMIES[kind].radius, spawnAt);
  spawn(s, kind, spawnAt.x, spawnAt.y, wave);
}

const chase: Vec = { x: 0, y: 0 };

const bosses: Enemy[] = [];

/** Live escort count per boss, for the Packmaster tether (and its render lines). */
function countTethers(s: GameState): void {
  bosses.length = 0;
  for (const e of s.enemies) if (e.kind === 'apex') { e.tether = 0; bosses.push(e); }
  if (!bosses.length) return;
  for (const e of s.enemies) {
    if (e.escortOf === undefined || e.hp <= 0) continue;
    for (const b of bosses) if (b.id === e.escortOf && b.hp > 0) { b.tether = (b.tether ?? 0) + 1; break; }
  }
}

/** Universal boss Phase 2: once at or below 50% HP, telegraph for 0.35 s, then a shove-only shockwave. */
function tickPhase(s: GameState, e: Enemy, dist: number, dt: number, wave: WaveDefinition): boolean {
  if (!e.phase2 && e.maxHp && e.hp <= e.maxHp * PHASE2_FRACTION) {
    e.phase2 = true;
    e.phaseTell = PHASE_TELL;
    e.chargeTell = e.chargeTime = 0;
    s.events?.push({ type: 'phase2', x: e.x, y: e.y });
    if (e.bossArchetype === 'mortar_chief') spawnEscorts(s, e, ['shielder', 'shielder'], wave);
  }
  if (!e.phaseTell) return false;
  e.phaseTell = Math.max(0, e.phaseTell - dt);
  if (e.phaseTell > 0) return true;
  const reach = e.radius + PHASE_PUSH_REACH;
  s.hazards.push({ id: s.nextId++, kind: 'push', x: e.x, y: e.y, radius: reach, timer: 0.4, maxTimer: 0.4, damage: 0 });
  s.events?.push({ type: 'shockwave', x: e.x, y: e.y, radius: reach });
  if (dist < reach) shove(s, e.x, e.y, PHASE_PUSH * (1 - dist / reach) + 24);
  return true;
}

function tickEnemies(s: GameState, dt: number): void {
  const p = s.player;
  const world = worldOf(s);
  const wave = waveDefinition(s.wave);
  countTethers(s);
  for (const e of s.enemies) {
    if (e.hp <= 0) continue;
    if (e.spawnTime > 0) { e.spawnTime = Math.max(0, e.spawnTime - dt); continue; }
    if (e.marked) e.marked = Math.max(0, e.marked - dt);
    if (e.revealed) e.revealed = Math.max(0, e.revealed - dt);
    let stunned = false;
    if (e.stun) { e.stun = Math.max(0, e.stun - dt); stunned = e.stun > 0; }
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
    let cdScale = hasMod('hasted') ? 0.78 : 1;
    if (e.bonded) cdScale /= BOND_RATE;
    if (e.kind === 'apex' && tickPhase(s, e, dist, dt, wave)) stunned = true;

    const ranged = e.kind === 'spitter' || e.kind === 'apex' || e.kind === 'charger'
      || e.kind === 'marksman' || e.kind === 'suppressor';
    const needSight = e.actionTime - dt <= 0
      || (e.kind === 'spitter' && dist < 285)
      || (e.kind === 'marksman' && (e.laserTime ?? 0) > 0)
      || (e.kind === 'suppressor' && (e.burstLeft ?? 0) > 0);
    const sight = ranged && dist < 640 && needSight && !lineBlocked(world, e.x, e.y, p.x, p.y, false, s);
    const aim = dist ? { x: dx / dist, y: dy / dist } : { x: 0, y: 0 };
    let speed = e.speed * (e.bonded ? BOND_RATE : 1);
    if (e.rallyTime && e.rallyTime > 0) { speed *= 1.25; e.rallyTime = Math.max(0, e.rallyTime - dt); }
    if (!stunned) e.actionTime -= dt;
    const shieldBreacher = e.kind === 'apex' && e.bossArchetype === 'breacher';
    if (e.recoverTime) { e.recoverTime = Math.max(0, e.recoverTime - dt); speed *= 0.4; }

    if (stunned) {
      speed = 0;
    } else if (e.kind === 'charger' || isBreacher) {
      if (e.chargeTell > 0) {
        e.chargeTell = Math.max(0, e.chargeTell - dt);
        if (!e.chargeTell) e.chargeTime = isBreacher ? 0.42 : 0.32;
        speed = 0;
      } else if (e.chargeTime > 0) {
        e.chargeTime = Math.max(0, e.chargeTime - dt);
        dir = e.chargeHeading;
        speed *= isBreacher ? 4.2 : 4.6;
        if (!e.chargeTime && shieldBreacher) {
          // Phase 2 chains a second charge straight away; otherwise it recovers behind its shield.
          if ((e.chainLeft ?? 0) > 0) {
            e.chainLeft = (e.chainLeft ?? 1) - 1;
            e.chargeTell = 0.3;
            e.chargeHeading = aim;
          } else e.recoverTime = BREACHER_RECOVERY;
        }
      } else if (e.actionTime <= 0 && dist < (isBreacher ? 480 : 430) && sight) {
        e.chargeTell = isBreacher ? 0.75 : CHARGE_TELEGRAPH;
        e.chargeHeading = aim;
        e.actionTime = (isBreacher ? 2.6 : 2.4) * cdScale;
        if (shieldBreacher) e.chainLeft = e.phase2 ? 1 : 0;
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
            e.revealed = REVEAL_TIME;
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
        s.events?.push({ type: 'lock', x: e.x, y: e.y });
      }
    } else if (e.kind === 'grenadier') {
      if (dist < 460 && e.actionTime <= 0) {
        e.actionTime = 3.1;
        e.revealed = REVEAL_TIME;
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
            e.revealed = REVEAL_TIME;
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
      e.pushCooldown = Math.max(0, (e.pushCooldown ?? 0) - dt);
      if (dist < e.radius + MORTAR_PUSH_RANGE && e.pushCooldown <= 0) {
        // Defensive concussive push when the player hugs the Chief: knockback, no damage.
        e.pushCooldown = MORTAR_PUSH_COOLDOWN;
        s.hazards.push({ id: s.nextId++, kind: 'push', x: e.x, y: e.y, radius: e.radius + MORTAR_PUSH_RANGE, timer: 0.4, maxTimer: 0.4, damage: 0 });
        s.events?.push({ type: 'shockwave', x: e.x, y: e.y, radius: e.radius + MORTAR_PUSH_RANGE });
        shove(s, e.x, e.y, 120);
      }
      // The Chief keeps its distance and lets the shells do the work.
      if (dist < 280) { dir = { x: -aim.x, y: -aim.y }; speed *= 0.7; }
      if (dist < 660 && e.actionTime <= 0) {
        e.actionTime = 2.35 * cdScale;
        mortarSalvo(s, e, e.phase2 ? 5 : 3, hasMod('incendiary'));
      }
    } else if (isPackmaster) {
      if (e.actionTime <= 0) {
        e.actionTime = (e.phase2 ? 2.7 : 3.2) * cdScale;
        s.hazards.push({ id: s.nextId++, kind: 'rally', x: e.x, y: e.y, radius: 220, timer: 0.75, maxTimer: 0.75, damage: 0 });
        for (const ally of s.enemies) {
          if (ally === e || ally.hp <= 0 || ally.spawnTime > 0) continue;
          if ((ally.x - e.x) ** 2 + (ally.y - e.y) ** 2 <= 240 ** 2) ally.rallyTime = 2.6;
        }
        // Mixed tactical escorts: a shield up front, a medic behind it, and flankers when reinforced or enraged.
        const kinds: EnemyId[] = ['shielder', 'medic'];
        if (hasMod('reinforced')) kinds.push('charger');
        if (e.phase2) kinds.push('swarmer');
        spawnEscorts(s, e, kinds, wave);
      }
    } else if (e.kind === 'spitter' || e.kind === 'apex') {
      if (e.kind === 'spitter' && dist < 285 && sight) { speed *= dist < 175 ? -0.65 : 0; dir = aim; }
      if (dist < 560 && e.actionTime <= 0 && sight) {
        // Juggernaut Phase 2: a tighter cadence with a sweeping three-round burst.
        const sweep = e.kind === 'apex' && e.phase2 && e.bossArchetype === 'juggernaut';
        e.actionTime = (e.kind === 'apex' ? (sweep ? 0.7 : 0.85) : 1.7) * cdScale;
        const base = Math.atan2(aim.y, aim.x) + (sweep ? Math.sin(s.time * 2.6) * 0.14 : 0);
        e.revealed = REVEAL_TIME;
        for (const offset of sweep ? [-0.17, 0, 0.17] : [0]) {
          if (s.projectiles.length >= ENTITY_LIMITS.projectiles) break;
          const a = base + offset;
          s.projectiles.push({
            x: e.x, y: e.y, radius: 6,
            velocity: { x: Math.cos(a) * 290, y: Math.sin(a) * 290 }, damage: e.damage * (sweep ? 0.3 : 0.65), life: 2,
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
  const initial = s.hazards.length;
  for (let i = 0; i < initial; i++) {
    const h = s.hazards[i];
    const before = h.timer;
    h.timer -= dt;
    if (h.kind === 'scorch') {
      // Burning crater: light damage per second while the player stands in it.
      const dx = p.x - h.x, dy = p.y - h.y;
      if (h.timer > 0 && dx * dx + dy * dy <= (h.radius + p.radius * 0.5) ** 2) damagePlayer(s, h.damage * dt, invulnerable, true);
    }
    if (h.kind === 'mortar' && before > WHISTLE_LEAD && h.timer <= WHISTLE_LEAD) s.events?.push({ type: 'whistle', x: h.x, y: h.y });
    if (h.timer > 0) { s.hazards[kept++] = h; continue; }
    if (h.kind === 'mortar' || h.kind === 'grenade') {
      const dx = p.x - h.x, dy = p.y - h.y;
      if (dx * dx + dy * dy <= (h.radius + p.radius) ** 2) {
        damagePlayer(s, h.damage, invulnerable, true);
      }
      if (h.kind === 'grenade') damageBarrelsInRadius(s, h.x, h.y, h.radius + 16, 30);
      s.events?.push({ type: 'barrel_boom', x: h.x, y: h.y, radius: h.radius });
      if (h.scorch && initial < MAX_HAZARDS) {
        s.hazards[kept++] = { id: s.nextId++, kind: 'scorch', x: h.x, y: h.y, radius: h.radius * 0.72, timer: SCORCH_DURATION, maxTimer: SCORCH_DURATION, damage: h.damage * SCORCH_DPS / 0.8 };
      }
    }
  }
  // Hazards pushed during the loop (none today) sit past `initial`; keep them.
  for (let i = initial; i < s.hazards.length; i++) s.hazards[kept++] = s.hazards[i];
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

function dropSpecialRelic(s: GameState, x: number, y: number, minTier: Tier = 3, bossReward = false): void {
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
  s.pickups.push({ id: s.wave * 1000 + s.pickups.length + 1, kind: 'relic', relic, tier, x, y, radius: 15, bossReward });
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
    if (s.events) {
      // Direction away from the player, for directional debris on heavy kills.
      const kx = e.x - p.x, ky = e.y - p.y, kd = Math.hypot(kx, ky) || 1;
      s.events.push({ type: 'kill', kind: e.kind, x: e.x, y: e.y, elite: Boolean(e.eliteTrait || e.isHvt), dirX: kx / kd, dirY: ky / kd });
    }
    s.kills++;
    adrenalineHeal(s);
    const def = ENEMIES[e.kind];
    const eliteBonusScrap = e.eliteTrait ? 2 : 0;
    const eliteBonusXp = e.eliteTrait ? 3 : 0;
    // Dusk pays +15% Salvage and XP for fighting blind; Bounty Rush pays +25% Salvage.
    const scrapBonus = s.waveModifier === 'dusk' ? SCENARIO.duskBonus : s.waveModifier === 'bounty_rush' ? SCENARIO.bountyScrap : 1;
    const xpBonus = s.waveModifier === 'dusk' ? SCENARIO.duskBonus : 1;
    const scrap = Math.round((killScrap(s, e.kind) + eliteBonusScrap) * scrapBonus);
    const xp = Math.round((def.xp + eliteBonusXp) * xpBonus * waveXpScale(s.wave));
    if (s.gems.length < ENTITY_LIMITS.gems) s.gems.push({ x: e.x, y: e.y, radius: 5, scrap, xp });
    else reward(s, scrap, xp);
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
        damagePlayer(s, b.damage * 0.75, p.dashTime > 0, true);
      }
      damageBarrelsInRadius(s, b.x, b.y, blastR, 30);
      s.events?.push({ type: 'barrel_boom', x: b.x, y: b.y, radius: blastR });
    }
  }
  if (bossKills) {
    const survivor = s.enemies.find(e => e.kind === 'apex' && e.hp > 0);
    // Twin Enforcers bonded enrage: the surviving twin heals and speeds up, once.
    if (survivor && survivor.bossArchetype === 'twin_enforcers' && !survivor.bonded
      && bossKills.some(e => e.bossArchetype === 'twin_enforcers')) {
      survivor.bonded = true;
      const max = survivor.maxHp ?? survivor.hp;
      survivor.hp = Math.min(max, survivor.hp + max * BOND_HEAL);
      s.events?.push({ type: 'phase2', x: survivor.x, y: survivor.y, bonded: true });
    }
    if (!survivor) {
      s.bossDefeated = true;
      if (isBossWave(s.wave)) {
        s.bestBossWave = Math.max(s.bestBossWave, s.wave);
        if (!s.bossWaves.includes(s.wave)) s.bossWaves.push(s.wave);
      }
      const last = bossKills[bossKills.length - 1];
      dropSpecialRelic(s, last.x, last.y, 3, isBossWave(s.wave));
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

/** Adrenaline Rig: while low, a kill can restore 1 HP, at most once per throttle window. */
function adrenalineHeal(s: GameState): void {
  const p = s.player, rig = ITEM_TRIGGERS.adrenaline;
  if (p.hp <= 0 || p.hp >= p.stats.maxHp * rig.threshold || (p.adrenalineClock ?? 0) > 0 || !p.items.includes('adrenaline_rig')) return;
  if (s.rng.next() >= rig.healChance) return;
  p.hp = Math.min(p.stats.maxHp, p.hp + rig.heal);
  p.adrenalineClock = rig.throttle;
}

function beginWaveClear(s: GameState): void {
  s.enemies.length = s.projectiles.length = s.hazards.length = s.turrets.length = 0;
  s.biome.hazard = null;
  s.player.dashTime = 0;
  if (s.waveDurationOverride !== undefined) finishWave(s);
  else s.waveClearRemaining = WAVE_CLEAR_DURATION;
}

function tickWaveClear(s: GameState, dt: number): void {
  const remaining = s.waveClearRemaining!;
  if (dt >= remaining - 1e-9) {
    finishWave(s);
    return;
  }
  const fraction = Math.min(1, dt / remaining * 2);
  const p = s.player;
  for (const gem of s.gems) {
    gem.x += (p.x - gem.x) * fraction;
    gem.y += (p.y - gem.y) * fraction;
  }
  s.waveClearRemaining = remaining - dt;
}

function finishWave(s: GameState): void {
  s.waveClearRemaining = undefined;
  // The boss's guaranteed drop is still earned when its defeat ends combat early.
  for (const item of s.pickups) {
    if (!item.bossReward || !item.relic) continue;
    const text = applyRelic(s, item.relic, item.tier);
    s.events?.push({ type: 'pickup', kind: 'relic', x: s.player.x, y: s.player.y, text, tier: item.tier });
  }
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
