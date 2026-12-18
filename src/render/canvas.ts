/// <reference lib="dom" />

import { WEAPONS } from '../engine/data/weapons';
import { OBSTACLES, type Obstacle } from '../engine/data/obstacles';
import { obstacleDistance } from '../engine/obstacles';
import { mulberry32, type Random } from '../engine/rng';
import { ARENA } from '../engine/sim';
import type { Enemy, GameState, Vec, WeaponId } from '../engine/types';
import { CHARACTER_DIAMETER, WEAPON_POSE, type Assets, type Sprite } from './assets';
import { PLAYER_FLASH_ID } from './effects';
import {
  drawEnemyBase, drawEnemyVector, drawGem, drawMuzzle, drawPlayerBase, drawPlayerVector,
  drawProjectile, drawShadow, drawSprite, drawWarning, type Pose,
} from './sprites';

const TILE = 64;
/** Perimeter wall thickness, drawn outside the playable 1600x1200 rectangle. */
const WALL = TILE;
/** Baked margin around the arena: the wall band plus a strip of void. */
const MARGIN = 96;
/** How far past the arena edge the camera may look, so the wall stays visible. */
const CAMERA_MARGIN = 80;
const VOID = '#06080d';
const FLOOR_BASE = '#101726';
const FLOOR_SEED = 0x6a71d;
const PLAYER_TRACK = -1;
const PLAYER_SCALE = 2.5 / CHARACTER_DIAMETER;
const ENEMY_SCALE = 2.35 / CHARACTER_DIAMETER;
const MAX_RANGE = Math.max(...Object.values(WEAPONS).map(tiers => tiers[4].range));

/** Per-frame visual feedback owned by the effects layer. */
export interface FrameFx {
  offset?: Vec;
  flash?: ReadonlySet<number>;
  recoil?: number;
  recoilWeapon?: WeaponId;
}

interface Track { angle: number; x: number; y: number; phase: number; moving: number; seen: number }

/**
 * Zoom is the CSS-pixel size of one world unit: about 1.6x on a 1280x720 desktop,
 * scaling with the short side so phones keep enough of the arena in view.
 */
export function cameraZoom(width: number, height: number): number {
  return Math.max(0.8, Math.min(1.7, Math.min(width, height) / 450));
}

function cameraOrigin(position: number, viewSize: number, arenaSize: number): number {
  if (viewSize >= arenaSize + 2 * CAMERA_MARGIN) return (arenaSize - viewSize) / 2;
  return Math.max(-CAMERA_MARGIN, Math.min(arenaSize + CAMERA_MARGIN - viewSize, position - viewSize / 2));
}

function wrapAngle(a: number): number {
  return a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
}

const pick = <T>(rng: Random, list: readonly T[]): T => list[Math.floor(rng.next() * list.length)];

export class ArenaCanvas {
  private readonly ctx: CanvasRenderingContext2D;
  private time = 0;
  private frame = 0;
  private assets: Assets | undefined;
  private floor: HTMLCanvasElement | undefined;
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

  /** Installs loaded sprites and bakes the tiled floor once. Missing sprites fall back to vectors. */
  setAssets(assets: Assets): void {
    this.assets = assets;
    this.floor = this.bakeFloor(assets);
    this.warmSprites(assets);
    const { dataset } = this.canvas;
    dataset.assetsLoaded = String(assets.loaded);
    dataset.assetsFailed = String(assets.failed);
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

  /**
   * Draws every sprite, flash silhouette and the floor once at load, so texture uploads
   * happen behind the title screen instead of on the first frames of a wave.
   */
  private warmSprites(assets: Assets): void {
    const sprites = [...Object.values(assets.player), ...Object.values(assets.enemies), ...Object.values(assets.tiles).flat()];
    this.prewarm(ctx => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (const sprite of sprites) {
        if (!sprite) continue;
        ctx.drawImage(sprite.image, 0, 0, 2, 2);
        if (sprite.flash) ctx.drawImage(sprite.flash, 0, 0, 2, 2);
      }
      if (this.floor) ctx.drawImage(this.floor, 0, 0, 2, 2);
    });
  }

  /** dt is in seconds. fx.offset is camera shake in world units; overlay shares the world transform. */
  draw(state: GameState, dt: number, fx: FrameFx = {}, overlay?: (ctx: CanvasRenderingContext2D) => void): void {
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

    ctx.save();
    try {
      ctx.imageSmoothingEnabled = true;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const covered = this.floor && left >= -MARGIN && top >= -MARGIN
        && left + viewWidth <= ARENA.width + MARGIN && top + viewHeight <= ARENA.height + MARGIN;
      if (!covered) {
        ctx.fillStyle = VOID;
        ctx.fillRect(0, 0, pixelWidth, pixelHeight);
      }
      ctx.setTransform(scaleX, 0, 0, scaleY, -left * scaleX, -top * scaleY);
      this.drawArena(left, top, viewWidth, viewHeight);
      // Nothing dynamic may paint past the outer wall: particles, numbers or flashes
      // near the edge would otherwise smear into the void band.
      ctx.beginPath();
      ctx.rect(-WALL, -WALL, ARENA.width + 2 * WALL, ARENA.height + 2 * WALL);
      ctx.clip();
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
      if (pose !== 'hold' && fx.recoilWeapon !== 'coil') this.drawMuzzleAt(sprite, player, scale, track.angle, kick, recoil, fx.recoilWeapon ?? primary);
    }
    for (const shot of state.projectiles) drawProjectile(ctx, shot);

    for (const [id, entry] of this.tracks) if (entry.seen !== this.frame) this.tracks.delete(id);
  }

  private drawMuzzleAt(sprite: Sprite, at: Vec, scale: number, angle: number, kick: number, strength: number, weapon: WeaponId): void {
    const forward = sprite.muzzleX * scale - kick, side = sprite.muzzleY * scale;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    drawMuzzle(this.ctx, at.x + cos * forward - sin * side, at.y + sin * forward + cos * side, angle, weapon, strength - 0.35);
  }

  /** Faces the nearest enemy any equipped weapon could reach, mirroring the engine's auto-aim; otherwise the move heading. */
  private aim(player: GameState['player'], live: readonly Enemy[]): number {
    const range = player.weapons.reduce((best, w) => Math.max(best, WEAPONS[w.kind][w.tier].range), 0) || MAX_RANGE;
    let best: Enemy | undefined, limit = range * range;
    for (const enemy of live) {
      const d = (enemy.x - player.x) ** 2 + (enemy.y - player.y) ** 2;
      if (d < limit) { limit = d; best = enemy; }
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

  private drawArena(left: number, top: number, width: number, height: number): void {
    const { ctx, floor } = this;
    if (floor) {
      const sx = Math.max(0, Math.floor(left + MARGIN)), sy = Math.max(0, Math.floor(top + MARGIN));
      const ex = Math.min(floor.width, Math.ceil(left + width + MARGIN)), ey = Math.min(floor.height, Math.ceil(top + height + MARGIN));
      if (ex > sx && ey > sy) ctx.drawImage(floor, sx, sy, ex - sx, ey - sy, sx - MARGIN, sy - MARGIN, ex - sx, ey - sy);
      return;
    }
    ctx.fillStyle = FLOOR_BASE;
    ctx.fillRect(0, 0, ARENA.width, ARENA.height);
    const x0 = Math.max(0, left), y0 = Math.max(0, top);
    const x1 = Math.min(ARENA.width, left + width), y1 = Math.min(ARENA.height, top + height);
    if (x0 < x1 && y0 < y1) {
      ctx.beginPath();
      for (let x = Math.ceil(x0 / 40) * 40; x <= x1; x += 40) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
      for (let y = Math.ceil(y0 / 40) * 40; y <= y1; y += 40) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#233047';
      ctx.stroke();
    }
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#29445d';
    ctx.strokeRect(3, 3, ARENA.width - 6, ARENA.height - 6);
    ctx.fillStyle = '#3a475d';
    for (const o of OBSTACLES) { this.obstaclePath(ctx, o, 0); ctx.fill(); }
  }

  /** Flat, low-contrast floor dressing: cracks, drain grates, rubble and lane chevrons. */
  private dressFloor(ctx: CanvasRenderingContext2D, rng: Random, tiles: Assets['tiles']): void {
    const { width: W, height: H } = ARENA;
    const clear = (x: number, y: number, pad: number) => OBSTACLES.every(o => obstacleDistance(o, x, y) > pad);
    // Hairline cracks.
    ctx.lineCap = 'round';
    for (let i = 0; i < 22; i++) {
      let x = 60 + rng.next() * (W - 120), y = 60 + rng.next() * (H - 120);
      let a = rng.next() * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let s = 0, n = 4 + Math.floor(rng.next() * 5); s < n; s++) {
        a += (rng.next() - 0.5) * 1.2;
        x += Math.cos(a) * (10 + rng.next() * 18);
        y += Math.sin(a) * (10 + rng.next() * 18);
        ctx.lineTo(x, y);
      }
      ctx.lineWidth = 1.2 + rng.next();
      ctx.strokeStyle = 'rgba(2, 4, 9, 0.5)';
      ctx.stroke();
    }
    // Drain grates on a loose ring around the centre.
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2 + 0.4, x = W / 2 + Math.cos(a) * 330, y = H / 2 + Math.sin(a) * 250;
      if (!clear(x, y, 40)) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a);
      ctx.fillStyle = 'rgba(3, 6, 12, 0.6)';
      ctx.fillRect(-15, -10, 30, 20);
      ctx.fillStyle = 'rgba(150, 170, 200, 0.16)';
      for (let k = -11; k <= 9; k += 5) ctx.fillRect(k, -7, 2, 14);
      ctx.strokeStyle = 'rgba(150, 170, 200, 0.22)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-15, -10, 30, 20);
      ctx.restore();
    }
    // Rubble: small, flat and dim so it never reads as a pickup or cover.
    for (let i = 0; i < 34 && tiles.rock.length; i++) {
      const x = 50 + rng.next() * (W - 100), y = 50 + rng.next() * (H - 100);
      if (!clear(x, y, 30)) continue;
      const rock = pick(rng, tiles.rock), s = (6 + rng.next() * 7) / Math.max(rock.width, rock.height);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rng.next() * Math.PI * 2);
      ctx.scale(s, s);
      ctx.globalAlpha = 0.45;
      ctx.drawImage(rock.image, -rock.pivotX, -rock.pivotY);
      ctx.restore();
    }
    // Chevrons painted in the lanes between cover, pointing at the centre.
    for (const [x, y] of [[800, 300], [800, 830], [560, 600], [1040, 600]]) {
      const a = Math.atan2(H / 2 - y, W / 2 - x);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a);
      ctx.strokeStyle = 'rgba(255, 196, 61, 0.22)';
      ctx.lineWidth = 6;
      ctx.lineJoin = 'miter';
      for (const off of [-16, 4]) {
        ctx.beginPath();
        ctx.moveTo(off - 8, -14); ctx.lineTo(off + 6, 0); ctx.lineTo(off - 8, 14);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private obstaclePath(ctx: CanvasRenderingContext2D, o: Obstacle, pad: number): void {
    ctx.beginPath();
    if (o.kind === 'pillar') { ctx.arc(o.x, o.y, o.radius + pad, 0, Math.PI * 2); return; }
    const x = o.x - o.width / 2 - pad, y = o.y - o.height / 2 - pad, w = o.width + 2 * pad, h = o.height + 2 * pad;
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, Math.max(4, pad));
    else ctx.rect(x, y, w, h);
  }

  /** Cover: painted hazard apron, soft drop shadow, then a bevelled concrete body. */
  private bakeObstacles(ctx: CanvasRenderingContext2D, tiles: Assets['tiles']): void {
    const texture = tiles.wall[2] ?? tiles.wall[0];
    const pattern = texture ? ctx.createPattern(texture.image, 'repeat') : null;
    for (const o of OBSTACLES) {
      // Hazard apron: alternating yellow and black dashes on the floor.
      this.obstaclePath(ctx, o, 14);
      ctx.lineWidth = 7;
      ctx.setLineDash([12, 12]);
      ctx.strokeStyle = 'rgba(255, 196, 61, 0.5)';
      ctx.stroke();
      ctx.lineDashOffset = 12;
      ctx.strokeStyle = 'rgba(6, 8, 14, 0.55)';
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetX = 6;
      ctx.shadowOffsetY = 10;
      this.obstaclePath(ctx, o, 0);
      ctx.fillStyle = '#5d6f86';
      ctx.fill();
      ctx.restore();

      ctx.save();
      this.obstaclePath(ctx, o, 0);
      ctx.clip();
      if (pattern) { ctx.fillStyle = pattern; ctx.fill(); }
      ctx.fillStyle = 'rgba(20, 30, 46, 0.35)';
      ctx.fill();
      // Lit top-left rim and shaded bottom-right rim give the slab height.
      const light = o.kind === 'pillar'
        ? ctx.createLinearGradient(o.x - o.radius, o.y - o.radius, o.x + o.radius, o.y + o.radius)
        : ctx.createLinearGradient(o.x - o.width / 2, o.y - o.height / 2, o.x + o.width / 2, o.y + o.height / 2);
      light.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
      light.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
      light.addColorStop(1, 'rgba(0, 0, 0, 0.35)');
      ctx.fillStyle = light;
      ctx.fill();
      if (o.kind === 'block') {
        // Hazard caps on the short ends.
        const along = o.width > o.height;
        const cap = 16;
        ctx.save();
        ctx.beginPath();
        if (along) {
          ctx.rect(o.x - o.width / 2, o.y - o.height / 2, cap, o.height);
          ctx.rect(o.x + o.width / 2 - cap, o.y - o.height / 2, cap, o.height);
        } else {
          ctx.rect(o.x - o.width / 2, o.y - o.height / 2, o.width, cap);
          ctx.rect(o.x - o.width / 2, o.y + o.height / 2 - cap, o.width, cap);
        }
        ctx.clip();
        ctx.fillStyle = '#e0a92c';
        ctx.fillRect(o.x - o.width / 2, o.y - o.height / 2, o.width, o.height);
        ctx.strokeStyle = '#151a24';
        ctx.lineWidth = 5;
        ctx.beginPath();
        for (let k = -o.width - o.height; k < o.width + o.height; k += 12) {
          ctx.moveTo(o.x + k, o.y - o.height / 2 - 4);
          ctx.lineTo(o.x + k + o.height + 8, o.y + o.height / 2 + 4);
        }
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(o.x, o.y, o.radius * 0.55, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(10, 15, 24, 0.45)';
        ctx.fill();
        ctx.fillStyle = 'rgba(200, 215, 235, 0.35)';
        for (let k = 0; k < 4; k++) {
          const a = k * Math.PI / 2 + Math.PI / 4;
          ctx.beginPath();
          ctx.arc(o.x + Math.cos(a) * o.radius * 0.75, o.y + Math.sin(a) * o.radius * 0.75, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
      this.obstaclePath(ctx, o, 0);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#0a0f18';
      ctx.stroke();
    }
  }

  /** Renders the static arena (floor, markings, walls, props) once at 1 px per world unit. */
  private bakeFloor(assets: Assets): HTMLCanvasElement | undefined {
    const { tiles } = assets;
    if (!tiles.floor.length) return undefined;
    const canvas = document.createElement('canvas');
    canvas.width = ARENA.width + 2 * MARGIN;
    canvas.height = ARENA.height + 2 * MARGIN;
    canvas.dataset.layer = 'floor';
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    const rng = mulberry32(FLOOR_SEED);
    const { width: W, height: H } = ARENA;
    ctx.imageSmoothingEnabled = true;
    ctx.fillStyle = VOID;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(MARGIN, MARGIN);

    // Asphalt tiles with seeded tone variation and the odd marked tile.
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();
    for (let ty = 0; ty * TILE < H; ty++) {
      for (let tx = 0; tx * TILE < W; tx++) {
        const decal = tiles.floorDecal.length > 0 && rng.next() < 0.05;
        const tile = decal ? pick(rng, tiles.floorDecal) : pick(rng, tiles.floor);
        const x = tx * TILE, y = ty * TILE;
        ctx.drawImage(tile.image, x, y, TILE, TILE);
        const tone = rng.next();
        ctx.fillStyle = tone < 0.7 ? `rgba(4, 8, 16, ${0.1 + tone * 0.22})` : `rgba(160, 190, 230, ${(tone - 0.7) * 0.08})`;
        ctx.fillRect(x, y, TILE, TILE);
      }
    }
    for (let i = 0; i < 16 && tiles.stain.length; i++) {
      const stain = pick(rng, tiles.stain);
      ctx.save();
      ctx.translate(80 + rng.next() * (W - 160), 80 + rng.next() * (H - 160));
      ctx.rotate(rng.next() * Math.PI * 2);
      const s = 0.9 + rng.next() * 1.4;
      ctx.scale(s, s);
      ctx.globalAlpha = 0.14 + rng.next() * 0.14;
      ctx.drawImage(stain.image, -stain.pivotX, -stain.pivotY);
      ctx.restore();
    }

    // Faint tile seams keep the GRIDBREAK grid readable under the art.
    ctx.beginPath();
    for (let x = TILE; x < W; x += TILE) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); }
    for (let y = TILE; y < H; y += TILE) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); }
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(140, 180, 220, 0.06)';
    ctx.stroke();

    // Painted markings: a hazard-dashed combat lane, corner brackets and a centre ring.
    const inset = 88;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255, 196, 61, 0.26)';
    ctx.setLineDash([30, 22]);
    ctx.strokeRect(inset, inset, W - 2 * inset, H - 2 * inset);
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(255, 196, 61, 0.55)';
    ctx.lineWidth = 5;
    for (const [cx, cy, dx, dy] of [[inset, inset, 1, 1], [W - inset, inset, -1, 1], [inset, H - inset, 1, -1], [W - inset, H - inset, -1, -1]]) {
      ctx.beginPath();
      ctx.moveTo(cx, cy + dy * 70); ctx.lineTo(cx, cy); ctx.lineTo(cx + dx * 70, cy);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 150, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(220, 235, 255, 0.1)';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 26, 0, Math.PI * 2);
    ctx.stroke();

    // Contact shadow along the inner wall face.
    const lip = 30;
    const edge = (x0: number, y0: number, x1: number, y1: number, rx: number, ry: number, rw: number, rh: number) => {
      const gradient = ctx.createLinearGradient(x0, y0, x1, y1);
      gradient.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
      gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(rx, ry, rw, rh);
    };
    edge(0, 0, 0, lip, 0, 0, W, lip);
    edge(0, H, 0, H - lip, 0, H - lip, W, lip);
    edge(0, 0, lip, 0, 0, 0, lip, H);
    edge(W, 0, W - lip, 0, W - lip, 0, lip, H);
    this.dressFloor(ctx, rng, tiles);
    ctx.restore();
    this.bakeObstacles(ctx, tiles);

    // Concrete perimeter wall on a one-tile band outside the arena.
    if (tiles.wall.length) {
      const wallTile = (x: number, y: number) => ctx.drawImage(pick(rng, tiles.wall).image, x, y, TILE, TILE);
      for (let x = -WALL; x < W + WALL; x += TILE) { wallTile(x, -WALL); wallTile(x, H); }
      for (let y = 0; y < H; y += TILE) { wallTile(-WALL, y); wallTile(W, y); }
      ctx.fillStyle = 'rgba(12, 20, 34, 0.42)';
      ctx.fillRect(-WALL, -WALL, W + 2 * WALL, WALL);
      ctx.fillRect(-WALL, H, W + 2 * WALL, WALL);
      ctx.fillRect(-WALL, 0, WALL, H);
      ctx.fillRect(W, 0, WALL, H);
    }
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#0a0f18';
    ctx.strokeRect(-WALL - 1.5, -WALL - 1.5, W + 2 * WALL + 3, H + 2 * WALL + 3);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#63afc7';
    ctx.strokeRect(-1, -1, W + 2, H + 2);

    // Props sit on the wall band only, so they never imply cover the engine doesn't simulate.
    const props: [Sprite[], number, number, boolean][] = [
      [tiles.crate, 0.42, 46, false], [tiles.barrel, 0.28, 34, true], [tiles.rock, 0.16, 32, true], [tiles.bush, 0.14, 30, true],
    ];
    const prop = (x: number, y: number) => {
      let roll = rng.next();
      const choice = props.find(([list, weight]) => list.length > 0 && (roll -= weight) < 0) ?? props.find(([list]) => list.length);
      if (!choice) return;
      const [list, , size, spin] = choice;
      const sprite = pick(rng, list);
      const scale = (size * (0.85 + rng.next() * 0.2)) / Math.max(sprite.width, sprite.height);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(spin ? rng.next() * Math.PI * 2 : (rng.next() - 0.5) * 0.5);
      ctx.scale(scale, scale);
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetX = 3;
      ctx.shadowOffsetY = 5;
      ctx.drawImage(sprite.image, -sprite.pivotX, -sprite.pivotY);
      ctx.restore();
    };
    const band = -WALL / 2;
    const run = (length: number, place: (along: number, across: number) => void) => {
      for (let along = 40 + rng.next() * 80; along < length - 30; along += 90 + rng.next() * 170) {
        place(along, band + (rng.next() - 0.5) * 10);
      }
    };
    run(W, (a, c) => prop(a, c));
    run(W, (a, c) => prop(a, H - c));
    run(H, (a, c) => prop(c, a));
    run(H, (a, c) => prop(W - c, a));
    for (const [x, y] of [[band, band], [W - band, band], [band, H - band], [W - band, H - band]]) prop(x, y);
    return canvas;
  }
}
