/// <reference types="vite/client" />

import './style.css';
import './ui/touch.css';
import { continueEndless, createGame, enemyMaxHp, FIXED_DT, step } from './engine/sim';
import { WEAPON_LIMIT } from './engine/shop';
import { Synth } from './audio/synth';
import { Effects } from './render/effects';
import { ArenaCanvas, viewExtent } from './render/canvas';
import { assetFiles, assetUrl, loadAssets } from './render/assets';
import { loadSave, recordRun, unlockBadges, writeSave, type RunTally } from './storage/save';
import { earnedBadges, type BadgeId } from './engine/data/badges';
import { waveDefinition } from './engine/data/waves';
import { WAVE_MODIFIERS } from './engine/data/twists';
import { spawnThermite } from './engine/combat';
import type { WaveModifier } from './engine/types';
import { BadgeToast } from './ui/toast';
import type { MusicMode } from './audio/synth';
import { Hud } from './ui/hud';
import { showMenu } from './ui/menus';
import { readSeedParam, replaceSeedParam, seedLink } from './ui/share';
import { dailySeedCode, randomSeedCode, seedFromCode, utcDateKey } from './engine/seed';
import { PwaInstall } from './ui/pwa';
import { landmarkAt, pathCells } from './engine/world';
import { requestLandscapeLock, RotateGuard } from './ui/rotate';
import { showShop } from './ui/shop-ui';
import { TouchControls } from './ui/touch';

const modal = document.querySelector<HTMLElement>('#modal')!;
const hudRoot = document.querySelector<HTMLElement>('#hud')!;
const canvasElement = document.querySelector<HTMLCanvasElement>('#arena')!;
const canvas = new ArenaCanvas(canvasElement);
const params = new URLSearchParams(location.search);
const requestedDuration = Number(params.get('testWaveDuration'));
const override = Number.isFinite(requestedDuration) && requestedDuration > 0 ? requestedDuration : undefined;
/** Test-only hooks (gated on ?testWaveDuration): full loadout, boss bar, and pending level-up. */
const fullLoadoutParam = override !== undefined ? params.get('testFullLoadout') : null;
const fullLoadout = fullLoadoutParam === '1' || fullLoadoutParam === '8';
const fullLoadoutSlots = fullLoadoutParam === '8' ? 8 : WEAPON_LIMIT;
const testBoss = override !== undefined && params.get('testBoss') === '1';
const testDusk = override !== undefined && params.get('testDusk') === '1';
/** Test-only: force a wave scenario (e.g. `?testScenario=fog`) on the first wave. */
const scenarioParam = override !== undefined ? params.get('testScenario') : null;
const testScenario = scenarioParam && scenarioParam in WAVE_MODIFIERS ? scenarioParam as WaveModifier : undefined;
const testLevelUp = override !== undefined && params.get('testLevelUp') === '1';
/** Test-only: stock the first Armory with the new weapons and trigger items, so layout checks see them. */
let testOffers = override !== undefined && params.get('testOffers') === '1';
const save = loadSave();
const synth = new Synth();
const effects = new Effects();
const install = new PwaInstall();
const scorches = effects.forEachScorch.bind(effects);
synth.setMuted(save.muted);
synth.setVolumes(save.sfxVolume, save.musicVolume);
const unlockAudio = () => synth.unlock();
for (const gesture of ['pointerdown', 'touchend', 'click', 'keydown'] as const) {
  window.addEventListener(gesture, unlockAudio, { capture: true, passive: true });
}
document.addEventListener('visibilitychange', () => synth.recover());
window.addEventListener('pageshow', () => synth.recover());
/** A `?seed=` code from a shared link stays locked on the title screen until cleared. */
let sharedCode = readSeedParam(location.search);
let runCode = sharedCode ?? randomCode();
// Preview the first run's terrain so Play can reuse chunks already drawn behind the title.
let state = createGame(seedFromCode(runCode), override);
let title = true, paused = false, dash = false, accumulator = 0, loading = true;
let tally: RunTally = { kills: 0, won: false };
/** The UTC date of the current Daily Challenge run, or null for a normal run. */
let runDaily: string | null = null;
/** Medals first unlocked during the current run, shown on its Run Breakdown. */
let runBadges: BadgeId[] = [];
const toast = new BadgeToast();
/** Unlocks any newly earned medals, saves them and announces each with a slim toast. */
function checkBadges(): void {
  if (title) return;
  const fresh = unlockBadges(save, earnedBadges(state, runDaily !== null));
  if (!fresh.length) return;
  writeSave(save);
  runBadges.push(...fresh);
  toast.show(fresh);
  synth.play('badge');
}
loadAssets().then(assets => {
  canvas.setAssets(assets);
  canvas.prewarm(ctx => effects.prewarm(ctx));
  // Let the title redraw its chunks with decoded art before enabling Play.
  requestAnimationFrame(() => {
    // The new run can also reuse the generated cells' walkability data.
    if (title) pathCells(state, state.player.x, state.player.y);
    loading = false;
    if (title) refresh();
  });
});
/** Test-only gameplay frame work in main-thread milliseconds, enabled with ?testWaveDuration. */
const frameWork: number[] | undefined = override !== undefined ? [] : undefined;
if (frameWork) (window as Window & { __gridbreakFrameWork?: number[] }).__gridbreakFrameWork = frameWork;
/** Test-only: end the current wave as a death or a Wave 10 victory, as the frame loop would. */
if (override !== undefined) (window as Window & { __gridbreakEnd?: (kind: 'dead' | 'victory') => void }).__gridbreakEnd = kind => {
  if (title || state.phase !== 'wave') return;
  if (kind === 'victory') Object.assign(state, { wave: 10, bestBossWave: 10, won: true, phase: 'victory' });
  else { state.player.hp = 0; state.phase = 'dead'; }
  paused = false;
  recordRun(save, state, tally, true, runDaily ?? undefined);
  writeSave(save);
  checkBadges();
  refresh();
};
let modalToken = 0;
let last = performance.now();
const keys = new Set<string>();
const touch = new TouchControls(document.querySelector<HTMLElement>('#touch')!, () => { dash = true; });
const hud = new Hud(hudRoot, { pause: togglePause, mute });
const rotateGuard = new RotateGuard(blocked => {
  if (blocked && !title && !paused && state.phase === 'wave') togglePause();
});
// Transitions restart the clock so the first wave frame doesn't fast-forward through
// ticks to make up for the time spent building or tearing down a menu.
function clearInput() { keys.clear(); touch.reset(); dash = false; accumulator = 0; last = performance.now(); }
/** A new seed code (and so a new map) for every random run; tests pass fixed seeds to createGame. */
function randomCode(): string {
  const cells = new Uint32Array(8);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(cells);
  else for (let i = 0; i < cells.length; i++) cells[i] = Math.random() * 0x100000000;
  let i = 0;
  return randomSeedCode(() => cells[i++ % cells.length] / 0x100000000);
}
const today = () => utcDateKey(Date.now());
function running() { return !title && !paused && !rotateGuard.blocked && state.phase === 'wave'; }
/** Calm in menus and the Armory, a driving pulse in combat, tense in a wave's last 10 s or once a boss enrages. */
function musicMode(): MusicMode {
  if (!running()) return 'calm';
  const duration = state.waveDurationOverride ?? waveDefinition(state.wave).duration;
  if (duration - state.time <= 10 && duration >= 15) return 'tense';
  for (const e of state.enemies) if (e.kind === 'apex' && e.hp > 0 && (e.phase2 || e.bonded)) return 'tense';
  return 'combat';
}
/** Play uses the previewed map. Restart rolls a new map when the seed is unlocked. */
function restart() {
  const code = sharedCode ?? (title ? runCode : randomCode());
  startRun(code, null);
}
function startRun(code: string, daily: string | null) {
  requestLandscapeLock();
  // Bank an abandoned run's kills before replacing it.
  if (!title) { recordRun(save, state, tally, false, runDaily ?? undefined); writeSave(save); }
  runCode = code;
  runDaily = daily;
  state = createGame(seedFromCode(code), override, { weapon: save.weapon, difficulty: save.difficulty, operator: save.operator });
  if (fullLoadout) {
    state.player.maxWeaponSlots = fullLoadoutSlots;
    const pool = (['pulse', 'scatter', 'arc', 'rail', 'cryo', 'coil', 'pulse', 'scatter'] as const);
    while (state.player.weapons.length < fullLoadoutSlots) {
      const kind = pool[state.player.weapons.length % pool.length];
      state.player.weapons.push({ kind, tier: 1, cooldown: 0 });
    }
    if (fullLoadoutSlots === 8) {
      state.player.relics = { sling: 2, kevlar_rig: 3, reflex_chip: 2 };
    }
  }
  if (testBoss) {
    state.enemies.push({
      id: state.nextId++, kind: 'apex', x: state.player.x + 260, y: state.player.y, radius: 36,
      hp: enemyMaxHp(state, 'apex'), damage: 22, speed: 60, spawnTime: 0, slow: 0,
      impulse: { x: 0, y: 0 }, actionTime: 1.5, chargeTell: 0, chargeTime: 0, chargeHeading: { x: -1, y: 0 },
    });
  }
  if (testScenario) {
    state.waveModifier = testScenario;
    if (testScenario === 'artillery') state.artilleryClock = 0.25;
    // Light the dark with a Thermite patch and a burning crater so fire FX and pockets are on screen.
    spawnThermite(state, state.player.x + 140, state.player.y + 40, 66, 0);
    state.hazards.push({ id: state.nextId++, kind: 'scorch', x: state.player.x - 160, y: state.player.y - 30, radius: 52, timer: 600, maxTimer: 600, damage: 0 });
  }
  if (testDusk) {
    state.waveModifier = 'dusk';
    state.objective = { kind: 'supply_flare', x: state.player.x + 1100, y: state.player.y, timer: 19, maxTimer: 19, completed: false };
  }
  if (testLevelUp) {
    state.shop.pendingLevels = 1;
  }
  state.events = [];
  tally = { kills: 0, won: false };
  runBadges = [];
  save.runs++;
  writeSave(save);
  effects.reset();
  synth.reset();
  title = false;
  paused = false;
  refresh();
}
function togglePause() {
  if (title || state.phase !== 'wave') return;
  paused = !paused;
  refresh();
}
function mute() { save.muted = !save.muted; synth.setMuted(save.muted); writeSave(save); refresh(); }
function refresh() {
  clearInput();
  const active = running();
  touch.setActive(active);
  hudRoot.hidden = title || (!active && !paused);
  modal.hidden = active;
  hud.update(state, save.muted, active);
  touch.update(state);
  const token = ++modalToken;
  if (active) {
    // The modal is already display:none; tear its DOM down after the wave's first frames
    // instead of inside them. A later refresh bumps the token and cancels this.
    setTimeout(() => { if (token === modalToken) modal.replaceChildren(); }, 500);
    return;
  }
  if (!title && !paused && state.phase === 'shop') {
    // Armory purchases can complete medals (8/8 slots), so check after every shop change.
    checkBadges();
    if (testOffers) {
      testOffers = false;
      state.shop.slots = [
        { kind: 'weapon', weapon: 'thermite', tier: 1, price: 30 }, { kind: 'weapon', weapon: 'turret', tier: 2, price: 40 },
        { kind: 'item', item: 'adrenaline_rig', price: 25 }, { kind: 'item', item: 'breacher_boots', price: 22 },
      ];
    }
    showShop(modal, state, refresh, cue => synth.play(cue));
    return;
  }
  const view = title ? 'title' : paused ? 'pause' : state.phase === 'victory' ? 'victory' : 'dead';
  const todayKey = today();
  showMenu(modal, view, state, save, loading, {
    play: restart, resume: togglePause, restart, mute,
    shake: () => { save.shake = !save.shake; writeSave(save); refresh(); },
    endless: () => { continueEndless(state); refresh(); },
    daily: () => { const date = today(); startRun(dailySeedCode(date), date); },
    clearSeed: () => {
      sharedCode = null;
      replaceSeedParam(null);
      if (title) {
        runCode = randomCode();
        state = createGame(seedFromCode(runCode), override);
        if (!loading) pathCells(state, state.player.x, state.player.y);
      }
      refresh();
    },
    playAgain: () => startRun(randomCode(), null),
    replay: () => startRun(runCode, runDaily),
    loadout: choice => { Object.assign(save, choice); writeSave(save); },
    volume: (bus, value, commit) => {
      if (bus === 'sfx') save.sfxVolume = value; else save.musicVolume = value;
      synth.setVolumes(save.sfxVolume, save.musicVolume);
      if (commit) { writeSave(save); if (bus === 'sfx') synth.play('pickup'); }
    },
  }, {
    code: runCode, daily: runDaily, shared: sharedCode, today: todayKey, todayCode: dailySeedCode(todayKey),
    link: () => seedLink(runCode),
  }, install.button, title ? [] : runBadges);
}
const movement = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'];
const dashKeys = ['Space', 'ShiftLeft', 'ShiftRight'];
window.addEventListener('keydown', e => {
  if (install.modalOpen || e.defaultPrevented) return;
  if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) { togglePause(); return; }
  if (!running() || (!movement.includes(e.code) && !dashKeys.includes(e.code))) return;
  if (e.code === 'Space' && e.target instanceof HTMLButtonElement) return;
  e.preventDefault();
  if (dashKeys.includes(e.code) && !e.repeat) dash = true;
  keys.add(e.code);
});
window.addEventListener('keyup', e => keys.delete(e.code));
window.addEventListener('blur', () => { if (running()) togglePause(); else clearInput(); });
const press = (a: string, b: string) => Number(keys.has(a) || keys.has(b));
function frame(now: number) {
  const started = performance.now();
  const elapsed = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  const activeAtStart = running();
  if (activeAtStart) {
    // Spawns land just outside whatever this screen shows.
    state.view = viewExtent(canvasElement.clientWidth || 1280, canvasElement.clientHeight || 720);
    const stopped = Math.min(elapsed, effects.hitStop);
    effects.hitStop -= stopped;
    accumulator += elapsed - stopped;
    while (accumulator >= FIXED_DT && running()) {
      accumulator -= FIXED_DT;
      step(state, { move: {
        x: press('KeyD', 'ArrowRight') - press('KeyA', 'ArrowLeft') + touch.move.x,
        y: press('KeyS', 'ArrowDown') - press('KeyW', 'ArrowUp') + touch.move.y,
      }, dash });
      dash = false;
      const events = state.events ?? [];
      effects.consume(events, save.shake);
      synth.setIndoors(Boolean(landmarkAt(state)));
      for (const event of events) {
        switch (event.type) {
          case 'fire':
            synth.play(event.weapon);
            // Tiny delayed brass pings after automatic and pump bursts.
            if (event.weapon === 'arc' || event.weapon === 'coil' || event.weapon === 'scatter') synth.play('clink');
            break;
          case 'hit': synth.play(event.crit ? 'crit' : 'hit'); break;
          case 'hurt': if (event.damage >= 1) synth.play('hurt'); break;
          case 'scrap': case 'dash': case 'level': case 'boss': case 'countdown': synth.play(event.type); break;
          case 'pickup': synth.play(event.kind === 'relic' ? 'relic' : 'pickup'); break;
          case 'barrel_boom': synth.play('boom'); break;
          case 'impact': if (event.surface) synth.play(event.surface); break;
          case 'shockwave': synth.play('shockwave'); break;
          case 'lock': synth.play('lock'); break;
          case 'whistle': synth.play('whistle'); break;
          case 'phase2': synth.play('klaxon'); break;
          case 'turret': synth.play('sentry'); break;
        }
      }
      const p = state.player;
      if (p.hp > 0 && p.hp < p.stats.maxHp * 0.25) synth.play('heartbeat');
      if (Math.floor(state.time * 2) !== Math.floor((state.time - FIXED_DT) * 2)) checkBadges();
      if (effects.hitStop > 0) accumulator = 0;
      if (state.phase !== 'wave') {
        recordRun(save, state, tally, true, runDaily ?? undefined);
        writeSave(save);
        checkBadges();
        // Each wave starts on a clean floor.
        effects.clearDecals();
        refresh();
      }
    }
    hud.update(state, save.muted);
    touch.update(state);
  }
  if (!paused) {
    if (running()) effects.fire(state.hazards, elapsed);
    effects.update(elapsed);
  }
  synth.updateMusic(musicMode());
  canvas.draw(state, paused ? 0 : elapsed, {
    offset: save.shake ? effects.offset : undefined, flash: effects.flash,
    recoil: effects.recoil, recoilWeapon: effects.recoilWeapon,
    slotRecoil: effects.slotRecoil, slotAngle: effects.slotAngle, slotHasAim: effects.slotHasAim,
    scorches, threats: running(),
  }, ctx => effects.draw(ctx), (ctx, view) => effects.drawDecals(ctx, view));
  hud.updateMap(state);
  if (frameWork && activeAtStart) {
    frameWork.push(performance.now() - started);
    if (frameWork.length > 600) frameWork.splice(0, frameWork.length - 600);
  }
  requestAnimationFrame(frame);
}
refresh();
requestAnimationFrame(frame);

async function enableOffline(): Promise<void> {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  try {
    await navigator.serviceWorker.register('./sw.js');
    const registration = await navigator.serviceWorker.ready;
    registration.active?.postMessage({
      type: 'cache-sprites',
      paths: assetFiles().map(assetUrl),
    });
  } catch {
    // The game can run in browsers or contexts that deny service workers.
  }
}
void enableOffline();
