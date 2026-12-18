/// <reference lib="dom" />

import { ARENA } from '../engine/sim';
import type { GameState, Vec } from '../engine/types';
import { drawEnemy, drawGem, drawPlayer, drawProjectile, drawWarning } from './sprites';

const GRID = 40;
const MIN_VIEW_WIDTH = 640;

function cameraOrigin(position: number, viewSize: number, arenaSize: number): number {
  if (viewSize >= arenaSize) return (arenaSize - viewSize) / 2;
  return Math.max(0, Math.min(arenaSize - viewSize, position - viewSize / 2));
}

export class ArenaCanvas {
  private readonly ctx: CanvasRenderingContext2D;
  private time = 0;

  /** The host should size the canvas with CSS independently of its backing buffer. */
  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Gridbreak requires a Canvas 2D context.');
    this.ctx = ctx;
  }

  /** dt is in seconds. Offset is camera shake in world units; overlay shares the world transform. */
  draw(
    state: GameState,
    dt: number,
    offset?: Vec,
    flash?: ReadonlySet<number>,
    overlay?: (ctx: CanvasRenderingContext2D) => void,
  ): void {
    const { canvas, ctx } = this;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (width <= 0 || height <= 0) return;
    const dpr = canvas.ownerDocument.defaultView?.devicePixelRatio || 1;
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    if (Number.isFinite(dt) && dt > 0) this.time += dt;

    const zoom = Math.min(1, width / MIN_VIEW_WIDTH);
    const viewWidth = width / zoom, viewHeight = height / zoom;
    const left = cameraOrigin(state.player.x, viewWidth, ARENA.width) - (offset?.x ?? 0);
    const top = cameraOrigin(state.player.y, viewHeight, ARENA.height) - (offset?.y ?? 0);
    const scaleX = pixelWidth / width * zoom, scaleY = pixelHeight / height * zoom;

    ctx.save();
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#080b13';
      ctx.fillRect(0, 0, pixelWidth, pixelHeight);
      ctx.setTransform(scaleX, 0, 0, scaleY, -left * scaleX, -top * scaleY);
      this.drawArena(left, top, viewWidth, viewHeight);
      for (const enemy of state.enemies) if (enemy.hp > 0) drawWarning(ctx, enemy);
      for (const gem of state.gems) drawGem(ctx, gem, this.time);
      for (const enemy of state.enemies) {
        if (enemy.hp > 0 && enemy.spawnTime <= 0) drawEnemy(ctx, enemy, this.time, flash?.has(enemy.id) ?? false);
      }
      drawPlayer(ctx, state.player, this.time);
      for (const shot of state.projectiles) drawProjectile(ctx, shot);
      ctx.beginPath();
      overlay?.(ctx);
    } finally {
      // The current path isn't part of the saved context state.
      ctx.beginPath();
      ctx.restore();
    }
  }

  private drawArena(left: number, top: number, width: number, height: number): void {
    const { ctx } = this;
    const x0 = Math.max(0, left), y0 = Math.max(0, top);
    const x1 = Math.min(ARENA.width, left + width), y1 = Math.min(ARENA.height, top + height);
    ctx.fillStyle = '#101726';
    ctx.fillRect(0, 0, ARENA.width, ARENA.height);
    if (x0 < x1 && y0 < y1) {
      ctx.beginPath();
      for (let x = Math.ceil(x0 / GRID) * GRID; x <= x1; x += GRID) {
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y1);
      }
      for (let y = Math.ceil(y0 / GRID) * GRID; y <= y1; y += GRID) {
        ctx.moveTo(x0, y);
        ctx.lineTo(x1, y);
      }
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#233047';
      ctx.stroke();
    }
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#29445d';
    ctx.strokeRect(3, 3, ARENA.width - 6, ARENA.height - 6);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#63afc7';
    ctx.strokeRect(6, 6, ARENA.width - 12, ARENA.height - 12);
  }
}
