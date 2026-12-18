import type { Rect } from '../engine/data/structures';
import type { GameState } from '../engine/types';

const RED = '#ff625d';
const GOLD = '#ffd165';
const INSET = 18;
const CLEARANCE = 12;

export class ThreatChevrons {
  private bounds: DOMRectReadOnly[] = [];
  private safe?: DOMRectReadOnly;
  private readonly positions = new Float32Array(64);
  private count = 0;

  constructor(arena: HTMLCanvasElement) {
    const doc = arena.ownerDocument;
    const safe = doc.createElement('div');
    safe.className = 'chevron-safe-area';
    doc.body.append(safe);
    const elements = doc.querySelectorAll('.hud-left, .hud-right, .hud-clock, .hud-boss, .hud-banner, .hud-zone, .touch-dash');
    const measure = () => {
      this.safe = safe.getBoundingClientRect();
      this.bounds = Array.from(elements, el => el.getBoundingClientRect());
    };
    const observer = new ResizeObserver(measure);
    observer.observe(safe);
    for (const el of elements) observer.observe(el);
    measure();
  }

  draw(ctx: CanvasRenderingContext2D, state: GameState, view: Rect, width: number, height: number, time: number): void {
    this.count = 0;
    for (const e of state.enemies) {
      if (e.hp <= 0) continue;
      if (e.kind === 'apex' || (e.kind === 'marksman' && (e.laserTime ?? 0) > 0)) {
        this.drawOne(ctx, e.x, e.y, RED, 1, view, width, height);
      } else if (e.isHvt) this.drawOne(ctx, e.x, e.y, GOLD, 1, view, width, height);
    }
    const obj = state.objective;
    if (obj?.kind === 'supply_flare' && !obj.completed && obj.timer > 0) {
      this.drawOne(ctx, obj.x, obj.y, obj.timer < 5 ? '#ffc565' : '#73eaff',
        0.78 + 0.22 * Math.sin(time * 6), view, width, height);
    }
  }

  private drawOne(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, alpha: number,
    view: Rect, width: number, height: number): void {
    if (x >= view.x0 && x <= view.x1 && y >= view.y0 && y <= view.y1) return;
    const dx = (x - view.x0) / (view.x1 - view.x0) * width - width / 2;
    const dy = (y - view.y0) / (view.y1 - view.y0) * height - height / 2;
    const left = (this.safe?.left ?? 0) + INSET, right = (this.safe?.right ?? width) - INSET;
    const top = (this.safe?.top ?? 0) + INSET, bottom = (this.safe?.bottom ?? height) - INSET;
    const tx = dx === 0 ? Infinity : ((dx < 0 ? left : right) - width / 2) / dx;
    const ty = dy === 0 ? Infinity : ((dy < 0 ? top : bottom) - height / 2) / dy;
    const side = tx <= ty;
    const scale = Math.min(tx, ty);
    const px = width / 2 + dx * scale, py = height / 2 + dy * scale;
    // Slide along the same edge when a HUD element or another chevron occupies the projected point.
    const min = side ? top : left, max = side ? bottom : right;
    for (let step = 0; step <= Math.ceil((max - min) / 12) * 2; step++) {
      const offset = Math.ceil(step / 2) * (step % 2 ? 12 : -12);
      const ax = side ? px : px + offset, ay = side ? py + offset : py;
      const along = side ? ay : ax;
      if (along < min - 0.01 || along > max + 0.01 || !this.free(ax, ay)) continue;
      if (this.count + 2 <= this.positions.length) {
        this.positions[this.count++] = ax;
        this.positions[this.count++] = ay;
      }
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.globalAlpha = alpha;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-4, -6); ctx.lineTo(3, 0); ctx.lineTo(-4, 6);
      ctx.strokeStyle = '#17202b'; ctx.lineWidth = 4.5; ctx.stroke();
      ctx.strokeStyle = color; ctx.lineWidth = 2.2; ctx.stroke();
      ctx.restore();
      return;
    }
  }

  private free(x: number, y: number): boolean {
    for (const r of this.bounds) {
      if (r.width && r.height && x > r.left - CLEARANCE && x < r.right + CLEARANCE
        && y > r.top - CLEARANCE && y < r.bottom + CLEARANCE) return false;
    }
    for (let i = 0; i < this.count; i += 2) {
      if (Math.hypot(x - this.positions[i], y - this.positions[i + 1]) < 20) return false;
    }
    return true;
  }
}
