import type { Tier, WeaponId } from '../engine/types';

/*
 * Side-profile firearm illustrations, authored as inline SVG so thumbnails stay crisp
 * at any size. Shapes are layered: furniture (stock, grip), receiver, barrel and
 * magazine, then highlights. `currentColor` carries the weapon's accent on small
 * details (sights, rails, pump), and `--tier` colours the tier pips and trim.
 * 96x48 viewBox, muzzle pointing right.
 */

const POLY = '#262a30';
const STEEL = '#3d434b';
const STEEL_LIGHT = '#6f7882';
const WOOD = '#8a5a32';
const WOOD_LIGHT = '#a9733f';
const OLIVE = '#5d6541';
const LINE = '#0d1014';

const o = `stroke="${LINE}" stroke-width="1.2" stroke-linejoin="round"`;
const shine = (x: number, y: number, w: number) => `<rect x="${x}" y="${y}" width="${w}" height="1.4" rx=".7" fill="#ffffff" opacity=".22"/>`;

const BODIES: Record<WeaponId, string> = {
  // Glock 17: squared polymer slide, angled grip, trigger guard.
  pulse: `
    <path d="M30 24h20l-1 3h-4l-3 15H31l2-15h-3z" fill="${POLY}" ${o}/>
    <path d="M42 27c0 4 2 5 5 5h3" fill="none" stroke="${LINE}" stroke-width="2"/>
    <rect x="24" y="14" width="44" height="10" rx="1.5" fill="${STEEL}" ${o}/>
    ${shine(27, 15.5, 38)}
    <path d="M27 18h8M27 20.5h8" stroke="${LINE}" stroke-width=".9" opacity=".7"/>
    <rect x="64" y="12" width="2.5" height="2.5" fill="currentColor"/>
    <rect x="27" y="12" width="3" height="2.5" fill="currentColor"/>
    <rect x="68" y="16.5" width="4" height="4" fill="${POLY}" ${o}/>`,
  // M870: buttstock, receiver, barrel over magazine tube, pump forend.
  scatter: `
    <path d="M3 20l20-3v10l-20 6z" fill="${OLIVE}" ${o}/>
    <path d="M22 26l6 1-3 9h-5z" fill="${OLIVE}" ${o}/>
    <rect x="22" y="16" width="22" height="11" rx="1.5" fill="${STEEL}" ${o}/>
    ${shine(24, 17.5, 18)}
    <rect x="44" y="17" width="50" height="4" rx="1" fill="${STEEL}" ${o}/>
    <rect x="44" y="22" width="40" height="4" rx="1" fill="${POLY}" ${o}/>
    <rect x="52" y="20.5" width="20" height="7.5" rx="2" fill="currentColor" ${o}/>
    <path d="M54 22v4.5M57 22v4.5M60 22v4.5M63 22v4.5M66 22v4.5M69 22v4.5" stroke="${LINE}" stroke-width=".8" opacity=".6"/>
    <rect x="90" y="15" width="2" height="2.5" fill="${STEEL_LIGHT}"/>`,
  // MP5: retractable stock, receiver with cocking tube, curved mag, slim handguard.
  arc: `
    <path d="M4 18h16M4 26h16M4 18v8" fill="none" stroke="${STEEL_LIGHT}" stroke-width="2.4" stroke-linecap="round"/>
    <rect x="19" y="16" width="34" height="10" rx="2" fill="${POLY}" ${o}/>
    <rect x="21" y="12.5" width="44" height="4" rx="2" fill="${STEEL}" ${o}/>
    <path d="M30 26l4 1-2 10h-5z" fill="${POLY}" ${o}/>
    <path d="M42 26h6c1 5 2 9 5 12l-5 2c-4-4-6-9-6-14z" fill="${STEEL}" ${o}/>
    <rect x="53" y="17" width="16" height="8" rx="2.5" fill="${POLY}" ${o}/>
    <rect x="69" y="18.5" width="16" height="3.5" rx="1" fill="${STEEL}" ${o}/>
    <path d="M64 12.5v-3h4v3" fill="none" stroke="currentColor" stroke-width="1.6"/>
    ${shine(22, 13.5, 40)}`,
  // M24 DMR: long stock with cheek rest, bolt handle, scoped receiver, heavy barrel.
  rail: `
    <path d="M2 21c6-3 14-4 22-4h20v8H28l-6 7H10c-4 0-7-4-8-11z" fill="${OLIVE}" ${o}/>
    <rect x="42" y="18" width="16" height="7" rx="1.5" fill="${STEEL}" ${o}/>
    <rect x="58" y="19.5" width="36" height="3.5" rx="1" fill="${STEEL}" ${o}/>
    <path d="M46 25v4h-3" fill="none" stroke="${STEEL_LIGHT}" stroke-width="2" stroke-linecap="round"/>
    <rect x="34" y="9" width="30" height="5" rx="2.5" fill="${POLY}" ${o}/>
    <rect x="30" y="7.5" width="7" height="8" rx="2" fill="${POLY}" ${o}/>
    <rect x="60" y="7.5" width="8" height="8" rx="2" fill="${POLY}" ${o}/>
    <path d="M40 14v4M56 14v4" stroke="${STEEL}" stroke-width="2.4"/>
    <circle cx="66" cy="11.5" r="2" fill="currentColor"/>
    ${shine(36, 10, 26)}`,
  // Riot launcher: folding stock, foregrip, six-shot drum, wide stubby barrel.
  cryo: `
    <path d="M3 18h14v4H7v6H3z" fill="${STEEL_LIGHT}" ${o}/>
    <path d="M24 26l6 1-3 11h-5z" fill="${POLY}" ${o}/>
    <rect x="16" y="16" width="20" height="10" rx="2" fill="${POLY}" ${o}/>
    <circle cx="44" cy="23" r="11" fill="${STEEL}" ${o}/>
    <circle cx="44" cy="17" r="2.6" fill="${POLY}"/><circle cx="49.2" cy="20" r="2.6" fill="${POLY}"/>
    <circle cx="49.2" cy="26" r="2.6" fill="${POLY}"/><circle cx="44" cy="29" r="2.6" fill="${POLY}"/>
    <circle cx="38.8" cy="26" r="2.6" fill="${POLY}"/><circle cx="38.8" cy="20" r="2.6" fill="${POLY}"/>
    <rect x="54" y="15" width="34" height="11" rx="2" fill="${OLIVE}" ${o}/>
    <rect x="86" y="13.5" width="7" height="14" rx="1.5" fill="${POLY}" ${o}/>
    <path d="M64 26l4 1-2 9h-4z" fill="${POLY}" ${o}/>
    <rect x="58" y="12" width="20" height="3" rx="1" fill="currentColor" ${o}/>`,
  // AK-47: wood stock and handguard, banana magazine, gas tube, muzzle brake.
  coil: `
    <path d="M2 19l22-2v8L4 32z" fill="${WOOD}" ${o}/>
    <path d="M23 25l6 1-3 10h-5z" fill="${WOOD}" ${o}/>
    <rect x="22" y="16" width="26" height="10" rx="1.2" fill="${STEEL}" ${o}/>
    <path d="M36 26h7c0 6 2 10 6 13l-5 3c-5-4-8-9-8-16z" fill="${STEEL}" ${o}/>
    <rect x="48" y="18.5" width="20" height="7" rx="2" fill="${WOOD_LIGHT}" ${o}/>
    <rect x="48" y="14" width="24" height="3" rx="1.5" fill="${STEEL}" ${o}/>
    <rect x="68" y="19.5" width="20" height="3" rx="1" fill="${STEEL}" ${o}/>
    <rect x="88" y="18.5" width="6" height="5" rx="1" fill="${POLY}" ${o}/>
    <path d="M78 19.5v-5h2v5" fill="currentColor"/>
    ${shine(24, 17.5, 22)}`,
  // Thermite Launcher: skeleton stock, olive break-action tube, orange canister band, heat shroud.
  thermite: `
    <path d="M3 19h15v4H8v7H3z" fill="${STEEL_LIGHT}" ${o}/>
    <path d="M22 26l6 1-3 11h-5z" fill="${POLY}" ${o}/>
    <rect x="16" y="15" width="20" height="11" rx="2" fill="${POLY}" ${o}/>
    <rect x="34" y="13" width="52" height="14" rx="5" fill="${OLIVE}" ${o}/>
    <rect x="44" y="13" width="7" height="14" fill="currentColor" ${o}/>
    <path d="M58 15v10M63 15v10M68 15v10M73 15v10" stroke="${LINE}" stroke-width=".9" opacity=".6"/>
    <rect x="84" y="11.5" width="9" height="17" rx="2" fill="${STEEL}" ${o}/>
    <circle cx="88.5" cy="20" r="3.4" fill="${LINE}"/>
    <path d="M60 27l4 1-2 9h-4z" fill="${POLY}" ${o}/>
    ${shine(37, 14.5, 46)}`,
  // Breaching Axe: hickory haft with a steel wedge head, rear spike and grip tape.
  axe: `
    <path d="M6 26.5l72-6 1.5 5-72 6z" fill="${WOOD}" ${o}/>
    <path d="M8 27.5l14-1.2.6 3-14 1.2z" fill="${POLY}"/>
    <path d="M70 21l-2-15c6 0 12 3 16 9l-6 5 7 7-3 6c-5-4-8-6-12-6z" fill="${STEEL}" ${o}/>
    <path d="M68.5 7.5c5 0 10 2.5 13.5 7" fill="none" stroke="${STEEL_LIGHT}" stroke-width="1.6"/>
    <path d="M70 21l-9-4 1-3 8 2z" fill="${STEEL}" ${o}/>
    <rect x="73" y="17" width="3" height="5" fill="currentColor"/>
    ${shine(24, 23.5, 40)}`,
  // Auto-Turret Rig: folded tripod legs, boxy sentry head with an ammo can and a status lamp.
  turret: `
    <path d="M30 40l12-14M54 40L42 26M42 26v16" stroke="${STEEL}" stroke-width="3" stroke-linecap="round"/>
    <rect x="22" y="12" width="40" height="14" rx="2.5" fill="${STEEL}" ${o}/>
    <rect x="62" y="16" width="26" height="5" rx="1.2" fill="${POLY}" ${o}/>
    <rect x="86" y="15" width="6" height="7" rx="1" fill="${STEEL}" ${o}/>
    <rect x="14" y="16" width="10" height="11" rx="1.5" fill="${OLIVE}" ${o}/>
    <rect x="30" y="8" width="14" height="5" rx="1.5" fill="${POLY}" ${o}/>
    <circle cx="37" cy="10.5" r="1.6" fill="currentColor"/>
    <circle cx="28" cy="19" r="2.2" fill="currentColor"/>
    ${shine(25, 13.5, 34)}`,
};

const TIER_HEX: Record<Tier, string> = {
  1: '#c9d4e3',
  2: '#4ea6ff',
  3: '#b77bff',
  4: '#ffc23d',
};

/** Attachment anchor coordinates in the 96x48 viewBox for each weapon archetype. */
const ANCHORS: Record<WeaponId, { railX: number; railY: number; railW: number; magX: number; magY: number; muzzleX: number; muzzleY: number }> = {
  pulse:   { railX: 30, railY: 12.5, railW: 30, magX: 33, magY: 39, muzzleX: 72, muzzleY: 18.5 },
  scatter: { railX: 25, railY: 14.5, railW: 19, magX: 58, magY: 28, muzzleX: 92, muzzleY: 19 },
  arc:     { railX: 24, railY: 11,   railW: 34, magX: 46, magY: 36, muzzleX: 85, muzzleY: 20 },
  rail:    { railX: 40, railY: 16.5, railW: 20, magX: 45, magY: 25, muzzleX: 92, muzzleY: 21 },
  cryo:    { railX: 56, railY: 10.5, railW: 22, magX: 44, magY: 33, muzzleX: 91, muzzleY: 20.5 },
  coil:    { railX: 26, railY: 14.5, railW: 22, magX: 40, magY: 37, muzzleX: 92, muzzleY: 21 },
  thermite: { railX: 54, railY: 10.5, railW: 26, magX: 26, magY: 34, muzzleX: 92, muzzleY: 20 },
  axe:     { railX: 30, railY: 26.5, railW: 30, magX: 14, magY: 34, muzzleX: 84, muzzleY: 16 },
  turret:  { railX: 26, railY: 9.5, railW: 30, magX: 19, magY: 32, muzzleX: 92, muzzleY: 18.5 },
};

/** Visible hardware upgrades per tier (T2 rail+mag, T3 optic+suppressor, T4 drum+fluted shroud+gold trim). */
function tierAttachments(kind: WeaponId, tier: Tier): string {
  if (tier === 1) return '';
  const a = ANCHORS[kind];
  const col = TIER_HEX[tier];
  let out = '';
  // Tier 2+: anodized top rail / trim + extended mag or foregrip accent.
  out += `<rect x="${a.railX}" y="${a.railY}" width="${a.railW}" height="2.2" rx="1" fill="${col}" opacity=".9"/>`;
  out += `<rect x="${a.magX - 3}" y="${a.magY - 2}" width="6" height="5" rx="1" fill="${POLY}" stroke="${col}" stroke-width="1"/>`;
  // Tier 3+: suppressor/compensator extension + compact optic box with violet/gold accent.
  if (tier >= 3) {
    const mx = Math.min(84, a.muzzleX - 2);
    out += `<rect x="${mx}" y="${a.muzzleY - 2.6}" width="11" height="5.2" rx="1.6" fill="${POLY}" stroke="${LINE}" stroke-width="1"/>`;
    out += `<line x1="${mx + 3}" y1="${a.muzzleY - 2}" x2="${mx + 3}" y2="${a.muzzleY + 2}" stroke="${col}" stroke-width="1.2"/>`;
    out += `<line x1="${mx + 7}" y1="${a.muzzleY - 2}" x2="${mx + 7}" y2="${a.muzzleY + 2}" stroke="${col}" stroke-width="1.2"/>`;
    out += `<rect x="${a.railX + 6}" y="${a.railY - 5.5}" width="12" height="5" rx="1.5" fill="${POLY}" stroke="${col}" stroke-width="1"/>`;
    out += `<circle cx="${a.railX + 15.5}" cy="${a.railY - 3}" r="1.2" fill="${col}"/>`;
  }
  // Tier 4: heavy drum mag + fluted rail shroud + gold/brass receiver trim + muzzle accent.
  if (tier >= 4) {
    out += `<circle cx="${a.magX}" cy="${a.magY}" r="5.2" fill="${STEEL}" stroke="${col}" stroke-width="1.3"/>`;
    out += `<circle cx="${a.magX}" cy="${a.magY}" r="2" fill="${col}" opacity=".85"/>`;
    out += `<rect x="${a.railX}" y="${a.railY + 2.5}" width="${a.railW}" height="2" rx=".8" fill="${col}" opacity=".95"/>`;
    const tipX = Math.min(94, a.muzzleX + 8);
    out += `<circle cx="${tipX}" cy="${a.muzzleY}" r="1.8" fill="${col}"/>`;
  }
  return out;
}

/** Tier pips plus, from Tier 2, a tier-coloured underline trim. */
function tierLayer(tier: Tier): string {
  let pips = '';
  for (let i = 0; i < tier; i++) pips += `<path d="M${8 + i * 9} 44l3-3 3 3-3 3z" fill="var(--tier, #c9d4e3)" stroke="${LINE}" stroke-width="1"/>`;
  const trim = tier >= 2 ? `<path d="M${8 + tier * 9 + 2} 44H92" stroke="var(--tier, #c9d4e3)" stroke-width="1.5" stroke-linecap="round" opacity="${0.35 + tier * 0.12}"/>` : '';
  return pips + trim;
}

export function gunArt(kind: WeaponId, tier: Tier = 1): string {
  return `<svg class="gun-svg" viewBox="0 0 96 48" aria-hidden="true" focusable="false">${BODIES[kind]}${tierAttachments(kind, tier)}${tierLayer(tier)}</svg>`;
}

/** One-line description shown under each weapon's name. */
export const WEAPON_BLURB: Record<WeaponId, string> = {
  pulse: '9mm service pistol',
  scatter: '12-gauge pump shotgun',
  arc: '9mm SMG, rounds ricochet',
  rail: '7.62mm marksman rifle, pierces',
  cryo: '40mm less-lethal, slows targets',
  coil: '7.62mm assault rifle, close bursts',
  thermite: 'Incendiary canister, burning floor patch',
  axe: '140° cleave, ignores shields, smashes doors',
  turret: 'Deploys a 10s auto-sentry',
};
