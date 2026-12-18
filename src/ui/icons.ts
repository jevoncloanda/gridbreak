import { RELIC_TIER_COLOR } from '../engine/data/relics';
import type { ItemId, RelicId, Tier, WeaponId } from '../engine/types';

// Authored 24px line icons for UI glyphs, one stroke weight, coloured through currentColor.
const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;

/*
 * Passive item art: shaded, layered 48x48 illustrations in the same matte palette as
 * the weapon profiles (dark crisp outline, brass, olive, steel and tan fills, a soft
 * top-left highlight). Each item has a distinct, recognisable silhouette.
 */
const INK = '#0d1014';
const BRASS = '#c9a24a', BRASS_DARK = '#8f6f2a', COPPER = '#b0623a';
const OLIVE = '#5d6541', OLIVE_DARK = '#454b30', OLIVE_LIGHT = '#7b8556';
const STEEL = '#3d434b', STEEL_LIGHT = '#6f7882', STEEL_DARK = '#262a30';
const TAN = '#b89a6a', TAN_DARK = '#8c7148';
const RED = '#b23a2e';
const o = `stroke="${INK}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"`;
const hi = (d: string) => `<path d="${d}" fill="none" stroke="#fff" stroke-width="1.4" stroke-linecap="round" opacity=".3"/>`;
const art = (body: string) =>
  `<svg viewBox="0 0 48 48" width="48" height="48" aria-hidden="true" focusable="false">`
  + `<ellipse cx="25" cy="43" rx="15" ry="2.6" fill="#000" opacity=".25"/>${body}</svg>`;

/** A brass cartridge standing upright, tip at (x, top). */
const round = (x: number, top: number, length: number, tip = COPPER, hollow = false) => `
  <path d="M${x - 3.2} ${top + 8}h6.4v${length - 8}h-6.4z" fill="${BRASS}" ${o}/>
  <path d="M${x - 3.2} ${top + length - 2}h6.4" stroke="${BRASS_DARK}" stroke-width="1.4"/>
  <path d="M${x - 3.2} ${top + 8}c0-5 1.6-8 3.2-8s3.2 3 3.2 8z" fill="${tip}" ${o}/>
  ${hollow ? `<ellipse cx="${x}" cy="${top + 2.4}" rx="1.3" ry=".9" fill="${INK}"/>` : ''}
  <path d="M${x - 1.6} ${top + 11}v${length - 14}" stroke="#fff" stroke-width="1" opacity=".35"/>`;

const ITEM_ART: Record<ItemId, string> = {
  // Body Armor: olive plate carrier with shoulder straps and tan magazine pouches.
  plating: art(`
    <path d="M14 6h6l4 4 4-4h6l2 8-2 26H14l-2-26z" fill="${OLIVE}" ${o}/>
    <path d="M16 16h16v10H16z" fill="${OLIVE_DARK}" ${o}/>
    <path d="M17 28h4v8h-4zM22 28h4v8h-4zM27 28h4v8h-4z" fill="${TAN}" ${o}/>
    <path d="M18 19h12M18 22.5h12" stroke="${OLIVE_LIGHT}" stroke-width="1.4"/>
    ${hi('M15.5 8.5h3.5M14.5 14l1.2 18')}`),
  // Sprint Shoes: tan tactical boot in profile with a dark lugged sole.
  thrusters: art(`
    <path d="M13 8h10l1 16 12 5c3 1 4 3 4 6v1H11l1-16z" fill="${TAN}" ${o}/>
    <path d="M11 36h29v3H11z" fill="${STEEL_DARK}" ${o}/>
    <path d="M14 39v2M19 39v2M24 39v2M29 39v2M34 39v2" stroke="${INK}" stroke-width="1.6"/>
    <path d="M16 12h6M16 16h6M16 20h7" stroke="${TAN_DARK}" stroke-width="1.6"/>
    <path d="M12.5 26h12" stroke="${TAN_DARK}" stroke-width="1.4"/>
    ${hi('M14 10v12M26 26l8 3.5')}`),
  // Ballistic Plates: two stacked steel trauma plates with chamfered corners.
  shield: art(`
    <path d="M17 6h16l5 5v22H17z" fill="${STEEL_DARK}" ${o}/>
    <path d="M11 11h16l5 5v24H11z" fill="${STEEL}" ${o}/>
    <path d="M14 18h15v19H14z" fill="${STEEL_LIGHT}" opacity=".35"/>
    <circle cx="15" cy="15" r="1.2" fill="${STEEL_LIGHT}"/><circle cx="28" cy="36" r="1.2" fill="${STEEL_LIGHT}"/>
    <path d="M16 26h10" stroke="${OLIVE_LIGHT}" stroke-width="2.4" stroke-linecap="round"/>
    ${hi('M12.5 13v24M13 12.5h13')}`),
  // Evasion Drills: brass stopwatch with motion streaks.
  phase: art(`
    <path d="M4 20h7M2 26h8M5 32h7" stroke="${OLIVE_LIGHT}" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M23 5h6v4h-6z" fill="${STEEL}" ${o}/>
    <circle cx="26" cy="26" r="15" fill="${BRASS}" ${o}/>
    <circle cx="26" cy="26" r="11.5" fill="#ece6d5" ${o}/>
    <path d="M26 17v9l6 4" fill="none" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M26 15.5v2M36.5 26h-2M26 36.5v-2M15.5 26h2" stroke="${INK}" stroke-width="1.4"/>
    <path d="M37 12l3-3" stroke="${STEEL}" stroke-width="3" stroke-linecap="round"/>
    ${hi('M16 19a11 11 0 0 1 7-5')}`),
  // Red Dot Sight: tube optic on a rail mount, red emitter glowing in the lens.
  scope: art(`
    <path d="M8 34h32v5H8z" fill="${STEEL_DARK}" ${o}/>
    <path d="M11 39v2M16 39v2M21 39v2M26 39v2M31 39v2M36 39v2" stroke="${INK}" stroke-width="1.6"/>
    <path d="M14 29h6v5h-6zM30 29h6v5h-6z" fill="${STEEL}" ${o}/>
    <rect x="9" y="15" width="30" height="15" rx="5" fill="${STEEL}" ${o}/>
    <ellipse cx="39" cy="22.5" rx="3" ry="7" fill="${STEEL_DARK}" ${o}/>
    <ellipse cx="39" cy="22.5" rx="1.6" ry="4.6" fill="#7aa3b8"/>
    <circle cx="39" cy="22" r="1.4" fill="#ff4a3a"/>
    <rect x="21" y="11" width="6" height="4" rx="1" fill="${STEEL_LIGHT}" ${o}/>
    ${hi('M12 18h22')}`),
  // Hollow Points: three cartridges with dark cavities in their copper tips.
  amplifier: art(`
    ${round(15, 8, 30, COPPER, true)}
    ${round(24, 5, 33, COPPER, true)}
    ${round(33, 8, 30, COPPER, true)}`),
  // Speed Loader: a revolver speed loader seen from above, six rounds and a knurled knob.
  capacitor: art(`
    <circle cx="24" cy="24" r="16" fill="${STEEL}" ${o}/>
    ${[0, 1, 2, 3, 4, 5].map(i => {
      const a = i * Math.PI / 3 - Math.PI / 2, x = 24 + Math.cos(a) * 9.5, y = 24 + Math.sin(a) * 9.5;
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.4" fill="${BRASS}" ${o}/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.6" fill="${COPPER}"/>`;
    }).join('')}
    <circle cx="24" cy="24" r="4" fill="${STEEL_DARK}" ${o}/>
    <circle cx="24" cy="24" r="1.4" fill="${STEEL_LIGHT}"/>
    ${hi('M12 16a14 14 0 0 1 8-6')}`),
  // Field Dressing: olive trauma pouch with a red cross and a rolled bandage.
  repair: art(`
    <rect x="8" y="12" width="28" height="26" rx="4" fill="${OLIVE}" ${o}/>
    <path d="M8 19h28" stroke="${OLIVE_DARK}" stroke-width="2"/>
    <path d="M19 23h6v4h4v6h-4v4h-6v-4h-4v-6h4z" fill="${RED}" ${o}/>
    <rect x="30" y="26" width="12" height="13" rx="6" fill="#ece6d5" ${o}/>
    <path d="M33 29v7M36 28v9" stroke="#c9c1ac" stroke-width="1.4"/>
    ${hi('M10.5 15h10')}`),
  // Hair Trigger: a trigger blade inside its guard, with a tuned red spring.
  overclock: art(`
    <path d="M8 12h32v8H8z" fill="${STEEL}" ${o}/>
    <path d="M14 20c0 12 6 18 14 18h10v-6h-9c-5 0-8-4-8-12z" fill="${STEEL_DARK}" ${o}/>
    <path d="M26 20c0 5 1 9 4 11-4 0-7-4-7-11z" fill="${STEEL_LIGHT}" ${o}/>
    <path d="M32 15l2 2 2-2 2 2 2-2" fill="none" stroke="${RED}" stroke-width="2" stroke-linecap="round"/>
    ${hi('M10 14.5h18')}`),
  // Heavy Plates: a black riot shield with a viewport and olive grip strap.
  bulwark: art(`
    <path d="M10 6h28v22c0 7-6 12-14 14-8-2-14-7-14-14z" fill="${STEEL_DARK}" ${o}/>
    <rect x="16" y="11" width="16" height="6" rx="1.5" fill="#7aa3b8" ${o}/>
    <path d="M14 23h20" stroke="${OLIVE_LIGHT}" stroke-width="3"/>
    <path d="M10 6h28" stroke="${STEEL_LIGHT}" stroke-width="2"/>
    <path d="M24 26v12" stroke="${STEEL}" stroke-width="1.6"/>
    ${hi('M12.5 9v18')}`),
  // Match Ammo: two long, polished rifle rounds on a tan cardboard tray.
  glassLens: art(`
    <path d="M8 34h32l-2 5H10z" fill="${TAN}" ${o}/>
    <path d="M12 34v5M20 34v5M28 34v5M36 34v5" stroke="${TAN_DARK}" stroke-width="1.2"/>
    ${round(19, 4, 32, '#d3b06a')}
    ${round(29, 4, 32, '#d3b06a')}`),
  // Light Kit: a slim tan chest rig with two pouches and webbing straps.
  lightFrame: art(`
    <path d="M15 6l3 10M33 6l-3 10" stroke="${TAN_DARK}" stroke-width="3" stroke-linecap="round"/>
    <path d="M10 16h28v14c0 4-3 7-7 7H17c-4 0-7-3-7-7z" fill="${TAN}" ${o}/>
    <rect x="13" y="20" width="9" height="11" rx="1.5" fill="${TAN_DARK}" ${o}/>
    <rect x="26" y="20" width="9" height="11" rx="1.5" fill="${TAN_DARK}" ${o}/>
    <path d="M10 24h28" stroke="${OLIVE}" stroke-width="2"/>
    <path d="M17.5 20v4M30.5 20v4" stroke="${INK}" stroke-width="1.2"/>
    ${hi('M12 18h24')}`),
  // Flashbang Belt: olive web belt carrying two cylindrical flash charges with steel spoons.
  flashbang_belt: art(`
    <path d="M4 26h40v6H4z" fill="${OLIVE}" ${o}/>
    <path d="M4 28.5h40" stroke="${OLIVE_DARK}" stroke-width="1.4"/>
    <rect x="21" y="25" width="6" height="8" rx="1" fill="${STEEL_LIGHT}" ${o}/>
    <rect x="9" y="12" width="9" height="16" rx="2.5" fill="${STEEL}" ${o}/>
    <rect x="30" y="12" width="9" height="16" rx="2.5" fill="${STEEL}" ${o}/>
    <path d="M9 17h9M30 17h9M9 22h9M30 22h9" stroke="${STEEL_DARK}" stroke-width="1.2"/>
    <path d="M17 9l4-3 1 7M38 9l4-3 1 7" fill="none" stroke="${STEEL_LIGHT}" stroke-width="2"/>
    <circle cx="13.5" cy="9.5" r="2.4" fill="${BRASS}" ${o}/><circle cx="34.5" cy="9.5" r="2.4" fill="${BRASS}" ${o}/>
    <path d="M24 4v4M20 6l2 2.5M28 6l-2 2.5" stroke="#fff2c2" stroke-width="1.8" stroke-linecap="round"/>
    ${hi('M10.5 14v11M31.5 14v11')}`),
  // Breacher Boots: heavy black boot with a steel toe cap and a splintered plank under it.
  breacher_boots: art(`
    <path d="M6 37l14-5 22 3-1 4H8z" fill="#8a5a32" ${o}/>
    <path d="M14 34l4-3M28 34.5l3 3" stroke="${INK}" stroke-width="1.3"/>
    <path d="M14 6h10l1 15 11 5c3 1 4 3 4 5v2H12l1-15z" fill="${STEEL_DARK}" ${o}/>
    <path d="M31 24.5c4 1 7 3 7 6.5v2h-8z" fill="${STEEL_LIGHT}" ${o}/>
    <path d="M12 31h28v3H12z" fill="${INK}"/>
    <path d="M17 10h6M17 14h6M17 18h7" stroke="${STEEL}" stroke-width="1.6"/>
    ${hi('M15 8v12M31.5 25.5l5 2.5')}`),
  // EOD Blast Padding: thick segmented tan padding with a blast-burst emblem.
  eod_padding: art(`
    <path d="M10 8h28c2 0 3 1 3 3v24c0 2-1 3-3 3H10c-2 0-3-1-3-3V11c0-2 1-3 3-3z" fill="${TAN}" ${o}/>
    <path d="M7 17h34M7 26h34M24 8v30" stroke="${TAN_DARK}" stroke-width="1.6"/>
    <circle cx="24" cy="21.5" r="7.5" fill="${OLIVE_DARK}" ${o}/>
    <path d="M24 15.5l1.6 3.8 4-1-2.4 3.4 3 2.6-4 .3-.6 4-1.6-3.7-3.7 1.6 1.7-3.7-3.6-1.9 4-.6z" fill="#f0a63a" stroke="${INK}" stroke-width=".9" stroke-linejoin="round"/>
    ${hi('M9.5 11v22M10 10h12')}`),
  // Adrenaline Rig: chest harness with a vial of red adrenaline and a pulse line.
  adrenaline_rig: art(`
    <path d="M14 5l4 10M34 5l-4 10" stroke="${OLIVE_DARK}" stroke-width="3" stroke-linecap="round"/>
    <path d="M9 15h30v18c0 3-2 5-5 5H14c-3 0-5-2-5-5z" fill="${OLIVE}" ${o}/>
    <rect x="19" y="13" width="10" height="22" rx="3" fill="${STEEL}" ${o}/>
    <rect x="21.5" y="18" width="5" height="14" rx="1.5" fill="#d43a3a"/>
    <rect x="21" y="10" width="6" height="4" rx="1" fill="${STEEL_LIGHT}" ${o}/>
    <path d="M10 26h4l2-4 3 8 2-4" fill="none" stroke="#ff6b6b" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M29 26h3l2-4 2 6h3" fill="none" stroke="#ff6b6b" stroke-width="1.6" stroke-linejoin="round"/>
    ${hi('M20.5 15v18')}`),
  // Point-Blank Choke: a stubby flared shotgun choke tube with port slots and a short-range bracket.
  point_blank: art(`
    <path d="M6 18h20l10-5v22l-10-5H6z" fill="${STEEL}" ${o}/>
    <path d="M6 18h20v12H6z" fill="${STEEL_DARK}" ${o}/>
    <path d="M10 21h3v6h-3zM16 21h3v6h-3z" fill="${INK}"/>
    <ellipse cx="36" cy="24" rx="2.4" ry="11" fill="${STEEL_LIGHT}" ${o}/>
    <ellipse cx="36" cy="24" rx="1.2" ry="6" fill="${INK}"/>
    <path d="M40 15v18M40 15h3M40 33h3" stroke="${BRASS}" stroke-width="1.8" stroke-linecap="round"/>
    ${hi('M8 19.5h16M27 15.5l7-3')}`),
};

/*
 * Special Relic art: the same layered 48x48 style. `tier` is the tier colour and marks
 * trim, so a relic chip reads its tier at a glance.
 */
const RELIC_ART: Record<RelicId, (tier: string) => string> = {
  // Tactical Sling: angled olive nylon strap, steel quick-release clip, carabiner ring.
  sling: t => art(`
    <path d="M6 34L36 8l5 5-30 26z" fill="${OLIVE}" ${o}/>
    <path d="M11 32l4-3.5M17 27l4-3.5M23 22l4-3.5M29 17l4-3.5" stroke="${OLIVE_DARK}" stroke-width="2"/>
    <rect x="18" y="17" width="10" height="12" rx="2" transform="rotate(-41 23 23)" fill="${STEEL_LIGHT}" ${o}/>
    <rect x="21" y="21" width="4" height="4" transform="rotate(-41 23 23)" fill="${t}"/>
    <circle cx="35" cy="34" r="6.5" fill="none" stroke="${INK}" stroke-width="4.2"/>
    <circle cx="35" cy="34" r="6.5" fill="none" stroke="${STEEL_LIGHT}" stroke-width="2.2"/>
    ${hi('M8 32l27-23.5')}`),
  // Kevlar Rig: layered plate carrier, MOLLE stripes, ceramic shoulder pads.
  kevlar_rig: t => art(`
    <path d="M12 9l7-3h10l7 3 2 31H10z" fill="${TAN}" ${o}/>
    <path d="M14 20h20M14 25h20M14 30h20M14 35h20" stroke="${TAN_DARK}" stroke-width="2"/>
    <path d="M18 20v15M24 20v15M30 20v15" stroke="${TAN}" stroke-width="1.4"/>
    <rect x="6" y="7" width="9" height="10" rx="3" fill="#d8d2c2" ${o}/>
    <rect x="33" y="7" width="9" height="10" rx="3" fill="#d8d2c2" ${o}/>
    <rect x="20" y="11" width="8" height="5" rx="1" fill="${t}" ${o}/>
    ${hi('M14 11h20')}`),
  // Reflex Chip: matte PCB with gold edge pins and a glowing cyan core.
  reflex_chip: t => art(`
    <path d="M14 5v5M20 5v5M26 5v5M32 5v5M14 38v5M20 38v5M26 38v5M32 38v5M5 14h5M5 20h5M5 26h5M5 32h5M38 14h5M38 20h5M38 26h5M38 32h5" stroke="${BRASS}" stroke-width="2.2"/>
    <rect x="9" y="9" width="30" height="30" rx="3" fill="#1c2a24" ${o}/>
    <path d="M13 16h6v-3M35 32h-6v3M13 32h4" fill="none" stroke="#2f5546" stroke-width="1.3"/>
    <rect x="17" y="17" width="14" height="14" rx="2" fill="#0b1b24" ${o}/>
    <rect x="20" y="20" width="8" height="8" rx="1" fill="#38d6ff"/>
    <rect x="22" y="22" width="4" height="4" fill="#d9f7ff"/>
    <rect x="12" y="34" width="5" height="2" fill="${t}"/>`),
  // Salvage Scanner: rugged handheld radar, green and amber sweep screen, stub antenna.
  salvage_scanner: t => art(`
    <path d="M32 4v9" stroke="${STEEL_DARK}" stroke-width="3" stroke-linecap="round"/>
    <circle cx="32" cy="4" r="2.4" fill="${t}" ${o}/>
    <rect x="10" y="11" width="28" height="31" rx="5" fill="${OLIVE_DARK}" ${o}/>
    <rect x="14" y="15" width="20" height="16" rx="2" fill="#0d1d14" ${o}/>
    <circle cx="24" cy="23" r="6" fill="none" stroke="#2e7d4f" stroke-width="1.2"/>
    <path d="M24 23l5-4" stroke="#4ade80" stroke-width="2" stroke-linecap="round"/>
    <circle cx="27" cy="21" r="1.4" fill="#fbbf24"/>
    <circle cx="17" cy="37" r="2" fill="${STEEL_LIGHT}"/><circle cx="24" cy="37" r="2" fill="${STEEL_LIGHT}"/><circle cx="31" cy="37" r="2" fill="${STEEL_LIGHT}"/>
    ${hi('M12 14v24')}`),
  // AP Ammo Box: open dark steel box of brass rounds with black steel penetrator tips.
  ap_ammo: t => art(`
    ${round(12, 6, 20, '#1b1d21')}${round(20, 6, 20, '#1b1d21')}${round(28, 6, 20, '#1b1d21')}${round(36, 6, 20, '#1b1d21')}
    <path d="M5 22h38v18H5z" fill="${STEEL}" ${o}/>
    <path d="M5 26h38" stroke="${STEEL_DARK}" stroke-width="1.6"/>
    <rect x="14" y="30" width="20" height="5" rx="1" fill="${t}" ${o}/>
    ${hi('M7 24v14')}`),
  // Auto-Injector: dual-cartridge rig with an emerald fluid gauge and steel plunger.
  auto_injector: t => art(`
    <path d="M22 4h4v8h-4z" fill="${STEEL_LIGHT}" ${o}/>
    <rect x="17" y="3" width="14" height="3.5" rx="1" fill="${STEEL_LIGHT}" ${o}/>
    <rect x="12" y="12" width="10" height="24" rx="3" fill="${STEEL}" ${o}/>
    <rect x="26" y="12" width="10" height="24" rx="3" fill="${STEEL}" ${o}/>
    <rect x="14.5" y="17" width="5" height="16" rx="1.5" fill="#10b981"/>
    <rect x="28.5" y="21" width="5" height="12" rx="1.5" fill="#10b981"/>
    <rect x="9" y="34" width="30" height="7" rx="2" fill="${STEEL_DARK}" ${o}/>
    <circle cx="34" cy="37.5" r="1.8" fill="${t}"/>
    ${hi('M14 14v20M28 14v20')}`),
  // Recon Uplink: compact comm transceiver, folding antenna, gold target reticle diamond.
  recon_uplink: t => art(`
    <path d="M14 13L6 3" stroke="${INK}" stroke-width="3.4" stroke-linecap="round"/>
    <path d="M14 13L6 3" stroke="${STEEL_LIGHT}" stroke-width="1.6" stroke-linecap="round"/>
    <rect x="9" y="12" width="26" height="29" rx="4" fill="${OLIVE_LIGHT}" ${o}/>
    <rect x="13" y="16" width="18" height="9" rx="1.5" fill="#11181c" ${o}/>
    <path d="M15 20.5h9" stroke="#7cc7a4" stroke-width="1.6"/>
    <circle cx="16" cy="34" r="2" fill="${STEEL_DARK}"/><circle cx="22" cy="34" r="2" fill="${STEEL_DARK}"/><circle cx="28" cy="34" r="2" fill="${STEEL_DARK}"/>
    <path d="M38 6l6 6-6 6-6-6z" fill="#facc15" ${o}/>
    <circle cx="38" cy="12" r="1.6" fill="${t === '#facc15' ? INK : t}"/>
    ${hi('M11 15v23')}`),
};

/** A relic's shaded icon tinted with its tier colour. */
export function relicIcon(relic: RelicId, tier: Tier): string {
  return RELIC_ART[relic](RELIC_TIER_COLOR[tier]);
}

/**
 * Optional raster overrides, e.g. `./assets/items/plating.png`. Empty today: add an entry
 * when a painted icon exists and every shop card picks it up through `itemIcon`. Only
 * listed files are requested, so a missing override never causes a 404.
 */
export const ITEM_IMAGE_OVERRIDES: Partial<Record<ItemId, string>> = {};

/** HTML for an item's icon: the raster override when one is registered, else the SVG. */
export function itemIcon(item: ItemId): string {
  const src = ITEM_IMAGE_OVERRIDES[item];
  return src ? `<img src="${src}" alt="" width="48" height="48" decoding="async">` : ITEM_ART[item];
}


/** Corner glyph naming each weapon's behaviour; Coil also uses it as its full thumbnail. */
export const WEAPON_GLYPHS: Record<WeaponId, string> = {
  pulse: svg('<circle cx="12" cy="12" r="3"/><path d="M17 12h5M2 12h3" /><circle cx="12" cy="12" r="7" opacity=".5"/>'),
  scatter: svg('<path d="M3 12h4"/><path d="m9 12 12-6M9 12h12M9 12l12 6"/>'),
  arc: svg('<path d="m13 2-7 11h6l-1 9 7-11h-6z"/>'),
  rail: svg('<path d="M2 12h20"/><path d="M5 8v8M19 9l3 3-3 3"/>'),
  cryo: svg('<path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17"/><path d="m9.5 3.5 2.5 2 2.5-2M9.5 20.5l2.5-2 2.5 2"/>'),
  coil: svg('<circle cx="12" cy="12" r="2.5"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="9.5" opacity=".55"/>'),
  thermite: svg('<path d="M12 3c3 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-5 3-7 1 2 2 3 3 3 0-3-1-5 0-7z"/>'),
  axe: svg('<path d="M4 20 15 9"/><path d="M13 5c3 0 6 3 6 6l-4 1-3-3z"/>'),
  turret: svg('<path d="M6 21l6-7 6 7M12 14v7"/><rect x="7" y="7" width="10" height="7" rx="1.5"/><path d="M17 10.5h5"/>'),
};

export const PAUSE_ICON = svg('<path d="M8.5 5v14M15.5 5v14" stroke-width="3"/>');
export const SOUND_ICON = svg('<path d="M4 9.5h3.5L12 5v14l-4.5-4.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>');
export const MUTED_ICON = svg('<path d="M4 9.5h3.5L12 5v14l-4.5-4.5H4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>');
