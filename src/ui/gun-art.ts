import type { Tier, WeaponId } from '../engine/types';

/*
 * Layered weapon illustrations, authored as inline SVG so thumbnails stay crisp at any
 * size. Each archetype has its own silhouette; `currentColor` carries the weapon accent
 * and `--tier` (set by the caller's tier class) colours the trim and tier pips.
 * 96x48 viewBox, muzzle pointing right.
 */

const METAL_DARK = '#1f2838';
const METAL = '#3a475d';
const METAL_LIGHT = '#71839f';
const OUTLINE = '#0a0f18';

const outline = `stroke="${OUTLINE}" stroke-width="1.5" stroke-linejoin="round"`;

const BODIES: Record<WeaponId, string> = {
  // Compact sidearm with a ring emitter.
  pulse: `
    <path d="M26 28h12l-3 14h-10z" fill="${METAL_DARK}" ${outline}/>
    <rect x="18" y="15" width="44" height="15" rx="4" fill="${METAL}" ${outline}/>
    <rect x="22" y="17" width="36" height="3" rx="1.5" fill="${METAL_LIGHT}"/>
    <rect x="62" y="18" width="12" height="9" rx="2" fill="${METAL_DARK}" ${outline}/>
    <rect x="30" y="22" width="18" height="5" rx="2" fill="currentColor"/>
    <circle cx="79" cy="22.5" r="6" fill="none" stroke="currentColor" stroke-width="3"/>
    <circle cx="79" cy="22.5" r="2" fill="#fff"/>`,
  // Wide body, pump and three stacked barrels.
  scatter: `
    <path d="M4 18h14v12H8z" fill="${METAL_DARK}" ${outline}/>
    <path d="M24 29h10l-2 12h-9z" fill="${METAL_DARK}" ${outline}/>
    <rect x="16" y="14" width="44" height="17" rx="3" fill="${METAL}" ${outline}/>
    <rect x="58" y="14" width="28" height="5" rx="1.5" fill="${METAL_DARK}" ${outline}/>
    <rect x="58" y="20.5" width="30" height="5" rx="1.5" fill="${METAL_DARK}" ${outline}/>
    <rect x="58" y="27" width="28" height="5" rx="1.5" fill="${METAL_DARK}" ${outline}/>
    <rect x="38" y="31" width="30" height="6" rx="2" fill="${METAL_LIGHT}" ${outline}/>
    <rect x="22" y="18" width="5" height="9" rx="1" fill="currentColor"/>
    <rect x="29" y="18" width="5" height="9" rx="1" fill="currentColor"/>
    <rect x="36" y="18" width="5" height="9" rx="1" fill="currentColor"/>`,
  // Energy blade on a guarded hilt, lightning along the edge.
  arc: `
    <rect x="6" y="20" width="22" height="8" rx="3" fill="${METAL_DARK}" ${outline}/>
    <rect x="28" y="11" width="6" height="26" rx="2" fill="${METAL}" ${outline}/>
    <path d="M34 17 86 22l4 2-4 2-52 5z" fill="${METAL_LIGHT}" ${outline}/>
    <path d="M36 24h8l4-4 5 7 5-7 5 7 5-7 5 7 6-3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M86 18l6-4M86 30l6 4" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>`,
  // Long twin rails with charging coils.
  rail: `
    <path d="M2 19h14v11H6z" fill="${METAL_DARK}" ${outline}/>
    <rect x="14" y="15" width="28" height="18" rx="3" fill="${METAL}" ${outline}/>
    <path d="M22 33h8l-2 9h-7z" fill="${METAL_DARK}" ${outline}/>
    <rect x="40" y="15.5" width="54" height="4" rx="1" fill="${METAL_LIGHT}" ${outline}/>
    <rect x="40" y="28.5" width="54" height="4" rx="1" fill="${METAL_LIGHT}" ${outline}/>
    <path d="M42 24h50" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
    <rect x="50" y="13" width="5" height="22" rx="1.5" fill="currentColor" ${outline}/>
    <rect x="63" y="13" width="5" height="22" rx="1.5" fill="currentColor" ${outline}/>
    <rect x="76" y="13" width="5" height="22" rx="1.5" fill="currentColor" ${outline}/>`,
  // Pressurised tank feeding a flared nozzle with frost fins.
  cryo: `
    <path d="M26 30h10l-2 12h-9z" fill="${METAL_DARK}" ${outline}/>
    <rect x="12" y="15" width="44" height="17" rx="5" fill="${METAL}" ${outline}/>
    <circle cx="27" cy="23.5" r="9" fill="currentColor" ${outline}/>
    <circle cx="24.5" cy="21" r="2.5" fill="#fff" opacity=".75"/>
    <path d="M56 17h16l14-5v23l-14-5H56z" fill="${METAL_DARK}" ${outline}/>
    <path d="M62 14l3-5 3 5M62 33l3 5 3-5M74 12l3-5 3 5M74 35l3 5 3-5" fill="currentColor" stroke="${OUTLINE}" stroke-width="1"/>
    <path d="M86 18v11" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>`,
  // Shockwave emitter: a mounted ring stack.
  coil: `
    <path d="M10 26h12l-3 14H9z" fill="${METAL_DARK}" ${outline}/>
    <rect x="8" y="16" width="34" height="12" rx="3" fill="${METAL}" ${outline}/>
    <rect x="40" y="19" width="10" height="6" fill="${METAL_LIGHT}" ${outline}/>
    <circle cx="66" cy="22" r="17" fill="${METAL_DARK}" ${outline}/>
    <circle cx="66" cy="22" r="13" fill="none" stroke="currentColor" stroke-width="3"/>
    <circle cx="66" cy="22" r="7.5" fill="none" stroke="currentColor" stroke-width="2.5" opacity=".8"/>
    <circle cx="66" cy="22" r="3" fill="#fff"/>`,
};

/** Tier pips plus, from Tier 2, a tier-coloured underline trim. */
function tierLayer(tier: Tier): string {
  let pips = '';
  for (let i = 0; i < tier; i++) pips += `<path d="M${8 + i * 9} 44l3-3 3 3-3 3z" fill="var(--tier, #c9d4e3)" stroke="${OUTLINE}" stroke-width="1"/>`;
  const trim = tier >= 2 ? `<path d="M${8 + tier * 9 + 2} 44H92" stroke="var(--tier, #c9d4e3)" stroke-width="1.5" stroke-linecap="round" opacity="${0.35 + tier * 0.12}"/>` : '';
  return pips + trim;
}

export function gunArt(kind: WeaponId, tier: Tier = 1): string {
  return `<svg class="gun-svg" viewBox="0 0 96 48" aria-hidden="true" focusable="false">${BODIES[kind]}${tierLayer(tier)}</svg>`;
}
