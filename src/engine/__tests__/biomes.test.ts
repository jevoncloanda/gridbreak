import { expect, it } from 'vitest';
import { biomeBlend, hazardPhase, pickBiomeEnemy } from '../biomes';
import { BIOMES, biomeForWave, SECTOR_PROGRESSION } from '../data/biomes';
import { ENEMIES } from '../data/enemies';
import { leaveShop } from '../shop';
import { createGame, step } from '../sim';
import type { GameState } from '../types';

const still = { move: { x: 0, y: 0 } };
const right = { move: { x: 1, y: 0 } };

function startWave(state: GameState, wave: number): void {
  state.wave = wave - 1;
  state.phase = 'shop';
  expect(leaveShop(state)).toBe(true);
  state.spawnClock = 100;
}

function centerOnFirstTile(state: GameState): void {
  const tile = state.biome.hazard!.tiles[0];
  state.player.x = (tile.x0 + tile.x1) / 2;
  state.player.y = (tile.y0 + tile.y1) / 2;
}

it('provides valid palette, grid, ambient, hazard and spawn settings for all four biomes', () => {
  expect(Object.keys(BIOMES)).toEqual(['core', 'cryo', 'thermal', 'toxic']);
  for (const config of Object.values(BIOMES)) {
    expect(config.palette.floorTint).toHaveLength(3);
    for (const channel of config.palette.floorTint) {
      expect(Number.isInteger(channel) && channel >= 0 && channel <= 255).toBe(true);
    }
    expect(config.palette.accent).toMatch(/^#[\da-f]{6}$/i);
    for (const opacity of [config.palette.tintOpacity, config.grid.opacity, config.ambient.opacity]) {
      expect(opacity >= 0 && opacity <= 1).toBe(true);
    }
    expect(config.grid.cellSize).toBeGreaterThan(0);
    expect(config.grid.color).toMatch(/^#[\da-f]{6}$/i);
    expect(config.ambient.color).toMatch(/^#[\da-f]{6}$/i);
    const hazard = config.hazard;
    if (hazard) {
      expect(hazard.warningDuration).toBeGreaterThan(0);
      expect(hazard.activeDuration).toBeGreaterThan(0);
      expect(hazard.interval).toBeGreaterThan(hazard.warningDuration + hazard.activeDuration);
      expect(hazard.tilesPerPulse).toBeGreaterThan(0);
      expect(hazard.warningColor).toMatch(/^#[\da-f]{6}$/i);
      expect(hazard.activeColor).toMatch(/^#[\da-f]{6}$/i);
    }
    for (const [kind, weight] of Object.entries(config.enemyWeights)) {
      expect(ENEMIES).toHaveProperty(kind);
      expect(Number.isFinite(weight) && weight > 0).toBe(true);
    }
  }
  expect(BIOMES.core.hazard).toBeNull();
  expect(BIOMES.cryo.hazard?.kind).toBe('ice');
  expect(BIOMES.thermal.hazard?.kind).toBe('burn');
  expect(BIOMES.toxic.hazard?.kind).toBe('acid');
});

it('keeps Wave 10 on Core and cycles every three waves across campaign and Endless', () => {
  const order = Array.from({ length: 26 }, (_, index) => biomeForWave(index + 1));
  expect(order).toEqual([
    'core', 'core', 'core', 'cryo', 'cryo', 'cryo', 'thermal', 'thermal', 'thermal', 'core',
    'toxic', 'toxic', 'toxic', 'core', 'core', 'core', 'cryo', 'cryo', 'cryo',
    'thermal', 'thermal', 'thermal', 'toxic', 'toxic', 'toxic', 'core',
  ]);
});

it('starts a blend on sector changes and preserves it across waves within the sector', () => {
  const state = createGame();
  expect(biomeBlend(state.biome)).toBe(1);
  startWave(state, 4);
  expect(state.biome).toMatchObject({ previous: 'core', id: 'cryo', elapsed: 0, hazard: null });
  const halfTransition = SECTOR_PROGRESSION.transitionDuration / 2;
  step(state, still, halfTransition);
  expect(biomeBlend(state.biome)).toBe(0.5);
  startWave(state, 5);
  expect(biomeBlend(state.biome)).toBe(0.5);
  step(state, still, halfTransition);
  expect(biomeBlend(state.biome)).toBe(1);
  startWave(state, 7);
  expect(state.biome).toMatchObject({ previous: 'cryo', id: 'thermal', elapsed: 0, hazard: null });
  step(state, still, SECTOR_PROGRESSION.transitionDuration);
  startWave(state, 10);
  expect(state.biome).toMatchObject({ previous: 'thermal', id: 'core', elapsed: 0 });
  step(state, still, SECTOR_PROGRESSION.transitionDuration);
  startWave(state, 11);
  expect(state.biome).toMatchObject({ previous: 'core', id: 'toxic', elapsed: 0 });
  expect(SECTOR_PROGRESSION.transitionDuration).toBe(1.5);
  for (const expected of [1 / 3, 2 / 3, 1]) {
    step(state, still, 0.5);
    expect(biomeBlend(state.biome)).toBeCloseTo(expected);
  }
});

it('reweights only the roster provided by the wave and preserves duplicate entries', () => {
  const early = ['swarmer', 'brute'] as const;
  expect(pickBiomeEnemy('core', early, 0.48)).toBe('swarmer');
  expect(pickBiomeEnemy('cryo', early, 0.48)).toBe('brute');
  expect(pickBiomeEnemy('thermal', early, 0.52)).toBe('swarmer');
  expect(pickBiomeEnemy('core', ['swarmer', 'swarmer', 'brute'], 0.65)).toBe('swarmer');
  expect(pickBiomeEnemy('thermal', ['spitter'], 0.99)).toBe('spitter');
  expect(pickBiomeEnemy('core', ['spitter', 'brute'], 0.51)).toBe('brute');
  expect(pickBiomeEnemy('toxic', ['spitter', 'brute'], 0.51)).toBe('spitter');
  expect(pickBiomeEnemy('toxic', ['shielder', 'marksman'], 0.99)).toBe('marksman');
});

it('warns on aligned tiles before burning, respects dash, and clears hazards between waves', () => {
  const state = createGame(3);
  startWave(state, 7);
  const config = BIOMES.thermal.hazard!;
  if (config.kind !== 'burn') throw new Error('Expected the Thermal burn hazard');
  step(state, still, config.firstPulseAt);
  const pulse = state.biome.hazard!;
  const { cellSize } = BIOMES.thermal.grid;
  const playerTileX = Math.floor(state.player.x / cellSize) * cellSize;
  const playerTileY = Math.floor(state.player.y / cellSize) * cellSize;
  expect(pulse.tiles).toHaveLength(config.tilesPerPulse);
  for (const tile of pulse.tiles) {
    expect(tile.x0 === playerTileX && tile.y0 === playerTileY).toBe(false);
    expect(tile.x0 / cellSize).toBe(Math.round(tile.x0 / cellSize));
    expect(tile.y0 / cellSize).toBe(Math.round(tile.y0 / cellSize));
    expect(tile.x1 - tile.x0).toBe(cellSize);
    expect(tile.y1 - tile.y0).toBe(cellSize);
  }

  centerOnFirstTile(state);
  expect(hazardPhase(pulse, state.time)).toBe('warning');
  step(state, still, config.warningDuration);
  expect(state.player.hp).toBe(100);
  expect(hazardPhase(pulse, state.time)).toBe('active');
  step(state, still, 0.1);
  expect(state.player.hp).toBeCloseTo(100 - config.damagePerSecond * 0.1);
  const health = state.player.hp;
  step(state, { ...still, dash: true }, 0.02);
  expect(state.player.hp).toBe(health);

  state.time = pulse.expiresAt;
  step(state, still, 0.01);
  expect(state.player.hp).toBe(health);
  expect(state.biome.hazard).toBeNull();
  state.time = state.biome.nextHazardAt!;
  step(state, still, 0.01);
  expect(state.biome.hazard).not.toBeNull();
  state.waveDurationOverride = state.time;
  step(state, still, 0.01);
  expect(state.phase).toBe('shop');
  expect(state.biome.hazard).toBeNull();
});

it('warns before accumulating acid contact and pauses damage accumulation during Dash i-frames', () => {
  const state = createGame(3);
  startWave(state, 11);
  const config = BIOMES.toxic.hazard;
  if (config?.kind !== 'acid') throw new Error('Expected the Toxic acid hazard');
  step(state, still, config.firstPulseAt);
  const pulse = state.biome.hazard!;
  centerOnFirstTile(state);
  expect(hazardPhase(pulse, state.time)).toBe('warning');
  step(state, still, config.warningDuration);
  expect(state.player.hp).toBe(100);
  expect(state.biome.acidExposure).toBe(0);

  const tile = pulse.tiles[0];
  state.player.x = tile.x0 + 2;
  state.player.y = tile.y0 + 2;
  step(state, still, config.damageInterval);
  expect(state.player.hp).toBe(100);

  centerOnFirstTile(state);
  step(state, still, config.damageInterval);
  const corrodedHp = 100 - config.damagePerTick;
  expect(state.player.hp).toBe(corrodedHp);
  step(state, still, config.damageInterval - 0.02);
  expect(state.player.hp).toBe(corrodedHp);
  const exposure = state.biome.acidExposure;
  state.player.x -= 20;
  step(state, { ...still, dash: true }, 0.04);
  expect(state.player.x).toBeLessThan((tile.x0 + tile.x1) / 2 + config.radiusScale * (tile.x1 - tile.x0));
  expect(state.player.hp).toBe(corrodedHp);
  expect(state.biome.acidExposure).toBeCloseTo(exposure);
});

it('applies ice drag and momentum only after the tile has been warned', () => {
  const state = createGame(3);
  startWave(state, 4);
  const config = BIOMES.cryo.hazard!;
  step(state, still, config.firstPulseAt);
  const pulse = state.biome.hazard!;
  centerOnFirstTile(state);
  const start = state.player.x;
  const dt = 0.05;
  const fullStride = state.player.stats.speed * dt;
  step(state, right, dt);
  expect(state.player.x - start).toBeCloseTo(fullStride);
  step(state, still, config.warningDuration - dt);
  expect(state.player.x - start).toBeCloseTo(fullStride);

  centerOnFirstTile(state);
  const activeStart = state.player.x;
  step(state, right, dt);
  const stride = state.player.x - activeStart;
  expect(stride).toBeGreaterThan(0);
  expect(stride).toBeLessThan(fullStride);
  const slidingFrom = state.player.x;
  step(state, still, dt);
  expect(state.player.x).toBeGreaterThan(slidingFrom);
  expect(state.player.hp).toBe(100);

  state.time = pulse.expiresAt;
  const expiredAt = state.player.x;
  step(state, still, dt);
  expect(state.player.x).toBe(expiredAt);
});
