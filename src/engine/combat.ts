import { SHIELDER_FRONT_MULT } from './data/enemies';
import { relicBonus } from './data/relics';
import { WEAPONS } from './data/weapons';
import { blocked, lineBlocked, worldOf } from './world';
import { SpatialHash } from './spatial';
import type { World } from './worldgen';
import type { Barrel, Body, Enemy, GameState, Projectile } from './types';

export const DODGE_CAP = 0.6;
export const BARREL_FUSE = 0.18;
export const BARREL_BLAST_RADIUS = 135;

/** Apply one incoming hit and return the actual HP lost. */
export function damagePlayer(state: GameState, damage: number, invulnerable = false): number {
  const p = state.player;
  if (invulnerable || damage <= 0 || p.hp <= 0) return 0;
  const dodge = Math.max(0, Math.min(DODGE_CAP, p.stats.dodge));
  if (dodge > 0 && state.rng.next() < dodge) return 0;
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
interface CombatProjectile extends Projectile { knockback?: number; crit?: boolean }

function active(e: Enemy): boolean { return e.hp > 0 && e.spawnTime <= 0; }

function hit(
  state: GameState, e: Enemy, damage: number, crit: boolean, slow: number, knockback: number,
  dx: number, dy: number, bypassShield = false,
): void {
  const elite = e.kind === 'apex' || e.kind === 'brute' || e.kind === 'charger' || e.kind === 'splitter'
    || e.kind === 'shielder' || e.kind === 'suppressor' || Boolean(e.eliteTrait) || Boolean(e.isHvt);
  const apBonus = elite ? (relicBonus(state.player.relics, 'ap_ammo')?.eliteDamage ?? 0) : 0;
  let finalDamage = apBonus > 0 ? damage * (1 + apBonus) : damage;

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
        state.events?.push({ type: 'impact', x: e.x + (px / pLen) * e.radius, y: e.y + (py / pLen) * e.radius, hostile: false });
      }
    }
  }

  state.events?.push({ type: 'hit', id: e.id, x: e.x, y: e.y, damage: finalDamage, crit });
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
function nearest(world: World, grid: SpatialHash<Enemy>, from: Body, range: number, visited?: Enemy[]): Enemy | undefined {
  const candidates = grid.query(from.x, from.y, range);
  const limit = range * range;
  // Up to four nearest-first attempts; blocked candidates are skipped.
  let skipped: Enemy[] | undefined;
  for (let attempt = 0; attempt < 4; attempt++) {
    let best: Enemy | undefined, bestD = limit;
    for (const e of candidates) {
      if (!active(e) || visited?.includes(e) || skipped?.includes(e)) continue;
      const d = (e.x - from.x) ** 2 + (e.y - from.y) ** 2;
      if (d < bestD || (d === bestD && (!best || e.id < best.id))) { bestD = d; best = e; }
    }
    if (!best) return undefined;
    if (!lineBlocked(world, from.x, from.y, best.x, best.y)) return best;
    (skipped ??= []).push(best);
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

  for (let slot = 0; slot < p.weapons.length; slot++) {
    const w = p.weapons[slot];
    w.cooldown = Math.max(0, w.cooldown - dt);
    if (w.cooldown > 1e-12 || p.hp <= 0 || !indexTargets()) continue;
    const def = WEAPONS[w.kind][w.tier];
    const target = nearest(world, grid, p, def.range);
    if (!target) continue;
    const haste = Math.max(0.01, p.stats.haste * (p.overclockTime > 0 ? 1.25 : 1));
    w.cooldown = def.cooldown / haste;
    const crit = Math.max(0, Math.min(1, p.stats.crit));
    const critical = crit > 0 && state.rng.next() < crit;
    const damage = def.damage * p.stats.damage * (critical ? 2 : 1);
    const dx = target.x - p.x, dy = target.y - p.y;
    const fireAngle = dx || dy ? Math.atan2(dy, dx) : Math.atan2(p.heading.y, p.heading.x);
    state.events?.push({ type: 'fire', weapon: w.kind, x: p.x, y: p.y, slot, angle: fireAngle });
    if (!def.speed) {
      let from: Body = p;
      let next: Enemy | undefined = target;
      const visited: Enemy[] = [];
      for (let i = 0; next && i <= def.chains; i++) {
        state.events?.push({ type: 'beam', weapon: w.kind, from: { x: from.x, y: from.y }, to: { x: next.x, y: next.y } });
        hit(state, next, damage, critical, def.slow, def.knockback, next.x - from.x, next.y - from.y);
        visited.push(next);
        from = next;
        if (i < def.chains) next = nearest(world, grid, from, def.range, visited);
      }
      continue;
    }
    const apPierce = relicBonus(p.relics, 'ap_ammo')?.pierce ?? 0;
    for (let i = 0; i < def.shots; i++) {
      const angle = fireAngle + (i - (def.shots - 1) / 2) * def.spread;
      const shot: CombatProjectile = {
        x: p.x, y: p.y, radius: 3,
        velocity: { x: Math.cos(angle) * def.speed, y: Math.sin(angle) * def.speed },
        damage, life: def.range / def.speed, pierce: def.pierce + apPierce,
        slow: def.slow, hostile: false, hit: [], crit: critical, knockback: def.knockback,
      };
      state.projectiles.push(shot);
    }
  }

  let kept = 0;
  for (const shot of state.projectiles as CombatProjectile[]) {
    if (shot.life <= 0) continue;
    const travel = Math.min(dt, shot.life);
    const dx = shot.velocity.x * travel, dy = shot.velocity.y * travel;
    if (shot.hostile) {
      if (impact(shot, dx, dy, p) !== Infinity) {
        damagePlayer(state, shot.damage, invulnerable);
        continue;
      }
      if (hitBarrel(state, shot, dx, dy)) continue;
    } else {
      if (hitBarrel(state, shot, dx, dy)) continue;
      if (indexTargets()) {
        const candidates = grid.query(shot.x + dx / 2, shot.y + dy / 2,
          Math.sqrt(dx * dx + dy * dy) / 2 + shot.radius);
        let spent = false;
        for (;;) {
          let first: Enemy | undefined;
          let time = Infinity;
          for (const e of candidates) {
            if (!active(e) || shot.hit.includes(e.id)) continue;
            const t = impact(shot, dx, dy, e);
            if (t < time || (t === time && first && e.id < first.id)) {
              time = t;
              first = e;
            }
          }
          if (!first) break;
          hit(state, first, shot.damage, shot.crit ?? false, shot.slow, shot.knockback ?? 0, shot.velocity.x, shot.velocity.y);
          shot.hit.push(first.id);
          if (shot.pierce === 0) { spent = true; break; }
          shot.pierce--;
        }
        if (spent) continue;
      }
    }
    shot.x += dx;
    shot.y += dy;
    shot.life -= travel;
    // Walls and the fence stop every shot; low cover stops enemy fire only.
    if (blocked(world, shot.x, shot.y, shot.radius * 0.5, shot.hostile)) {
      state.events?.push({ type: 'impact', x: shot.x - dx * 0.5, y: shot.y - dy * 0.5, hostile: shot.hostile });
      continue;
    }
    if (shot.life > 0) state.projectiles[kept++] = shot;
  }
  state.projectiles.length = kept;
  tickBarrels(state, dt);
  if (hasTargets) grid.clear();
}

function damageBarrel(state: GameState, barrel: Barrel, damage: number): void {
  if (barrel.exploded || barrel.hp <= 0) return;
  barrel.hp = Math.max(0, barrel.hp - damage);
  state.events?.push({ type: 'impact', x: barrel.x, y: barrel.y, hostile: false });
  if (barrel.hp <= 0 && barrel.fuse <= 0) barrel.fuse = BARREL_FUSE;
}

function hitBarrel(state: GameState, shot: CombatProjectile, dx: number, dy: number): boolean {
  const barrels = state.barrels;
  for (let i = 0; i < barrels.length; i++) {
    const b = barrels[i];
    if (b.exploded || b.hp <= 0) continue;
    const reach = b.radius + shot.radius + Math.abs(dx) + Math.abs(dy);
    if (Math.abs(shot.x - b.x) > reach || Math.abs(shot.y - b.y) > reach) continue;
    if (impact(shot, dx, dy, b) !== Infinity) {
      damageBarrel(state, b, shot.damage);
      return true;
    }
  }
  return false;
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
