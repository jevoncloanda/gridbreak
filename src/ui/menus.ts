import type { GameState } from '../engine/types';
import type { SaveData } from '../storage/save';

type View = 'title' | 'pause' | 'dead' | 'victory';
type Actions = {
  play: () => void; resume: () => void; restart: () => void;
  mute: () => void; shake: () => void; endless: () => void;
};

const content: Record<View, { title: string; caption: string; eyebrow: string }> = {
  title: { title: 'GRIDBREAK', eyebrow: 'Arena Survival', caption: 'Survive ten waves. Spend Scrap between waves. Defeat the Apex Core.' },
  pause: { title: 'Paused', eyebrow: 'Systems on standby', caption: 'Resume when you’re ready.' },
  dead: { title: 'Run Over', eyebrow: 'Signal lost', caption: 'Rearm and try another run.' },
  victory: { title: 'Victory', eyebrow: 'Campaign complete', caption: 'Apex Core defeated. Enter Endless to see how far you can go.' },
};

export function showMenu(root: HTMLElement, view: View, state: GameState, save: SaveData, loading: boolean, actions: Actions): void {
  const { title, caption, eyebrow } = content[view];
  const panel = document.createElement('section');
  panel.className = `panel menu-panel menu-${view}`;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'menu-heading');
  panel.innerHTML = `<header><p class="eyebrow">${eyebrow}</p><h1 id="menu-heading">${title}</h1><p>${caption}</p></header>`;
  const summary = document.createElement('dl');
  summary.className = 'run-summary';
  const entries: [string, number][] = [['High score', save.highScore], ['Best wave', save.bestWave]];
  if (view === 'dead' || view === 'victory') entries.unshift(['Wave', state.wave], ['Score', state.wave * 100 + state.player.level * 25 + state.player.scrap]);
  for (const [label, value] of entries) {
    const entry = document.createElement('div');
    const term = document.createElement('dt');
    const number = document.createElement('dd');
    term.textContent = label;
    number.textContent = String(value);
    entry.append(term, number);
    summary.append(entry);
  }
  panel.append(summary);
  if (view === 'title' || view === 'pause') {
    const controls = document.createElement('p');
    controls.className = 'muted';
    controls.textContent = 'Move: WASD / arrows · Dash: Space / Shift · Pause: Esc / P. On touch, drag on the left to move.';
    panel.append(controls);
  }
  const footer = document.createElement('footer');
  footer.className = 'panel-actions';
  const add = (key: keyof Actions, label: string, options: { primary?: boolean; pressed?: boolean } = {}) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.dataset.action = key;
    if (options.primary) button.className = 'primary';
    if (options.pressed !== undefined) button.setAttribute('aria-pressed', String(options.pressed));
    button.onclick = actions[key];
    footer.append(button);
  };
  if (view === 'title') {
    add('play', 'Play', { primary: true });
    const play = footer.lastElementChild as HTMLButtonElement;
    play.disabled = loading;
    if (loading) {
      play.setAttribute('aria-busy', 'true');
      const status = document.createElement('p');
      status.className = 'menu-loading';
      status.setAttribute('role', 'status');
      status.textContent = 'Loading arena art';
      panel.append(status);
    }
  }
  if (view === 'pause') add('resume', 'Resume', { primary: true });
  if (view === 'victory') add('endless', 'Continue Endless', { primary: true });
  if (view !== 'title') add('restart', 'Restart', { primary: view === 'dead' });
  add('mute', 'Mute audio', { pressed: save.muted });
  add('shake', 'Screen shake', { pressed: save.shake });
  panel.append(footer);
  const oldAction = root.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.action : undefined;
  root.replaceChildren(panel);
  const target = Array.from(footer.querySelectorAll('button')).find(button => button.dataset.action === oldAction);
  (target ?? footer.querySelector<HTMLButtonElement>('.primary'))?.focus({ preventScroll: true });
}
