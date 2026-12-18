import { ITEMS } from '../engine/data/items';
import { WEAPONS } from '../engine/data/weapons';
import { buyOffer, canBuyOffer, chooseUpgrade, leaveShop, rerollCost, rerollShop, rerollUpgrades, toggleLock, WEAPON_LIMIT } from '../engine/shop';
import type { GameState, ItemId, Stats, Tier, Weapon, WeaponId } from '../engine/types';
import { SCRAP_ICON, WEAPON_ICON } from '../render/assets';
import { WEAPON_COLOR } from '../render/sprites';
import { ITEM_ICONS, WEAPON_GLYPHS } from './icons';

const UPGRADE_REROLL = 3;
const statLabels: Record<keyof Stats, string> = {
  maxHp: 'max HP', speed: 'speed', armor: 'armor', dodge: 'dodge', crit: 'crit',
  damage: 'damage', haste: 'haste', regen: 'HP/sec',
};
const percentage = new Set(['dodge', 'crit', 'damage', 'haste']);

type Stat = { text: string; tone?: 'up' | 'down' };

function itemStats(item: ItemId): Stat[] {
  return Object.entries(ITEMS[item].stats).map(([stat, value]) => {
    const percent = percentage.has(stat);
    const amount = Number((value * (percent ? 100 : 1)).toFixed(2));
    return { text: `${value > 0 ? '+' : ''}${amount}${percent ? '%' : ''} ${statLabels[stat as keyof Stats]}`, tone: value > 0 ? 'up' : 'down' };
  });
}

function weaponStats(kind: WeaponId, tier: Tier): Stat[] {
  const w = WEAPONS[kind][tier];
  const stats: Stat[] = [{ text: `${w.damage} dmg` }];
  if (w.shots > 1) stats.push({ text: `${w.shots} shots` });
  if (w.chains) stats.push({ text: `${w.chains} chains` });
  if (w.pierce) stats.push({ text: `pierce ${w.pierce}` });
  if (w.slow) stats.push({ text: `slow ${w.slow}s` });
  stats.push({ text: `${w.cooldown}s cooldown` });
  return stats;
}

/** Mirrors the engine's merge chain so the card can promise the resulting tier. */
export function mergedTier(weapons: readonly Weapon[], kind: WeaponId, tier: Tier): Tier | null {
  if (tier >= 4) return null;
  const index = weapons.findIndex(w => w.kind === kind && w.tier === tier);
  if (index < 0) return null;
  let merged = tier + 1;
  while (merged < 4 && weapons.some((w, i) => i !== index && w.kind === kind && w.tier === merged)) merged++;
  return merged as Tier;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function scrapIcon(): HTMLImageElement {
  const img = el('img', 'scrap-icon');
  img.src = SCRAP_ICON;
  img.alt = '';
  img.width = 16;
  img.height = 16;
  return img;
}

function weaponArt(kind: WeaponId): HTMLElement {
  const art = el('div', 'card-art weapon-art');
  art.style.setProperty('--weapon', WEAPON_COLOR[kind]);
  const icon = WEAPON_ICON[kind];
  if (icon) {
    const img = el('img', 'weapon-sprite');
    img.src = icon;
    img.alt = '';
    art.append(img);
    const glyph = el('span', 'weapon-glyph');
    glyph.innerHTML = WEAPON_GLYPHS[kind];
    art.append(glyph);
  } else {
    const glyph = el('span', 'weapon-glyph is-hero');
    glyph.innerHTML = WEAPON_GLYPHS[kind];
    art.append(glyph);
  }
  return art;
}

function itemArt(item: ItemId): HTMLElement {
  const art = el('div', 'card-art item-art');
  const glyph = el('span', 'item-glyph');
  glyph.innerHTML = ITEM_ICONS[item];
  art.append(glyph);
  return art;
}

function statList(stats: Stat[]): HTMLUListElement {
  const list = el('ul', 'card-stats');
  for (const stat of stats) {
    const li = el('li', stat.tone, stat.text);
    list.append(li);
  }
  return list;
}

/** Button with a label and an optional Scrap cost, separated by layout rather than glyphs. */
function makeButton(label: string, action: () => void, disabled = false, cost?: number): HTMLButtonElement {
  const button = el('button');
  button.type = 'button';
  button.disabled = disabled;
  button.onclick = action;
  button.append(el('span', 'button-label', label));
  if (cost !== undefined) {
    button.append(' ');
    const price = el('span', 'cost');
    price.append(scrapIcon(), `${cost} Scrap`);
    button.append(price);
  }
  return button;
}

export function showShop(root: HTMLElement, state: GameState, refresh: () => void, sound: () => void): void {
  const { shop, player } = state;
  const panel = el('section', 'panel shop-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'shop-heading');

  const head = el('header', 'shop-head');
  const titles = el('div');
  const heading = el('h1', undefined, 'Supply Depot');
  heading.id = 'shop-heading';
  titles.append(heading, el('p', 'shop-status', `Wave ${state.wave} complete`));
  const wallet = el('p', 'wallet');
  const amount = el('strong', undefined, String(player.scrap));
  wallet.append(scrapIcon(), amount, ' ', el('span', undefined, 'Scrap'));
  head.append(titles, wallet);
  panel.append(head);

  const act = (change: () => boolean) => () => {
    if (change()) { refresh(); sound(); }
  };
  const section = (title: string, className: string, note?: string) => {
    const row = el('div', 'section-head');
    row.append(el('h2', undefined, title));
    if (note) row.append(el('span', 'section-note', note));
    const grid = el('div', className);
    panel.append(row, grid);
    return grid;
  };

  if (shop.pendingLevels > 0) {
    const picks = section('Level up: choose an upgrade', 'shop-grid upgrade-grid', `${shop.pendingLevels} remaining`);
    shop.picks.forEach((item, index) => {
      const name = ITEMS[item].name;
      const card = el('article', 'shop-card upgrade-card tier-item');
      const button = makeButton('Choose', act(() => chooseUpgrade(state, index)));
      button.classList.add('buy');
      button.setAttribute('aria-label', `${name}: Choose`);
      card.append(itemArt(item), el('h3', undefined, name), statList(itemStats(item)), button);
      picks.append(card);
    });
    const reroll = makeButton('Reroll upgrades', act(() => rerollUpgrades(state)), player.scrap < UPGRADE_REROLL, UPGRADE_REROLL);
    reroll.classList.add('ghost');
    panel.append(reroll);
  }

  const offers = section('Offers', 'shop-grid', shop.locked ? 'Locked for next shop' : undefined);
  shop.slots.forEach((offer, index) => {
    if (!offer) {
      const empty = el('article', 'shop-card is-sold');
      empty.append(el('div', 'card-art'), el('h3', undefined, 'Sold out'), el('p', 'card-note', 'This slot is empty.'));
      offers.append(empty);
      return;
    }
    const weapon = offer.kind === 'weapon';
    const name = weapon ? WEAPONS[offer.weapon][offer.tier].name : ITEMS[offer.item].name;
    const card = el('article', `shop-card ${weapon ? `tier-${offer.tier}` : 'tier-item'}`);
    const art = weapon ? weaponArt(offer.weapon) : itemArt(offer.item);
    art.append(el('span', 'tier-badge', weapon ? `Tier ${offer.tier}` : 'Module'));
    const merge = weapon ? mergedTier(player.weapons, offer.weapon, offer.tier) : null;
    if (merge) {
      card.classList.add('will-merge');
      art.append(el('span', 'merge-badge', `MERGE → Tier ${merge}`));
    }
    const affordable = player.scrap >= offer.price;
    const eligible = canBuyOffer(state, index);
    let button: HTMLButtonElement;
    if (eligible) {
      button = makeButton('Buy', act(() => buyOffer(state, index)), false, offer.price);
      button.classList.add('buy', 'primary');
      button.setAttribute('aria-label', `${name}: Buy ${offer.price} Scrap`);
    } else {
      const reason = affordable ? 'Inventory full' : `Need ${offer.price - player.scrap} more`;
      button = makeButton(reason, () => undefined, true, affordable ? undefined : offer.price);
      button.classList.add('buy');
      button.setAttribute('aria-label', `${name}: ${affordable ? 'Inventory full' : `${offer.price} Scrap needed`}`);
      card.classList.add('is-unavailable');
    }
    card.append(art, el('h3', undefined, name), statList(weapon ? weaponStats(offer.weapon, offer.tier) : itemStats(offer.item)), button);
    offers.append(card);
  });

  const inventory = section(`Weapons (${player.weapons.length}/${WEAPON_LIMIT})`, 'inventory', 'Matching weapons below Tier 4 merge on purchase');
  player.weapons.forEach(({ kind, tier }) => {
    const chip = el('span', `inv-chip tier-${tier}`);
    chip.style.setProperty('--weapon', WEAPON_COLOR[kind]);
    const glyph = el('span', 'inv-glyph');
    glyph.innerHTML = WEAPON_GLYPHS[kind];
    chip.append(glyph, el('span', 'inv-name', WEAPONS[kind][tier].name), ' ', el('span', 'inv-tier', `Tier ${tier}`));
    inventory.append(chip);
  });

  const controls = el('footer', 'panel-actions shop-actions');
  const cost = rerollCost(state);
  const lock = makeButton(shop.locked ? 'Unlock offers' : 'Lock offers', () => {
    if (state.phase !== 'shop') return;
    toggleLock(state);
    refresh();
    sound();
  });
  lock.setAttribute('aria-pressed', String(shop.locked));
  lock.title = 'Keep unsold offers for the next shop';
  const reroll = makeButton('Reroll offers', act(() => rerollShop(state)), shop.locked || player.scrap < cost, cost);
  const next = makeButton(`Start Wave ${state.wave + 1}`, act(() => leaveShop(state)), shop.pendingLevels > 0);
  next.classList.add('primary', 'start');
  controls.append(lock, reroll, next);
  panel.append(controls);

  const label = (node: Element | null | undefined) => node?.getAttribute('aria-label') ?? node?.textContent;
  const oldFocus = root.contains(document.activeElement) ? label(document.activeElement) : undefined;
  root.replaceChildren(panel);
  const buttons = Array.from(panel.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
  (buttons.find(button => label(button) === oldFocus)
    ?? (shop.pendingLevels > 0 ? buttons[0] : next))?.focus({ preventScroll: true });
}
