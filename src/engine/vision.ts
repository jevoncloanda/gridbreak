import type { Enemy, GameState } from './types';
import { indoors } from './world';

/*
 * Vision limits for the dark and hazy wave scenarios. Dusk lights a 360° circle around
 * the player; Smoke / Fog hazes outdoor ground beyond a wider circle while building
 * interiors stay clear. Light pockets (fire, burning craters, fusing barrels, the supply
 * flare, relics) let the player see and lock onto anything standing in them, and an
 * enemy that just fired stays visible for a moment from its muzzle flash.
 */
export const DUSK_VISION = 340;
export const FOG_VISION = 430;
/** Seconds a muzzle flash keeps an enemy visible. */
export const REVEAL_TIME = 0.6;
/** Light pocket radii, also used by the renderer's cutouts. */
export const LIGHT = { fireExtra: 50, barrel: 96, flare: 165, relic: 76 } as const;

/** Whether vision is limited at all on this wave. */
export function limitedVision(state: GameState): boolean {
  return state.waveModifier === 'dusk' || state.waveModifier === 'fog';
}

/** Whether a light pocket covers (x, y). */
export function inLightPocket(state: GameState, x: number, y: number): boolean {
  for (const h of state.hazards) {
    if (h.kind !== 'thermite' && h.kind !== 'scorch') continue;
    if ((x - h.x) ** 2 + (y - h.y) ** 2 <= (h.radius + LIGHT.fireExtra) ** 2) return true;
  }
  for (const b of state.barrels) if (b.fuse > 0 && (x - b.x) ** 2 + (y - b.y) ** 2 <= LIGHT.barrel ** 2) return true;
  const obj = state.objective;
  if (obj?.kind === 'supply_flare' && !obj.completed && obj.timer > 0 && (x - obj.x) ** 2 + (y - obj.y) ** 2 <= LIGHT.flare ** 2) return true;
  for (const item of state.pickups) if (item.kind === 'relic' && (x - item.x) ** 2 + (y - item.y) ** 2 <= LIGHT.relic ** 2) return true;
  return false;
}

/** Whether the player can see the point (x, y) on this wave. */
export function isLit(state: GameState, x: number, y: number): boolean {
  if (!limitedVision(state)) return true;
  const p = state.player, d2 = (x - p.x) ** 2 + (y - p.y) ** 2;
  if (state.waveModifier === 'dusk') return d2 <= DUSK_VISION ** 2 || inLightPocket(state, x, y);
  // Fog: interiors are clear, outdoor ground fades beyond the haze radius.
  return d2 <= FOG_VISION ** 2 || indoors(state, x, y) || inLightPocket(state, x, y);
}

/** Auto-aim may only lock onto enemies the player can see. */
export function canSee(state: GameState, e: Enemy): boolean {
  return (e.revealed ?? 0) > 0 || isLit(state, e.x, e.y);
}
