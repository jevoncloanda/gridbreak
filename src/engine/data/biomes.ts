import type { EnemyId, Vec } from '../types';
import { CAMPAIGN_WAVES } from './waves';

export type BiomeId = 'core' | 'cryo' | 'thermal' | 'toxic';
export type Rgb = readonly [red: number, green: number, blue: number];

export interface GridStyle {
  readonly cellSize: number;
  readonly color: string;
  readonly opacity: number;
  readonly width: number;
}

export interface AmbientProfile {
  readonly count: number;
  readonly color: string;
  readonly opacity: number;
  readonly size: number;
  readonly drift: Readonly<Vec>;
  readonly trail: number;
}

interface HazardPattern {
  readonly firstPulseAt: number;
  readonly interval: number;
  readonly warningDuration: number;
  readonly activeDuration: number;
  readonly tilesPerPulse: number;
  readonly rangeInTiles: number;
  readonly warningColor: string;
  readonly activeColor: string;
}

export type HazardConfig = HazardPattern & (
  | { readonly kind: 'ice'; readonly speedScale: number; readonly traction: number }
  | { readonly kind: 'burn'; readonly damagePerSecond: number }
  | {
    readonly kind: 'acid';
    readonly radiusScale: number;
    readonly damagePerTick: number;
    readonly damageInterval: number;
  }
);

export interface BiomeConfig {
  readonly name: string;
  readonly hint?: string;
  readonly palette: {
    readonly floorTint: Rgb;
    readonly tintOpacity: number;
    readonly accent: string;
  };
  readonly grid: GridStyle;
  readonly ambient: AmbientProfile;
  readonly hazard: HazardConfig | null;
  readonly enemyWeights: Readonly<Partial<Record<EnemyId, number>>>;
}

export const BIOMES: Readonly<Record<BiomeId, BiomeConfig>> = {
  core: {
    name: 'Core',
    palette: { floorTint: [101, 112, 77], tintOpacity: 0, accent: '#efc875' },
    grid: { cellSize: 80, color: '#b8c6a1', opacity: 0, width: 1 },
    ambient: { count: 0, color: '#dce3b7', opacity: 0, size: 0, drift: { x: 0, y: 0 }, trail: 0 },
    hazard: null,
    enemyWeights: {},
  },
  cryo: {
    name: 'Cryo',
    hint: 'Ice slows movement and reduces traction',
    palette: { floorTint: [51, 71, 102], tintOpacity: 0.62, accent: '#aeebff' },
    grid: { cellSize: 80, color: '#acdbff', opacity: 0.14, width: 1 },
    ambient: { count: 24, color: '#d9f6ff', opacity: 0.45, size: 1.9, drift: { x: 13, y: 10 }, trail: 0 },
    hazard: {
      kind: 'ice',
      firstPulseAt: 1.8,
      interval: 5.2,
      warningDuration: 1.25,
      activeDuration: 2.5,
      tilesPerPulse: 3,
      rangeInTiles: 2.5,
      warningColor: '#b8f4ff',
      activeColor: '#75d9ff',
      speedScale: 0.74,
      traction: 5,
    },
    enemyWeights: { swarmer: 0.96, brute: 1.08, spitter: 1.06 },
  },
  thermal: {
    name: 'Thermal',
    hint: 'Marked tiles ignite',
    palette: { floorTint: [40, 34, 32], tintOpacity: 0.68, accent: '#ffcd80' },
    grid: { cellSize: 80, color: '#de9c54', opacity: 0.15, width: 1.25 },
    ambient: { count: 19, color: '#ffb45d', opacity: 0.5, size: 1.7, drift: { x: 15, y: -24 }, trail: 4 },
    hazard: {
      kind: 'burn',
      firstPulseAt: 1.8,
      interval: 6.1,
      warningDuration: 1.35,
      activeDuration: 2.1,
      tilesPerPulse: 2,
      rangeInTiles: 2.5,
      warningColor: '#ffcf78',
      activeColor: '#ff8652',
      damagePerSecond: 11,
    },
    enemyWeights: { swarmer: 1.06, brute: 0.95, charger: 1.08, splitter: 1.1 },
  },
  toxic: {
    name: 'Toxic',
    hint: 'Corrosive pools damage on contact over time',
    palette: { floorTint: [45, 53, 39], tintOpacity: 0.67, accent: '#daf4a0' },
    grid: { cellSize: 80, color: '#b2ce78', opacity: 0.14, width: 1.15 },
    ambient: {
      count: 20,
      color: '#d5e9a0',
      opacity: 0.32,
      size: 1.65,
      drift: { x: 6, y: -14 },
      trail: 0,
    },
    hazard: {
      kind: 'acid',
      firstPulseAt: 1.8,
      interval: 6,
      warningDuration: 1.4,
      activeDuration: 2.75,
      tilesPerPulse: 3,
      rangeInTiles: 2.5,
      warningColor: '#e0f9a4',
      activeColor: '#b8e978',
      radiusScale: 0.46,
      damagePerTick: 4,
      damageInterval: 0.55,
    },
    enemyWeights: { spitter: 1.13, splitter: 1.12, medic: 1.08, grenadier: 1.06 },
  },
};

/** Shared styling for biome hazard warnings and active boundaries. */
export const HAZARD_MARKER = {
  outline: '#16171e',
  warningOpacity: 0.16,
  activeOpacity: 0.26,
  rimWidth: 2,
  backingWidth: 5,
  pulseCycles: 2,
  tileCountdownRadius: 0.26,
} as const;

export const SECTOR_PROGRESSION = {
  order: ['core', 'cryo', 'thermal', 'toxic'] as readonly BiomeId[],
  wavesPerSector: 3,
  transitionDuration: 1.5,
  toastDuration: 2.6,
} as const;

export function biomeForWave(wave: number): BiomeId {
  if (wave === CAMPAIGN_WAVES) return 'core';
  const { order, wavesPerSector } = SECTOR_PROGRESSION;
  // The Juggernaut interlude occupies its own wave between Thermal and Toxic.
  const sectorWave = wave > CAMPAIGN_WAVES ? wave - 1 : Math.max(1, wave);
  const sector = Math.floor((sectorWave - 1) / wavesPerSector);
  return order[sector % order.length];
}
