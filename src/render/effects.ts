import type { FrameEvent, Vec, WeaponId } from '../engine/types';

/** Warm tracer tints per firearm; the riot launcher's less-lethal rounds read cool. */
const COLORS: Record<WeaponId, string> = {
  pulse: '#ffd47a', scatter: '#ffb35a', arc: '#ffe39a',
  rail: '#fff3cf', cryo: '#9fd0ff', coil: '#ffa14d',
};
const WHITE = '#fff';
const SPARK = '#fff1c6';
const GOLD = '#ffda77';
const TAU = Math.PI * 2;
const RECOIL_TIME = 0.11;
/** Engine enemy ids start at 1, so a negative id is free for the player's hurt flash. */
export const PLAYER_FLASH_ID = -1;
/** Persistent floor marks per wave; the oldest is recycled once full. */
const DECAL_CAPACITY = 360;

interface Timed { life: number; duration: number }
interface Particle extends Timed, Vec { vx: number; vy: number; size: number; color: string }
interface DamageNumber extends Timed, Vec { text: string; crit: boolean }
interface Trace extends Timed, Vec {
  endX: number; endY: number; weapon: WeaponId; bends: number[];
}
type DecalKind = 'casing' | 'shell' | 'impact' | 'scuff';
interface Decal extends Vec { kind: DecalKind; angle: number; size: number }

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
  /** Per-slot recoil (0..1) and last fired aim angle for multi-weapon rig rendering (up to 8 slots, zero allocations). */
  readonly slotRecoil = new Float32Array(8);
  readonly slotAngle = new Float32Array(8);
  readonly slotHasAim = new Uint8Array(8);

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
  // A fixed ring of floor decals; `decalCount` grows to capacity, then `decalHead` overwrites the oldest.
  private readonly decals: Decal[] = Array.from({ length: DECAL_CAPACITY }, () => ({ x: 0, y: 0, kind: 'casing', angle: 0, size: 0 }));
  private decalCount = 0;
  private decalHead = 0;

  get flash(): ReadonlySet<number> { return this.flashing; }
  get decalTotal(): number { return this.decalCount; }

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
          this.burst(x, y, crit ? GOLD : SPARK, crit ? 8 : 3, crit ? 135 : 80);
          if (crit) this.impact(shake, 3, 0.09, 0.025);
          break;
        }
        case 'kill': {
          const apex = event.kind === 'apex';
          this.burst(event.x, event.y, apex ? GOLD : '#8f3a30', apex ? 34 : 11, apex ? 240 : 125);
          // Do not stamp a dark oval scuff under regular enemy kills; dropped Salvage spawns at the
          // same coordinate and a persistent decal looks like a lingering shadow after collection.
          if (apex) this.decal('scuff', event.x, event.y, 30);
          this.impact(shake, apex ? 10 : 2, apex ? 0.25 : 0.065, apex ? 0.085 : 0.015);
          break;
        }
        case 'dash':
          this.burst(event.x, event.y, '#d8cfb8', 12, 80, -event.heading.x * 145, -event.heading.y * 145);
          this.decal('scuff', event.x, event.y, 10);
          break;
        case 'hurt':
          if (event.damage >= 1) {
            this.impact(shake, 6, 0.15, 0.025);
            this.flashing.add(PLAYER_FLASH_ID);
            this.flashTimes.set(PLAYER_FLASH_ID, 0.12);
          }
          break;
        case 'fire': {
          this.recoil = 1;
          this.recoilWeapon = event.weapon;
          const slot = event.slot ?? 0;
          if (slot >= 0 && slot < 8) {
            this.slotRecoil[slot] = 1;
            if (event.angle !== undefined) {
              this.slotAngle[slot] = event.angle;
              this.slotHasAim[slot] = 1;
            }
          }
          this.burst(event.x, event.y, COLORS[event.weapon], event.weapon === 'coil' || event.weapon === 'scatter' ? 7 : 4, 70);
          if (event.weapon === 'coil') this.impact(shake, 1.5, 0.06, 0);
          // Ejected brass lands to the shooter's right, a little behind.
          const a = Math.random() * TAU;
          this.decal(event.weapon === 'scatter' ? 'shell' : 'casing', event.x + Math.cos(a) * (12 + Math.random() * 14), event.y + Math.sin(a) * (12 + Math.random() * 14), 1);
          break;
        }
        case 'beam':
          this.addTrace(event.weapon, event.from.x, event.from.y, event.to.x, event.to.y, event.weapon === 'coil' ? 0.08 : 0.12);
          break;
        case 'impact':
          this.burst(event.x, event.y, event.hostile ? '#d9c7a8' : SPARK, 3, 60);
          this.decal('impact', event.x, event.y, event.hostile ? 5 : 4);
          break;
        case 'boss':
          this.impact(shake, 5, 0.18, 0);
          break;
        case 'pickup': {
          const label = this.numbers.take(event.kind === 'relic' ? 1.25 : 0.9);
          if (label) {
            label.x = event.x;
            label.y = event.y - 14;
            label.text = event.text;
            label.crit = true;
          }
          const tierColor = event.tier === 4 ? '#facc15' : event.tier === 3 ? '#c084fc' : event.tier === 2 ? '#38bdf8' : '#cbd5e1';
          const tint = event.kind === 'relic' ? tierColor
            : event.kind === 'medkit' ? '#4ade80'
            : event.kind === 'overclock' ? '#38bdf8'
            : '#fbbf24';
          this.burst(event.x, event.y, tint, event.kind === 'relic' ? 16 : 10, event.kind === 'relic' ? 130 : 95);
          break;
        }
        case 'barrel_boom':
          this.burst(event.x, event.y, '#ff9c3b', 22, 220);
          this.burst(event.x, event.y, '#ffe170', 12, 140);
          this.decal('scuff', event.x, event.y, 34);
          this.impact(shake, 7, 0.18, 0.03);
          break;
      }
    }
  }

  update(dt: number): void {
    this.particles.update(dt);
    this.numbers.update(dt);
    this.traces.update(dt);
    const decay = dt / RECOIL_TIME;
    this.recoil = Math.max(0, this.recoil - decay);
    for (let i = 0; i < 8; i++) {
      if (this.slotRecoil[i] > 0) this.slotRecoil[i] = Math.max(0, this.slotRecoil[i] - decay);
    }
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

  /** Floor decals under the characters; only those inside `view` are drawn. */
  drawDecals(ctx: CanvasRenderingContext2D, view: { x0: number; y0: number; x1: number; y1: number }): void {
    if (!this.decalCount) return;
    ctx.save();
    for (let i = 0; i < this.decalCount; i++) {
      const d = this.decals[i];
      if (d.x < view.x0 - 40 || d.x > view.x1 + 40 || d.y < view.y0 - 40 || d.y > view.y1 + 40) continue;
      this.drawDecal(ctx, d);
    }
    ctx.restore();
  }

  private drawDecal(ctx: CanvasRenderingContext2D, d: Decal): void {
    switch (d.kind) {
      case 'casing': case 'shell': {
        const length = d.kind === 'shell' ? 6 : 3.6, width = d.kind === 'shell' ? 2.6 : 1.6;
        const cos = Math.cos(d.angle) * length / 2, sin = Math.sin(d.angle) * length / 2;
        ctx.strokeStyle = d.kind === 'shell' ? '#b6322b' : '#c9a24a';
        ctx.lineWidth = width;
        ctx.globalAlpha = 0.95;
        ctx.beginPath();
        ctx.moveTo(d.x - cos, d.y - sin);
        ctx.lineTo(d.x + cos, d.y + sin);
        ctx.stroke();
        break;
      }
      case 'impact':
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = '#2b2925';
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 0.35;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size * 2, 0, TAU);
        ctx.fill();
        break;
      case 'scuff':
        ctx.globalAlpha = 0.18;
        ctx.fillStyle = '#3a3428';
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, d.size * 1.4, d.size * 0.8, d.angle, 0, TAU);
        ctx.fill();
        break;
    }
  }

  /** Clears floor decals; called when a wave ends so each wave starts on a clean floor. */
  clearDecals(): void {
    this.decalCount = this.decalHead = 0;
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
    ctx.strokeStyle = '#1d1c18';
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
      { type: 'impact', x: 0, y: 0, hostile: true },
      { type: 'impact', x: 0, y: 0, hostile: false },
      ...weapons.map(weapon => ({ type: 'fire', weapon, x: 0, y: 0 }) as FrameEvent),
      ...weapons.map(weapon => ({ type: 'beam', weapon, from: { x: 0, y: 0 }, to: { x: 40, y: 10 } }) as FrameEvent),
    ];
    const view = { x0: -100, y0: -100, x1: 100, y1: 100 };
    for (let i = 0; i < 3; i++) {
      this.consume(events, false);
      this.update(1 / 60);
      this.drawDecals(ctx, view);
      this.draw(ctx);
    }
    this.reset();
  }

  reset(): void {
    this.particles.count = this.numbers.count = this.traces.count = 0;
    this.flashing.clear();
    this.flashTimes.clear();
    this.clearShake();
    this.clearDecals();
    this.hitStop = 0;
    this.recoil = 0;
    this.slotRecoil.fill(0);
    this.slotAngle.fill(0);
    this.slotHasAim.fill(0);
  }

  private decal(kind: DecalKind, x: number, y: number, size: number): void {
    const d = this.decals[this.decalHead];
    d.kind = kind; d.x = x; d.y = y; d.size = size; d.angle = Math.random() * TAU;
    this.decalHead = (this.decalHead + 1) % DECAL_CAPACITY;
    if (this.decalCount < DECAL_CAPACITY) this.decalCount++;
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
  }

  /** Hitscan shots (MP5 ricochets, AK-47 bursts) as thin tracers with a hot core. */
  private drawTrace(ctx: CanvasRenderingContext2D, t: Trace, alpha: number): void {
    const fade = t.life / t.duration;
    ctx.beginPath();
    ctx.moveTo(t.x, t.y);
    ctx.lineTo(t.endX, t.endY);
    ctx.globalAlpha = alpha * fade * 0.55;
    ctx.strokeStyle = '#2a2620';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.globalAlpha = alpha * fade;
    ctx.strokeStyle = COLORS[t.weapon];
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }
}
