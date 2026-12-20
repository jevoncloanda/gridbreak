import { CAMPAIGN_TIME_LIMIT } from './data/waves';
import { createGame, direction, FIXED_DT, step, type RunSetup } from './sim';
import { buyOffer, chooseUpgrade, leaveShop, overchargeCost, overchargeWeapon, repairHull } from './shop';
import { blocked, worldOf } from './world';
import type { GameState, InputSnapshot, Vec } from './types';

const PROBE = 46, FAR_PROBE = 140;
/**
 * Rotates a desired direction to the nearest of 16 headings that is clear, preferring
 * headings that stay open further out so the bot doesn't flee into a corner.
 */
function steer(s: GameState, want: Vec): Vec {
  const p = s.player;
  if (!want.x && !want.y) return want;
  const base = Math.atan2(want.y, want.x);
  const world = worldOf(s);
  let fallback: Vec | undefined;
  for (let k = 0; k < 16; k++) {
    const a = base + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI / 8;
    const dx = Math.cos(a), dy = Math.sin(a);
    if (blocked(world, p.x + dx * PROBE, p.y + dy * PROBE, p.radius + 2, true, s, true)) continue;
    if (k <= 6 && !blocked(world, p.x + dx * FAR_PROBE, p.y + dy * FAR_PROBE, p.radius + 2, true, s, true)) return { x: dx, y: dy };
    fallback ??= { x: dx, y: dy };
  }
  return fallback ?? want;
}

export function botInput(s: GameState): InputSnapshot {
  const p = s.player;
  // Flee the sum of nearby threats, weighted toward the closest, with tactical biases.
  let nearest = Infinity, dx = 0, dy = 0, urgentDash = false;
  for (const e of s.enemies) {
    if (e.spawnTime > 0) continue;
    const x = p.x - e.x, y = p.y - e.y, d2 = x * x + y * y;
    nearest = Math.min(nearest, d2);
    // Dodge active Marksman laser sightlines by stepping perpendicular to the beam.
    if (e.kind === 'marksman' && (e.laserTime ?? 0) > 0 && e.laserHeading) {
      const lx = e.laserHeading.x, ly = e.laserHeading.y;
      const along = x * lx + y * ly;
      if (along > 0 && along < 520) {
        const perp = x * -ly + y * lx;
        if (Math.abs(perp) < 38) {
          const side = perp >= 0 ? 1 : -1;
          dx += -ly * side * 0.08;
          dy += lx * side * 0.08;
          if ((e.laserTime ?? 0) < 0.3 && Math.abs(perp) < 22) urgentDash = true;
        }
      }
    }
    const threatRange = e.kind === 'bomber' ? 185 : 150;
    if (d2 > threatRange * threatRange) continue;
    const w = (e.kind === 'bomber' ? 1.8 : 1) / Math.max(1, d2);
    dx += x * w; dy += y * w;
    // Slight flanking bias around Riot Shielders to get past their frontal arc.
    if (e.kind === 'shielder' && d2 > 50 ** 2) {
      dx += -y * w * 0.45;
      dy += x * w * 0.45;
    }
  }
  // Evade active grenade / mortar impact rings.
  for (const h of s.hazards) {
    if (h.kind !== 'grenade' && h.kind !== 'mortar') continue;
    const x = p.x - h.x, y = p.y - h.y, d2 = x * x + y * y;
    const avoidR = h.radius + 24;
    if (d2 < avoidR * avoidR) {
      const d = Math.hypot(x, y) || 1;
      dx += (x / d) * 0.14;
      dy += (y / d) * 0.14;
      if (h.timer < 0.35 && d2 < h.radius * h.radius) urgentDash = true;
    }
  }
  let move = direction(dx, dy);
  const boss = s.wave % 5 === 0 && s.wave >= 10 && !s.bossDefeated ? s.enemies.find(e => e.kind === 'apex' && e.spawnTime <= 0) : undefined;
  if (!dx && !dy && s.pickups.length && nearest > 95 ** 2) {
    // Opportunistically step toward nearby Medkits when below 60% HP, or Overclock/Caches/Relics when safe.
    const wantHeal = p.hp < p.stats.maxHp * 0.6;
    let bestD = Infinity, targetX = 0, targetY = 0;
    for (const item of s.pickups) {
      const range = wantHeal && (item.kind === 'medkit' || item.kind === 'supply_crate') ? 420 : 240;
      if (!wantHeal && item.kind === 'medkit') continue;
      const d2 = (item.x - p.x) ** 2 + (item.y - p.y) ** 2;
      if (d2 < range * range && d2 < bestD) { bestD = d2; targetX = item.x; targetY = item.y; }
    }
    if (bestD < Infinity) move = direction(targetX - p.x, targetY - p.y);
  }
  if (!move.x && !move.y && boss) {
    // Close to firing range of the boss, then strafe around it.
    const x = boss.x - p.x, y = boss.y - p.y;
    move = x * x + y * y > 220 ** 2 ? direction(x, y) : direction(-y, x);
  } else if (!move.x && !move.y) {
    // Drift back toward the open street around the start point; the boss comes to us.
    const home = worldOf(s).start, x = home.x - p.x, y = home.y - p.y;
    move = x * x + y * y > 60 ** 2 ? direction(x, y) : { x: 0, y: 0 };
  }
  return { move: steer(s, move), dash: urgentDash || nearest < 34 ** 2 };
}
export function botShop(s: GameState): void {
  while (s.shop.picks.length && chooseUpgrade(s, 0)) { /* resolve each earned level */ }
  while (s.player.hp < s.player.stats.maxHp * 0.7 && repairHull(s)) { /* patch up before shopping */ }
  for (const kind of ['weapon', 'item']) for (let i = 0; i < s.shop.slots.length; i++) {
    if (s.shop.slots[i]?.kind === kind) buyOffer(s, i);
  }
  // Spend what is left on the cheapest overcharge, like a player sinking surplus Scrap.
  for (;;) {
    let best = -1, cost = Infinity;
    s.player.weapons.forEach((_, i) => {
      const c = overchargeCost(s, i);
      if (c !== null && c < cost) { cost = c; best = i; }
    });
    if (best < 0 || !overchargeWeapon(s, best)) break;
  }
  if (!leaveShop(s)) throw new Error('Bot failed to leave shop');
}
export function runBot(seed: number, observe?: (state: GameState, tick: number) => void, setup?: RunSetup): GameState {
  const s = createGame(seed, undefined, setup);
  let input: InputSnapshot = { move: { x: 0, y: 0 } };
  for (let tick = 0; tick < Math.ceil(CAMPAIGN_TIME_LIMIT / FIXED_DT); tick++) {
    if (s.phase === 'shop') botShop(s);
    if (tick % 6 === 0) input = botInput(s);
    step(s, input, FIXED_DT);
    observe?.(s, tick);
    if (s.phase === 'dead' || s.phase === 'victory') return s;
  }
  throw new Error(`Bot run did not terminate (seed ${seed}, wave ${s.wave})`);
}
