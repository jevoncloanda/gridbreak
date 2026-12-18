/// <reference types="vite/client" />

import './style.css';
import './ui/touch.css';
import { continueEndless, createGame, enemyMaxHp, FIXED_DT, step } from './engine/sim';
import { WEAPON_LIMIT } from './engine/shop';
import { Synth } from './audio/synth';
import { Effects } from './render/effects';
import { ArenaCanvas, viewExtent } from './render/canvas';
import { assetFiles, assetUrl, loadAssets } from './render/assets';
import { loadSave, recordRun, writeSave, type RunTally } from './storage/save';
import { Hud } from './ui/hud';
import { showMenu } from './ui/menus';
import { PwaInstall } from './ui/pwa';
import { landmarkAt } from './engine/world';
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
const testLevelUp = override !== undefined && params.get('testLevelUp') === '1';
const save = loadSave();
const synth = new Synth();
const effects = new Effects();
const install = new PwaInstall();
const scorches = effects.forEachScorch.bind(effects);
synth.setMuted(save.muted);
window.addEventListener('pointerdown', () => synth.unlock());
window.addEventListener('keydown', () => synth.unlock());
let state = createGame(1, override);
let title = true, paused = false, dash = false, accumulator = 0, loading = true;
let tally: RunTally = { kills: 0, won: false };
loadAssets().then(assets => {
  canvas.setAssets(assets);
  canvas.prewarm(ctx => effects.prewarm(ctx));
  loading = false;
  if (title) refresh();
});
/** Test-only frame-work samples (ms of main-thread JS per frame), enabled with ?testWaveDuration. */
const frameWork: number[] | undefined = override !== undefined ? [] : undefined;
if (frameWork) (window as Window & { __gridbreakFrameWork?: number[] }).__gridbreakFrameWork = frameWork;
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
/** A new run seed (and so a new map) for every Play or Restart; tests pass fixed seeds to createGame. */
function freshSeed(): number {
  const cell = new Uint32Array(1);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(cell);
  else cell[0] = Math.random() * 0x100000000;
  return cell[0];
}
function running() { return !title && !paused && !rotateGuard.blocked && state.phase === 'wave'; }
function restart() {
  requestLandscapeLock();
  // Bank an abandoned run's kills before replacing it.
  if (!title) { recordRun(save, state, tally, false); writeSave(save); }
  state = createGame(freshSeed(), override, { weapon: save.weapon, difficulty: save.difficulty });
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
  if (testDusk) {
    state.waveModifier = 'dusk';
    state.objective = { kind: 'supply_flare', x: state.player.x + 1100, y: state.player.y, timer: 19, maxTimer: 19, completed: false };
  }
  if (testLevelUp) {
    state.shop.pendingLevels = 1;
  }
  state.events = [];
  tally = { kills: 0, won: false };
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
  hud.update(state, save.muted);
  touch.update(state);
  const token = ++modalToken;
  if (active) {
    // The modal is already display:none; tear its DOM down after the wave's first frames
    // instead of inside them. A later refresh bumps the token and cancels this.
    setTimeout(() => { if (token === modalToken) modal.replaceChildren(); }, 500);
    return;
  }
  if (!title && !paused && state.phase === 'shop') { showShop(modal, state, refresh, () => synth.play('shop')); return; }
  const view = title ? 'title' : paused ? 'pause' : state.phase === 'victory' ? 'victory' : 'dead';
  showMenu(modal, view, state, save, loading, {
    play: restart, resume: togglePause, restart, mute,
    shake: () => { save.shake = !save.shake; writeSave(save); refresh(); },
    endless: () => { continueEndless(state); refresh(); },
    loadout: choice => { Object.assign(save, choice); writeSave(save); },
  }, install.button);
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
  if (running()) {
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
          case 'fire': synth.play(event.weapon); break;
          case 'hit': synth.play(event.crit ? 'crit' : 'hit'); break;
          case 'hurt': if (event.damage >= 1) synth.play('hurt'); break;
          case 'scrap': case 'dash': case 'level': case 'boss': synth.play(event.type); break;
          case 'pickup': synth.play('pickup'); break;
          case 'barrel_boom': synth.play('boom'); break;
          case 'impact': if (event.surface) synth.play(event.surface); break;
          case 'shockwave': synth.play('shockwave'); break;
        }
      }
      if (effects.hitStop > 0) accumulator = 0;
      if (state.phase !== 'wave') {
        recordRun(save, state, tally, true);
        writeSave(save);
        // Each wave starts on a clean floor.
        effects.clearDecals();
        refresh();
      }
    }
    hud.update(state, save.muted);
    touch.update(state);
  }
  if (!paused) effects.update(elapsed);
  canvas.draw(state, paused ? 0 : elapsed, {
    offset: save.shake ? effects.offset : undefined, flash: effects.flash,
    recoil: effects.recoil, recoilWeapon: effects.recoilWeapon,
    slotRecoil: effects.slotRecoil, slotAngle: effects.slotAngle, slotHasAim: effects.slotHasAim,
    scorches, threats: running(),
  }, ctx => effects.draw(ctx), (ctx, view) => effects.drawDecals(ctx, view));
  hud.updateMap(state);
  if (frameWork) {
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
