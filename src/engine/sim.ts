import { mulberry32 } from './rng';
import { SpatialHash } from './spatial';
import type { Body, Enemy, GameState, InputSnapshot, Vec } from './types';
export const ARENA = { width: 1600, height: 1200 } as const;
export const FIXED_DT = 1 / 60;
export const DASH_DURATION = 0.18;
export const DASH_COOLDOWN = 2.5;
export function createGame(seed = 1): GameState {
  return { rng: mulberry32(seed), player: { x: 800, y: 600, radius: 14, hp: 100,
    stats: { maxHp: 100, speed: 240, armor: 0, dodge: 0, crit: 0.05, damage: 1, haste: 1, regen: 0 },
    dashTime: 0, dashCooldown: 0, heading: { x: 1, y: 0 }, weapons: [{ kind: 'pulse', tier: 1, cooldown: 0 }], scrap: 0, xp: 0, level: 1 },
    enemies: [], projectiles: [], gems: [], shop: { slots: [], locked: false, rerolls: 0, picks: [], pendingLevels: 0 },
    phase: 'wave', wave: 1, time: 0, spawnClock: 0, nextId: 1, won: false };
}
export function clampBody(b: Body): void {
  b.x = Math.max(b.radius, Math.min(ARENA.width - b.radius, b.x));
  b.y = Math.max(b.radius, Math.min(ARENA.height - b.radius, b.y));
}
export function direction(x: number, y: number): Vec {
  const n = Math.sqrt(x * x + y * y);
  return n ? { x: x / n, y: y / n } : { x: 0, y: 0 };
}
const grid = new SpatialHash<Enemy>();
/** Advance one fixed tick in place. */
export function step(state: GameState, input: InputSnapshot, dt = FIXED_DT): void {
  if (state.phase !== 'wave' || !Number.isFinite(dt) || dt <= 0) return;
  state.time += dt;
  const p = state.player;
  const length = Math.sqrt(input.move.x ** 2 + input.move.y ** 2);
  const move = length > 1 ? direction(input.move.x, input.move.y) : input.move;
  if (p.dashTime === 0 && length) p.heading = direction(move.x, move.y);
  if (input.dash && p.dashCooldown === 0) { p.dashTime = DASH_DURATION; p.dashCooldown = DASH_COOLDOWN; }
  const dash = Math.min(dt, p.dashTime);
  p.x += p.heading.x * 830 * dash + move.x * p.stats.speed * (dt - dash);
  p.y += p.heading.y * 830 * dash + move.y * p.stats.speed * (dt - dash);
  clampBody(p);
  grid.clear();
  for (const e of state.enemies) if (e.spawnTime <= 0 && e.hp > 0) grid.insert(e);
  for (const e of grid.query(p.x, p.y, p.radius)) {
    const dx = p.x - e.x, dy = p.y - e.y, distance = Math.sqrt(dx * dx + dy * dy);
    const overlap = p.radius + e.radius - distance;
    if (overlap <= 0) continue;
    p.x += (distance ? dx / distance : 1) * overlap;
    p.y += (distance ? dy / distance : 0) * overlap;
    if (!dash) p.hp = Math.max(0, p.hp - e.damage * dt);
    clampBody(p);
  }
  p.dashTime = Math.max(0, p.dashTime - dt - 1e-12);
  p.dashCooldown = Math.max(0, p.dashCooldown - dt - 1e-12);
  if (!p.hp) state.phase = 'dead';
}
