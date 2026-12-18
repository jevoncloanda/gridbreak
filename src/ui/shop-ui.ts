import { ITEM_EFFECT, ITEMS } from '../engine/data/items';
import { RELIC_TIER_COLOR, RELICS } from '../engine/data/relics';
import { THERMITE_DURATION, WEAPONS } from '../engine/data/weapons';
import {
  buyOffer, canBuyOffer, canRepair, chooseUpgrade, leaveShop, overchargeCost, overchargeWeapon, REPAIR_FRACTION, repairCost,
  repairHull, rerollCost, rerollShop, rerollUpgrades, sellRefund, sellWeapon, toggleLock, WEAPON_LIMIT,
} from '../engine/shop';
import type { GameState, ItemId, RelicId, Stats, Tier, Weapon, WeaponId } from '../engine/types';
import { SCRAP_ICON } from '../render/assets';
import { WEAPON_COLOR } from '../render/sprites';
import { gunArt, WEAPON_BLURB } from './gun-art';
import { itemIcon, relicIcon, WEAPON_GLYPHS } from './icons';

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
  const effect = ITEM_EFFECT[item];
  if (effect) return effect.map(text => ({ text, tone: 'up' }));
  return Object.entries(ITEMS[item].stats).map(([stat, value]) => {
    const percent = percentage.has(stat);
    const amount = Number((value * (percent ? 100 : 1)).toFixed(2));
    return { text: `${value > 0 ? '+' : ''}${amount}${percent ? '%' : ''} ${statLabels[stat as keyof Stats]}`, tone: value > 0 ? 'up' : 'down' };
  });
}

function weaponStats(kind: WeaponId, tier: Tier): Stat[] {
  const w = WEAPONS[kind][tier];
  if (w.burn) return [{ text: `${w.damage} burn/s` }, { text: `${THERMITE_DURATION}s patch` }, { text: `${w.cooldown}s cd` }];
  if (w.meleeRadius) return [{ text: `${w.damage} dmg` }, { text: 'cleave 140°' }, { text: `${w.cooldown}s cd` }];
  if (w.turretLife) return [{ text: `${w.turretDamage} dmg` }, { text: `sentry ${w.turretLife}s` }, { text: `${w.cooldown}s cd` }];
  const stats: Stat[] = [{ text: `${Number((w.damage / w.burst).toFixed(1))} dmg` }];
  if (w.shots > 1) stats.push({ text: `${w.shots} shots` });
  if (w.ricochets) stats.push({ text: `${w.burst}-round burst` });
  if (w.pierce) stats.push({ text: `pierce ${w.pierce}` });
  if (w.slow) stats.push({ text: `slow ${w.slow}s` });
  stats.push({ text: `${w.cooldown}s cd` });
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
  glyph.innerHTML = itemIcon(item);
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
    price.append(scrapIcon(), `${cost}`);
    button.append(price);
  }
  return button;
}

/** Armory foley: a generic click, a bolt-rack clack on a weapon buy, a heavier lock-in chord on Tier 3-4 merges. */
export type ShopCue = 'shop' | 'buy' | 'merge';

export function showShop(root: HTMLElement, state: GameState, refresh: () => void, sound: (cue: ShopCue) => void): void {
  const { shop, player } = state;
  const leveling = shop.pendingLevels > 0;
  const panel = el('section', `panel shop-panel ${leveling ? 'is-leveling' : 'is-offers'}`);
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'shop-heading');

  const act = (change: () => boolean, cue: ShopCue | (() => ShopCue) = 'shop') => () => {
    armedSell = null;
    const chosen = typeof cue === 'function' ? cue() : cue;
    if (change()) { refresh(); sound(chosen); }
  };

  const head = el('header', 'shop-head');
  const titles = el('div', 'shop-title-group');
  const heading = el('h1', undefined, 'Armory');
  heading.id = 'shop-heading';
  const status = el('p', 'shop-status', `Wave ${state.wave} complete`);
  titles.append(heading, status);
  if (leveling) {
    titles.append(el('span', 'section-note shop-level-badge', `Level up · ${shop.pendingLevels} remaining`));
  }

  const headRight = el('div', 'shop-head-right');
  const wallet = el('p', 'wallet');
  const amount = el('strong', undefined, String(player.scrap));
  wallet.append(scrapIcon(), amount, ' ', el('span', undefined, 'Salvage'));
  headRight.append(wallet);

  const shortcuts: Shortcuts = { panel, digits: [], reroll: undefined, start: undefined };
  let next: HTMLButtonElement | undefined;
  if (!leveling) {
    next = makeButton(`Start Wave ${state.wave + 1}`, act(() => leaveShop(state)), false, undefined, 'Enter');
    next.classList.add('primary', 'start');
    shortcuts.start = next;
    headRight.append(next);
  }

  head.append(titles, headRight);
  panel.append(head);

  if (leveling) {
    const picks = el('div', 'shop-grid upgrade-grid');
    shop.picks.forEach((item, index) => {
      const name = ITEMS[item].name;
      const card = el('article', 'shop-card upgrade-card tier-item');
      const button = makeButton('Choose', act(() => chooseUpgrade(state, index)), false, undefined, String(index + 1));
      button.classList.add('buy', 'choose');
      button.setAttribute('aria-label', `${name}: Choose`);
      shortcuts.digits.push(button);
      card.append(itemArt(item), el('h3', undefined, name), statList(itemStats(item)), button);
      picks.append(card);
    });
    panel.append(picks);

    const rerollBar = el('footer', 'shop-upgrade-footer');
    const reroll = makeButton('Reroll upgrades', act(() => rerollUpgrades(state)), player.scrap < UPGRADE_REROLL, UPGRADE_REROLL, 'R');
    reroll.classList.add('ghost');
    shortcuts.reroll = reroll;
    rerollBar.append(reroll);
    panel.append(rerollBar);
  } else {
    const offers = el('div', 'shop-grid offers-grid');
    shop.slots.forEach((offer, index) => {
      if (!offer) {
        const empty = el('article', 'shop-card is-sold');
        empty.append(el('div', 'card-art'), el('h3', undefined, 'Sold out'), el('p', 'card-note', 'Empty slot'));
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
      const key = String(index + 1);
      let button: HTMLButtonElement;
      if (eligible) {
        const cue: ShopCue = !weapon ? 'shop' : (merge ?? 0) >= 3 ? 'merge' : 'buy';
        button = makeButton('Buy', act(() => buyOffer(state, index), cue), false, offer.price, key);
        button.classList.add('buy', 'primary');
        button.setAttribute('aria-label', `${name}: Buy ${offer.price} Salvage`);
      } else {
        const reason = affordable ? 'Full' : `Need ${offer.price - player.scrap}`;
        button = makeButton(reason, () => undefined, true, affordable ? undefined : offer.price, key);
        button.classList.add('buy');
        button.setAttribute('aria-label', `${name}: ${affordable ? 'Inventory full' : `${offer.price} Salvage needed`}`);
        card.classList.add('is-unavailable');
      }
      shortcuts.digits[index] = button;
      card.append(art, el('h3', undefined, name));
      if (weapon) card.append(el('p', 'card-note', WEAPON_BLURB[offer.weapon]));
      card.append(statList(weapon ? weaponStats(offer.weapon, offer.tier) : itemStats(offer.item)), button);
      offers.append(card);
    });
    panel.append(offers);

    const bottom = el('div', 'shop-bottom');
    const toolbar = el('div', 'shop-toolbar');
    const cost = rerollCost(state);
    const lock = makeButton(shop.locked ? 'Unlock offers' : 'Lock offers', () => {
      if (state.phase !== 'shop') return;
      armedSell = null;
      toggleLock(state);
      refresh();
      sound('shop');
    });
    lock.setAttribute('aria-pressed', String(shop.locked));
    lock.title = 'Keep unsold offers for the next shop';
    const reroll = makeButton('Reroll offers', act(() => rerollShop(state)), shop.locked || player.scrap < cost, cost, 'R');
    shortcuts.reroll = reroll;

    const heal = Math.min(player.stats.maxHp - player.hp, player.stats.maxHp * REPAIR_FRACTION);
    const repairPrice = repairCost(state);
    const full = player.hp >= player.stats.maxHp;
    const repair = makeButton(full ? 'HP full' : `Heal +${Math.ceil(heal)}`, act(() => repairHull(state)), !canRepair(state), full ? undefined : repairPrice);
    repair.classList.add('repair');
    repair.setAttribute('aria-label', full ? 'Field medic: health is full' : `Heal ${Math.ceil(heal)} Health for ${repairPrice} Salvage`);

    const slotLimit = player.maxWeaponSlots || WEAPON_LIMIT;
    const weaponsHeading = el('h2', 'loadout-heading', `Weapons (${player.weapons.length}/${slotLimit})`);
    const ownedRelics = Object.entries(player.relics) as [RelicId, Tier][];
    if (ownedRelics.length) {
      const strip = el('div', 'relic-badges');
      for (const [id, tier] of ownedRelics) {
        const chip = el('span', 'relic-chip');
        const icon = el('span', 'relic-icon');
        icon.innerHTML = relicIcon(id, tier);
        chip.append(icon, id === 'sling' ? `SLING ${slotLimit}/8` : `${RELICS[id].short} T${tier}`);
        chip.style.setProperty('--relic-tier', RELIC_TIER_COLOR[tier]);
        chip.title = `${RELICS[id].name} (Tier ${tier}): ${RELICS[id].summary}`;
        strip.append(chip);
      }
      toolbar.append(lock, reroll, repair, strip, weaponsHeading);
    } else {
      toolbar.append(lock, reroll, repair, weaponsHeading);
    }

    const inventory = el('div', `loadout-list${player.weapons.length > 6 ? ' is-expanded' : ''}`);
    const lastWeapon = player.weapons.length <= 1;
    player.weapons.forEach(({ kind, tier }, index) => {
      const weaponName = WEAPONS[kind][tier].name;
      const row = el('article', `loadout-row tier-${tier}`);
      row.style.setProperty('--weapon', WEAPON_COLOR[kind]);
      const gun = el('span', 'loadout-gun');
      gun.innerHTML = gunArt(kind, tier);
      const text = el('span', 'loadout-text');
      text.append(el('span', 'loadout-name', `${weaponName} T${tier}`));
      const actionsBox = el('span', 'loadout-actions');
      const upgrade = overchargeCost(state, index);
      const overcharge = upgrade === null
        ? makeButton('Max', () => undefined, true)
        : makeButton(`T${tier + 1}`, act(() => overchargeWeapon(state, index), () => tier + 1 >= 3 ? 'merge' : 'buy'), player.scrap < upgrade, upgrade);
      overcharge.classList.add('overcharge');
      overcharge.setAttribute('aria-label', upgrade === null
        ? `${weaponName} Tier ${tier}: max tier`
        : `Upgrade ${weaponName} to Tier ${tier + 1} for ${upgrade} Salvage`);
      const refund = sellRefund({ kind, tier, cooldown: 0 });
      const key = `${index}:${kind}:${tier}`;
      const armed = armedSell === key;
      const sell = makeButton(armed ? 'Confirm' : 'Sell', () => {
        if (armedSell !== key) { armedSell = key; refresh(); return; }
        armedSell = null;
        if (sellWeapon(state, index)) sound('shop');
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

    bottom.append(toolbar, inventory);
    panel.append(bottom);
  }

  active = shortcuts;
  const label = (node: Element | null | undefined) => node?.getAttribute('aria-label') ?? node?.textContent;
  const oldFocus = root.contains(document.activeElement) ? label(document.activeElement) : undefined;
  root.replaceChildren(panel);
  const buttons = Array.from(panel.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
  (panel.querySelector<HTMLButtonElement>('.sell.is-armed')
    ?? buttons.find(button => label(button) === oldFocus)
    ?? (leveling ? buttons[0] : next))?.focus({ preventScroll: true });
}
