import { CAMPAIGN_WAVES, waveDefinition } from '../engine/data/waves';
import { ENEMIES } from '../engine/data/enemies';
import { DASH_COOLDOWN } from '../engine/sim';
import type { GameState } from '../engine/types';

function text(node: HTMLElement, value: string): void {
  if (node.textContent !== value) node.textContent = value;
}

export class Hud {
  private readonly wave: HTMLElement;
  private readonly time: HTMLElement;
  private readonly scrap: HTMLElement;
  private readonly muteButton: HTMLButtonElement;
  private readonly bossRoot: HTMLElement;
  private readonly boss: (value: number, max: number, label: string) => void;
  private readonly hp: (value: number, max: number, label: string) => void;
  private readonly xp: (value: number, max: number, label: string) => void;
  private readonly dash: (value: number, max: number, label: string) => void;

  constructor(root: HTMLElement, actions: { pause: () => void; mute: () => void }) {
    root.innerHTML = `
      <div class="hud-top">
        <span data-hud="wave"></span><span data-hud="time"></span><span data-hud="scrap"></span>
        <div class="hud-actions"><button type="button" data-hud="pause">Pause</button>
        <button type="button" data-hud="mute" aria-label="Mute audio">Mute</button></div>
      </div><div class="hud-meters" data-hud="meters"></div>`;
    const get = <T extends HTMLElement = HTMLElement>(key: string) => root.querySelector<T>(`[data-hud="${key}"]`)!;
    this.wave = get('wave');
    this.time = get('time');
    this.scrap = get('scrap');
    this.muteButton = get('mute');
    get<HTMLButtonElement>('pause').onclick = actions.pause;
    this.muteButton.onclick = actions.mute;
    const meters = get('meters');
    this.hp = this.meter(meters, 'Hull');
    this.xp = this.meter(meters, 'XP');
    this.dash = this.meter(meters, 'Dash');
    this.bossRoot = document.createElement('div');
    this.bossRoot.className = 'hud-boss';
    root.append(this.bossRoot);
    this.boss = this.meter(this.bossRoot, 'Apex Core');
  }

  update(state: GameState, muted: boolean): void {
    const { player, wave } = state;
    const duration = state.waveDurationOverride ?? waveDefinition(wave).duration;
    const overtime = wave === CAMPAIGN_WAVES && state.time >= duration && !state.bossDefeated;
    text(this.wave, `Wave ${wave}`);
    text(this.time, `${overtime ? 'Overtime ' : ''}${Math.max(0, Math.ceil(duration + (overtime ? 25 : 0) - state.time))}s`);
    text(this.scrap, `${player.scrap} Scrap`);
    const apex = state.enemies.find(enemy => enemy.kind === 'apex');
    this.bossRoot.hidden = !apex;
    if (apex) {
      const max = ENEMIES.apex.hp * waveDefinition(wave).hpScale;
      this.boss(apex.hp, max, `${Math.ceil(apex.hp)} / ${Math.ceil(max)}`);
    }
    this.hp(player.hp, player.stats.maxHp, `${Math.max(0, Math.ceil(player.hp))} / ${player.stats.maxHp}`);
    const xpMax = 8 + 5 * player.level;
    this.xp(player.xp, xpMax, `Lv ${player.level} · ${player.xp} / ${xpMax}`);
    this.dash(DASH_COOLDOWN - player.dashCooldown, DASH_COOLDOWN,
      player.dashCooldown > 0 ? `${player.dashCooldown.toFixed(1)}s` : 'Ready');
    const pressed = String(muted);
    if (this.muteButton.getAttribute('aria-pressed') !== pressed) this.muteButton.setAttribute('aria-pressed', pressed);
  }

  private meter(parent: HTMLElement, name: string) {
    const row = document.createElement('label');
    row.className = 'hud-meter';
    const heading = document.createElement('span');
    const title = document.createElement('span');
    const value = document.createElement('span');
    title.textContent = name;
    heading.append(title, value);
    const bar = document.createElement('progress');
    bar.setAttribute('aria-label', name);
    row.append(heading, bar);
    parent.append(row);
    return (current: number, max: number, label: string) => {
      if (bar.max !== max) bar.max = max;
      const clamped = Math.max(0, Math.min(max, current));
      if (!bar.hasAttribute('value') || bar.value !== clamped) bar.value = clamped;
      text(value, label);
    };
  }
}
