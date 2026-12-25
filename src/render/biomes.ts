import { biomeBlend, hazardPhase } from '../engine/biomes';
import {
  BIOMES, HAZARD_MARKER, SECTOR_PROGRESSION,
  type AmbientProfile, type BiomeId, type GridStyle, type Rgb,
} from '../engine/data/biomes';
import type { Rect } from '../engine/data/structures';
import type { GameState } from '../engine/types';
import { hash4 } from '../engine/worldgen';

type Context = CanvasRenderingContext2D;
const TAU = 2 * Math.PI;
const TINT_STEPS = Math.round(SECTOR_PROGRESSION.transitionDuration * 60);
const WARNING_DASH = [6, 4];
const NO_DASH: number[] = [];
const lerp = (from: number, to: number, t: number) => from + (to - from) * t;
const wrap = (position: number, length: number) => ((position % length) + length) % length;

function mixColor(from: Rgb, to: Rgb, t: number): string {
  const red = Math.round(lerp(from[0], to[0], t));
  const green = Math.round(lerp(from[1], to[1], t));
  const blue = Math.round(lerp(from[2], to[2], t));
  return `rgb(${red}, ${green}, ${blue})`;
}

// Prepare one color per simulation tick of the fade. Canvas receives cached strings.
const tintColors = new Map<BiomeId, Map<BiomeId, string[]>>();
for (const from of SECTOR_PROGRESSION.order) {
  const destinations = new Map<BiomeId, string[]>();
  for (const to of SECTOR_PROGRESSION.order) {
    const source = BIOMES[from].palette.floorTint;
    const target = BIOMES[to].palette.floorTint;
    destinations.set(to, Array.from({ length: TINT_STEPS + 1 }, (_, index) =>
      mixColor(source, target, index / TINT_STEPS)));
  }
  tintColors.set(from, destinations);
}

/** Tint the cached terrain once per frame so a sector change never needs a fresh chunk bake. */
export function drawBiomeAtmosphere(ctx: Context, state: GameState, view: Rect, time: number): number {
  const { biome, worldSeed } = state;
  const current = BIOMES[biome.id];
  const previous = BIOMES[biome.previous];
  const blend = biomeBlend(biome);
  const opacity = lerp(previous.palette.tintOpacity, current.palette.tintOpacity, blend);
  if (!opacity && !current.grid.opacity && !current.ambient.count) return 0;

  ctx.save();
  try {
    ctx.globalAlpha = opacity;
    const tint = tintColors.get(biome.previous)!.get(biome.id)!;
    ctx.fillStyle = tint[Math.round(blend * TINT_STEPS)];
    ctx.fillRect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0);

    if (biome.id !== biome.previous && blend < 1) {
      drawGrid(ctx, previous.grid, view, 1 - blend);
      drawAmbient(ctx, previous.ambient, view, time, worldSeed, 1 - blend);
    }
    drawGrid(ctx, current.grid, view, blend);
    drawAmbient(ctx, current.ambient, view, time, worldSeed, blend);
  } finally {
    ctx.restore();
  }
  return opacity;
}

function drawGrid(ctx: Context, grid: GridStyle, view: Rect, weight: number): void {
  const alpha = grid.opacity * weight;
  if (!alpha) return;
  const { cellSize } = grid;
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = grid.color;
  ctx.lineWidth = grid.width;
  ctx.beginPath();
  for (let x = Math.ceil(view.x0 / cellSize) * cellSize; x < view.x1; x += cellSize) {
    ctx.moveTo(x, view.y0);
    ctx.lineTo(x, view.y1);
  }
  for (let y = Math.ceil(view.y0 / cellSize) * cellSize; y < view.y1; y += cellSize) {
    ctx.moveTo(view.x0, y);
    ctx.lineTo(view.x1, y);
  }
  ctx.stroke();
}

function drawAmbient(
  ctx: Context,
  profile: AmbientProfile,
  view: Rect,
  time: number,
  seed: number,
  weight: number,
): void {
  if (!weight || !profile.count) return;
  const width = view.x1 - view.x0;
  const height = view.y1 - view.y0;
  ctx.fillStyle = profile.color;
  ctx.strokeStyle = profile.color;
  for (let i = 0; i < profile.count; i++) {
    const variation = hash4(seed, i, 79);
    const speed = 0.55 + variation;
    const size = profile.size * speed;
    const baseX = hash4(seed, i, 81) * width;
    const baseY = hash4(seed, i, 83) * height;
    const x = view.x0 + wrap(baseX + time * profile.drift.x * speed - view.x0, width);
    const y = view.y0 + wrap(baseY + time * profile.drift.y * speed - view.y0, height);
    ctx.globalAlpha = profile.opacity * weight * speed;
    if (profile.trail) {
      ctx.lineWidth = size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(
        x - Math.sign(profile.drift.x) * profile.trail / 2,
        y - Math.sign(profile.drift.y) * profile.trail,
      );
      ctx.stroke();
    } else {
      ctx.fillRect(x, y, size, size);
    }
  }
}

/** In Dusk and Fog, only the fill stays under the overlay. The rims draw with attack warnings. */
export function drawHazardTiles(
  ctx: Context,
  state: GameState,
  view: Rect,
  layer: 'all' | 'ground' | 'marker',
): void {
  const pulse = state.biome.hazard;
  const config = BIOMES[state.biome.id].hazard;
  if (!pulse || !config) return;
  const phase = hazardPhase(pulse, state.time);
  if (phase === 'expired') return;

  const warning = phase === 'warning';
  const progress = warning ? Math.max(0, 1 - (pulse.activatesAt - state.time) / config.warningDuration) : 1;
  const intensity = 0.5 + 0.5 * Math.cos(progress * TAU * HAZARD_MARKER.pulseCycles);
  const color = warning ? config.warningColor : config.activeColor;
  ctx.save();
  try {
    for (const { x0, y0, x1, y1 } of pulse.tiles) {
      if (x1 < view.x0 || y1 < view.y0 || x0 > view.x1 || y0 > view.y1) continue;
      const width = x1 - x0;
      const height = y1 - y0;
      const centerX = x0 + width / 2;
      const centerY = y0 + height / 2;
      const poolRadius = config.kind === 'acid' ? width * config.radiusScale : 0;
      ctx.beginPath();
      if (poolRadius) {
        ctx.arc(centerX, centerY, poolRadius, 0, TAU);
      } else {
        ctx.rect(x0, y0, width, height);
      }

      if (layer !== 'marker') {
        ctx.fillStyle = color;
        ctx.globalAlpha = warning ? HAZARD_MARKER.warningOpacity : HAZARD_MARKER.activeOpacity;
        ctx.fill();
      }
      if (layer === 'ground') continue;

      ctx.globalAlpha = 1;
      ctx.strokeStyle = HAZARD_MARKER.outline;
      ctx.lineWidth = HAZARD_MARKER.backingWidth;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = HAZARD_MARKER.rimWidth;
      ctx.globalAlpha = warning ? 0.62 + intensity * 0.38 : 0.9;
      ctx.setLineDash(warning ? WARNING_DASH : NO_DASH);
      ctx.stroke();
      if (!warning) continue;

      ctx.setLineDash(NO_DASH);
      const countdownRadius = poolRadius
        ? poolRadius * 0.62
        : width * HAZARD_MARKER.tileCountdownRadius;
      ctx.beginPath();
      ctx.arc(centerX, centerY, countdownRadius, 0, TAU);
      ctx.globalAlpha = 0.92;
      ctx.lineWidth = HAZARD_MARKER.backingWidth;
      ctx.strokeStyle = HAZARD_MARKER.outline;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(centerX, centerY, countdownRadius, -Math.PI / 2, -Math.PI / 2 + progress * TAU);
      ctx.lineWidth = HAZARD_MARKER.rimWidth + 1;
      ctx.strokeStyle = color;
      ctx.stroke();
    }
  } finally {
    ctx.restore();
  }
}
