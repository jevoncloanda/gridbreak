import { DASH_COOLDOWN } from '../engine/sim';
import type { GameState, Vec } from '../engine/types';

const RING_RADIUS = 45;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const DASH_BUTTON_HTML = `
  <svg class="dash-ring" viewBox="0 0 100 100" aria-hidden="true">
    <circle class="dash-ring-track" cx="50" cy="50" r="${RING_RADIUS}"/>
    <circle class="dash-ring-arc" cx="50" cy="50" r="${RING_RADIUS}" stroke-dasharray="${RING_CIRCUMFERENCE.toFixed(2)}" stroke-dashoffset="0"/>
  </svg>
  <span class="dash-inner" aria-hidden="true">
    <svg class="dash-chevron" viewBox="0 0 28 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="4 5 12 12 4 19"/>
      <polyline points="14 5 22 12 14 19"/>
    </svg>
    <span class="dash-label">DASH</span>
  </span>`;

export class TouchControls {
  private readonly media = matchMedia('(any-pointer: coarse)');
  private readonly zone = document.createElement('div');
  private readonly stick = document.createElement('div');
  private readonly knob = document.createElement('div');
  private readonly dashButton = document.createElement('button');
  private readonly dashArc: SVGCircleElement;
  private pointer: number | null = null;
  private dashPointer: number | null = null;
  private lastOffset = -1;
  private lastReady: boolean | undefined;
  private origin: Vec = { x: 0, y: 0 };
  move: Vec = { x: 0, y: 0 };
  private active = false;

  constructor(private readonly root: HTMLElement, dash: () => void) {
    this.zone.className = 'stick-zone';
    this.stick.className = 'stick-base';
    this.knob.className = 'stick-knob';
    this.stick.hidden = true;
    this.stick.append(this.knob);
    this.zone.append(this.stick);

    this.dashButton.type = 'button';
    this.dashButton.className = 'touch-dash is-ready';
    this.dashButton.setAttribute('aria-label', 'Dash');
    this.dashButton.innerHTML = DASH_BUTTON_HTML;
    this.dashArc = this.dashButton.querySelector<SVGCircleElement>('.dash-ring-arc')!;
    this.dashButton.addEventListener('pointerdown', e => {
      e.preventDefault();
      e.stopPropagation();
      this.dashPointer = e.pointerId;
      this.dashButton.classList.add('is-pressed');
      dash();
    });
    const releaseDash = (e: PointerEvent) => {
      if (e.pointerId !== this.dashPointer) return;
      this.dashPointer = null;
      this.dashButton.classList.remove('is-pressed');
    };
    this.dashButton.addEventListener('pointerup', releaseDash);
    this.dashButton.addEventListener('pointercancel', releaseDash);
    this.dashButton.addEventListener('lostpointercapture', releaseDash);

    this.root.append(this.zone, this.dashButton);
    this.media.addEventListener('change', () => this.setActive(this.active));
    this.zone.addEventListener('pointerdown', e => {
      if (this.pointer !== null) return;
      this.pointer = e.pointerId;
      this.zone.setPointerCapture(e.pointerId);
      this.origin = { x: e.clientX, y: e.clientY };
      this.stick.style.left = `${e.clientX}px`;
      this.stick.style.top = `${e.clientY}px`;
      this.stick.hidden = false;
    });
    this.zone.addEventListener('pointermove', e => {
      if (e.pointerId !== this.pointer) return;
      const x = e.clientX - this.origin.x, y = e.clientY - this.origin.y;
      const scale = Math.max(48, Math.hypot(x, y));
      this.move = { x: x / scale, y: y / scale };
      this.knob.style.transform = `translate(${this.move.x * 48}px, ${this.move.y * 48}px)`;
    });
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      this.zone.addEventListener(event, e => { if (e.pointerId === this.pointer) this.reset(); });
    }
  }

  /** Updates the radial cooldown arc and ready state on the touch Dash button. */
  update(state: GameState): void {
    if (this.root.hidden) return;
    const cooldown = Math.max(0, state.player.dashCooldown);
    const ready = cooldown <= 0;
    const progress = ready ? 1 : Math.max(0, Math.min(1, 1 - cooldown / DASH_COOLDOWN));
    const offset = Math.round(RING_CIRCUMFERENCE * (1 - progress) * 2) / 2;
    if (offset !== this.lastOffset) {
      this.lastOffset = offset;
      this.dashArc.style.strokeDashoffset = String(offset);
      this.dashButton.dataset.dashCharge = progress.toFixed(2);
    }
    if (ready !== this.lastReady) {
      this.lastReady = ready;
      this.dashButton.classList.toggle('is-ready', ready);
      this.dashButton.classList.toggle('is-cooling', !ready);
    }
  }

  reset(): void {
    const pointer = this.pointer;
    this.pointer = null;
    this.dashPointer = null;
    if (pointer !== null && this.zone.hasPointerCapture(pointer)) this.zone.releasePointerCapture(pointer);
    this.move = { x: 0, y: 0 };
    this.stick.hidden = true;
    this.knob.style.transform = '';
    this.dashButton.classList.remove('is-pressed');
  }

  setActive(active: boolean): void {
    this.active = active;
    this.root.hidden = !active || !this.media.matches;
    if (this.root.hidden) this.reset();
  }
}
