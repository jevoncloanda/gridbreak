import { BIOMES, SECTOR_PROGRESSION, type BiomeId } from '../engine/data/biomes';
import { WAVE_MODIFIERS } from '../engine/data/twists';
import { COUNTDOWN_SECONDS, waveDefinition } from '../engine/data/waves';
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
  private readonly twist: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly sector: HTMLElement;
  private readonly zone: HTMLElement;
  private readonly muteButton: HTMLButtonElement;
  private readonly bossRoot: HTMLElement;
  private readonly bossTitle: HTMLElement;
  private readonly hullRow: HTMLElement;
  private readonly dashRow: HTMLElement;
  private readonly boss: Meter;
  private readonly hp: Meter;
  private readonly xp: Meter;
  private readonly dash: Meter;
  private muted: boolean | undefined;
  private announcedBiome: BiomeId | undefined;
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
          <p class="hud-twist" data-hud="twist" hidden></p>
        </div>
      </div>
      <div class="hud-clock" data-hud="clock"><span data-hud="wave"></span><span data-hud="time"></span></div>
      <div class="hud-right" data-hud="right">
        <div class="hud-actions">
          <button type="button" class="icon-button" data-hud="pause" aria-label="Pause">${PAUSE_ICON}</button>
          <button type="button" class="icon-button" data-hud="mute" aria-label="Mute audio"></button>
        </div>
      </div>
      <p class="hud-banner" data-hud="banner" hidden></p>
      <p class="hud-sector" data-hud="sector" role="status"></p>
      <p class="hud-zone" data-hud="zone" hidden></p>`;
    const get = <T extends HTMLElement = HTMLElement>(key: string) => root.querySelector<T>(`[data-hud="${key}"]`)!;
    this.wave = get('wave');
    this.time = get('time');
    this.clock = get('clock');
    this.scrap = get('scrap');
    this.buff = get('buff');
    this.twist = get('twist');
    this.banner = get('banner');
    this.sector = get('sector');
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
    let bossRow: HTMLElement;
    [this.boss, bossRow] = this.meter(this.bossRoot, 'Juggernaut', 'boss');
    // Subtle notch at 50%: the Phase 2 threshold every boss shares.
    const notch = document.createElement('span');
    notch.className = 'boss-notch';
    notch.setAttribute('aria-hidden', 'true');
    bossRow.append(notch);
    this.bossTitle = this.bossRoot.querySelector<HTMLElement>('.meter-name')!;
    get('right').append(this.minimap.element);
  }

  update(state: GameState, muted: boolean, active = true): void {
    const { player, wave } = state;
    const duration = state.waveDurationOverride ?? waveDefinition(wave).duration;
    const remaining = Math.max(0, Math.ceil(duration - state.time - 1e-9));
    const clearing = state.waveClearRemaining !== undefined;
    const countdown = !clearing && remaining > 0 && remaining <= COUNTDOWN_SECONDS;
    text(this.wave, `Wave ${wave}`);
    text(this.time, clearing ? 'Clear' : `${remaining}s`);
    flag(this.clock, 'is-urgent', countdown);
    flag(this.clock, 'is-countdown', countdown && active);

    const oc = player.overclockTime;
    this.buff.hidden = oc <= 0;
    if (oc > 0) text(this.buff, `OVERCLOCK ${oc.toFixed(1)}s`);

    const mod = state.waveModifier ? WAVE_MODIFIERS[state.waveModifier] : undefined;
    const obj = state.objective && !state.objective.completed ? state.objective : undefined;
    const twistLabel = mod ? mod.name.toUpperCase()
      : obj ? (obj.kind === 'hvt' ? 'HVT ACTIVE' : `FLARE ${Math.ceil(obj.timer)}s`)
      : '';
    this.twist.hidden = !twistLabel;
    if (twistLabel) text(this.twist, twistLabel);

    const showBanner = Boolean(mod && state.time < 3.4);
    this.banner.hidden = !showBanner;
    if (showBanner && mod) text(this.banner, `${mod.name.toUpperCase()} — ${mod.blurb}`);
    this.updateSector(state);

    const label = landmarkAt(state);
    if (label && label !== this.lastZone) {
      this.zoneUntil = state.time + 2.6;
      text(this.zone, label);
    }
    this.lastZone = label;
    this.zone.hidden = !label || state.time > this.zoneUntil;

    const bosses = state.enemies.filter(enemy => enemy.kind === 'apex' && enemy.hp > 0);
    this.bossRoot.hidden = bosses.length === 0;
    if (bosses.length > 0) {
      let cur = 0, max = 0;
      for (const b of bosses) {
        cur += Math.max(0, b.hp);
        max += b.maxHp ?? enemyMaxHp(state, 'apex');
      }
      const primary = bosses[0];
      const crown = primary.bossCrown === 2 ? '★★ ' : primary.bossCrown === 1 ? '★ ' : '';
      const enraged = bosses.some(b => b.phase2 || b.bonded);
      flag(this.bossRoot, 'is-phase2', enraged);
      text(this.bossTitle, `${crown}${primary.bossName ?? 'Juggernaut'}${enraged ? ' · ENRAGED' : ''}`);
      this.boss(cur, max, `${Math.ceil(cur)} / ${Math.ceil(max)}`);
    }
    const shieldText = player.shield >= 1 ? ` +${Math.ceil(player.shield)}` : '';
    this.hp(player.hp, player.stats.maxHp, `${Math.max(0, Math.ceil(player.hp))} / ${player.stats.maxHp}${shieldText}`);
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

  private updateSector({ biome, phase }: GameState): void {
    const visible = phase === 'wave' && biome.id !== biome.previous
      && biome.elapsed < SECTOR_PROGRESSION.toastDuration;
    if (!visible) {
      if (this.announcedBiome !== undefined) {
        this.announcedBiome = undefined;
        text(this.sector, '');
      }
      return;
    }
    if (this.announcedBiome === biome.id) return;
    this.announcedBiome = biome.id;
    const { name, hint, palette } = BIOMES[biome.id];
    this.sector.style.color = palette.accent;
    text(this.sector, hint ? `${name} sector · ${hint}` : `${name} sector`);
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
