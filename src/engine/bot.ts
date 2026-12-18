import { createGame, direction, FIXED_DT, step, type RunSetup } from './sim';
import { buyOffer, chooseUpgrade, leaveShop, overchargeCost, overchargeWeapon, repairHull } from './shop';
import type { GameState, InputSnapshot } from './types';
export function botInput(s: GameState): InputSnapshot {
  const p = s.player;
  let nearest = 105 ** 2, dx = 0, dy = 0;
  for (const e of s.enemies) {
    if (e.spawnTime > 0) continue;
    const x = p.x - e.x, y = p.y - e.y, d2 = x * x + y * y;
    if (d2 < nearest) { nearest = d2; dx = x; dy = y; }
  }
  let move = direction(dx, dy);
  const boss = s.wave === 10 && !s.bossDefeated ? s.enemies.find(e => e.kind === 'apex') : undefined;
  if (!dx && !dy && boss) {
    const x = boss.x - p.x, y = boss.y - p.y;
    move = x * x + y * y > 195 ** 2 ? direction(x, y) : direction(-y, x);
  } else if (!dx && !dy) {
    move = direction(800 - p.x, 600 - p.y);
  }
  if (nearest < 105 ** 2) {
    if (p.x < 100 && move.x < 0 || p.x > 1500 && move.x > 0) move.x *= -0.4;
    if (p.y < 100 && move.y < 0 || p.y > 1100 && move.y > 0) move.y *= -0.4;
  }
  return { move, dash: nearest < 34 ** 2 };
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
  for (let tick = 0; tick < 60 * 300; tick++) {
    if (s.phase === 'shop') botShop(s);
    if (tick % 6 === 0) input = botInput(s);
    step(s, input, FIXED_DT);
    observe?.(s, tick);
    if (s.phase === 'dead' || s.phase === 'victory') return s;
  }
  throw new Error(`Bot run did not terminate (seed ${seed}, wave ${s.wave})`);
}
