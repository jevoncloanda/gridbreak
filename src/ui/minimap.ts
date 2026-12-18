import { ALL_COVER, ALL_WALLS, WORLD } from '../engine/data/world';
import type { GameState } from '../engine/types';

/**
 * Schematic floorplan in the HUD corner. The compound (fence, street, rooms, walls
 * and cover) is painted once into an offscreen layer; each update blits it and adds
 * the player and enemy markers. Updates run at most every other frame.
 */
export class Minimap {
  readonly element: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private layer: HTMLCanvasElement | undefined;
  private frame = 0;

  constructor() {
    this.element = document.createElement('canvas');
    this.element.className = 'hud-minimap';
    this.element.setAttribute('role', 'img');
    this.element.setAttribute('aria-label', 'Floorplan minimap');
    this.ctx = this.element.getContext('2d');
  }

  update(state: GameState): void {
    const { element, ctx } = this;
    if (!ctx || (this.frame++ & 1)) return;
    const width = element.clientWidth, height = element.clientHeight;
    if (width <= 0 || height <= 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.round(width * dpr), ph = Math.round(height * dpr);
    if (element.width !== pw || element.height !== ph || !this.layer) {
      element.width = pw;
      element.height = ph;
      this.layer = this.bake(pw, ph);
    }
    const scale = Math.min(pw / WORLD.width, ph / WORLD.height);
    const ox = (pw - WORLD.width * scale) / 2, oy = (ph - WORLD.height * scale) / 2;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pw, ph);
    ctx.drawImage(this.layer, 0, 0);
    ctx.setTransform(scale, 0, 0, scale, ox, oy);
    for (const e of state.enemies) {
      if (e.hp <= 0) continue;
      const boss = e.kind === 'apex';
      ctx.fillStyle = e.spawnTime > 0 ? 'rgba(226, 85, 63, 0.45)' : boss ? '#ffb13d' : '#e2553f';
      const r = (boss ? 5 : 2.6) * dpr / scale;
      ctx.fillRect(e.x - r, e.y - r, r * 2, r * 2);
    }
    const p = state.player, r = 4 * dpr / scale, a = Math.atan2(p.heading.y, p.heading.x);
    ctx.beginPath();
    ctx.moveTo(p.x + Math.cos(a) * r * 1.6, p.y + Math.sin(a) * r * 1.6);
    ctx.lineTo(p.x + Math.cos(a + 2.4) * r, p.y + Math.sin(a + 2.4) * r);
    ctx.lineTo(p.x + Math.cos(a - 2.4) * r, p.y + Math.sin(a - 2.4) * r);
    ctx.closePath();
    ctx.fillStyle = '#73eaff';
    ctx.fill();
    ctx.lineWidth = dpr / scale;
    ctx.strokeStyle = '#10141a';
    ctx.stroke();
  }

  private bake(pw: number, ph: number): HTMLCanvasElement {
    const layer = document.createElement('canvas');
    layer.width = pw;
    layer.height = ph;
    const ctx = layer.getContext('2d');
    if (!ctx) return layer;
    const scale = Math.min(pw / WORLD.width, ph / WORLD.height);
    ctx.setTransform(scale, 0, 0, scale, (pw - WORLD.width * scale) / 2, (ph - WORLD.height * scale) / 2);
    ctx.beginPath();
    WORLD.boundary.forEach((v, i) => i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y));
    ctx.closePath();
    ctx.fillStyle = 'rgba(92, 104, 70, 0.55)';
    ctx.fill();
    ctx.save();
    ctx.clip();
    const road = WORLD.road;
    ctx.fillStyle = 'rgba(40, 42, 46, 0.7)';
    ctx.fillRect(road.x0, road.y0, road.x1 - road.x0, road.y1 - road.y0);
    ctx.restore();
    ctx.lineWidth = 2 / scale;
    ctx.strokeStyle = 'rgba(220, 210, 180, 0.7)';
    ctx.stroke();
    ctx.fillStyle = 'rgba(206, 198, 180, 0.45)';
    for (const b of WORLD.buildings) for (const room of b.rooms) {
      const r = room.rect;
      ctx.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    }
    ctx.fillStyle = 'rgba(30, 32, 30, 0.6)';
    for (const c of ALL_COVER) for (const r of c.rects) ctx.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    ctx.fillStyle = '#efe9dc';
    for (const w of ALL_WALLS) ctx.fillRect(w.x0, w.y0, w.x1 - w.x0, w.y1 - w.y0);
    return layer;
  }
}
