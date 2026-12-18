import { bossMilestoneLabel } from '../engine/data/bosses';
import { BADGES, type BadgeId } from '../engine/data/badges';
import { OPERATOR_IDS, OPERATORS } from '../engine/data/classes';
import { DIFFICULTIES, STARTING_WEAPONS, type StartingWeapon } from '../engine/data/difficulty';
import { RELIC_TIER_COLOR, RELICS } from '../engine/data/relics';
import { WEAPONS } from '../engine/data/weapons';
import type { Difficulty, GameState, OperatorClass, RelicId, Tier, WeaponId } from '../engine/types';
import { WEAPON_COLOR } from '../render/sprites';
import { runScore, type SaveData } from '../storage/save';
import { gunArt } from './gun-art';
import { relicIcon } from './icons';
import { medalsDrawer, medalTile } from './medals';
import { copySeedButton } from './share';

type View = 'title' | 'pause' | 'dead' | 'victory';
type Actions = {
  play: () => void; resume: () => void; restart: () => void;
  mute: () => void; shake: () => void; endless: () => void;
  /** Starts today's Daily Challenge seed. */
  daily: () => void;
  /** Drops a shared `?seed=` lock so Play draws random maps again. */
  clearSeed: () => void;
  /** Post-run: a new random seed, or the run's own seed again. */
  playAgain: () => void; replay: () => void;
  loadout: (choice: { weapon: StartingWeapon } | { difficulty: Difficulty } | { operator: OperatorClass }) => void;
  /** Pause sliders: live while dragging, `commit` once released so the save is written once. */
  volume: (bus: 'sfx' | 'music', value: number, commit: boolean) => void;
};
type ButtonAction = Exclude<keyof Actions, 'loadout' | 'volume'>;

/** What the menus need to know about seeds; the host owns the clock and the URL. */
export interface SeedInfo {
  /** The current or last run's seed code. */
  code: string;
  /** The Daily Challenge date of that run, or null for a normal run. */
  daily: string | null;
  /** A `?seed=` code locked on the title screen, or null for random maps. */
  shared: string | null;
  /** Today's UTC date and its Daily Challenge code. */
  today: string; todayCode: string;
  /** Shareable link for the current run's seed. */
  link: () => string;
}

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
  hardcore: '+35% HP, +20% spawns',
};
/** Short pill captions; the full summary is the pill's tooltip. */
const OPERATOR_ROLE: Record<OperatorClass, string> = {
  pointman: '+10% speed, fast dash',
  breacher: '+armor, +15% HP, close dmg',
  marksman: '+10% crit, +18% range',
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
  // Operator Class: a compact 3-pill segmented selector beside Difficulty.
  const operator = el('fieldset', 'choice-group operator-choices');
  operator.append(el('legend', undefined, 'Operator'));
  for (const id of OPERATOR_IDS) {
    const choice = option('operator', id, OPERATORS[id].name, OPERATOR_ROLE[id], save.operator === id, null, () => actions.loadout({ operator: id }));
    choice.classList.add('pill', `operator-${id}`);
    choice.title = OPERATORS[id].role;
    operator.append(choice);
  }
  const row = el('div', 'choice-row');
  row.append(difficulty, operator);
  form.append(weapons, row);
  return form;
}

function summaryList(entries: [string, string | number, string?][], className: string): HTMLDListElement {
  const summary = el('dl', className);
  for (const [label, value, sub] of entries) {
    const entry = el('div');
    entry.append(el('dt', undefined, label), el('dd', undefined, String(value)));
    if (sub !== undefined) entry.append(el('dd', 'stat-sub', sub));
    summary.append(entry);
  }
  return summary;
}

/** Shared-seed badge or random-map note, plus the Daily Challenge entry, on the title screen. */
function seedBar(save: SaveData, seed: SeedInfo, button: (key: ButtonAction, label: string) => HTMLButtonElement): HTMLElement {
  const bar = el('div', 'seed-bar');
  const left = el('div', 'seed-current');
  if (seed.shared) {
    const badge = el('span', 'seed-badge', 'Shared Seed: ');
    badge.append(el('strong', undefined, seed.shared));
    badge.setAttribute('data-seed', seed.shared);
    left.append(badge, button('clearSeed', 'Clear / Random'));
  } else {
    left.append(el('span', 'seed-note', 'Random map each run'));
  }
  const daily = button('daily', 'Daily Challenge');
  daily.classList.add('daily-button');
  daily.append(el('span', 'daily-code', `${seed.today} · ${seed.todayCode}`));
  const best = save.dailyBest?.date === seed.today ? save.dailyBest.wave : 0;
  const right = el('div', 'seed-daily');
  right.append(daily, el('span', 'daily-best', best ? `Today’s best: Wave ${best}` : 'No Daily run yet today'));
  bar.append(left, right);
  return bar;
}

/** Compact damage total: 830, 4.2k, 12k, 1.3M. */
export function formatDamage(value: number): string {
  const n = Math.max(0, Math.round(value));
  if (n < 1000) return String(n);
  if (n < 10_000) return `${(n / 1000).toFixed(1)}k`;
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

function runKit(state: GameState): HTMLElement {
  const kit = el('div', 'run-kit');
  const weapons = el('div', 'kit-weapons');
  weapons.setAttribute('aria-label', 'Equipped weapons and damage dealt');
  // One chip per archetype (best tier, copy count), with its share of the run's damage.
  const kinds = new Map<WeaponId, { tier: Tier; count: number }>();
  for (const { kind, tier } of state.player.weapons) {
    const entry = kinds.get(kind);
    if (entry) { entry.count++; entry.tier = Math.max(entry.tier, tier) as Tier; } else kinds.set(kind, { tier, count: 1 });
  }
  const damage = (kind: WeaponId) => state.damageByWeapon[kind] ?? 0;
  const top = Math.max(1, ...[...kinds.keys()].map(damage));
  const ordered = [...kinds.entries()].sort((a, b) => damage(b[0]) - damage(a[0]));
  for (const [kind, { tier, count }] of ordered) {
    const chip = el('span', `kit-weapon tier-${tier}`);
    chip.style.setProperty('--weapon', WEAPON_COLOR[kind]);
    const dealt = damage(kind);
    chip.title = `${WEAPONS[kind][tier].name} Tier ${tier}${count > 1 ? ` x${count}` : ''}: ${Math.round(dealt)} damage`;
    const art = el('span', 'kit-gun');
    art.innerHTML = gunArt(kind, tier);
    const info = el('span', 'kit-info');
    const bar = el('span', 'kit-bar');
    bar.style.setProperty('--share', String(Math.max(0.04, dealt / top)));
    info.append(el('span', 'kit-dmg', formatDamage(dealt)), bar);
    chip.append(art, el('span', 'kit-tier', `T${tier}${count > 1 ? `×${count}` : ''}`), info);
    weapons.append(chip);
  }
  const row = el('div', 'kit-row');
  row.append(relicBadges(state, 'No relics found'));
  kit.append(weapons, row);
  return kit;
}

function relicBadges(state: GameState, empty: string): HTMLElement {
  const p = state.player;
  const owned = Object.entries(p.relics) as [RelicId, Tier][];
  const badges = el('div', 'relic-badges');
  if (owned.length) {
    for (const [id, tier] of owned) {
      const chip = el('span', 'relic-chip');
      const icon = el('span', 'relic-icon');
      icon.innerHTML = relicIcon(id, tier);
      chip.append(icon, id === 'sling' ? `Tactical Sling (${p.maxWeaponSlots}/8)` : `${RELICS[id].name} T${tier}`);
      chip.title = RELICS[id].summary;
      chip.style.setProperty('--relic-tier', RELIC_TIER_COLOR[tier]);
      badges.append(chip);
    }
  } else {
    badges.append(el('span', 'muted', empty));
  }
  return badges;
}

/** Compact SFX and Music sliders for the Pause menu. */
function volumeSliders(save: SaveData, actions: Actions): HTMLElement {
  const row = el('div', 'volume-sliders');
  for (const [bus, label, value] of [['sfx', 'SFX', save.sfxVolume], ['music', 'Music', save.musicVolume]] as const) {
    const field = el('label', 'volume-field');
    const input = el('input');
    input.type = 'range';
    input.min = '0'; input.max = '100'; input.step = '5';
    input.value = String(Math.round(value * 100));
    input.dataset.focusKey = `volume:${bus}`;
    input.setAttribute('aria-label', `${label} volume`);
    const readout = el('span', 'volume-value', `${input.value}%`);
    input.addEventListener('input', () => { readout.textContent = `${input.value}%`; actions.volume(bus, Number(input.value) / 100, false); });
    input.addEventListener('change', () => actions.volume(bus, Number(input.value) / 100, true));
    field.append(el('span', 'volume-label', label), input, readout);
    row.append(field);
  }
  return row;
}

export function showMenu(root: HTMLElement, view: View, state: GameState, save: SaveData, loading: boolean, actions: Actions, seed: SeedInfo, installButton?: HTMLButtonElement, freshBadges: readonly BadgeId[] = []): void {
  const { title, eyebrow } = content[view];
  let { caption } = content[view];
  const postRun = view === 'dead' || view === 'victory';
  const difficultyName = DIFFICULTIES[state.difficulty].name;
  if (postRun) caption = `Best wave on ${difficultyName}: ${save.bestWaveByDifficulty[state.difficulty]} · High score ${save.highScore}`;
  const panel = el('section', `panel menu-panel menu-${view}`);
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'menu-heading');
  const header = el('header');
  const heading = el('h1', undefined, title);
  heading.id = 'menu-heading';
  header.append(el('p', 'eyebrow', eyebrow), heading, el('p', undefined, caption));
  panel.append(header);

  const button = (key: ButtonAction, label: string, options: { primary?: boolean; pressed?: boolean } = {}) => {
    const node = el('button', options.primary ? 'primary' : undefined, label);
    node.type = 'button';
    node.dataset.action = key;
    node.dataset.focusKey = key;
    if (options.pressed !== undefined) node.setAttribute('aria-pressed', String(options.pressed));
    node.onclick = actions[key];
    return node;
  };

  if (view === 'title') {
    panel.append(loadoutPicker(save, actions));
    const boss = (d: Difficulty) => `Boss ${bossMilestoneLabel(save.bestBoss[d]) || '—'}`;
    panel.append(summaryList([
      ['High score', save.highScore], ['Runs', save.runs], ['Victories', save.victories], ['Kills', save.kills],
      ['Best wave, Standard', save.bestWaveByDifficulty.standard, boss('standard')],
      ['Best wave, Hardcore', save.bestWaveByDifficulty.hardcore, boss('hardcore')],
    ], 'run-summary lifetime'));
    panel.append(seedBar(save, seed, button));
  } else if (view === 'pause') {
    panel.append(summaryList([
      ['High score', save.highScore], [`Best wave, ${difficultyName}`, save.bestWaveByDifficulty[state.difficulty]],
    ], 'run-summary'));
  } else {
    const mode = seed.daily ? `${difficultyName} · Daily` : difficultyName;
    const breakdown = summaryList([
      ['Wave', state.wave], ['Score', runScore(state)], ['Kills', state.kills],
      ['Mode', mode], ['Boss defeated', bossMilestoneLabel(state.bestBossWave) || '—'], ['Seed', seed.code],
    ], 'run-summary run-breakdown');
    const kit = runKit(state);
    if (freshBadges.length) {
      // New medals share the relic row so the card stays one screen tall on phones.
      const medals = el('ul', 'run-medals');
      medals.setAttribute('aria-label', 'New medals this run');
      for (const def of BADGES) if (freshBadges.includes(def.id)) medals.append(medalTile(def, true, true));
      kit.querySelector('.kit-row')!.append(medals);
    }
    panel.append(breakdown, kit);
  }

  if (view === 'pause') {
    const p = state.player;
    const intel = el('div', 'pause-intel');
    const stats = el('p', 'pause-stats',
      `HP ${Math.ceil(p.hp)}/${p.stats.maxHp} · Armor ${Math.round(p.stats.armor)} · Speed ${Math.round(p.stats.speed)} · Crit ${Math.round(p.stats.crit * 100)}% · Slots ${p.weapons.length}/${p.maxWeaponSlots}`);
    const seedLine = el('p', 'pause-seed', `Seed ${seed.code}${seed.daily ? ` · Daily ${seed.daily}` : ''}`);
    intel.append(stats, seedLine, relicBadges(state, 'No Special Relics found yet — breach landmark rooms or defeat Wave 10+ bosses.'));
    panel.append(intel, volumeSliders(save, actions));
  }
  if (view === 'title' || view === 'pause') {
    panel.append(el('p', 'muted', 'Move: WASD / arrows. Dash: Space / Shift. Pause: Esc / P. On touch, drag on the left to move.'));
  }
  const footer = el('footer', 'panel-actions');
  const add = (key: ButtonAction, label: string, options: { primary?: boolean; pressed?: boolean } = {}) => {
    const node = button(key, label, options);
    footer.append(node);
    return node;
  };
  if (view === 'title') {
    const play = add('play', 'Play', { primary: true });
    play.disabled = loading;
    for (const node of panel.querySelectorAll<HTMLButtonElement>('.daily-button')) node.disabled = loading;
    if (loading) {
      play.setAttribute('aria-busy', 'true');
      const status = el('p', 'menu-loading', 'Loading arena art');
      status.setAttribute('role', 'status');
      panel.append(status);
    }
  }
  if (view === 'pause') {
    add('resume', 'Resume', { primary: true });
    add('restart', 'Restart');
    footer.append(copySeedButton('Copy Seed', seed.link));
  }
  if (postRun) {
    if (view === 'victory') add('endless', 'Continue Endless', { primary: true });
    add('playAgain', 'Play Again', { primary: view === 'dead' });
    add('replay', 'Replay Same Seed');
    footer.append(copySeedButton('Copy Seed Link', seed.link));
  }
  add('mute', 'Mute audio', { pressed: save.muted });
  add('shake', 'Screen shake', { pressed: save.shake });
  if (view === 'title') {
    // The Medals drawer opens over the title panel, so the title layout itself never grows.
    const medals = el('button', 'medals-button', `Medals (${save.badges.length}/${BADGES.length})`);
    medals.type = 'button';
    medals.dataset.focusKey = 'medals';
    medals.setAttribute('aria-haspopup', 'dialog');
    medals.addEventListener('click', () => {
      const drawer = medalsDrawer(save.badges, () => { drawer.remove(); medals.focus({ preventScroll: true }); });
      panel.append(drawer);
      drawer.querySelector<HTMLButtonElement>('.medals-close')?.focus({ preventScroll: true });
    });
    footer.append(medals);
  }
  panel.append(footer);
  const oldKey = root.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.focusKey : undefined;
  if (installButton && (view === 'title' || view === 'pause')) footer.append(installButton);
  root.replaceChildren(panel);
  const target = oldKey ? Array.from(panel.querySelectorAll<HTMLElement>('[data-focus-key]')).find(node => node.dataset.focusKey === oldKey && !node.hidden) : undefined;
  (target ?? footer.querySelector<HTMLButtonElement>('.primary:not(:disabled)'))?.focus({ preventScroll: true });
}
