import type { BossArchetype, BossModifier } from '../types';

export interface BossEncounter {
  archetype: BossArchetype;
  baseName: string;
  displayName: string;
  modifiers: BossModifier[];
  dual: boolean;
  /** 0 for campaign/first cycle (W10-30), 1 for single-modifier Endless (W35-55), 2 for dual-modifier Endless (W60+). */
  crown: 0 | 1 | 2;
  hpMult: number;
  speedMult: number;
  damageMult: number;
}

const ROSTER: readonly { archetype: BossArchetype; name: string; dual?: boolean }[] = [
  { archetype: 'juggernaut', name: 'Juggernaut' },
  { archetype: 'breacher', name: 'Breacher' },
  { archetype: 'mortar_chief', name: 'Mortar Chief' },
  { archetype: 'packmaster', name: 'Packmaster' },
  { archetype: 'twin_enforcers', name: 'Twin Enforcers', dual: true },
];

const MODIFIERS: readonly { id: BossModifier; label: string; hpMult: number; speedMult: number; damageMult: number }[] = [
  { id: 'armored', label: 'Armored', hpMult: 1.3, speedMult: 1, damageMult: 1 },
  { id: 'hasted', label: 'Hasted', hpMult: 1, speedMult: 1.22, damageMult: 1.05 },
  { id: 'incendiary', label: 'Incendiary', hpMult: 1.05, speedMult: 1, damageMult: 1.15 },
  { id: 'reinforced', label: 'Reinforced', hpMult: 1.15, speedMult: 1.05, damageMult: 1.05 },
];

export function isBossWave(wave: number): boolean {
  return wave >= 10 && wave % 5 === 0;
}

/** Rank of a boss milestone for records: its wave number, or 0 when the wave has no boss. */
export function bossMilestoneRank(wave: number): number {
  return Number.isInteger(wave) && isBossWave(wave) ? wave : 0;
}

/** Record label such as `W10 Juggernaut`, `W35 ★ Juggernaut` or `W60 ★★ Breacher`; empty for no boss. */
export function bossMilestoneLabel(wave: number): string {
  const encounter = bossMilestoneRank(wave) ? bossEncounter(wave) : null;
  if (!encounter) return '';
  const crown = encounter.crown ? ` ${'★'.repeat(encounter.crown)}` : '';
  return `W${wave}${crown} ${encounter.baseName}`;
}

/**
 * Deterministic boss roster every 5 waves starting at Wave 10:
 * W10 Juggernaut, W15 Breacher, W20 Mortar Chief, W25 Packmaster, W30 Twin Enforcers.
 * W35-55 cycle with 1 Tactical Modifier; W60+ cycle with 2 stacked modifiers.
 */
export function bossEncounter(wave: number): BossEncounter | null {
  if (!isBossWave(wave)) return null;
  const step = Math.floor((wave - 10) / 5);
  const entry = ROSTER[step % ROSTER.length];
  const modifiers: BossModifier[] = [];
  let crown: 0 | 1 | 2 = 0;
  let hpMult = 1, speedMult = 1, damageMult = 1;
  const labels: string[] = [];

  if (wave >= 35) {
    crown = wave >= 60 ? 2 : 1;
    const first = MODIFIERS[(step - 5) % MODIFIERS.length];
    modifiers.push(first.id);
    labels.push(first.label);
    hpMult *= first.hpMult;
    speedMult *= first.speedMult;
    damageMult *= first.damageMult;
    if (wave >= 60) {
      const second = MODIFIERS[(step - 5 + 2) % MODIFIERS.length];
      modifiers.push(second.id);
      labels.push(second.label);
      hpMult *= second.hpMult;
      speedMult *= second.speedMult;
      damageMult *= second.damageMult;
    }
  }

  return {
    archetype: entry.archetype,
    baseName: entry.name,
    displayName: labels.length ? `${labels.join(' ')} ${entry.name}` : entry.name,
    modifiers,
    dual: Boolean(entry.dual),
    crown,
    hpMult,
    speedMult,
    damageMult,
  };
}
