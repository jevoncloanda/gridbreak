import { damagePlayer } from './combat';
import { BIOMES, biomeForWave, SECTOR_PROGRESSION, type BiomeId, type HazardConfig } from './data/biomes';
import type { Rect } from './data/structures';
import type { EnemyId, GameState, Vec } from './types';
import { DEFAULT_VIEW, hazardGroundClear, worldOf } from './world';
import { hash4 } from './worldgen';

export interface HazardPulse {
  readonly tiles: readonly Rect[];
  readonly activatesAt: number;
  readonly expiresAt: number;
}

export interface BiomeState {
  id: BiomeId;
  previous: BiomeId;
  elapsed: number;
  hazard: HazardPulse | null;
  nextHazardAt: number | null;
  pulseIndex: number;
  motion: Vec;
  acidExposure: number;
}

const SECTOR_EFFECTS_DURATION = Math.max(
  SECTOR_PROGRESSION.transitionDuration,
  SECTOR_PROGRESSION.toastDuration,
);

export function createBiomeState(): BiomeState {
  const id = biomeForWave(1);
  return {
    id,
    previous: id,
    elapsed: SECTOR_EFFECTS_DURATION,
    hazard: null,
    nextHazardAt: BIOMES[id].hazard?.firstPulseAt ?? null,
    pulseIndex: 0,
    motion: { x: 0, y: 0 },
    acidExposure: 0,
  };
}

export function beginBiomeWave(state: GameState): void {
  const biome = state.biome;
  const id = biomeForWave(state.wave);
  if (biome.id !== id) {
    biome.previous = biome.id;
    biome.id = id;
    biome.elapsed = 0;
  }
  biome.hazard = null;
  biome.nextHazardAt = BIOMES[id].hazard?.firstPulseAt ?? null;
  biome.pulseIndex = 0;
  biome.acidExposure = 0;
}

export function biomeBlend(biome: BiomeState): number {
  return Math.min(1, biome.elapsed / SECTOR_PROGRESSION.transitionDuration);
}

export function pickBiomeEnemy(biome: BiomeId, roster: readonly EnemyId[], roll: number): EnemyId {
  const weights = BIOMES[biome].enemyWeights;
  let total = 0;
  for (const kind of roster) total += weights[kind] ?? 1;
  if (total <= 0) return roster[Math.floor(roll * roster.length)];

  let remaining = roll * total;
  for (const kind of roster) {
    remaining -= weights[kind] ?? 1;
    if (remaining < 0) return kind;
  }
  return roster[roster.length - 1];
}

/** The renderer uses the same warning and active boundaries as the simulation. */
export function hazardPhase(pulse: HazardPulse, time: number): 'warning' | 'active' | 'expired' {
  if (time < pulse.activatesAt) return 'warning';
  if (time < pulse.expiresAt) return 'active';
  return 'expired';
}

function onHazard(x: number, y: number, pulse: HazardPulse, config: HazardConfig): boolean {
  for (const tile of pulse.tiles) {
    if (x < tile.x0 || x >= tile.x1 || y < tile.y0 || y >= tile.y1) continue;
    if (config.kind !== 'acid') return true;
    const dx = x - (tile.x0 + tile.x1) / 2;
    const dy = y - (tile.y0 + tile.y1) / 2;
    const radius = (tile.x1 - tile.x0) * config.radiusScale;
    if (dx * dx + dy * dy <= radius * radius) return true;
  }
  return false;
}

/** Ice carries the player's last resolved movement, bounded by regular running speed. */
export function biomeIceMotion(
  state: GameState,
  move: Vec,
  speed: number,
  time: number,
  dt: number,
): Vec | undefined {
  const { motion, id, hazard } = state.biome;
  const config = BIOMES[id].hazard;
  const { x, y, velocity } = state.player;
  if (config?.kind !== 'ice' || !hazard || hazardPhase(hazard, time) !== 'active'
    || !onHazard(x, y, hazard, config)) return;

  const vx = velocity?.x ?? 0;
  const vy = velocity?.y ?? 0;
  const speedSquared = vx * vx + vy * vy;
  const carry = speedSquared > speed * speed ? speed / Math.sqrt(speedSquared) : 1;
  const grip = 1 - Math.exp(-config.traction * dt);
  const targetSpeed = speed * config.speedScale;
  motion.x = vx * carry * (1 - grip) + move.x * targetSpeed * grip;
  motion.y = vy * carry * (1 - grip) + move.y * targetSpeed * grip;
  return motion;
}

export function applyBiomeDamage(state: GameState, time: number, dash: number): void {
  const biome = state.biome;
  const pulse = biome.hazard;
  const config = BIOMES[biome.id].hazard;
  if (!pulse || !config || config.kind === 'ice' || hazardPhase(pulse, time) !== 'active') return;
  if (!onHazard(state.player.x, state.player.y, pulse, config)) {
    biome.acidExposure = 0;
    return;
  }
  const exposure = Math.min(state.time, pulse.expiresAt) - (time + dash);
  if (exposure <= 1e-9) return;
  if (config.kind === 'burn') {
    damagePlayer(state, config.damagePerSecond * exposure);
    return;
  }

  // Invulnerable time does not charge up a corrosive tick. Leaving the pool resets contact.
  biome.acidExposure += exposure;
  const ticks = Math.floor((biome.acidExposure + 1e-9) / config.damageInterval);
  if (ticks > 0) {
    biome.acidExposure = Math.max(0, biome.acidExposure - ticks * config.damageInterval);
    damagePlayer(state, config.damagePerTick * ticks);
  }
}

export function advanceBiome(state: GameState, dt: number): void {
  const biome = state.biome;
  if (biome.elapsed < SECTOR_EFFECTS_DURATION) {
    biome.elapsed = Math.min(SECTOR_EFFECTS_DURATION, biome.elapsed + dt);
  }
  if (biome.hazard) {
    if (hazardPhase(biome.hazard, state.time) !== 'expired') return;
    biome.hazard = null;
    biome.acidExposure = 0;
  }
  if (biome.nextHazardAt === null || state.time < biome.nextHazardAt) return;

  const config = BIOMES[biome.id];
  const hazard = config.hazard;
  if (!hazard) return;
  const tiles = pickHazardTiles(state, hazard, config.grid.cellSize, biome.pulseIndex);
  biome.pulseIndex++;
  biome.nextHazardAt = state.time + hazard.interval;
  if (tiles.length) {
    const activatesAt = state.time + hazard.warningDuration;
    biome.hazard = { tiles, activatesAt, expiresAt: activatesAt + hazard.activeDuration };
  }
}

function pickHazardTiles(
  state: GameState,
  config: HazardConfig,
  size: number,
  pulseIndex: number,
): Rect[] {
  const { x, y } = state.player;
  const view = state.view ?? DEFAULT_VIEW;
  const range = size * config.rangeInTiles;
  const halfWidth = Math.min(range, view.halfWidth);
  const halfHeight = Math.min(range, view.halfHeight);
  const firstCol = Math.ceil((x - halfWidth) / size);
  const lastCol = Math.floor((x + halfWidth) / size) - 1;
  const firstRow = Math.ceil((y - halfHeight) / size);
  const lastRow = Math.floor((y + halfHeight) / size) - 1;
  const playerCol = Math.floor(x / size);
  const playerRow = Math.floor(y / size);
  const candidates: { col: number; row: number; priority: number }[] = [];
  const waveSalt = hash4(state.worldSeed, state.wave, pulseIndex) * 0x100000000;

  for (let row = firstRow; row <= lastRow; row++) {
    for (let col = firstCol; col <= lastCol; col++) {
      if (col === playerCol && row === playerRow) continue;
      candidates.push({ col, row, priority: hash4(waveSalt, col, row) });
    }
  }
  candidates.sort((a, b) => a.priority - b.priority);

  const tiles: Rect[] = [];
  const world = worldOf(state);
  for (const { col, row } of candidates) {
    const tile = { x0: col * size, y0: row * size, x1: (col + 1) * size, y1: (row + 1) * size };
    if (!hazardGroundClear(state, world, tile)) continue;
    tiles.push(tile);
    if (tiles.length >= config.tilesPerPulse) break;
  }
  return tiles;
}
