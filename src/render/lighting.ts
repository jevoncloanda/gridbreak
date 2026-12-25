import type { Rect } from '../engine/data/structures';
import type { GameState } from '../engine/types';
import { DUSK_VISION, FOG_VISION, LIGHT, REVEAL_TIME } from '../engine/vision';
import type { Structure } from '../engine/worldgen';
import type { FrameFx } from './canvas';

/*
 * Darkness and haze layers for the Dusk and Smoke / Fog scenarios. Each is a reusable
 * low-resolution offscreen buffer: filled with the ambient tint, then light is cut out
 * with `destination-out` (a feathered 360° vision disc around the player plus light
 * pockets), then the buffer is composited over the world in one drawImage. Nothing is
 * allocated per frame and no shadowBlur is used.
 */
const DUSK_RESOLUTION = 0.25;
const FOG_RESOLUTION = 0.125;
/** Unlit Dusk opacity: the outer screen is genuinely dark. */
export const DUSK_DARKNESS = 0.86;
const FOG_TINT = 'rgba(200, 205, 208, 0.6)';
const DUSK_TINT = `rgba(5, 9, 20, ${DUSK_DARKNESS})`;

function softDisc(size: number, solid: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const half = size / 2;
  const radial = g.createRadialGradient(half, half, 0, half, half, half);
  radial.addColorStop(0, '#fff');
  radial.addColorStop(solid, '#fff');
  radial.addColorStop(Math.min(1, solid + (1 - solid) * 0.55), '#fff8');
  radial.addColorStop(1, '#fff0');
  g.fillStyle = radial;
  g.fillRect(0, 0, size, size);
  return canvas;
}

abstract class Layer {
  protected readonly buffer = document.createElement('canvas');
  protected readonly mask = this.buffer.getContext('2d')!;
  /** Soft light pocket: solid core, wide feather. */
  protected readonly halo = softDisc(96, 0.18);
  /** Vision disc: solid to 78% of the radius, then a soft feathered edge. */
  protected readonly vision = softDisc(192, 0.78);
  protected view?: Rect;

  constructor(layer: string, private readonly resolution: number) { this.buffer.dataset.layer = layer; }

  protected begin(view: Rect, width: number, height: number, fill: string): void {
    const bufferWidth = Math.ceil(width * this.resolution), bufferHeight = Math.ceil(height * this.resolution);
    if (this.buffer.width !== bufferWidth) this.buffer.width = bufferWidth;
    if (this.buffer.height !== bufferHeight) this.buffer.height = bufferHeight;
    this.view = view;
    const g = this.mask, w = view.x1 - view.x0, h = view.y1 - view.y0;
    const sx = bufferWidth / w, sy = bufferHeight / h;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, bufferWidth, bufferHeight);
    g.fillStyle = fill;
    g.fillRect(0, 0, bufferWidth, bufferHeight);
    g.globalCompositeOperation = 'destination-out';
    g.setTransform(sx, 0, 0, sy, -view.x0 * sx, -view.y0 * sy);
  }

  protected cut(image: HTMLCanvasElement, x: number, y: number, r: number, strength = 1): void {
    const v = this.view!;
    if (x + r < v.x0 || x - r > v.x1 || y + r < v.y0 || y - r > v.y1 || strength <= 0) return;
    this.mask.globalAlpha = Math.min(1, strength);
    this.mask.drawImage(image, x - r, y - r, 2 * r, 2 * r);
  }

  /** Fire, burning craters, fusing barrels, the supply flare, relics and muzzle flashes. */
  protected pockets(state: GameState, fx: FrameFx, time: number): void {
    for (const h of state.hazards) {
      if (h.kind !== 'thermite' && h.kind !== 'scorch') continue;
      const flicker = 0.85 + 0.15 * Math.sin(time * 11 + h.id);
      this.cut(this.halo, h.x, h.y, (h.radius + LIGHT.fireExtra) * 1.25, Math.min(1, h.timer * 1.5) * flicker);
    }
    for (const b of state.barrels) if (b.fuse > 0) this.cut(this.halo, b.x, b.y, LIGHT.barrel * 1.3, 0.95);
    const obj = state.objective;
    if (obj?.kind === 'supply_flare' && !obj.completed && obj.timer > 0) {
      this.cut(this.halo, obj.x, obj.y, LIGHT.flare * 1.25, 0.8 + 0.15 * Math.sin(time * 5));
    }
    for (const item of state.pickups) if (item.kind === 'relic') this.cut(this.halo, item.x, item.y, LIGHT.relic * 1.25, 0.8);
    // Enemy muzzle flashes: a short pocket at the shooter.
    for (const e of state.enemies) {
      if (!e.revealed || e.hp <= 0) continue;
      this.cut(this.halo, e.x, e.y, 70, e.revealed / REVEAL_TIME);
    }
    // Player muzzle flashes along each recent shot.
    const p = state.player;
    for (let i = 0; i < p.weapons.length; i++) {
      const recoil = fx.slotRecoil?.[i] ?? 0;
      if (recoil <= 0.35) continue;
      const aim = fx.slotAngle?.[i] ?? 0;
      this.cut(this.halo, p.x + Math.cos(aim) * 60, p.y + Math.sin(aim) * 60, 90, recoil * 0.8);
    }
    fx.scorches?.(this.scorch);
  }

  private readonly scorch = (x: number, y: number, radius: number) => this.cut(this.halo, x, y, radius * 1.2, 0.35);

  protected finish(ctx: CanvasRenderingContext2D): void {
    const v = this.view!;
    ctx.drawImage(this.buffer, v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
  }
}

/** Dusk: deep darkness with a 360° radial vision circle around the player. */
export class DuskLighting extends Layer {
  constructor() { super('dusk', DUSK_RESOLUTION); }

  draw(ctx: CanvasRenderingContext2D, state: GameState, view: Rect, width: number, height: number, fx: FrameFx, time: number): void {
    this.begin(view, width, height, DUSK_TINT);
    const { x, y } = state.player;
    // The disc is solid to 78% of its radius, so scale it until the solid core reaches DUSK_VISION.
    this.cut(this.vision, x, y, DUSK_VISION / 0.86, 1);
    this.pockets(state, fx, time);
    this.finish(ctx);
  }
}

/** Smoke / Fog: drifting pale haze over outdoor ground; building interiors are cut fully clear. */
export class FogLayer extends Layer {
  constructor() { super('fog', FOG_RESOLUTION); }

  draw(ctx: CanvasRenderingContext2D, state: GameState, view: Rect, width: number, height: number,
    structures: readonly Structure[], fx: FrameFx, time: number): void {
    this.begin(view, width, height, FOG_TINT);
    const g = this.mask;
    // Drifting density: a few soft thick patches thin out and roll across the view.
    for (let i = 0; i < 3; i++) {
      const phase = time * (0.018 + i * 0.004) + i * 0.37;
      const fx0 = ((phase % 1) + 1) % 1;
      const cx = view.x0 + fx0 * (view.x1 - view.x0 + 600) - 300;
      const cy = view.y0 + ((i * 0.41 + 0.15) % 1) * (view.y1 - view.y0);
      this.cut(this.halo, cx, cy, 340 + i * 80, 0.28);
    }
    const { x, y } = state.player;
    this.cut(this.vision, x, y, FOG_VISION / 0.86, 1);
    // Interiors stay completely clear.
    g.globalAlpha = 1;
    g.fillStyle = '#fff';
    g.beginPath();
    for (const s of structures) for (const room of s.rooms) {
      const r = room.rect;
      if (r.x1 >= view.x0 && r.x0 <= view.x1 && r.y1 >= view.y0 && r.y0 <= view.y1) {
        g.rect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
      }
    }
    g.fill();
    this.pockets(state, fx, time);
    this.finish(ctx);
  }
}

/** Heavy Rain: pooled slanted streaks, ground splash rings and an occasional soft lightning flash, in screen space. */
export class RainLayer {
  private static readonly COUNT = 140;
  private readonly drops = new Float32Array(RainLayer.COUNT * 3);
  private readonly splashes = new Float32Array(24 * 3);
  private splashHead = 0;
  private lightning = 0;
  private nextLightning = 6;
  private seeded = false;

  /** `width`/`height` are CSS pixels; `sx`/`sy` map them to backing-store pixels. */
  draw(ctx: CanvasRenderingContext2D, width: number, height: number, sx: number, sy: number, dt: number): void {
    const d = this.drops, n = RainLayer.COUNT;
    if (!this.seeded) {
      this.seeded = true;
      for (let i = 0; i < n; i++) { d[i * 3] = Math.random() * width; d[i * 3 + 1] = Math.random() * height; d[i * 3 + 2] = 0.7 + Math.random() * 0.6; }
    }
    ctx.save();
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(196, 214, 236, 0.38)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const k = i * 3, speed = 900 * d[k + 2];
      d[k] -= speed * 0.22 * dt;
      d[k + 1] += speed * dt;
      if (d[k + 1] > height || d[k] < -20) {
        if (i % 6 === 0) this.splash(d[k], Math.min(height - 4, d[k + 1]));
        d[k] = Math.random() * (width + 120);
        d[k + 1] = -20 - Math.random() * 60;
      }
      const len = 14 * d[k + 2];
      ctx.moveTo(d[k], d[k + 1]);
      ctx.lineTo(d[k] + len * 0.22, d[k + 1] - len);
    }
    ctx.stroke();
    // Splash rings on the ground.
    const s = this.splashes;
    ctx.strokeStyle = 'rgba(210, 224, 240, 0.4)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 24; i++) {
      const k = i * 3;
      if (s[k + 2] <= 0) continue;
      s[k + 2] = Math.max(0, s[k + 2] - dt * 3);
      const t = 1 - s[k + 2];
      ctx.globalAlpha = s[k + 2];
      ctx.beginPath();
      ctx.ellipse(s[k], s[k + 1], 2 + t * 7, 1 + t * 3, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Occasional soft lightning.
    this.nextLightning -= dt;
    if (this.nextLightning <= 0) { this.lightning = 0.18; this.nextLightning = 7 + Math.random() * 6; }
    if (this.lightning > 0) {
      ctx.globalAlpha = Math.min(1, this.lightning / 0.18) * 0.16;
      ctx.fillStyle = '#eef4ff';
      ctx.fillRect(0, 0, width, height);
      this.lightning = Math.max(0, this.lightning - dt);
    }
    ctx.restore();
  }

  private splash(x: number, y: number): void {
    const k = this.splashHead * 3;
    this.splashes[k] = x; this.splashes[k + 1] = y; this.splashes[k + 2] = 1;
    this.splashHead = (this.splashHead + 1) % 24;
  }
}
