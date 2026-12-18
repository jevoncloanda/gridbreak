import { BADGES, type BadgeDefinition, type BadgeId } from '../engine/data/badges';

/*
 * Milestone medals as layered tactical ribbons: a striped ribbon in the badge colour over a
 * brass medal with an emblem per badge. Locked medals render as a muted steel silhouette.
 */
const INK = '#0d1014';
const EMBLEM: Record<BadgeId, string> = {
  first_clear: '<path d="M24 25l3 6 6.5 1-4.7 4.6 1.1 6.4-5.9-3.1-5.9 3.1 1.1-6.4-4.7-4.6 6.5-1z"/>',
  hardcore_vet: '<path d="M18 27l6 4 6-4v6l-6 4-6-4zM18 33l6 4 6-4v3l-6 4-6-4z"/>',
  mortar_breaker: '<path d="M24 26v14M17 33h14"/><circle cx="24" cy="33" r="5.5" fill="none"/>',
  twin_slayer: '<path d="M18 39l6-12 6 12M20.5 34h7"/>',
  full_kit: '<path d="M16 29h16M16 33h16M16 37h16"/>',
  relic_master: '<path d="M24 25l7 8-7 8-7-8z"/>',
  door_kicker: '<path d="M18 26h10v14H18zM24 33h1.5"/>',
  daily_op: '<circle cx="24" cy="33" r="6.5" fill="none"/><path d="M24 29v4l3 2"/>',
};

export function badgeArt(def: BadgeDefinition, unlocked: boolean): string {
  const ribbon = unlocked ? def.color : '#4a5058';
  const medal = unlocked ? '#c9a24a' : '#3b4047';
  const rim = unlocked ? '#8f6f2a' : '#2a2e33';
  const mark = unlocked ? INK : '#5b626b';
  return `<svg class="medal-svg" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <path d="M14 3h9l3 18h-9z" fill="${ribbon}" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M34 3h-9l-3 18h9z" fill="${ribbon}" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M17.5 3l2.2 18M30.5 3l-2.2 18" stroke="${unlocked ? '#fff' : '#6b727b'}" stroke-width="1.4" opacity=".55"/>
    <circle cx="24" cy="33" r="12" fill="${rim}" stroke="${INK}" stroke-width="1.6"/>
    <circle cx="24" cy="33" r="9.5" fill="${medal}"/>
    <g fill="${mark}" stroke="${mark}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${EMBLEM[def.id]}</g>
    ${unlocked ? '<path d="M16.5 28a9 9 0 0 1 6-4" fill="none" stroke="#fff" stroke-width="1.4" stroke-linecap="round" opacity=".45"/>' : ''}
  </svg>`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** One medal tile: art, name, and the unlock condition (always shown for locked medals). */
export function medalTile(def: BadgeDefinition, unlocked: boolean, compact = false): HTMLElement {
  const tile = el('li', `medal ${unlocked ? 'is-unlocked' : 'is-locked'}${compact ? ' is-compact' : ''}`);
  tile.title = `${def.name}: ${def.condition}${unlocked ? '' : ' (locked)'}`;
  const art = el('span', 'medal-art');
  art.innerHTML = badgeArt(def, unlocked);
  const text = el('span', 'medal-text');
  text.append(el('span', 'medal-name', def.name));
  if (!compact) text.append(el('span', 'medal-condition', unlocked ? def.condition : `Locked: ${def.condition}`));
  tile.append(art, text);
  return tile;
}

/** The Medals drawer: a small dialog over the title panel listing all 8 medals. */
export function medalsDrawer(unlocked: readonly BadgeId[], onClose: () => void): HTMLElement {
  const drawer = el('section', 'medals-drawer');
  drawer.setAttribute('role', 'dialog');
  drawer.setAttribute('aria-modal', 'true');
  drawer.setAttribute('aria-labelledby', 'medals-heading');
  const head = el('header', 'medals-head');
  const heading = el('h2', undefined, `Medals ${unlocked.length}/${BADGES.length}`);
  heading.id = 'medals-heading';
  const close = el('button', 'medals-close', 'Close');
  close.type = 'button';
  close.addEventListener('click', onClose);
  head.append(heading, close);
  const list = el('ul', 'medal-grid');
  for (const def of BADGES) list.append(medalTile(def, unlocked.includes(def.id)));
  drawer.append(head, list);
  drawer.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  });
  return drawer;
}
