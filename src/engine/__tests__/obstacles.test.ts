import { describe, expect, it } from 'vitest';
import { runBot } from '../bot';
import { OBSTACLES, SPAWN_CLEARANCE } from '../data/obstacles';
import { ENEMIES } from '../data/enemies';
import { obstacleDistance, resolveObstacles } from '../obstacles';
import { ARENA, createGame, FIXED_DT, step } from '../sim';
import type { Enemy, GameState } from '../types';

const still = { move: { x: 0, y: 0 } };
const APEX_DIAMETER = ENEMIES.apex.radius * 2;

/** Gap between two obstacles, measured by sampling one outline against the other's distance field. */
function gap(a: typeof OBSTACLES[number], b: typeof OBSTACLES[number]): number {
  let best = Infinity;
  for (let i = 0; i < 360; i++) {
    const t = i / 360 * Math.PI * 2;
    const [x, y] = a.kind === 'pillar'
      ? [a.x + Math.cos(t) * a.radius, a.y + Math.sin(t) * a.radius]
      : [a.x + Math.max(-1, Math.min(1, Math.cos(t) * 1.5)) * a.width / 2, a.y + Math.max(-1, Math.min(1, Math.sin(t) * 1.5)) * a.height / 2];
    best = Math.min(best, obstacleDistance(b, x, y));
  }
  return best;
}

function enemy(state: GameState, x: number, y: number): Enemy {
  const def = ENEMIES.brute;
  const e: Enemy = { id: state.nextId++, kind: 'brute', x, y, radius: def.radius, hp: 1e6, damage: 0, speed: def.speed,
    spawnTime: 0, slow: 0, impulse: { x: 0, y: 0 }, actionTime: 9, chargeTell: 0, chargeTime: 0, chargeHeading: { x: 0, y: 0 } };
  state.enemies.push(e);
  return e;
}

describe('arena obstacles', () => {
  it('keeps spawn points, walls and every gap clear', () => {
    for (const o of OBSTACLES) {
      expect(obstacleDistance(o, 800, 600)).toBeGreaterThanOrEqual(SPAWN_CLEARANCE);
      expect(obstacleDistance(o, 800, 200)).toBeGreaterThanOrEqual(SPAWN_CLEARANCE);
      for (const [x, y] of [[o.x, 0], [o.x, ARENA.height], [0, o.y], [ARENA.width, o.y]]) {
        expect(obstacleDistance(o, x, y)).toBeGreaterThanOrEqual(200);
      }
    }
    for (let i = 0; i < OBSTACLES.length; i++) for (let j = i + 1; j < OBSTACLES.length; j++) {
      expect(gap(OBSTACLES[i], OBSTACLES[j])).toBeGreaterThan(APEX_DIAMETER * 2.5);
    }
  });

  it('pushes bodies out of pillars and out of the nearest block face', () => {
    const [pillar] = OBSTACLES;
    const body = { x: pillar.x + 1, y: pillar.y, radius: 14 };
    expect(resolveObstacles(body)).toBe(true);
    expect(body.x).toBeCloseTo(pillar.x + 30 + 14);
    const block = OBSTACLES.find(o => o.kind === 'block' && o.width < o.height)!;
    const inside = { x: block.x + 5, y: block.y, radius: 14 };
    resolveObstacles(inside);
    expect(obstacleDistance(block, inside.x, inside.y)).toBeCloseTo(14);
  });

  it('stops the player at cover without trapping them', () => {
    const s = createGame();
    s.player.weapons = [];
    const block = OBSTACLES.find(o => o.kind === 'block' && o.width > o.height)!;
    s.player.x = block.x; s.player.y = block.y - 80;
    for (let t = 0; t < 1 / FIXED_DT; t++) step(s, { move: { x: 0, y: 1 } });
    expect(obstacleDistance(block, s.player.x, s.player.y)).toBeGreaterThanOrEqual(s.player.radius - 1e-6);
    for (let t = 0; t < 1 / FIXED_DT; t++) step(s, { move: { x: 1, y: 0 } });
    for (let t = 0; t < 1.2 / FIXED_DT; t++) step(s, { move: { x: 0, y: 1 } });
    expect(s.player.y).toBeGreaterThan(block.y + 22);
  });

  it('steers a dead-on enemy around a block instead of soft-locking', () => {
    const s = createGame(1, 999);
    s.player.weapons = [];
    s.player.stats.maxHp = s.player.hp = 1e9;
    const block = OBSTACLES.find(o => o.kind === 'block' && o.width > o.height)!;
    s.player.x = block.x; s.player.y = block.y + 90;
    const brute = enemy(s, block.x, block.y - 90);
    s.spawnClock = 1e9;
    for (let t = 0; t < 6 / FIXED_DT; t++) {
      s.player.x = block.x; s.player.y = block.y + 90;
      step(s, still);
    }
    expect(Math.hypot(brute.x - s.player.x, brute.y - s.player.y)).toBeLessThan(brute.radius + s.player.radius + 4);
  });

  it('blocks hostile shots but lets player shots fly over cover', () => {
    const s = createGame(1, 999);
    s.spawnClock = 1e9;
    const [pillar] = OBSTACLES;
    const shot = (hostile: boolean) => ({ x: pillar.x - 50, y: pillar.y, radius: 6, velocity: { x: 290, y: 0 },
      damage: 1, life: 2, pierce: 0, slow: 0, hostile, hit: [] as number[] });
    s.projectiles.push(shot(true), shot(false));
    for (let t = 0; t < 0.3 / FIXED_DT; t++) step(s, still);
    expect(s.projectiles.filter(p => p.hostile)).toHaveLength(0);
    expect(s.projectiles.filter(p => !p.hostile)).toHaveLength(1);
  });

  it('never leaves a body inside cover across bot campaigns on both difficulties', () => {
    for (const difficulty of ['standard', 'hardcore'] as const) for (let seed = 1; seed <= 6; seed++) {
      runBot(seed, (state, tick) => {
        const bodies = [state.player, ...state.enemies.filter(e => e.hp > 0)];
        for (const body of bodies) for (const o of OBSTACLES) {
          if (obstacleDistance(o, body.x, body.y) < body.radius - 0.5) {
            throw new Error(`${difficulty} seed ${seed} tick ${tick}: body inside ${o.kind} at ${body.x.toFixed(1)},${body.y.toFixed(1)}`);
          }
        }
      }, { difficulty });
    }
  }, 20_000);
});
