import { BOSS_KNOCKBACK, BREACHER_FRONT_MULT, PACK_TETHER_MULT } from './data/bosses';
import { SHIELDER_FRONT_MULT } from './data/enemies';
import { ITEM_TRIGGERS } from './data/items';
import { relicBonus } from './data/relics';
import { MAX_THERMITE, THERMITE_DURATION, TURRET_RANGE, WEAPONS } from './data/weapons';
import { BARREL_SURFACE, SHIELD_SURFACE, type Destructible } from './data/structures';
import { curbSurfaceAt, damageProp, lineBlocked, propsInArc, sweepSurface, worldOf, wrapAngle, type SurfaceHit } from './world';
import { SpatialHash } from './spatial';
import type { World } from './worldgen';
import type { Barrel, Body, Enemy, GameState, Projectile, Vec, WeaponId } from './types';
import { CLOSE_RANGE, OPERATORS } from './data/classes';
import { canSee, limitedVision } from './vision';

export const DODGE_CAP = 0.6;
export const BARREL_FUSE = 0.18;
export const BARREL_BLAST_RADIUS = 135;

/**
 * Apply one incoming hit and return the actual HP lost. `explosive` marks Bomber, Grenadier,
 * mortar and crater damage, which EOD Blast Padding reduces.
 */
export function damagePlayer(state: GameState, damage: number, invulnerable = false, explosive = false): number {
  const p = state.player;
  if (invulnerable || damage <= 0 || p.hp <= 0) return 0;
  const dodge = Math.max(0, Math.min(DODGE_CAP, p.stats.dodge));
  if (dodge > 0 && state.rng.next() < dodge) return 0;
  if (explosive && p.items.includes('eod_padding')) damage *= ITEM_TRIGGERS.eodPadding.explosiveMult;
  let incoming = damage * 100 / (100 + Math.max(0, p.stats.armor));
  if (p.shield > 0) {
    const absorbed = Math.min(p.shield, incoming);
    p.shield -= absorbed;
    incoming -= absorbed;
  }
  const loss = Math.min(p.hp, incoming);
  p.hp -= loss;
  if (loss > 0) state.events?.push({ type: 'hurt', damage: loss });
  return loss;
}

// Only friendly weapon shots need knockback; hostile shots use the base type.
interface CombatProjectile extends Projectile {
  knockback?: number; crit?: boolean; ricochets?: number; blast?: number; originX?: number; originY?: number;
  /** Thermite canister: patch radius and burn per second. */
  burn?: number; burnDps?: number;
}

function active(e: Enemy): boolean { return e.hp > 0 && e.spawnTime <= 0; }

/** Whether the shooter at (-dx, -dy) from `e` stands inside the arc `facing` covers. */
function fromFront(e: Enemy, facing: Vec, dx: number, dy: number): boolean {
  const sLen = Math.hypot(dx, dy), fLen = Math.hypot(facing.x, facing.y);
  if (sLen < 1e-3 || fLen < 1e-3) return false;
  return (-dx * facing.x - dy * facing.y) / (sLen * fLen) > 0.35;
}

/** Player weapon damage multiplier from the Point-Blank Choke at distance `range` (negative: not a direct hit). */
export function pointBlankScale(range: number): number {
  if (range < 0) return 1;
  const { near, far, nearMult, farMult } = ITEM_TRIGGERS.pointBlank;
  return range <= near ? nearMult : range >= far ? farMult : 1;
}

/**
 * Apply one player-side hit. `range` is the player's distance to the target for direct weapon
 * hits (Point-Blank Choke), or -1 for blasts, burns and turret rounds.
 */
export function hit(
  state: GameState, e: Enemy, damage: number, crit: boolean, slow: number, knockback: number,
  dx: number, dy: number, bypassShield = false, range = -1, source?: WeaponId,
): void {
  const elite = e.kind === 'apex' || e.kind === 'brute' || e.kind === 'charger' || e.kind === 'splitter'
    || e.kind === 'shielder' || e.kind === 'suppressor' || Boolean(e.eliteTrait) || Boolean(e.isHvt);
  const apBonus = elite ? (relicBonus(state.player.relics, 'ap_ammo')?.eliteDamage ?? 0) : 0;
  let finalDamage = apBonus > 0 ? damage * (1 + apBonus) : damage;
  if (range >= 0 && state.player.items.includes('point_blank')) finalDamage *= pointBlankScale(range);
  // Breacher operator: close-quarters punch on direct hits.
  if (range >= 0 && range <= CLOSE_RANGE) finalDamage *= 1 + OPERATORS[state.operator].closeBonus;
  if ((e.marked ?? 0) > 0) finalDamage *= 1 + (relicBonus(state.player.relics, 'recon_uplink')?.mark ?? 0);
  if (e.kind === 'apex') {
    knockback *= BOSS_KNOCKBACK;
    // Breacher: front shield while winding up or recovering from a charge; flank or blast it.
    if (e.bossArchetype === 'breacher' && !bypassShield && (e.chargeTell > 0 || (e.recoverTime ?? 0) > 0)
      && fromFront(e, e.chargeHeading, dx, dy)) {
      finalDamage *= BREACHER_FRONT_MULT;
      state.events?.push({ type: 'impact', x: e.x + e.chargeHeading.x * e.radius, y: e.y + e.chargeHeading.y * e.radius, hostile: false, surface: SHIELD_SURFACE });
    }
    // Packmaster: tethered damage reduction while any summoned escort lives.
    if (e.bossArchetype === 'packmaster' && (e.tether ?? 0) > 0) finalDamage *= PACK_TETHER_MULT;
  }

  // Riot Shielder: directional frontal ballistic shield reduces frontal projectile hits by ~72%.
  if (e.kind === 'shielder' && !bypassShield) {
    const px = state.player.x - e.x, py = state.player.y - e.y;
    const pLen = Math.hypot(px, py);
    const sLen = Math.hypot(dx, dy);
    if (pLen > 1e-3 && sLen > 1e-3) {
      // Shot vector is (dx, dy) toward enemy; incoming direction from enemy toward shooter is (-dx, -dy).
      const dot = ((-dx * px) + (-dy * py)) / (sLen * pLen);
      if (dot > 0.35) {
        finalDamage *= SHIELDER_FRONT_MULT;
        state.events?.push({ type: 'impact', x: e.x + (px / pLen) * e.radius, y: e.y + (py / pLen) * e.radius, hostile: false, surface: SHIELD_SURFACE });
      }
    }
  }

  state.events?.push({ type: 'hit', id: e.id, x: e.x, y: e.y, damage: finalDamage, crit });
  // Credit only the HP actually removed, so overkill on a dying target doesn't inflate the breakdown.
  if (source && e.hp > 0) state.damageByWeapon[source] = (state.damageByWeapon[source] ?? 0) + Math.min(e.hp, finalDamage);
  e.hp -= finalDamage;
  e.slow = Math.max(slow, e.slow);
  if (knockback) {
    const length = Math.sqrt(dx * dx + dy * dy);
    if (length) {
      e.impulse.x += knockback * dx / length;
      e.impulse.y += knockback * dy / length;
    }
  }
}

/**
 * Nearest active enemy in range with a clear line through walls (low cover doesn't
 * block player fire), so auto-aim never empties a magazine into brick.
 */
function nearest(world: World, grid: SpatialHash<Enemy>, from: Body, range: number, visited?: readonly number[], sight?: GameState): Enemy | undefined {
  const candidates = grid.query(from.x, from.y, range, aimCandidates);
  const limit = range * range;
  // Up to four nearest-first attempts; blocked candidates are skipped.
  skipped.length = 0;
  for (let attempt = 0; attempt < 4; attempt++) {
    let best: Enemy | undefined, bestD = limit;
    for (const e of candidates) {
      if (!active(e) || visited?.includes(e.id) || skipped.includes(e)) continue;
      // Dusk and fog: auto-aim only locks onto enemies the player can see.
      if (sight && !canSee(sight, e)) continue;
      const d = (e.x - from.x) ** 2 + (e.y - from.y) ** 2;
      if (d < bestD || (d === bestD && (!best || e.id < best.id))) { bestD = d; best = e; }
    }
    if (!best) return undefined;
    if (!lineBlocked(world, from.x, from.y, best.x, best.y)) return best;
    skipped.push(best);
  }
  return undefined;
}

/** First time of impact along a segment, or Infinity for a miss. */
function impact(p: Body, dx: number, dy: number, target: Body): number {
  const x = p.x - target.x, y = p.y - target.y;
  const c = x * x + y * y - (p.radius + target.radius) ** 2;
  if (c <= 0) return 0;
  const a = dx * dx + dy * dy, b = x * dx + y * dy;
  if (!a || b >= 0) return Infinity;
  const disc = b * b - a * c;
  if (disc < 0) return Infinity;
  const t = c / (-b + Math.sqrt(disc));
  return t <= 1 ? t : Infinity;
}

const grid = new SpatialHash<Enemy>();
const aimCandidates: Enemy[] = [];
const skipped: Enemy[] = [];
const shotCandidates: Enemy[] = [];
const surface: SurfaceHit = { time: Infinity };
const BURST_INTERVAL = 1 / 15;
/** The current tick's vision-limited state for MP5 ricochets (set at the top of tickCombat). */
let ricochetSight: GameState | undefined;
const RIFLE_SPREAD = [0, 0.6, -0.8, 0.9, -0.45] as const;

function fire(state: GameState, slot: number, angle: number, burstOffset = 0): void {
  const p = state.player, w = p.weapons[slot], def = WEAPONS[w.kind][w.tier];
  const crit = Math.max(0, Math.min(1, p.stats.crit));
  const critical = crit > 0 && state.rng.next() < crit;
  const damage = def.damage * p.stats.damage * (critical ? 2 : 1) / def.burst;
  const pierce = def.pierce + (relicBonus(p.relics, 'ap_ammo')?.pierce ?? 0);
  state.events?.push({ type: 'fire', weapon: w.kind, x: p.x, y: p.y, slot, angle });
  for (let i = 0; i < def.shots; i++) {
    const heading = angle + (i - (def.shots - 1) / 2 + burstOffset) * def.spread;
    const shot: CombatProjectile = {
      x: p.x, y: p.y, radius: 3, weapon: w.kind,
      velocity: { x: Math.cos(heading) * def.speed, y: Math.sin(heading) * def.speed },
      damage: def.burn ? damage * 0.5 : damage, life: def.range * OPERATORS[state.operator].rangeScale / def.speed, pierce, slow: def.slow, hostile: false, hit: [],
      crit: critical, knockback: def.knockback, ricochets: def.ricochets, blast: def.blast,
      originX: p.x, originY: p.y,
    };
    if (def.burn) { shot.burn = def.burn; shot.burnDps = def.damage * p.stats.damage; }
    state.projectiles.push(shot);
  }
}

/** Lays a Thermite patch, replacing the oldest when the bounded pool is full. */
export function spawnThermite(state: GameState, x: number, y: number, radius: number, dps: number): void {
  let count = 0, oldest = -1;
  for (let i = 0; i < state.hazards.length; i++) {
    if (state.hazards[i].kind !== 'thermite') continue;
    count++;
    if (oldest < 0 || state.hazards[i].timer < state.hazards[oldest].timer) oldest = i;
  }
  if (count >= MAX_THERMITE && oldest >= 0) state.hazards.splice(oldest, 1);
  state.hazards.push({ id: state.nextId++, kind: 'thermite', x, y, radius, timer: THERMITE_DURATION, maxTimer: THERMITE_DURATION, damage: dps, clock: 0, source: 'thermite' });
}

const BURN_TICK = 0.3;
/** Thermite patches burn enemies standing in them; the fire ignores Riot Shield fronts. */
function tickThermite(state: GameState, dt: number): void {
  for (const h of state.hazards) {
    if (h.kind !== 'thermite' || h.timer <= 0 || h.damage <= 0) continue;
    h.clock = (h.clock ?? 0) - dt;
    if (h.clock > 0) continue;
    h.clock += BURN_TICK;
    for (const e of state.enemies) {
      if (!active(e)) continue;
      const dx = e.x - h.x, dy = e.y - h.y;
      if (dx * dx + dy * dy <= (h.radius + e.radius * 0.5) ** 2) hit(state, e, h.damage * BURN_TICK, false, 0, 0, dx, dy, true, -1, h.source);
    }
  }
}

const cleaveProps: Destructible[] = [];
/** Breaching Axe: one 140° cleave that hits every enemy in reach, through shields, and smashes doors and crates. */
function cleave(state: GameState, world: World, slot: number, angle: number): void {
  const p = state.player, w = p.weapons[slot], def = WEAPONS[w.kind][w.tier];
  const crit = Math.max(0, Math.min(1, p.stats.crit));
  const critical = crit > 0 && state.rng.next() < crit;
  const damage = def.damage * p.stats.damage * (critical ? 2 : 1);
  state.events?.push({ type: 'fire', weapon: w.kind, x: p.x, y: p.y, slot, angle });
  state.events?.push({ type: 'cleave', x: p.x, y: p.y, angle, radius: def.meleeRadius });
  for (const e of grid.query(p.x, p.y, def.meleeRadius + 40, shotCandidates)) {
    if (!active(e)) continue;
    const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy);
    if (d > def.meleeRadius + e.radius) continue;
    if (d > p.radius + e.radius && Math.abs(wrapAngle(Math.atan2(dy, dx) - angle)) > def.meleeArc / 2) continue;
    if (lineBlocked(world, p.x, p.y, e.x, e.y)) continue;
    hit(state, e, damage, critical, 0, def.knockback, dx || Math.cos(angle), dy || Math.sin(angle), true, d, 'axe');
  }
  for (const prop of propsInArc(state, p.x, p.y, def.meleeRadius, angle, def.meleeArc, cleaveProps)) {
    const r = prop.rect;
    damageProp(state, prop, Infinity, (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, false);
  }
  // Breach & Clear loot crates in the arc splinter too.
  for (const b of state.barrels) {
    if (!b.crate || b.hp <= 0) continue;
    const dx = b.x - p.x, dy = b.y - p.y, d = Math.hypot(dx, dy);
    if (d <= def.meleeRadius + b.radius && (d < p.radius + b.radius || Math.abs(wrapAngle(Math.atan2(dy, dx) - angle)) <= def.meleeArc / 2)) {
      damageBarrel(state, b, b.hp);
    }
  }
}

const turretEye: Body = { x: 0, y: 0, radius: 0 };
/** Deployed sentries shoot the nearest visible enemy and fold up when their time runs out. */
function tickTurrets(state: GameState, world: World, dt: number, haveTargets: () => boolean): void {
  let kept = 0;
  const p = state.player;
  for (const t of state.turrets) {
    t.life -= dt;
    if (t.life <= 0) continue;
    state.turrets[kept++] = t;
    t.clock -= dt;
    if (t.clock > 0 || !haveTargets()) continue;
    turretEye.x = t.x; turretEye.y = t.y;
    const target = nearest(world, grid, turretEye, TURRET_RANGE, undefined, limitedVision(state) ? state : undefined);
    if (!target) continue;
    const def = WEAPONS.turret[t.tier];
    t.clock = def.turretRate;
    t.angle = Math.atan2(target.y - t.y, target.x - t.x);
    if (state.projectiles.length >= 512) continue;
    state.projectiles.push({
      x: t.x, y: t.y, radius: 2.5, weapon: 'turret',
      velocity: { x: Math.cos(t.angle) * def.speed, y: Math.sin(t.angle) * def.speed },
      damage: def.turretDamage * p.stats.damage, life: TURRET_RANGE / def.speed, pierce: 0, slow: 0, hostile: false, hit: [],
      knockback: 8, originX: t.x, originY: t.y,
    } as CombatProjectile);
    state.events?.push({ type: 'turret', x: t.x, y: t.y });
  }
  state.turrets.length = kept;
}

/** Fire-rate multiplier from Overclock, Breacher Boots and the Adrenaline Rig. */
export function hasteScale(state: GameState): number {
  const p = state.player;
  let scale = p.overclockTime > 0 ? 1.25 : 1;
  if ((p.breachTime ?? 0) > 0) scale *= ITEM_TRIGGERS.breacherBoots.haste;
  if (p.hp > 0 && p.hp < p.stats.maxHp * ITEM_TRIGGERS.adrenaline.threshold && p.items.includes('adrenaline_rig')) scale *= ITEM_TRIGGERS.adrenaline.haste;
  return scale;
}

function finishShot(state: GameState, world: World, shot: CombatProjectile, x: number, y: number): void {
  if (shot.weapon === 'rail') {
    state.events?.push({ type: 'rifle_trace', x: shot.originX ?? shot.x, y: shot.originY ?? shot.y, endX: x, endY: y });
  }
  if (shot.burn && shot.burnDps) {
    spawnThermite(state, x, y, shot.burn, shot.burnDps);
    state.events?.push({ type: 'shockwave', x, y, radius: shot.burn * 0.6 });
  }
  if (!shot.blast) return;
  const radius = shot.blast;
  state.events?.push({ type: 'shockwave', x, y, radius });
  for (const e of state.enemies) {
    if (!active(e) || shot.hit.includes(e.id)) continue;
    const dx = e.x - x, dy = e.y - y;
    if (dx * dx + dy * dy > (radius + e.radius) ** 2 || lineBlocked(world, x, y, e.x, e.y, false, state)) continue;
    hit(state, e, shot.damage * 0.35, false, shot.slow, 22, dx, dy, true, -1, shot.weapon);
  }
}


/** Fire ready weapons and advance projectiles; movement and cleanup belong to sim. */
export function tickCombat(state: GameState, dt: number, invulnerable: boolean): void {
  if (state.phase !== 'wave' || !Number.isFinite(dt) || dt <= 0) return;
  const p = state.player;
  const world = worldOf(state);
  let indexed = false;
  let hasTargets = false;
  function indexTargets(): boolean {
    if (!indexed) {
      indexed = true;
      for (const e of state.enemies) if (active(e)) {
        grid.insert(e);
        hasTargets = true;
      }
    }
    return hasTargets;
  }

  const rangeScale = OPERATORS[state.operator].rangeScale;
  const sight = limitedVision(state) ? state : undefined;
  ricochetSight = sight;
  for (let slot = 0; slot < p.weapons.length; slot++) {
    const w = p.weapons[slot];
    w.cooldown = Math.max(0, w.cooldown - dt);
    if (p.hp <= 0) continue;
    const def = WEAPONS[w.kind][w.tier];
    if (w.burst) {
      w.burst.clock -= dt;
      if (w.burst.clock > 1e-12) continue;
      const target = indexTargets() ? nearest(world, grid, p, def.range * rangeScale, undefined, sight) : undefined;
      if (target) w.burst.angle = Math.atan2(target.y - p.y, target.x - p.x);
      fire(state, slot, w.burst.angle, w.burst.left === 2 ? -0.65 : 0.65);
      if (--w.burst.left === 0) w.burst = undefined;
      else w.burst.clock += BURST_INTERVAL;
      continue;
    }
    if (w.cooldown > 1e-12 || !indexTargets()) continue;
    if (def.turretLife && state.turrets.some(t => t.slot === slot)) continue;
    const target = nearest(world, grid, p, def.range * rangeScale, undefined, sight);
    if (!target) continue;
    const haste = Math.max(0.01, p.stats.haste * hasteScale(state));
    w.cooldown = def.cooldown / (def.turretLife ? Math.sqrt(haste) : haste);
    const dx = target.x - p.x, dy = target.y - p.y;
    let angle = dx || dy ? Math.atan2(dy, dx) : Math.atan2(p.heading.y, p.heading.x);
    if (def.meleeRadius) { cleave(state, world, slot, angle); continue; }
    if (def.turretLife) {
      state.turrets.push({ id: state.nextId++, x: p.x, y: p.y, slot, tier: w.tier, life: def.turretLife, clock: 0.15, angle });
      state.events?.push({ type: 'fire', weapon: w.kind, x: p.x, y: p.y, slot, angle });
      continue;
    }
    if (w.kind === 'coil') {
      const index = w.recoilIndex ?? 0;
      angle += RIFLE_SPREAD[index] * def.spread;
      w.recoilIndex = (index + 1) % RIFLE_SPREAD.length;
    }
    if (def.burst > 1) w.burst = { left: def.burst - 1, clock: BURST_INTERVAL, angle };
    fire(state, slot, angle);
  }

  let kept = 0;
  shots: for (const shot of state.projectiles as CombatProjectile[]) {
    if (shot.life <= 0) continue;
    const travel = Math.min(dt, shot.life);
    const dx = shot.velocity.x * travel, dy = shot.velocity.y * travel;
    sweepSurface(state, world, shot.x, shot.y, dx, dy, shot.radius * 0.5, shot.hostile, surface);
    const barrel = firstBarrel(state, shot, dx, dy, surface);
    const stop = surface.time;
    if (shot.hostile) {
      if (impact(shot, dx, dy, p) < stop) {
        damagePlayer(state, shot.damage, invulnerable);
        continue;
      }
    } else if (indexTargets()) {
      const candidates = grid.query(shot.x + dx / 2, shot.y + dy / 2, Math.hypot(dx, dy) / 2 + shot.radius, shotCandidates);
      for (;;) {
        let first: Enemy | undefined;
        let time = stop;
        for (const e of candidates) {
          if (!active(e) || shot.hit.includes(e.id)) continue;
          const t = impact(shot, dx, dy, e);
          if (t < time || (t === time && first && e.id < first.id)) { time = t; first = e; }
        }
        if (!first) break;
        const direct = shot.weapon !== undefined && shot.weapon !== 'turret';
        hit(state, first, shot.damage, shot.crit ?? false, shot.slow, shot.knockback ?? 0, shot.velocity.x, shot.velocity.y,
          false, direct ? Math.hypot(first.x - p.x, first.y - p.y) : -1, shot.weapon);
        shot.hit.push(first.id);
        if (shot.pierce > 0) { shot.pierce--; continue; }
        const x = shot.x + dx * time, y = shot.y + dy * time;
        if (shot.ricochets && redirect(world, shot, first, x, y)) {
          state.projectiles[kept++] = shot;
        } else finishShot(state, world, shot, x, y);
        continue shots;
      }
    }
    if (stop !== Infinity) {
      const x = shot.x + dx * stop, y = shot.y + dy * stop;
      if (barrel) damageBarrel(state, barrel, shot.damage);
      else if (surface.blocker?.prop) damageProp(state, surface.blocker.prop, shot.damage, x, y, shot.hostile);
      else state.events?.push({ type: 'impact', x, y, hostile: shot.hostile, surface: surface.blocker?.surface });
      finishShot(state, world, shot, x, y);
      continue;
    }
    shot.x += dx;
    shot.y += dy;
    shot.life -= travel;
    if (shot.life > 0) state.projectiles[kept++] = shot;
    else {
      if (state.events && !shot.blast) {
        const ground = curbSurfaceAt(world, shot.x, shot.y);
        if (ground) state.events.push({ type: 'impact', x: shot.x, y: shot.y, hostile: shot.hostile, surface: ground });
      }
      finishShot(state, world, shot, shot.x, shot.y);
    }
  }
  state.projectiles.length = kept;
  if (state.turrets.length) tickTurrets(state, world, dt, indexTargets);
  if (state.hazards.length) tickThermite(state, dt);
  tickBarrels(state, dt);
  if (hasTargets) grid.clear();
}

function damageBarrel(state: GameState, barrel: Barrel, damage: number): void {
  if (barrel.exploded || barrel.hp <= 0) return;
  barrel.hp = Math.max(0, barrel.hp - damage);
  state.events?.push({ type: 'impact', x: barrel.x, y: barrel.y, hostile: false, surface: BARREL_SURFACE });
  if (barrel.hp <= 0 && barrel.fuse <= 0) barrel.fuse = BARREL_FUSE;
}

function firstBarrel(state: GameState, shot: CombatProjectile, dx: number, dy: number, contact: SurfaceHit): Barrel | undefined {
  let first: Barrel | undefined;
  for (const b of state.barrels) {
    if (b.exploded || b.hp <= 0) continue;
    const reach = b.radius + shot.radius + Math.abs(dx) + Math.abs(dy);
    if (Math.abs(shot.x - b.x) > reach || Math.abs(shot.y - b.y) > reach) continue;
    const time = impact(shot, dx, dy, b);
    if (time >= contact.time) continue;
    contact.time = time;
    first = b;
  }
  return first;
}

function redirect(world: World, shot: CombatProjectile, from: Enemy, x: number, y: number): boolean {
  const def = WEAPONS.arc[1];
  const next = nearest(world, grid, from, def.range, shot.hit, ricochetSight);
  if (!next) return false;
  const dx = next.x - x, dy = next.y - y, length = Math.hypot(dx, dy);
  if (!length) return false;
  shot.x = x;
  shot.y = y;
  shot.velocity.x = dx / length * def.speed;
  shot.velocity.y = dy / length * def.speed;
  shot.life = def.range / def.speed;
  shot.ricochets = (shot.ricochets ?? 0) - 1;
  return true;
}

export function damageBarrelsInRadius(state: GameState, x: number, y: number, radius: number, damage = 30): void {
  const r2 = radius * radius;
  for (const b of state.barrels) {
    if (b.exploded || b.hp <= 0) continue;
    if ((b.x - x) ** 2 + (b.y - y) ** 2 <= r2) damageBarrel(state, b, damage);
  }
}

function tickBarrels(state: GameState, dt: number): void {
  if (!state.barrels.length) return;
  let kept = 0;
  for (const b of state.barrels) {
    if (b.exploded) continue;
    if (b.crate && b.hp <= 0) {
      // Breach & Clear loot crate: splinters into Salvage, no blast.
      b.exploded = true;
      state.propsBroken++;
      const scrap = Math.round(2 + state.wave * 0.25);
      if (state.gems.length < 192) state.gems.push({ x: b.x, y: b.y, radius: 5, scrap, xp: 1 });
      state.events?.push({ type: 'impact', x: b.x, y: b.y, hostile: false, surface: 'wood', shattered: true });
      continue;
    }
    if (b.hp <= 0) {
      b.fuse -= dt;
      if (b.fuse <= 0) {
        b.exploded = true;
        const blastDamage = Math.round(38 + state.wave * 8);
        const r2 = BARREL_BLAST_RADIUS * BARREL_BLAST_RADIUS;
        for (const e of state.enemies) {
          if (!active(e)) continue;
          const dx = e.x - b.x, dy = e.y - b.y;
          if (dx * dx + dy * dy <= (BARREL_BLAST_RADIUS + e.radius) ** 2) {
            hit(state, e, blastDamage, false, 0, 220, dx, dy, true);
          }
        }
        // Chain-detonate nearby barrels after a short fuse.
        for (const other of state.barrels) {
          if (other === b || other.exploded || other.hp <= 0) continue;
          if ((other.x - b.x) ** 2 + (other.y - b.y) ** 2 <= r2) damageBarrel(state, other, other.hp);
        }
        state.events?.push({ type: 'barrel_boom', x: b.x, y: b.y, radius: BARREL_BLAST_RADIUS });
        continue;
      }
    }
    state.barrels[kept++] = b;
  }
  state.barrels.length = kept;
}
