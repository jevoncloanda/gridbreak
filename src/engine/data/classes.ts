import type { OperatorClass } from '../types';

export interface OperatorDefinition {
  name: string;
  /** One-line summary for the title selector. */
  role: string;
  speedScale: number;
  /** Multiplies the dash cooldown. */
  dashScale: number;
  armor: number;
  maxHpScale: number;
  crit: number;
  /** Multiplies every weapon's lock-on range and round travel. */
  rangeScale: number;
  /** Bonus weapon damage on targets within CLOSE_RANGE, and the door-kick shove. */
  closeBonus: number;
  kickImpulse: number;
}

/** Breacher close-quarters reach for its damage bonus. */
export const CLOSE_RANGE = 180;
/** Breacher door kick: enemies this close to a door the player smashes are shoved and staggered. */
export const KICK_RADIUS = 110;

const base = { speedScale: 1, dashScale: 1, armor: 0, maxHpScale: 1, crit: 0, rangeScale: 1, closeBonus: 0, kickImpulse: 0 };

export const OPERATORS: Record<OperatorClass, OperatorDefinition> = {
  pointman: { ...base, name: 'Pointman', role: '+10% speed, -18% dash cooldown', speedScale: 1.1, dashScale: 0.82 },
  breacher: { ...base, name: 'Breacher', role: '+2 armor, +15% HP, close-range punch', armor: 2, maxHpScale: 1.15, closeBonus: 0.15, kickImpulse: 320 },
  marksman: { ...base, name: 'Marksman', role: '+10% crit, +18% weapon range', crit: 0.1, rangeScale: 1.18 },
};

/** Operator classes in selector order. */
export const OPERATOR_IDS: readonly OperatorClass[] = ['pointman', 'breacher', 'marksman'];

export const isOperatorClass = (value: unknown): value is OperatorClass =>
  typeof value === 'string' && (OPERATOR_IDS as readonly string[]).includes(value);
