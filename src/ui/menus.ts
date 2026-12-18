import { DIFFICULTIES, STARTING_WEAPONS, type StartingWeapon } from '../engine/data/difficulty';
import { RELIC_TIER_COLOR, RELICS } from '../engine/data/relics';
import type { Difficulty, GameState, RelicId, Tier } from '../engine/types';
import { WEAPON_COLOR } from '../render/sprites';
import { runScore, type SaveData } from '../storage/save';
import { gunArt } from './gun-art';

type View = 'title' | 'pause' | 'dead' | 'victory';
type Actions = {
  play: () => void; resume: () => void; restart: () => void;
  mute: () => void; shake: () => void; endless: () => void;
  loadout: (choice: { weapon: StartingWeapon } | { difficulty: Difficulty }) => void;
};
type ButtonAction = Exclude<keyof Actions, 'loadout'>;

const content: Record<View, { title: string; caption: string; eyebrow: string }> = {
  title: { title: 'GRIDBREAK', eyebrow: 'Compound Defense', caption: 'Hold the compound for ten waves. Spend Salvage at the Armory between waves. Take down the Juggernaut.' },
  pause: { title: 'Paused', eyebrow: 'Holding position', caption: 'Resume when you’re ready.' },
  dead: { title: 'Run Over', eyebrow: 'Operator down', caption: 'Re-equip and try another run.' },
  victory: { title: 'Victory', eyebrow: 'Compound secured', caption: 'Juggernaut down. Enter Endless to see how far you can go.' },
};

const LOADOUTS: Record<StartingWeapon, { name: string; role: string }> = {
  pulse: { name: 'Glock 17', role: '9mm pistol, long reach' },
  scatter: { name: 'M870', role: 'Pump shotgun, close spread' },
  arc: { name: 'MP5', role: 'Three-round SMG burst, ricochets' },
  rail: { name: 'M24 DMR', role: 'Marksman rifle, pierces' },
};
const DIFFICULTY_ROLE: Record<Difficulty, string> = {
  standard: 'The intended campaign',
  hardcore: '+35% enemy HP, +20% spawns and Salvage per wave',
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function option(group: string, value: string, name: string, role: string, checked: boolean, art: HTMLElement | null, onPick: () => void): HTMLLabelElement {
  const label = el('label', 'choice');
  const input = el('input');
  input.type = 'radio';
  input.name = group;
  input.value = value;
  input.checked = checked;
  input.dataset.focusKey = `${group}:${value}`;
  input.addEventListener('change', () => { if (input.checked) onPick(); });
  const text = el('span', 'choice-text');
  text.append(el('span', 'choice-name', name), el('span', 'choice-role', role));
  label.append(input);
  if (art) label.append(art);
  label.append(text);
  return label;
}

function weaponArt(weapon: StartingWeapon): HTMLElement {
  const art = el('span', 'choice-art tier-1');
  art.style.setProperty('--weapon', WEAPON_COLOR[weapon]);
  art.innerHTML = gunArt(weapon, 1);
  return art;
}

function loadoutPicker(save: SaveData, actions: Actions): HTMLElement {
  const form = el('form', 'loadout');
  form.addEventListener('submit', event => event.preventDefault());
  const weapons = el('fieldset', 'choice-group weapon-choices');
  weapons.append(el('legend', undefined, 'Starting weapon'));
  for (const weapon of STARTING_WEAPONS) {
    const { name, role } = LOADOUTS[weapon];
    weapons.append(option('weapon', weapon, name, role, save.weapon === weapon, weaponArt(weapon), () => actions.loadout({ weapon })));
  }
  const difficulty = el('fieldset', 'choice-group difficulty-choices');
  difficulty.append(el('legend', undefined, 'Difficulty'));
  for (const id of Object.keys(DIFFICULTIES) as Difficulty[]) {
    const choice = option('difficulty', id, DIFFICULTIES[id].name, DIFFICULTY_ROLE[id], save.difficulty === id, null, () => actions.loadout({ difficulty: id }));
    choice.classList.add(`difficulty-${id}`);
    difficulty.append(choice);
  }
  form.append(weapons, difficulty);
  return form;
}

export function showMenu(root: HTMLElement, view: View, state: GameState, save: SaveData, loading: boolean, actions: Actions, installButton?: HTMLButtonElement): void {
  const { title, caption, eyebrow } = content[view];
  const panel = el('section', `panel menu-panel menu-${view}`);
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'menu-heading');
  const header = el('header');
  const heading = el('h1', undefined, title);
  heading.id = 'menu-heading';
  header.append(el('p', 'eyebrow', eyebrow), heading, el('p', undefined, caption));
  panel.append(header);
  if (view === 'title') panel.append(loadoutPicker(save, actions));

  const summary = el('dl', 'run-summary');
  const entries: [string, number][] = view === 'title'
    ? [['High score', save.highScore], ['Runs', save.runs], ['Victories', save.victories], ['Kills', save.kills],
      ['Best wave, Standard', save.bestWaveByDifficulty.standard], ['Best wave, Hardcore', save.bestWaveByDifficulty.hardcore]]
    : [['High score', save.highScore], [`Best wave, ${DIFFICULTIES[state.difficulty].name}`, save.bestWaveByDifficulty[state.difficulty]]];
  if (view === 'dead' || view === 'victory') entries.unshift(['Wave', state.wave], ['Score', runScore(state)]);
  for (const [label, value] of entries) {
    const entry = el('div');
    entry.append(el('dt', undefined, label), el('dd', undefined, String(value)));
    summary.append(entry);
  }
  if (view === 'title') summary.classList.add('lifetime');
  panel.append(summary);
  if (view === 'pause') {
    const p = state.player;
    const intel = el('div', 'pause-intel');
    const stats = el('p', 'pause-stats',
      `HP ${Math.ceil(p.hp)}/${p.stats.maxHp} · Armor ${Math.round(p.stats.armor)} · Speed ${Math.round(p.stats.speed)} · Crit ${Math.round(p.stats.crit * 100)}% · Slots ${p.weapons.length}/${p.maxWeaponSlots}`);
    intel.append(stats);
    const owned = Object.entries(p.relics) as [RelicId, Tier][];
    const badges = el('div', 'relic-badges');
    if (owned.length) {
      for (const [id, tier] of owned) {
        const chip = el('span', 'relic-chip', id === 'sling' ? `Tactical Sling (${p.maxWeaponSlots}/8)` : `${RELICS[id].name} T${tier}`);
        chip.style.setProperty('--relic-tier', RELIC_TIER_COLOR[tier]);
        badges.append(chip);
      }
    } else {
      badges.append(el('span', 'muted', 'No Special Relics found yet — breach landmark rooms or defeat Wave 10+ bosses.'));
    }
    intel.append(badges);
    panel.append(intel);
  }
  if (view === 'title' || view === 'pause') {
    panel.append(el('p', 'muted', 'Move: WASD / arrows. Dash: Space / Shift. Pause: Esc / P. On touch, drag on the left to move.'));
  }
  const footer = el('footer', 'panel-actions');
  const add = (key: ButtonAction, label: string, options: { primary?: boolean; pressed?: boolean } = {}) => {
    const button = el('button', options.primary ? 'primary' : undefined, label);
    button.type = 'button';
    button.dataset.action = key;
    button.dataset.focusKey = key;
    if (options.pressed !== undefined) button.setAttribute('aria-pressed', String(options.pressed));
    button.onclick = actions[key];
    footer.append(button);
    return button;
  };
  if (view === 'title') {
    const play = add('play', 'Play', { primary: true });
    play.disabled = loading;
    if (loading) {
      play.setAttribute('aria-busy', 'true');
      const status = el('p', 'menu-loading', 'Loading arena art');
      status.setAttribute('role', 'status');
      panel.append(status);
    }
  }
  if (view === 'pause') add('resume', 'Resume', { primary: true });
  if (view === 'victory') add('endless', 'Continue Endless', { primary: true });
  if (view !== 'title') add('restart', 'Restart', { primary: view === 'dead' });
  add('mute', 'Mute audio', { pressed: save.muted });
  add('shake', 'Screen shake', { pressed: save.shake });
  panel.append(footer);
  const oldKey = root.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.focusKey : undefined;
  if (installButton && (view === 'title' || view === 'pause')) footer.append(installButton);
  root.replaceChildren(panel);
  const target = oldKey ? Array.from(panel.querySelectorAll<HTMLElement>('[data-focus-key]')).find(node => node.dataset.focusKey === oldKey && !node.hidden) : undefined;
  (target ?? footer.querySelector<HTMLButtonElement>('.primary:not(:disabled)'))?.focus({ preventScroll: true });
}
