import type { ItemId, WeaponId } from '../engine/types';

// Authored 24px line icons, one stroke weight, coloured through currentColor.
// The Kenney pack has no item art, so passive modules use these.
const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;

export const ITEM_ICONS: Record<ItemId, string> = {
  plating: svg('<path d="M12 3 4 6v6c0 4.4 3.4 7.8 8 9 4.6-1.2 8-4.6 8-9V6z"/><path d="M8 11h8M8 15h8"/>'),
  thrusters: svg('<path d="M9 3h6l1 9H8z"/><path d="M8 12h8l-1.5 3h-5z"/><path d="M10.5 18 12 21l1.5-3"/>'),
  shield: svg('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><path d="M12 3.5v4M12 16.5v4M3.5 12h4M16.5 12h4"/>'),
  phase: svg('<path d="M4 8c3-3 6 3 9 0s5-1 7 0"/><path d="M4 13c3-3 6 3 9 0s5-1 7 0" opacity=".65"/><path d="M4 18c3-3 6 3 9 0s5-1 7 0" opacity=".35"/>'),
  scope: svg('<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="1.5"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>'),
  amplifier: svg('<path d="M5 19V9M10 19V5M15 19v-7M20 19V8"/><path d="M3 19h18"/>'),
  capacitor: svg('<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M10 2h4"/><path d="m13 8-3 5h4l-3 5"/>'),
  repair: svg('<path d="M12 21s-7.5-4.6-7.5-10A4.5 4.5 0 0 1 12 8a4.5 4.5 0 0 1 7.5 3c0 5.4-7.5 10-7.5 10z"/><path d="M12 11v5M9.5 13.5h5"/>'),
  overclock: svg('<circle cx="12" cy="13" r="8"/><path d="M12 13 16 8"/><path d="M9 2h6"/><path d="M5.5 7.5 4 6M18.5 7.5 20 6"/>'),
  bulwark: svg('<rect x="3" y="5" width="18" height="15" rx="1.5"/><path d="M3 10h18M3 15h18M9 5v5M15 10v5M9 15v5"/>'),
  glassLens: svg('<path d="M12 3 20 12 12 21 4 12z"/><path d="M12 3v18M4 12h16" opacity=".55"/>'),
  lightFrame: svg('<path d="M4 20 12 4l8 16"/><path d="M7.5 13h9M6 17h12"/>'),
};

/** Corner glyph naming each weapon's behaviour; Coil also uses it as its full thumbnail. */
export const WEAPON_GLYPHS: Record<WeaponId, string> = {
  pulse: svg('<circle cx="12" cy="12" r="3"/><path d="M17 12h5M2 12h3" /><circle cx="12" cy="12" r="7" opacity=".5"/>'),
  scatter: svg('<path d="M3 12h4"/><path d="m9 12 12-6M9 12h12M9 12l12 6"/>'),
  arc: svg('<path d="m13 2-7 11h6l-1 9 7-11h-6z"/>'),
  rail: svg('<path d="M2 12h20"/><path d="M5 8v8M19 9l3 3-3 3"/>'),
  cryo: svg('<path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17"/><path d="m9.5 3.5 2.5 2 2.5-2M9.5 20.5l2.5-2 2.5 2"/>'),
  coil: svg('<circle cx="12" cy="12" r="2.5"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="9.5" opacity=".55"/>'),
};

export const PAUSE_ICON = svg('<path d="M8.5 5v14M15.5 5v14" stroke-width="3"/>');
export const SOUND_ICON = svg('<path d="M4 9.5h3.5L12 5v14l-4.5-4.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>');
export const MUTED_ICON = svg('<path d="M4 9.5h3.5L12 5v14l-4.5-4.5H4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>');
