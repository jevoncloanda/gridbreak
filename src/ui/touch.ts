import type { Vec } from '../engine/types';

export class TouchControls {
  private readonly media = matchMedia('(any-pointer: coarse)');
  private readonly zone = document.createElement('div');
  private readonly stick = document.createElement('div');
  private readonly knob = document.createElement('div');
  private pointer: number | null = null;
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
    const button = document.createElement('button');
    button.className = 'touch-dash';
    button.textContent = 'Dash';
    button.addEventListener('pointerdown', e => { e.preventDefault(); dash(); });
    this.root.append(this.zone, button);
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

  reset(): void {
    const pointer = this.pointer;
    this.pointer = null;
    if (pointer !== null && this.zone.hasPointerCapture(pointer)) this.zone.releasePointerCapture(pointer);
    this.move = { x: 0, y: 0 };
    this.stick.hidden = true;
    this.knob.style.transform = '';
  }

  setActive(active: boolean): void {
    this.active = active;
    this.root.hidden = !active || !this.media.matches;
    if (this.root.hidden) this.reset();
  }
}
