import { BADGES, type BadgeId } from '../engine/data/badges';
import { badgeArt } from './medals';

/** Slim, non-blocking top toast for medals unlocked mid-run or at run end. */
export class BadgeToast {
  private readonly root: HTMLElement;
  private readonly queue: BadgeId[] = [];
  private timer = 0;

  constructor(parent: HTMLElement = document.body) {
    this.root = document.createElement('div');
    this.root.className = 'badge-toast';
    this.root.setAttribute('role', 'status');
    this.root.setAttribute('aria-live', 'polite');
    this.root.hidden = true;
    parent.append(this.root);
  }

  show(ids: readonly BadgeId[]): void {
    this.queue.push(...ids);
    if (this.root.hidden) this.next();
  }

  private next(): void {
    const id = this.queue.shift();
    window.clearTimeout(this.timer);
    if (!id) { this.root.hidden = true; return; }
    const def = BADGES.find(b => b.id === id)!;
    this.root.style.setProperty('--badge', def.color);
    this.root.innerHTML = `<span class="badge-toast-art">${badgeArt(def, true)}</span>`;
    const text = document.createElement('span');
    text.className = 'badge-toast-text';
    text.textContent = `BADGE UNLOCKED: ${def.name}`;
    this.root.append(text);
    this.root.hidden = false;
    this.timer = window.setTimeout(() => this.next(), 2600);
  }
}
