/// <reference lib="dom" />

import { WEAPONS } from '../engine/data/weapons';
import { ALL_COVER, ALL_WALLS, WORLD, type Rect, type Room } from '../engine/data/world';
import { ARENA } from '../engine/sim';
import { lineBlocked } from '../engine/world';
import type { Enemy, GameState, Vec, WeaponId } from '../engine/types';
import { CHARACTER_DIAMETER, WEAPON_POSE, type Assets, type Sprite } from './assets';
import { PLAYER_FLASH_ID } from './effects';
import {
  drawEnemyBase, drawEnemyVector, drawGem, drawMuzzle, drawPlayerBase, drawPlayerVector,
  drawProjectile, drawShadow, drawSprite, drawWarning, type Pose,
} from './sprites';
import { PALETTE, paintWorld } from './world-art';

/** Static art is baked into square chunks and only the visible ones are drawn. */
const CHUNK = 512;
/** Baked margin around the compound's bounding box: tree line, street ends, grass. */
const BAKE_MARGIN = 200;
const BAKE: Rect = { x0: -BAKE_MARGIN, y0: -BAKE_MARGIN, x1: WORLD.width + BAKE_MARGIN, y1: WORLD.height + BAKE_MARGIN };
/** How far past the bounding box the camera may look, so the fence and trees stay in view. */
const CAMERA_MARGIN = 150;
const PLAYER_TRACK = -1;
const PLAYER_SCALE = 2.5 / CHARACTER_DIAMETER;
const ENEMY_SCALE = 2.35 / CHARACTER_DIAMETER;
const MAX_RANGE = Math.max(...Object.values(WEAPONS).map(tiers => tiers[4].range));
/** Cool tint for rooms the player isn't in; kept light so nothing is ever hidden. */
const ROOM_SHADE = { other: 0.2, outside: 0.14, sameBuilding: 0.12 } as const;

/** Per-frame visual feedback owned by the effects layer. */
export interface FrameFx {
  offset?: Vec;
  flash?: ReadonlySet<number>;
  recoil?: number;
  recoilWeapon?: WeaponId;
}

interface Track { angle: number; x: number; y: number; phase: number; moving: number; seen: number }
interface Chunk { x: number; y: number; canvas: HTMLCanvasElement }
interface ShadedRoom { room: Room; building: number; alpha: number }

/**
 * Zoom is the CSS-pixel size of one world unit: about 1.6x on a 1280x720 desktop,
 * scaling with the short side so phones keep enough of the compound in view.
 */
export function cameraZoom(width: number, height: number): number {
  return Math.max(0.8, Math.min(1.7, Math.min(width, height) / 450));
}

/** Camera half-extents in world units for a CSS-pixel viewport; spawns use this. */
export function viewExtent(width: number, height: number): { halfWidth: number; halfHeight: number } {
  const zoom = cameraZoom(width, height);
  return { halfWidth: width / zoom / 2, halfHeight: height / zoom / 2 };
}

function cameraOrigin(position: number, viewSize: number, arenaSize: number): number {
  if (viewSize >= arenaSize + 2 * CAMERA_MARGIN) return (arenaSize - viewSize) / 2;
  return Math.max(-CAMERA_MARGIN, Math.min(arenaSize + CAMERA_MARGIN - viewSize, position - viewSize / 2));
}

function wrapAngle(a: number): number {
  return a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
}

const inside = (r: Rect, x: number, y: number) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;

export class ArenaCanvas {
  private readonly ctx: CanvasRenderingContext2D;
  private time = 0;
  private frame = 0;
  private assets: Assets | undefined;
  private chunks: Chunk[] = [];
  private readonly chunkCols = Math.ceil((BAKE.x1 - BAKE.x0) / CHUNK);
  private readonly rooms: ShadedRoom[] = WORLD.buildings.flatMap((b, building) => b.rooms.map(room => ({ room, building, alpha: ROOM_SHADE.outside })));
  private readonly tracks = new Map<number, Track>();
  /** Reused per frame to avoid a fresh array allocation on every draw. */
  private readonly live: Enemy[] = [];
  private readonly pose: Pose = { angle: 0, bob: 0, flash: 0, kick: 0 };

  /** The host should size the canvas with CSS independently of its backing buffer. */
  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Gridbreak requires a Canvas 2D context.');
    this.ctx = ctx;
    canvas.dataset.assets = 'loading';
  }

  /**
   * Installs sprites and bakes the compound into chunks, yielding between chunks so
   * the title screen stays responsive. Missing sprites fall back to vectors.
   */
  async setAssets(assets: Assets): Promise<void> {
    this.assets = assets;
    const rows = Math.ceil((BAKE.y1 - BAKE.y0) / CHUNK);
    const chunks: Chunk[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < this.chunkCols; c++) {
        const x = BAKE.x0 + c * CHUNK, y = BAKE.y0 + r * CHUNK;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = CHUNK;
        canvas.dataset.layer = 'floor';
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.translate(-x, -y);
          ctx.beginPath();
          ctx.rect(x, y, CHUNK, CHUNK);
          ctx.clip();
          paintWorld(ctx, { x0: x, y0: y, x1: x + CHUNK, y1: y + CHUNK }, assets);
        }
        chunks.push({ x, y, canvas });
      }
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    this.chunks = chunks;
    this.warmSprites(assets);
    const { dataset } = this.canvas;
    dataset.assetsLoaded = String(assets.loaded);
    dataset.assetsFailed = String(assets.failed);
    dataset.chunks = String(chunks.length);
    dataset.assets = 'ready';
  }

  /**
   * Runs `work` against the arena context, then leaves it as it found it. The next
   * frame repaints every pixel, so anything drawn here is never seen.
   */
  prewarm(work: (ctx: CanvasRenderingContext2D) => void): void {
    const { ctx } = this;
    ctx.save();
    try { work(ctx); } finally { ctx.beginPath(); ctx.restore(); }
  }

  /** Draws every sprite, silhouette and chunk once so GPU uploads happen behind the title. */
  private warmSprites(assets: Assets): void {
    const sprites = [...Object.values(assets.player), ...Object.values(assets.enemies), ...Object.values(assets.tiles).flat()];
    this.prewarm(ctx => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (const sprite of sprites) {
        if (!sprite) continue;
        ctx.drawImage(sprite.image, 0, 0, 2, 2);
        if (sprite.flash) ctx.drawImage(sprite.flash, 0, 0, 2, 2);
      }
      for (const chunk of this.chunks) ctx.drawImage(chunk.canvas, 0, 0, 2, 2);
    });
  }

  /**
   * dt is in seconds. fx.offset is camera shake in world units. `underlay` draws in
   * world space under the characters (decals); `overlay` draws above them (effects).
   */
  draw(state: GameState, dt: number, fx: FrameFx = {}, overlay?: (ctx: CanvasRenderingContext2D) => void,
    underlay?: (ctx: CanvasRenderingContext2D, view: Rect) => void): void {
    const { canvas, ctx } = this;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (width <= 0 || height <= 0) return;
    // Sprites and tiles are 1x art, so backing stores past 2x add fill cost without detail.
    const dpr = Math.min(2, canvas.ownerDocument.defaultView?.devicePixelRatio || 1);
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.time += step;
    this.frame++;

    const zoom = cameraZoom(width, height);
    const viewWidth = width / zoom, viewHeight = height / zoom;
    const left = cameraOrigin(state.player.x, viewWidth, ARENA.width) - (fx.offset?.x ?? 0);
    const top = cameraOrigin(state.player.y, viewHeight, ARENA.height) - (fx.offset?.y ?? 0);
    const scaleX = pixelWidth / width * zoom, scaleY = pixelHeight / height * zoom;
    const view: Rect = { x0: left, y0: top, x1: left + viewWidth, y1: top + viewHeight };

    ctx.save();
    try {
      ctx.imageSmoothingEnabled = true;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const covered = this.chunks.length > 0 && view.x0 >= BAKE.x0 && view.y0 >= BAKE.y0 && view.x1 <= BAKE.x1 && view.y1 <= BAKE.y1;
      if (!covered) {
        ctx.fillStyle = PALETTE.grass;
        ctx.fillRect(0, 0, pixelWidth, pixelHeight);
      }
      ctx.setTransform(scaleX, 0, 0, scaleY, -left * scaleX, -top * scaleY);
      this.drawWorld(view);
      // Nothing dynamic may paint past the baked area.
      ctx.beginPath();
      ctx.rect(BAKE.x0, BAKE.y0, BAKE.x1 - BAKE.x0, BAKE.y1 - BAKE.y0);
      ctx.clip();
      this.shadeRooms(state, view, step);
      ctx.beginPath();
      underlay?.(ctx, view);
      this.drawEntities(state, step, fx);
      ctx.beginPath();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      overlay?.(ctx);
    } finally {
      // The current path isn't part of the saved context state.
      ctx.beginPath();
      ctx.restore();
    }
  }

  /** Blits only the chunks that intersect the view; falls back to flat shapes before baking. */
  private drawWorld(view: Rect): void {
    const { ctx, chunks } = this;
    if (chunks.length) {
      const c0 = Math.max(0, Math.floor((view.x0 - BAKE.x0) / CHUNK)), c1 = Math.min(this.chunkCols - 1, Math.floor((view.x1 - BAKE.x0) / CHUNK));
      const rows = chunks.length / this.chunkCols;
      const r0 = Math.max(0, Math.floor((view.y0 - BAKE.y0) / CHUNK)), r1 = Math.min(rows - 1, Math.floor((view.y1 - BAKE.y0) / CHUNK));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const chunk = chunks[r * this.chunkCols + c];
        // Draw a hair larger than the chunk so seams never show at fractional zoom.
        ctx.drawImage(chunk.canvas, chunk.x, chunk.y, CHUNK + 0.5, CHUNK + 0.5);
      }
      return;
    }
    ctx.fillStyle = PALETTE.grass;
    ctx.fillRect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0);
    ctx.fillStyle = PALETTE.concrete;
    for (const b of WORLD.buildings) ctx.fillRect(b.bounds.x0, b.bounds.y0, b.bounds.x1 - b.bounds.x0, b.bounds.y1 - b.bounds.y0);
    ctx.fillStyle = '#8a7b66';
    for (const c of ALL_COVER) for (const r of c.rects) ctx.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    ctx.fillStyle = PALETTE.wallSide;
    for (const w of ALL_WALLS) ctx.fillRect(w.x0, w.y0, w.x1 - w.x0, w.y1 - w.y0);
  }

  /**
   * Rooms the player isn't in get a light cool tint, eased so walking through a door
   * fades it. One translucent fill per visible room; never dark enough to hide anyone.
   */
  private shadeRooms(state: GameState, view: Rect, dt: number): void {
    const { ctx } = this;
    const { x, y } = state.player;
    const here = this.rooms.find(r => inside(r.room.rect, x, y));
    const ease = dt > 0 ? Math.min(1, dt * 6) : 0;
    for (const r of this.rooms) {
      const target = !here ? ROOM_SHADE.outside : r === here ? 0 : r.building === here.building ? ROOM_SHADE.sameBuilding : ROOM_SHADE.other;
      r.alpha += (target - r.alpha) * ease;
      const rr = r.room.rect;
      if (r.alpha < 0.01 || rr.x1 < view.x0 || rr.x0 > view.x1 || rr.y1 < view.y0 || rr.y0 > view.y1) continue;
      ctx.fillStyle = `rgba(44, 58, 84, ${r.alpha.toFixed(3)})`;
      ctx.fillRect(rr.x0, rr.y0, rr.x1 - rr.x0, rr.y1 - rr.y0);
    }
  }

  private drawEntities(state: GameState, dt: number, fx: FrameFx): void {
    const { ctx, time, assets } = this;
    const { player } = state;
    const flash = fx.flash;
    const live = this.live;
    live.length = 0;
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0) continue;
      drawWarning(ctx, enemy, time);
      if (enemy.spawnTime <= 0) live.push(enemy);
    }
    for (const enemy of live) drawEnemyBase(ctx, enemy, time);
    drawPlayerBase(ctx, player, time);
    for (const enemy of live) drawShadow(ctx, enemy.x, enemy.y, enemy.radius);
    drawShadow(ctx, player.x, player.y, player.radius);
    const scrap = assets?.tiles.scrap[0];
    for (const gem of state.gems) drawGem(ctx, gem, time, scrap);

    for (const enemy of live) {
      const charging = enemy.kind === 'charger' && (enemy.chargeTell > 0 || enemy.chargeTime > 0);
      const target = charging
        ? Math.atan2(enemy.chargeHeading.y, enemy.chargeHeading.x)
        : Math.atan2(player.y - enemy.y, player.x - enemy.x);
      const track = this.track(enemy.id, enemy.x, enemy.y, target, dt);
      const flashing = flash?.has(enemy.id) ?? false;
      const sprite = assets?.enemies[enemy.kind];
      if (!sprite) { drawEnemyVector(ctx, enemy, time, flashing); continue; }
      this.setPose(track, flashing ? 1 : 0, 0);
      drawSprite(ctx, sprite, enemy.x, enemy.y, enemy.radius * ENEMY_SCALE, this.pose,
        enemy.kind === 'brute' || enemy.kind === 'apex' ? 0.035 : 0.06);
    }

    const aim = this.aim(player, live);
    const track = this.track(PLAYER_TRACK, player.x, player.y, aim, dt);
    const flashing = flash?.has(PLAYER_FLASH_ID) ?? false;
    const primary = player.weapons[0]?.kind ?? 'pulse';
    const pose = WEAPON_POSE[primary];
    const sprite = assets ? assets.player[pose] ?? assets.player.gun ?? assets.player.hold : null;
    const recoil = fx.recoil ?? 0;
    if (!sprite) {
      drawPlayerVector(ctx, player, track.angle, flashing);
    } else {
      const kick = pose === 'hold' ? 0 : recoil * recoil * 3.2;
      this.setPose(track, flashing ? 0.9 : 0, kick);
      const scale = player.radius * PLAYER_SCALE;
      drawSprite(ctx, sprite, player.x, player.y, scale, this.pose);
      if (pose !== 'hold') this.drawMuzzleAt(sprite, player, scale, track.angle, kick, recoil, fx.recoilWeapon ?? primary);
    }
    for (const shot of state.projectiles) drawProjectile(ctx, shot);

    for (const [id, entry] of this.tracks) if (entry.seen !== this.frame) this.tracks.delete(id);
  }

  private drawMuzzleAt(sprite: Sprite, at: Vec, scale: number, angle: number, kick: number, strength: number, weapon: WeaponId): void {
    const forward = sprite.muzzleX * scale - kick, side = sprite.muzzleY * scale;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    drawMuzzle(this.ctx, at.x + cos * forward - sin * side, at.y + sin * forward + cos * side, angle, weapon, strength - 0.35);
  }

  /** Faces the nearest enemy any weapon could reach with a clear line, like the engine's auto-aim; otherwise the move heading. */
  private aim(player: GameState['player'], live: readonly Enemy[]): number {
    const range = player.weapons.reduce((best, w) => Math.max(best, WEAPONS[w.kind][w.tier].range), 0) || MAX_RANGE;
    let best: Enemy | undefined, limit = range * range;
    for (const enemy of live) {
      const d = (enemy.x - player.x) ** 2 + (enemy.y - player.y) ** 2;
      if (d < limit && !lineBlocked(player.x, player.y, enemy.x, enemy.y)) { limit = d; best = enemy; }
    }
    return best ? Math.atan2(best.y - player.y, best.x - player.x) : Math.atan2(player.heading.y, player.heading.x);
  }

  private track(id: number, x: number, y: number, target: number, dt: number): Track {
    let entry = this.tracks.get(id);
    if (!entry) {
      entry = { angle: target, x, y, phase: 0, moving: 0, seen: this.frame };
      this.tracks.set(id, entry);
    }
    if (dt > 0) {
      let moved = Math.hypot(x - entry.x, y - entry.y);
      if (moved > 60) moved = 0; // Respawns and restarts teleport; don't animate the jump.
      entry.phase += moved * 0.17;
      const target01 = moved / dt > 20 ? 1 : 0;
      entry.moving += (target01 - entry.moving) * Math.min(1, dt * 10);
      entry.angle = wrapAngle(entry.angle + wrapAngle(target - entry.angle) * Math.min(1, dt * 14));
    }
    entry.x = x;
    entry.y = y;
    entry.seen = this.frame;
    return entry;
  }

  private setPose(track: Track, flash: number, kick: number): void {
    this.pose.angle = track.angle;
    this.pose.bob = Math.sin(track.phase) * track.moving;
    this.pose.flash = flash;
    this.pose.kick = kick;
  }
}
