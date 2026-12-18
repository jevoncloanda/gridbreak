import { WEAPONS } from '../engine/data/weapons';
import type { FrameEvent, Vec, WeaponId } from '../engine/types';

const COLORS: Record<WeaponId, string> = {
  pulse: '#72efff', scatter: '#ffb66c', arc: '#bd8aff',
  rail: '#ff87ca', cryo: '#a4dcff', coil: '#7df9be',
};
const WHITE = '#fff';
const GOLD = '#ffda77';
const TAU = Math.PI * 2;
const RECOIL_TIME = 0.11;
/** Engine enemy ids start at 1, so a negative id is free for the player's hurt flash. */
export const PLAYER_FLASH_ID = -1;

interface Timed { life: number; duration: number }
interface Particle extends Timed, Vec { vx: number; vy: number; size: number; color: string }
interface DamageNumber extends Timed, Vec { text: string; crit: boolean }
interface Trace extends Timed, Vec {
  endX: number; endY: number; weapon: WeaponId; bends: number[];
}

// Live entries occupy the prefix. Expired slots are swapped out and reused.
class Pool<T extends Timed> {
  readonly entries: T[];
  count = 0;

  constructor(capacity: number, create: () => T) {
    this.entries = Array.from({ length: capacity }, create);
  }

  take(duration: number): T | undefined {
    if (this.count === this.entries.length) return;
    const entry = this.entries[this.count++];
    entry.life = entry.duration = duration;
    return entry;
  }

  update(dt: number): void {
    for (let i = 0; i < this.count;) {
      const entry = this.entries[i];
      entry.life -= dt;
      if (entry.life > 0) {
        i++;
      } else {
        this.entries[i] = this.entries[--this.count];
        this.entries[this.count] = entry;
      }
    }
  }
}

export class Effects {
  readonly offset: Vec = { x: 0, y: 0 };
  // Seconds; the main loop owns the countdown. update() only ages visuals.
  hitStop = 0;
  /** 0..1 weapon kick, set on each player shot and decaying over RECOIL_TIME. */
  recoil = 0;
  /** Weapon that fired most recently, for the muzzle-flash colour. */
  recoilWeapon: WeaponId = 'pulse';

  private readonly flashing = new Set<number>();
  private readonly flashTimes = new Map<number, number>();
  private shakeTime = 0;
  private shakeStrength = 0;
  private readonly particles = new Pool<Particle>(384, () => ({
    life: 0, duration: 0, x: 0, y: 0, vx: 0, vy: 0, size: 0, color: WHITE,
  }));
  private readonly numbers = new Pool<DamageNumber>(96, () => ({
    life: 0, duration: 0, x: 0, y: 0, text: '', crit: false,
  }));
  private readonly traces = new Pool<Trace>(64, () => ({
    life: 0, duration: 0, x: 0, y: 0, endX: 0, endY: 0, weapon: 'pulse', bends: [0, 0, 0, 0],
  }));

  get flash(): ReadonlySet<number> { return this.flashing; }

  consume(events: readonly FrameEvent[], shake: boolean): void {
    if (!shake) this.clearShake();
    for (const event of events) {
      switch (event.type) {
        case 'hit': {
          const { id, x, y, damage, crit } = event;
          this.flashing.add(id);
          this.flashTimes.set(id, 0.075);
          const label = this.numbers.take(crit ? 0.64 : 0.48);
          if (label) {
            label.x = x + (Math.random() - 0.5) * 12;
            label.y = y - 10;
            label.text = String(Math.round(damage));
            label.crit = crit;
          }
          this.burst(x, y, crit ? GOLD : WHITE, crit ? 8 : 3, crit ? 135 : 80);
          if (crit) this.impact(shake, 3, 0.09, 0.025);
          break;
        }
        case 'kill': {
          const apex = event.kind === 'apex';
          this.burst(event.x, event.y, apex ? GOLD : '#ff729c', apex ? 34 : 11, apex ? 240 : 125);
          this.impact(shake, apex ? 10 : 2, apex ? 0.25 : 0.065, apex ? 0.085 : 0.015);
          break;
        }
        case 'dash':
          this.burst(event.x, event.y, COLORS.pulse, 12, 80, -event.heading.x * 145, -event.heading.y * 145);
          break;
        case 'hurt':
          if (event.damage >= 1) {
            this.impact(shake, 6, 0.15, 0.025);
            this.flashing.add(PLAYER_FLASH_ID);
            this.flashTimes.set(PLAYER_FLASH_ID, 0.12);
          }
          break;
        case 'fire':
          this.recoil = 1;
          this.recoilWeapon = event.weapon;
          if (event.weapon === 'coil') {
            this.addTrace('coil', event.x, event.y, event.x, event.y, 0.25);
            this.burst(event.x, event.y, COLORS.coil, 14, 175);
            this.impact(shake, 2.5, 0.1, 0);
          } else {
            this.burst(event.x, event.y, COLORS[event.weapon], 4, 65);
          }
          break;
        case 'beam':
          this.addTrace(event.weapon, event.from.x, event.from.y, event.to.x, event.to.y, 0.14);
          break;
        case 'boss':
          this.impact(shake, 5, 0.18, 0);
          break;
      }
    }
  }

  update(dt: number): void {
    this.particles.update(dt);
    this.numbers.update(dt);
    this.traces.update(dt);
    this.recoil = Math.max(0, this.recoil - dt / RECOIL_TIME);
    for (let i = 0; i < this.particles.count; i++) {
      const p = this.particles.entries[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (let i = 0; i < this.numbers.count; i++) this.numbers.entries[i].y -= 44 * dt;
    for (const [id, time] of this.flashTimes) {
      if (time > dt) this.flashTimes.set(id, time - dt);
      else {
        this.flashTimes.delete(id);
        this.flashing.delete(id);
      }
    }
    if (this.shakeTime > dt) {
      this.shakeStrength *= 1 - dt / this.shakeTime;
      this.shakeTime -= dt;
      this.offset.x = (Math.random() * 2 - 1) * this.shakeStrength;
      this.offset.y = (Math.random() * 2 - 1) * this.shakeStrength;
    } else this.clearShake();
  }

  // Draw in world space; the caller applies offset to the camera transform.
  draw(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    const alpha = ctx.globalAlpha;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < this.traces.count; i++) this.drawTrace(ctx, this.traces.entries[i], alpha);
    for (let i = 0; i < this.particles.count; i++) {
      const p = this.particles.entries[i];
      const fade = p.life / p.duration;
      ctx.globalAlpha = alpha * fade;
      ctx.fillStyle = p.color;
      const size = p.size * (0.4 + 0.6 * fade);
      ctx.fillRect(p.x - size / 2, p.y - size / 2, size, size);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#171325';
    let font = '';
    for (let i = 0; i < this.numbers.count; i++) {
      const n = this.numbers.entries[i];
      ctx.globalAlpha = alpha * Math.min(1, 2 * n.life / n.duration);
      // Font assignment re-parses the string, so only set it when it changes.
      const next = n.crit ? 'bold 19px monospace' : 'bold 13px monospace';
      if (next !== font) ctx.font = font = next;
      ctx.fillStyle = n.crit ? GOLD : WHITE;
      ctx.strokeText(n.text, n.x, n.y);
      ctx.fillText(n.text, n.x, n.y);
    }
    ctx.restore();
  }

  /**
   * Runs every event and draw path once against a throwaway context, then resets.
   * The pools are preallocated already; this front-loads JIT compilation and font
   * parsing so the first hits of a wave don't stall a frame.
   */
  prewarm(ctx: CanvasRenderingContext2D): void {
    const weapons = Object.keys(COLORS) as WeaponId[];
    const events: FrameEvent[] = [
      { type: 'hit', id: 1, x: 0, y: 0, damage: 12, crit: false },
      { type: 'hit', id: 2, x: 0, y: 0, damage: 24, crit: true },
      { type: 'kill', kind: 'swarmer', x: 0, y: 0 },
      { type: 'kill', kind: 'apex', x: 0, y: 0 },
      { type: 'dash', x: 0, y: 0, heading: { x: 1, y: 0 } },
      { type: 'hurt', damage: 5 },
      ...weapons.map(weapon => ({ type: 'fire', weapon, x: 0, y: 0 }) as FrameEvent),
      ...weapons.map(weapon => ({ type: 'beam', weapon, from: { x: 0, y: 0 }, to: { x: 40, y: 10 } }) as FrameEvent),
    ];
    for (let i = 0; i < 3; i++) {
      this.consume(events, false);
      this.update(1 / 60);
      this.draw(ctx);
    }
    this.reset();
  }

  reset(): void {
    this.particles.count = this.numbers.count = this.traces.count = 0;
    this.flashing.clear();
    this.flashTimes.clear();
    this.clearShake();
    this.hitStop = 0;
    this.recoil = 0;
  }

  private clearShake(): void {
    this.shakeTime = this.shakeStrength = 0;
    this.offset.x = this.offset.y = 0;
  }

  private impact(shake: boolean, strength: number, duration: number, stop: number): void {
    this.hitStop = Math.max(this.hitStop, stop);
    if (shake) {
      this.shakeStrength = Math.max(this.shakeStrength, strength);
      this.shakeTime = Math.max(this.shakeTime, duration);
    }
  }

  private burst(x: number, y: number, color: string, count: number, speed: number, vx = 0, vy = 0): void {
    for (let i = 0; i < count; i++) {
      const p = this.particles.take(0.15 + Math.random() * 0.22);
      if (!p) return;
      const angle = Math.random() * TAU;
      const velocity = speed * (0.35 + Math.random() * 0.65);
      p.x = x;
      p.y = y;
      p.vx = vx + Math.cos(angle) * velocity;
      p.vy = vy + Math.sin(angle) * velocity;
      p.size = 2 + Math.random() * 3;
      p.color = color;
    }
  }

  private addTrace(weapon: WeaponId, x: number, y: number, endX: number, endY: number, duration: number): void {
    const trace = this.traces.take(duration);
    if (!trace) return;
    trace.weapon = weapon;
    trace.x = x;
    trace.y = y;
    trace.endX = endX;
    trace.endY = endY;
    if (weapon === 'arc') {
      for (let i = 0; i < trace.bends.length; i++) trace.bends[i] = Math.random() * 2 - 1;
    }
  }

  private drawTrace(ctx: CanvasRenderingContext2D, t: Trace, alpha: number): void {
    const fade = t.life / t.duration;
    ctx.beginPath();
    if (t.weapon === 'coil') {
      const radius = WEAPONS.coil[1].range * (1 - 0.88 * fade * fade);
      ctx.arc(t.x, t.y, radius, 0, TAU);
      ctx.globalAlpha = alpha * fade * 0.16;
      ctx.fillStyle = COLORS.coil;
      ctx.fill();
    } else {
      const dx = t.endX - t.x;
      const dy = t.endY - t.y;
      ctx.moveTo(t.x, t.y);
      if (t.weapon === 'arc') {
        const length = Math.hypot(dx, dy) || 1;
        const width = Math.min(12, length * 0.16);
        for (let i = 0; i < t.bends.length; i++) {
          const along = (i + 1) / (t.bends.length + 1);
          const bend = t.bends[i] * width / length;
          ctx.lineTo(t.x + dx * along - dy * bend, t.y + dy * along + dx * bend);
        }
      }
      ctx.lineTo(t.endX, t.endY);
    }
    ctx.globalAlpha = alpha * fade * 0.65;
    ctx.strokeStyle = COLORS[t.weapon];
    ctx.lineWidth = t.weapon === 'rail' ? 9 : 6;
    ctx.stroke();
    ctx.globalAlpha = alpha * fade;
    ctx.strokeStyle = WHITE;
    ctx.lineWidth = t.weapon === 'rail' ? 3 : 1.5;
    ctx.stroke();
  }
}
