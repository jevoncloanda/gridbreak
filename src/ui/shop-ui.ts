import { ITEMS } from '../engine/data/items';
import { WEAPONS } from '../engine/data/weapons';
import {
  buyOffer, canBuyOffer, canRepair, chooseUpgrade, leaveShop, overchargeCost, overchargeWeapon, REPAIR_FRACTION, repairCost,
  repairHull, rerollCost, rerollShop, rerollUpgrades, sellRefund, sellWeapon, toggleLock, WEAPON_LIMIT,
} from '../engine/shop';
import type { GameState, ItemId, Stats, Tier, Weapon, WeaponId } from '../engine/types';
import { SCRAP_ICON } from '../render/assets';
import { WEAPON_COLOR } from '../render/sprites';
import { gunArt, WEAPON_BLURB } from './gun-art';
import { ITEM_ICONS, WEAPON_GLYPHS } from './icons';

/** Inventory slot awaiting its second "Confirm sell" press, as `index:kind:tier`. */
let armedSell: string | null = null;

const UPGRADE_REROLL = 3;
const statLabels: Record<keyof Stats, string> = {
  maxHp: 'max health', speed: 'speed', armor: 'armor', dodge: 'dodge', crit: 'crit',
  damage: 'damage', haste: 'haste', regen: 'health/sec',
};
const percentage = new Set(['dodge', 'crit', 'damage', 'haste']);

type Stat = { text: string; tone?: 'up' | 'down' };

/** Buttons reachable from the keyboard in the shop that is currently on screen. */
interface Shortcuts {
  panel: HTMLElement;
  /** Index 0 is key 1: upgrade picks while levelling, otherwise the offer slots. */
  digits: (HTMLButtonElement | undefined)[];
  reroll: HTMLButtonElement | undefined;
  start: HTMLButtonElement | undefined;
}
let active: Shortcuts | undefined;

// One listener for the page's lifetime; each render swaps the target buttons.
window.addEventListener('keydown', event => {
  const shortcuts = active;
  if (!shortcuts?.panel.isConnected || shortcuts.panel.closest('[hidden]') || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
  const target = event.target instanceof HTMLElement ? event.target : null;
  if (target?.closest('input, textarea, select, [contenteditable]')) return;
  let button: HTMLButtonElement | undefined;
  if (/^[1-9]$/.test(event.key)) button = shortcuts.digits[Number(event.key) - 1];
  else if (event.key === 'r' || event.key === 'R') button = shortcuts.reroll;
  else if (event.key === 'Enter') {
    // Enter keeps its native meaning on any other focused button, so keyboard users can still buy with it.
    if (target instanceof HTMLButtonElement && target !== shortcuts.start) return;
    button = shortcuts.start;
  }
  if (!button) return;
  event.preventDefault();
  if (!button.disabled) button.click();
});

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

function weaponArt(kind: WeaponId, tier: Tier): HTMLElement {
  const art = el('div', 'card-art weapon-art');
  art.style.setProperty('--weapon', WEAPON_COLOR[kind]);
  const gun = el('span', 'gun');
  gun.innerHTML = gunArt(kind, tier);
  const glyph = el('span', 'weapon-glyph');
  glyph.innerHTML = WEAPON_GLYPHS[kind];
  art.append(gun, glyph);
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

/** Button with a label and an optional Salvage cost, separated by layout rather than glyphs. */
function makeButton(label: string, action: () => void, disabled = false, cost?: number, key?: string): HTMLButtonElement {
  const button = el('button');
  button.type = 'button';
  button.disabled = disabled;
  button.onclick = action;
  if (key) {
    // Desktop-only hint; hidden from the accessible name, which aria-keyshortcuts carries instead.
    const cap = el('kbd', 'keycap', key);
    cap.setAttribute('aria-hidden', 'true');
    button.append(cap);
    button.setAttribute('aria-keyshortcuts', key === 'Enter' ? 'Enter' : key.toUpperCase());
  }
  button.append(el('span', 'button-label', label));
  if (cost !== undefined) {
    button.append(' ');
    const price = el('span', 'cost');
    price.append(scrapIcon(), `${cost} Salvage`);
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
  const heading = el('h1', undefined, 'Armory');
  heading.id = 'shop-heading';
  titles.append(heading, el('p', 'shop-status', `Wave ${state.wave} complete`));
  const wallet = el('p', 'wallet');
  const amount = el('strong', undefined, String(player.scrap));
  wallet.append(scrapIcon(), amount, ' ', el('span', undefined, 'Salvage'));
  head.append(titles, wallet);
  panel.append(head);

  const act = (change: () => boolean) => () => {
    armedSell = null;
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

  const shortcuts: Shortcuts = { panel, digits: [], reroll: undefined, start: undefined };
  const leveling = shop.pendingLevels > 0;
  if (leveling) {
    const picks = section('Level up: choose an upgrade', 'shop-grid upgrade-grid', `${shop.pendingLevels} remaining`);
    shop.picks.forEach((item, index) => {
      const name = ITEMS[item].name;
      const card = el('article', 'shop-card upgrade-card tier-item');
      const button = makeButton('Choose', act(() => chooseUpgrade(state, index)), false, undefined, String(index + 1));
      button.classList.add('buy');
      button.setAttribute('aria-label', `${name}: Choose`);
      shortcuts.digits.push(button);
      card.append(itemArt(item), el('h3', undefined, name), statList(itemStats(item)), button);
      picks.append(card);
    });
    const reroll = makeButton('Reroll upgrades', act(() => rerollUpgrades(state)), player.scrap < UPGRADE_REROLL, UPGRADE_REROLL, 'R');
    reroll.classList.add('ghost');
    shortcuts.reroll = reroll;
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
    const art = weapon ? weaponArt(offer.weapon, offer.tier) : itemArt(offer.item);
    art.append(el('span', 'tier-badge', weapon ? `Tier ${offer.tier}` : 'Gear'));
    const merge = weapon ? mergedTier(player.weapons, offer.weapon, offer.tier) : null;
    if (merge) {
      card.classList.add('will-merge');
      art.append(el('span', 'merge-badge', `MERGE → Tier ${merge}`));
    }
    const affordable = player.scrap >= offer.price;
    const eligible = canBuyOffer(state, index);
    const key = leveling ? undefined : String(index + 1);
    let button: HTMLButtonElement;
    if (eligible) {
      button = makeButton('Buy', act(() => buyOffer(state, index)), false, offer.price, key);
      button.classList.add('buy', 'primary');
      button.setAttribute('aria-label', `${name}: Buy ${offer.price} Salvage`);
    } else {
      const reason = affordable ? 'Inventory full' : `Need ${offer.price - player.scrap} more`;
      button = makeButton(reason, () => undefined, true, affordable ? undefined : offer.price, key);
      button.classList.add('buy');
      button.setAttribute('aria-label', `${name}: ${affordable ? 'Inventory full' : `${offer.price} Salvage needed`}`);
      card.classList.add('is-unavailable');
    }
    if (!leveling) shortcuts.digits[index] = button;
    card.append(art, el('h3', undefined, name));
    if (weapon) card.append(el('p', 'card-note', WEAPON_BLURB[offer.weapon]));
    card.append(statList(weapon ? weaponStats(offer.weapon, offer.tier) : itemStats(offer.item)), button);
    offers.append(card);
  });

  const inventory = section(`Weapons (${player.weapons.length}/${WEAPON_LIMIT})`, 'loadout-list',
    'Matching weapons below Tier 4 merge on purchase or upgrade');
  const lastWeapon = player.weapons.length <= 1;
  player.weapons.forEach(({ kind, tier }, index) => {
    const weaponName = WEAPONS[kind][tier].name;
    const row = el('article', `loadout-row tier-${tier}`);
    row.style.setProperty('--weapon', WEAPON_COLOR[kind]);
    const gun = el('span', 'loadout-gun');
    gun.innerHTML = gunArt(kind, tier);
    const text = el('span', 'loadout-text');
    text.append(el('span', 'loadout-name', `${weaponName} Tier ${tier}`), el('span', 'loadout-role', index === 0 ? 'Primary' : `Slot ${index + 1}`));
    const actionsBox = el('span', 'loadout-actions');
    const upgrade = overchargeCost(state, index);
    const overcharge = upgrade === null
      ? makeButton('Max tier', () => undefined, true)
      : makeButton(`Upgrade T${tier + 1}`, act(() => overchargeWeapon(state, index)), player.scrap < upgrade, upgrade);
    overcharge.classList.add('overcharge');
    overcharge.setAttribute('aria-label', upgrade === null
      ? `${weaponName} Tier ${tier}: max tier`
      : `Upgrade ${weaponName} to Tier ${tier + 1} for ${upgrade} Salvage`);
    const refund = sellRefund({ kind, tier, cooldown: 0 });
    const key = `${index}:${kind}:${tier}`;
    const armed = armedSell === key;
    const sell = makeButton(armed ? 'Confirm sell' : 'Sell', () => {
      if (armedSell !== key) { armedSell = key; refresh(); return; }
      armedSell = null;
      if (sellWeapon(state, index)) sound();
      refresh();
    }, lastWeapon);
    sell.append(' ', el('span', 'refund', `+${refund}`));
    sell.classList.add('sell');
    if (armed) sell.classList.add('is-armed');
    sell.setAttribute('aria-label', lastWeapon
      ? `${weaponName} Tier ${tier}: your last weapon can't be sold`
      : `${armed ? 'Confirm selling' : 'Sell'} ${weaponName} Tier ${tier} for ${refund} Salvage`);
    if (lastWeapon) sell.title = 'Keep at least one weapon equipped';
    actionsBox.append(overcharge, sell);
    row.append(gun, text, actionsBox);
    inventory.append(row);
  });

  const services = section('Field services', 'services');
  const repairCard = el('article', 'service-card');
  const heal = Math.min(player.stats.maxHp - player.hp, player.stats.maxHp * REPAIR_FRACTION);
  const hull = el('span', 'service-text');
  hull.append(el('span', 'loadout-name', 'Field medic'),
    el('span', 'loadout-role', `${Math.ceil(player.hp)} / ${player.stats.maxHp} Health`));
  const repairPrice = repairCost(state);
  const full = player.hp >= player.stats.maxHp;
  const repair = makeButton(full ? 'Health full' : `Heal +${Math.ceil(heal)}`, act(() => repairHull(state)), !canRepair(state), full ? undefined : repairPrice);
  repair.classList.add('repair');
  repair.setAttribute('aria-label', full ? 'Field medic: health is full' : `Heal ${Math.ceil(heal)} Health for ${repairPrice} Salvage`);
  repairCard.append(hull, repair);
  services.append(repairCard);

  const controls = el('footer', 'panel-actions shop-actions');
  const cost = rerollCost(state);
  const lock = makeButton(shop.locked ? 'Unlock offers' : 'Lock offers', () => {
    if (state.phase !== 'shop') return;
    armedSell = null;
    toggleLock(state);
    refresh();
    sound();
  });
  lock.setAttribute('aria-pressed', String(shop.locked));
  lock.title = 'Keep unsold offers for the next shop';
  const reroll = makeButton('Reroll offers', act(() => rerollShop(state)), shop.locked || player.scrap < cost, cost, leveling ? undefined : 'R');
  const next = makeButton(`Start Wave ${state.wave + 1}`, act(() => leaveShop(state)), leveling, undefined, 'Enter');
  next.classList.add('primary', 'start');
  if (!leveling) shortcuts.reroll = reroll;
  shortcuts.start = next;
  active = shortcuts;
  controls.append(lock, reroll, next);
  panel.append(controls);

  const label = (node: Element | null | undefined) => node?.getAttribute('aria-label') ?? node?.textContent;
  const oldFocus = root.contains(document.activeElement) ? label(document.activeElement) : undefined;
  root.replaceChildren(panel);
  const buttons = Array.from(panel.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
  (panel.querySelector<HTMLButtonElement>('.sell.is-armed')
    ?? buttons.find(button => label(button) === oldFocus)
    ?? (shop.pendingLevels > 0 ? buttons[0] : next))?.focus({ preventScroll: true });
}
