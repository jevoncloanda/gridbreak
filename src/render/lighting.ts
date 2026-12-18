import type { Rect } from '../engine/data/structures';
import type { GameState } from '../engine/types';
import type { FrameFx } from './canvas';

const RESOLUTION = 0.25;
const CONE_LENGTH = 270;
const CONE_WIDTH = 105;

export class DuskLighting {
  private readonly buffer = document.createElement('canvas');
  private readonly mask = this.buffer.getContext('2d')!;
  private readonly halo = document.createElement('canvas');
  private readonly cone = document.createElement('canvas');
  private view?: Rect;

  constructor() {
    this.buffer.dataset.layer = 'dusk';
    this.halo.width = this.halo.height = 96;
    const halo = this.halo.getContext('2d')!;
    const radial = halo.createRadialGradient(48, 48, 6, 48, 48, 48);
    radial.addColorStop(0, '#fff');
    radial.addColorStop(0.45, '#fffd');
    radial.addColorStop(1, '#fff0');
    halo.fillStyle = radial;
    halo.fillRect(0, 0, 96, 96);

    // Bake the cone once, with feathering across its sides and along its length.
    this.cone.width = 96; this.cone.height = 80;
    const cone = this.cone.getContext('2d')!;
    const pixels = cone.createImageData(96, 80);
    for (let y = 0; y < 80; y++) for (let x = 0; x < 96; x++) {
      const t = x / 95;
      const spread = 5 + t * 34;
      const feather = Math.max(0, 1 - Math.abs(y - 40) / spread);
      const fade = Math.min(1, (1 - t) * 3);
      pixels.data[(y * 96 + x) * 4 + 3] = 255 * Math.min(1, feather * 2) * fade * 0.87;
    }
    cone.putImageData(pixels, 0, 0);
  }

  private cutHalo(x: number, y: number, r: number, strength = 1): void {
    const v = this.view!;
    if (x + r < v.x0 || x - r > v.x1 || y + r < v.y0 || y - r > v.y1) return;
    this.mask.globalAlpha = strength;
    this.mask.drawImage(this.halo, x - r, y - r, 2 * r, 2 * r);
  }

  private readonly scorch = (x: number, y: number, radius: number) => this.cutHalo(x, y, radius, 0.58);

  draw(ctx: CanvasRenderingContext2D, state: GameState, view: Rect, width: number, height: number,
    angle: number, fx: FrameFx, time: number): void {
    const bufferWidth = Math.ceil(width * RESOLUTION), bufferHeight = Math.ceil(height * RESOLUTION);
    if (this.buffer.width !== bufferWidth) this.buffer.width = bufferWidth;
    if (this.buffer.height !== bufferHeight) this.buffer.height = bufferHeight;
    this.view = view;
    const g = this.mask, w = view.x1 - view.x0, h = view.y1 - view.y0;
    const sx = bufferWidth / w, sy = bufferHeight / h;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'copy';
    g.fillStyle = 'rgba(11, 18, 35, 0.42)';
    g.fillRect(0, 0, bufferWidth, bufferHeight);
    g.globalCompositeOperation = 'destination-out';
    g.setTransform(sx, 0, 0, sy, -view.x0 * sx, -view.y0 * sy);
    const { x, y } = state.player;
    this.cutHalo(x, y, 104, 0.94);
    g.save();
    g.globalAlpha = 1;
    g.translate(x, y);
    g.rotate(angle);
    g.drawImage(this.cone, 0, -CONE_WIDTH, CONE_LENGTH, CONE_WIDTH * 2);
    g.restore();
    for (let i = 0; i < state.player.weapons.length; i++) {
      const recoil = fx.slotRecoil?.[i] ?? 0;
      if (recoil <= 0.35) continue;
      const aim = fx.slotAngle?.[i] ?? angle;
      this.cutHalo(x + Math.cos(aim) * 35, y + Math.sin(aim) * 35, 80, recoil * 0.75);
    }
    const obj = state.objective;
    if (obj?.kind === 'supply_flare' && !obj.completed && obj.timer > 0) {
      this.cutHalo(obj.x, obj.y, 165, 0.68 + 0.22 * Math.sin(time * 5));
    }
    for (const b of state.barrels) if (b.fuse > 0) this.cutHalo(b.x, b.y, 96, 0.8);
    for (const item of state.pickups) if (item.kind === 'relic') this.cutHalo(item.x, item.y, 76, 0.7);
    fx.scorches?.(this.scorch);
    ctx.drawImage(this.buffer, view.x0, view.y0, w, h);
  }
}
