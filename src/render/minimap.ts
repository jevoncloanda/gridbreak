/// <reference lib="dom" />

import type { GameState } from '../engine/types';
import { worldOf } from '../engine/world';
import { CELL, type Road, type World } from '../engine/worldgen';

/**
 * Scrolling radar in the HUD corner, centred on the player and always north-up. It shows
 * nearby streets and paths, cutaway walls, low cover, the player's heading and every
 * live enemy, with the Juggernaut drawn larger. Redraws every other frame.
 */
export const RADAR_RANGE = 1100;

export class Minimap {
  readonly element: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private frame = 0;
  private roadKey = '';
  private roads: Road[] = [];

  constructor() {
    this.element = document.createElement('canvas');
    this.element.className = 'hud-minimap';
    this.element.setAttribute('role', 'img');
    this.element.setAttribute('aria-label', 'Radar minimap');
    this.ctx = this.element.getContext('2d');
  }

  update(state: GameState): void {
    const { element, ctx } = this;
    if (!ctx || (this.frame++ & 1)) return;
    const width = element.clientWidth, height = element.clientHeight;
    if (width <= 0 || height <= 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.round(width * dpr), ph = Math.round(height * dpr);
    if (element.width !== pw || element.height !== ph) { element.width = pw; element.height = ph; }
    const p = state.player, world = worldOf(state);
    const scale = Math.min(pw, ph) / (RADAR_RANGE * 2);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pw, ph);
    ctx.setTransform(scale, 0, 0, scale, pw / 2 - p.x * scale, ph / 2 - p.y * scale);
    const view = { x0: p.x - pw / 2 / scale, y0: p.y - ph / 2 / scale, x1: p.x + pw / 2 / scale, y1: p.y + ph / 2 / scale };
    this.drawGeometry(ctx, world, view, scale);
    for (const item of state.pickups) {
      if (item.kind === 'relic') {
        const tier = item.tier ?? 1;
        ctx.fillStyle = tier === 4 ? '#facc15' : tier === 3 ? '#c084fc' : tier === 2 ? '#38bdf8' : '#cbd5e1';
        const r = 4.4 * dpr / scale;
        ctx.beginPath();
        ctx.moveTo(item.x, item.y - r);
        ctx.lineTo(item.x + r, item.y);
        ctx.lineTo(item.x, item.y + r);
        ctx.lineTo(item.x - r, item.y);
        ctx.closePath();
        ctx.fill();
        continue;
      }
      ctx.fillStyle = item.kind === 'medkit' ? '#4ade80' : item.kind === 'overclock' ? '#38bdf8' : '#fbbf24';
      const r = 3.2 * dpr / scale;
      ctx.beginPath();
      ctx.arc(item.x, item.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    if (state.objective && !state.objective.completed) {
      const obj = state.objective;
      const hvt = obj.kind === 'hvt' ? state.enemies.find(e => e.id === obj.targetId && e.hp > 0) : undefined;
      const ox = hvt ? hvt.x : obj.x, oy = hvt ? hvt.y : obj.y;
      const r = 5.2 * dpr / scale;
      ctx.fillStyle = obj.kind === 'hvt' ? '#facc15' : '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(ox, oy - r); ctx.lineTo(ox + r, oy); ctx.lineTo(ox, oy + r); ctx.lineTo(ox - r, oy);
      ctx.closePath();
      ctx.fill();
    }
    for (const e of state.enemies) {
      if (e.hp <= 0) continue;
      const boss = e.kind === 'apex';
      ctx.fillStyle = e.spawnTime > 0 ? 'rgba(226, 85, 63, 0.45)' : boss ? '#ffb13d' : e.isHvt ? '#facc15' : '#e2553f';
      const r = (boss ? 5 : e.isHvt ? 4.2 : 2.6) * dpr / scale;
      ctx.fillRect(e.x - r, e.y - r, r * 2, r * 2);
    }
    const r = 4.5 * dpr / scale, a = Math.atan2(p.heading.y, p.heading.x);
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

  private drawGeometry(ctx: CanvasRenderingContext2D, world: World, view: { x0: number; y0: number; x1: number; y1: number }, scale: number): void {
    ctx.lineCap = 'round';
    // Road lookups are the costly part, so reuse them until the player moves 400 units.
    const key = `${world.seed}:${Math.floor(view.x0 / 400)}:${Math.floor(view.y0 / 400)}`;
    if (key !== this.roadKey) {
      this.roadKey = key;
      this.roads = world.roadsNear(view, 400);
    }
    for (const road of this.roads) {
      ctx.beginPath();
      ctx.moveTo(road.ax, road.ay);
      ctx.lineTo(road.bx, road.by);
      ctx.strokeStyle = road.kind === 'street' ? 'rgba(30, 32, 36, 0.75)' : 'rgba(150, 128, 92, 0.6)';
      ctx.lineWidth = road.width;
      ctx.stroke();
    }
    for (let cy = Math.floor(view.y0 / CELL); cy <= Math.floor(view.y1 / CELL); cy++) {
      for (let cx = Math.floor(view.x0 / CELL); cx <= Math.floor(view.x1 / CELL); cx++) {
        const cell = world.cell(cx, cy);
        for (const s of cell.structures) {
          ctx.fillStyle = 'rgba(206, 198, 180, 0.4)';
          for (const room of s.rooms) ctx.fillRect(room.rect.x0, room.rect.y0, room.rect.x1 - room.rect.x0, room.rect.y1 - room.rect.y0);
        }
        ctx.fillStyle = 'rgba(30, 32, 30, 0.75)';
        for (const c of cell.cover) for (const r of c.rects) ctx.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
        ctx.fillStyle = '#efe9dc';
        for (const w of cell.walls) ctx.fillRect(w.x0, w.y0, Math.max(w.x1 - w.x0, 1.5 / scale), Math.max(w.y1 - w.y0, 1.5 / scale));
      }
    }
  }
}
