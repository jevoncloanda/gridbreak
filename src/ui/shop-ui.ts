import { ITEMS } from '../engine/data/items';
import { WEAPONS } from '../engine/data/weapons';
import { buyOffer, canBuyOffer, chooseUpgrade, leaveShop, rerollCost, rerollShop, rerollUpgrades, toggleLock, WEAPON_LIMIT } from '../engine/shop';
import type { GameState, ItemId, Stats } from '../engine/types';

const statLabels: Record<keyof Stats, string> = {
  maxHp: 'max HP', speed: 'speed', armor: 'armor', dodge: 'dodge', crit: 'crit',
  damage: 'damage', haste: 'haste', regen: 'HP/sec',
};
const percentage = new Set(['dodge', 'crit', 'damage', 'haste']);
function itemDetails(item: ItemId): string {
  return Object.entries(ITEMS[item].stats).map(([stat, value]) => {
    const percent = percentage.has(stat);
    return `${value > 0 ? '+' : ''}${Number((value * (percent ? 100 : 1)).toFixed(2))}${percent ? '%' : ''} ${statLabels[stat as keyof Stats]}`;
  }).join(' Â· ');
}

export function showShop(root: HTMLElement, state: GameState, refresh: () => void, sound: () => void): void {
  const { shop, player } = state;
  const panel = document.createElement('section');
  panel.className = 'panel shop-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'shop-heading');
  panel.innerHTML = `<header><p class="eyebrow">Wave ${state.wave} complete</p><h1 id="shop-heading">Supply Depot</h1><p>${player.scrap} Scrap</p></header>`;
  const act = (change: () => boolean) => () => {
    if (change()) { refresh(); sound(); }
  };
  const card = (name: string, detail: string, action?: string, clicked?: () => void, disabled = false) => {
    const el = document.createElement('article');
    el.className = 'shop-card';
    const heading = document.createElement('h3');
    heading.textContent = name;
    const description = document.createElement('p');
    description.textContent = detail;
    el.append(heading, description);
    if (action && clicked) {
      const button = makeButton(action, clicked, disabled);
      button.setAttribute('aria-label', `${name}: ${action}`);
      el.append(button);
    }
    return el;
  };
  const group = (heading: string, className: string) => {
    const title = document.createElement('h2');
    title.textContent = heading;
    const grid = document.createElement('div');
    grid.className = className;
    panel.append(title, grid);
    return grid;
  };
  if (shop.pendingLevels > 0) {
    const picks = group(`Choose an upgrade (${shop.pendingLevels} remaining)`, 'shop-grid upgrade-grid');
    shop.picks.forEach((item, index) => picks.append(card(ITEMS[item].name, itemDetails(item), 'Choose', act(() => chooseUpgrade(state, index)))));
    panel.append(makeButton("Reroll upgrades Â· 3 Scrap", act(() => rerollUpgrades(state)), player.scrap < 3));
  }
  const offers = group('Offers', 'shop-grid');
  shop.slots.forEach((offer, index) => {
    if (!offer) { offers.append(card('Sold out', 'This slot is empty.')); return; }
    let name: string, detail: string;
    if (offer.kind === 'weapon') {
      const weapon = WEAPONS[offer.weapon][offer.tier];
      name = `${weapon.name} · Tier ${offer.tier}`;
      detail = `${weapon.damage} damage${weapon.shots > 1 ? ` × ${weapon.shots}` : ''} · ${weapon.cooldown}s cooldown`;
    } else {
      name = ITEMS[offer.item].name;
      detail = itemDetails(offer.item);
    }
    const eligible = canBuyOffer(state, index);
    const label = player.scrap < offer.price ? `${offer.price} Scrap needed` : !eligible ? 'Inventory full' : `Buy · ${offer.price} Scrap`;
    offers.append(card(name, detail, label, act(() => buyOffer(state, index)), !eligible));
  });
  const inventory = group(`Weapons (${player.weapons.length}/${WEAPON_LIMIT})`, 'inventory');
  const hint = document.createElement('p');
  hint.className = 'muted';
  hint.textContent = 'Buying a matching weapon below Tier 4 automatically merges it.';
  inventory.before(hint);
  player.weapons.forEach(({ kind, tier }) => {
    const chip = document.createElement('span');
    chip.textContent = `${WEAPONS[kind][tier].name} Â· Tier ${tier}`;
    inventory.append(chip);
  });
  const controls = document.createElement('footer');
  controls.className = 'panel-actions';
  const cost = rerollCost(state);
  const lock = makeButton(shop.locked ? 'Unlock offers' : 'Lock offers', () => {
    if (state.phase !== 'shop') return;
    toggleLock(state);
    refresh();
    sound();
  });
  lock.title = 'Keep unsold offers for the next shop';
  const next = makeButton(`Start Wave ${state.wave + 1}`, act(() => leaveShop(state)), shop.pendingLevels > 0);
  next.className = 'primary';
  controls.append(lock, makeButton(`Reroll Â· ${cost} Scrap`, act(() => rerollShop(state)), shop.locked || player.scrap < cost), next);
  panel.append(controls);
  const oldFocus = root.contains(document.activeElement) ? document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent : undefined;
  root.replaceChildren(panel);
  const buttons = Array.from(panel.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
  (buttons.find(button => (button.getAttribute('aria-label') ?? button.textContent) === oldFocus)
    ?? (shop.pendingLevels > 0 ? buttons[0] : next))?.focus({ preventScroll: true });
}

function makeButton(label: string, action: () => void, disabled = false): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.disabled = disabled;
  button.onclick = action;
  return button;
}
