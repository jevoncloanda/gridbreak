import type { GameState } from '../types';
import { bossEncounter } from './bosses';

export type BadgeId = 'first_clear' | 'hardcore_vet' | 'mortar_breaker' | 'twin_slayer' | 'full_kit' | 'relic_master' | 'door_kicker' | 'daily_op';

export interface BadgeDefinition { id: BadgeId; name: string; condition: string; color: string }

/** Persistent milestone medals, in display order. `color` is the ribbon colour once unlocked. */
export const BADGES: readonly BadgeDefinition[] = [
  { id: 'first_clear', name: 'Compound Cleared', condition: 'Win Wave 10 on any difficulty', color: '#e0a83a' },
  { id: 'hardcore_vet', name: 'Hardcore Veteran', condition: 'Win Wave 10 on Hardcore', color: '#ff5470' },
  { id: 'mortar_breaker', name: 'Counter-Battery', condition: 'Defeat the Mortar Chief', color: '#ff9f38' },
  { id: 'twin_slayer', name: 'Twin Slayer', condition: 'Defeat the Twin Enforcers', color: '#38bdf8' },
  { id: 'full_kit', name: 'Fully Loaded', condition: 'Equip 8/8 weapon slots in a run', color: '#9aae6c' },
  { id: 'relic_master', name: 'Gold Standard', condition: 'Hold a Tier 4 Special Relic', color: '#facc15' },
  { id: 'door_kicker', name: 'Door Kicker', condition: 'Smash 12 doors or crates in one run', color: '#c8673a' },
  { id: 'daily_op', name: 'Daily Operator', condition: 'Clear Wave 10 on a Daily Challenge', color: '#c084fc' },
];
export const BADGE_IDS: readonly BadgeId[] = BADGES.map(b => b.id);
export const DOOR_KICKER_TARGET = 12;

export const isBadgeId = (value: unknown): value is BadgeId => (BADGE_IDS as readonly unknown[]).includes(value);

/** Every badge the run in `state` has earned so far. `daily` marks a Daily Challenge run. */
export function earnedBadges(state: GameState, daily: boolean): BadgeId[] {
  const out: BadgeId[] = [];
  const cleared = state.won || state.wave > 10;
  const beat = (archetype: string) => state.bossWaves.some(wave => bossEncounter(wave)?.archetype === archetype);
  if (state.won) out.push('first_clear');
  if (state.won && state.difficulty === 'hardcore') out.push('hardcore_vet');
  if (beat('mortar_chief')) out.push('mortar_breaker');
  if (beat('twin_enforcers')) out.push('twin_slayer');
  if (state.player.weapons.length >= 8) out.push('full_kit');
  if (Object.values(state.player.relics).some(tier => tier === 4)) out.push('relic_master');
  if (state.propsBroken >= DOOR_KICKER_TARGET) out.push('door_kicker');
  if (daily && cleared) out.push('daily_op');
  return out;
}
