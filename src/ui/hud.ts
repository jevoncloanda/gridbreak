import { CAMPAIGN_WAVES, waveDefinition } from '../engine/data/waves';
import { DASH_COOLDOWN, enemyMaxHp } from '../engine/sim';
import type { GameState } from '../engine/types';
import { landmarkAt } from '../engine/world';
import { SCRAP_ICON } from '../render/assets';
import { MUTED_ICON, PAUSE_ICON, SOUND_ICON } from './icons';
import { Minimap } from '../render/minimap';

function text(node: HTMLElement, value: string): void {
  if (node.textContent !== value) node.textContent = value;
}

function flag(node: HTMLElement, name: string, on: boolean): void {
  if (node.classList.contains(name) !== on) node.classList.toggle(name, on);
}

type Meter = (value: number, max: number, label: string) => void;

export class Hud {
  private readonly wave: HTMLElement;
  private readonly time: HTMLElement;
  private readonly clock: HTMLElement;
  private readonly scrap: HTMLElement;
  private readonly buff: HTMLElement;
  private readonly zone: HTMLElement;
  private readonly muteButton: HTMLButtonElement;
  private readonly bossRoot: HTMLElement;
  private readonly hullRow: HTMLElement;
  private readonly dashRow: HTMLElement;
  private readonly boss: Meter;
  private readonly hp: Meter;
  private readonly xp: Meter;
  private readonly dash: Meter;
  private muted: boolean | undefined;
  private lastZone: string | undefined;
  private zoneUntil = 0;
  private readonly minimap = new Minimap();

  constructor(root: HTMLElement, actions: { pause: () => void; mute: () => void }) {
    root.innerHTML = `
      <div class="hud-left">
        <div class="hud-meters" data-hud="meters"></div>
        <div class="hud-chips">
          <p class="hud-scrap"><img src="${SCRAP_ICON}" alt="" width="18" height="18"><span data-hud="scrap"></span></p>
          <p class="hud-buff" data-hud="buff" hidden></p>
        </div>
      </div>
      <div class="hud-clock" data-hud="clock"><span data-hud="wave"></span><span data-hud="time"></span></div>
      <div class="hud-right" data-hud="right">
        <div class="hud-actions">
          <button type="button" class="icon-button" data-hud="pause" aria-label="Pause">${PAUSE_ICON}</button>
          <button type="button" class="icon-button" data-hud="mute" aria-label="Mute audio"></button>
        </div>
      </div>
      <p class="hud-zone" data-hud="zone" hidden></p>`;
    const get = <T extends HTMLElement = HTMLElement>(key: string) => root.querySelector<T>(`[data-hud="${key}"]`)!;
    this.wave = get('wave');
    this.time = get('time');
    this.clock = get('clock');
    this.scrap = get('scrap');
    this.buff = get('buff');
    this.zone = get('zone');
    this.muteButton = get('mute');
    get<HTMLButtonElement>('pause').onclick = actions.pause;
    this.muteButton.onclick = actions.mute;
    const meters = get('meters');
    [this.hp, this.hullRow] = this.meter(meters, 'Health', 'hull');
    [this.xp] = this.meter(meters, 'XP', 'xp');
    [this.dash, this.dashRow] = this.meter(meters, 'Dash', 'dash');
    this.bossRoot = document.createElement('div');
    this.bossRoot.className = 'hud-boss';
    root.append(this.bossRoot);
    [this.boss] = this.meter(this.bossRoot, 'Juggernaut', 'boss');
    get('right').append(this.minimap.element);
  }

  update(state: GameState, muted: boolean): void {
    const { player, wave } = state;
    const duration = state.waveDurationOverride ?? waveDefinition(wave).duration;
    const overtime = wave === CAMPAIGN_WAVES && state.time >= duration && !state.bossDefeated;
    const remaining = Math.max(0, Math.ceil(duration + (overtime ? 25 : 0) - state.time));
    text(this.wave, `Wave ${wave}`);
    text(this.time, `${overtime ? 'Overtime ' : ''}${remaining}s`);
    flag(this.clock, 'is-urgent', overtime || remaining <= 5);
    text(this.scrap, `${player.scrap} Salvage`);

    const oc = player.overclockTime;
    this.buff.hidden = oc <= 0;
    if (oc > 0) text(this.buff, `OVERCLOCK ${oc.toFixed(1)}s`);

    const label = landmarkAt(state);
    if (label && label !== this.lastZone) {
      this.zoneUntil = state.time + 2.6;
      text(this.zone, label);
    }
    this.lastZone = label;
    this.zone.hidden = !label || state.time > this.zoneUntil;

    const apex = state.enemies.find(enemy => enemy.kind === 'apex');
    this.bossRoot.hidden = !apex;
    if (apex) {
      const max = enemyMaxHp(state, 'apex');
      this.boss(apex.hp, max, `${Math.ceil(apex.hp)} / ${Math.ceil(max)}`);
    }
    this.hp(player.hp, player.stats.maxHp, `${Math.max(0, Math.ceil(player.hp))} / ${player.stats.maxHp}`);
    flag(this.hullRow, 'is-low', player.hp <= player.stats.maxHp * 0.3);
    const xpMax = 8 + 5 * player.level;
    this.xp(player.xp, xpMax, `Lv ${player.level} - ${player.xp}/${xpMax}`);
    const ready = player.dashCooldown <= 0;
    this.dash(DASH_COOLDOWN - player.dashCooldown, DASH_COOLDOWN, ready ? 'Ready' : `${player.dashCooldown.toFixed(1)}s`);
    flag(this.dashRow, 'is-ready', ready);
    if (this.muted !== muted) {
      this.muted = muted;
      this.muteButton.setAttribute('aria-pressed', String(muted));
      this.muteButton.innerHTML = muted ? MUTED_ICON : SOUND_ICON;
    }
  }

  /** Redraws the minimap; cheap enough to call every frame (it skips alternate frames). */
  updateMap(state: GameState): void {
    if (!this.minimap.element.isConnected || this.minimap.element.closest('[hidden]')) return;
    this.minimap.update(state);
  }

  private meter(parent: HTMLElement, name: string, kind: string): [Meter, HTMLElement] {
    const row = document.createElement('label');
    row.className = `hud-meter meter-${kind}`;
    const heading = document.createElement('span');
    const title = document.createElement('span');
    const value = document.createElement('span');
    title.className = 'meter-name';
    value.className = 'meter-value';
    title.textContent = name;
    heading.append(title, value);
    const bar = document.createElement('progress');
    bar.setAttribute('aria-label', name);
    row.append(heading, bar);
    parent.append(row);
    return [(current: number, max: number, label: string) => {
      if (bar.max !== max) bar.max = max;
      const clamped = Math.max(0, Math.min(max, current));
      if (!bar.hasAttribute('value') || bar.value !== clamped) bar.value = clamped;
      text(value, label);
    }, row];
  }
}
