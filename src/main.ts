import './style.css';
import './ui/touch.css';
import { continueEndless, createGame, FIXED_DT, step } from './engine/sim';
import { Synth } from './audio/synth';
import { Effects } from './render/effects';
import { ArenaCanvas } from './render/canvas';
import { loadAssets } from './render/assets';
import { loadSave, recordRun, writeSave, type RunTally } from './storage/save';
import { Hud } from './ui/hud';
import { showMenu } from './ui/menus';
import { showShop } from './ui/shop-ui';
import { TouchControls } from './ui/touch';

const modal = document.querySelector<HTMLElement>('#modal')!;
const hudRoot = document.querySelector<HTMLElement>('#hud')!;
const canvas = new ArenaCanvas(document.querySelector<HTMLCanvasElement>('#arena')!);
const requestedDuration = Number(new URLSearchParams(location.search).get('testWaveDuration'));
const override = Number.isFinite(requestedDuration) && requestedDuration > 0 ? requestedDuration : undefined;
const save = loadSave();
const synth = new Synth();
const effects = new Effects();
synth.setMuted(save.muted);
window.addEventListener('pointerdown', () => synth.unlock());
window.addEventListener('keydown', () => synth.unlock());
let state = createGame(1, override);
let title = true, paused = false, dash = false, accumulator = 0, loading = true;
let tally: RunTally = { kills: 0, won: false };
loadAssets().then(assets => {
  canvas.setAssets(assets);
  loading = false;
  if (title) refresh();
});
let last = performance.now();
const keys = new Set<string>();
const touch = new TouchControls(document.querySelector<HTMLElement>('#touch')!, () => { dash = true; });
const hud = new Hud(hudRoot, { pause: togglePause, mute });
function clearInput() { keys.clear(); touch.reset(); dash = false; accumulator = 0; }
function running() { return !title && !paused && state.phase === 'wave'; }
function restart() {
  // Bank an abandoned run's kills before replacing it.
  if (!title) { recordRun(save, state, tally, false); writeSave(save); }
  state = createGame(Math.random() * 0x100000000 >>> 0, override, { weapon: save.weapon, difficulty: save.difficulty });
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
  if (active) { modal.replaceChildren(); return; }
  if (!title && !paused && state.phase === 'shop') { showShop(modal, state, refresh, () => synth.play('shop')); return; }
  const view = title ? 'title' : paused ? 'pause' : state.phase === 'victory' ? 'victory' : 'dead';
  showMenu(modal, view, state, save, loading, {
    play: restart, resume: togglePause, restart, mute,
    shake: () => { save.shake = !save.shake; writeSave(save); refresh(); },
    endless: () => { continueEndless(state); refresh(); },
    loadout: choice => { Object.assign(save, choice); writeSave(save); },
  });
}
const movement = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'];
const dashKeys = ['Space', 'ShiftLeft', 'ShiftRight'];
window.addEventListener('keydown', e => {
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
  const elapsed = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  if (running()) {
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
      for (const event of events) {
        switch (event.type) {
          case 'fire': synth.play(event.weapon); break;
          case 'hit': synth.play(event.crit ? 'crit' : 'hit'); break;
          case 'hurt': if (event.damage >= 1) synth.play('hurt'); break;
          case 'scrap': case 'dash': case 'level': case 'boss': synth.play(event.type); break;
        }
      }
      if (effects.hitStop > 0) accumulator = 0;
      if (state.phase !== 'wave') {
        recordRun(save, state, tally, true);
        writeSave(save);
        refresh();
      }
    }
    hud.update(state, save.muted);
  }
  if (!paused) effects.update(elapsed);
  canvas.draw(state, paused ? 0 : elapsed, {
    offset: save.shake ? effects.offset : undefined, flash: effects.flash,
    recoil: effects.recoil, recoilWeapon: effects.recoilWeapon,
  }, ctx => effects.draw(ctx));
  requestAnimationFrame(frame);
}
refresh();
requestAnimationFrame(frame);
