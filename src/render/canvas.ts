/// <reference lib="dom" />

import type { Destructible, Rect, Room, Tree } from '../engine/data/structures';
import { WEAPONS } from '../engine/data/weapons';
import type { Enemy, GameState, Hazard, Vec, WeaponId } from '../engine/types';
import { lineBlocked, worldOf } from '../engine/world';
import { CELL, type Structure, type World } from '../engine/worldgen';
import { CHARACTER_DIAMETER, WEAPON_POSE, type Assets } from './assets';
import { drawBiomeAtmosphere, drawHazardTiles } from './biomes';
import { PLAYER_FLASH_ID } from './effects';
import { DuskLighting, FogLayer, RainLayer } from './lighting';
import { ThreatChevrons } from './threats';
import { LruCache } from './lru';
import {
  drawBarrel, drawDestructible, drawEnemyBase, drawEnemyGear, drawEnemyVector, drawGem, drawHazard, drawObjective, drawPickup,
  drawPlayerBase, drawPlayerGear, drawPlayerLoadout, drawPlayerVector, drawProjectile, drawReconMark, drawShadow, drawSprite,
  drawTelegraphs, drawTethers, drawTurret, drawWarning, type Pose,
} from './sprites';
import { canopyOf, drawCanopy, PALETTE, paintWorld, type Canopy } from './world-art';

/** Static art is baked on demand into square chunks kept in a bounded LRU cache. */
export const CHUNK = 512;
/** Most chunks kept at once; raised only if a huge screen needs more just to cover the view. */
export const CHUNK_CACHE_LIMIT = 32;
/** Visible chunks are always baked; buffer chunks one ring out are baked at most this many per frame. */
const BUFFER_BAKES_PER_FRAME = 1;
const PLAYER_TRACK = -1;
const PLAYER_SCALE = 2.5 / CHARACTER_DIAMETER;
const ENEMY_SCALE = 2.35 / CHARACTER_DIAMETER;
const MAX_RANGE = Math.max(...Object.values(WEAPONS).map(tiers => tiers[4].range));
/** Cool tint for rooms the player isn't in; kept light so nothing is ever hidden. */
const ROOM_SHADE = { other: 0.2, outside: 0.14, sameBuilding: 0.12 } as const;
/** Canopy opacity while someone stands underneath, so nobody vanishes under leaves. */
export const CANOPY_FADE = 0.4;

/** Per-frame visual feedback owned by the effects layer. */
export interface FrameFx {
  offset?: Vec;
  flash?: ReadonlySet<number>;
  recoil?: number;
  recoilWeapon?: WeaponId;
  slotRecoil?: Float32Array;
  slotAngle?: Float32Array;
  slotHasAim?: Uint8Array;
  scorches?: (visit: (x: number, y: number, radius: number) => void) => void;
  threats?: boolean;
}

interface Track { angle: number; x: number; y: number; phase: number; moving: number; seen: number }
interface Chunk { x: number; y: number; canvas: HTMLCanvasElement }

/**
 * Zoom is the CSS-pixel size of one world unit: about 1.6x on a 1280x720 desktop,
 * scaling with the short side so phones keep enough of the world in view.
 */
export function cameraZoom(width: number, height: number): number {
  return Math.max(0.8, Math.min(1.7, Math.min(width, height) / 450));
}

/** Camera half-extents in world units for a CSS-pixel viewport; spawns use this. */
export function viewExtent(width: number, height: number): { halfWidth: number; halfHeight: number } {
  const zoom = cameraZoom(width, height);
  return { halfWidth: width / zoom / 2, halfHeight: height / zoom / 2 };
}

function wrapAngle(a: number): number {
  return a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
}

const impactRing = (h: Hazard) => h.kind === 'mortar' || h.kind === 'grenade';
function hazardVisible(h: Hazard, view: Rect): boolean {
  const pad = h.radius + 6;
  return h.x + pad >= view.x0 && h.x - pad <= view.x1 && h.y + pad >= view.y0 && h.y - pad <= view.y1;
}

const inside = (r: Rect, x: number, y: number) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
const overlaps = (r: Rect, v: Rect, pad = 0) => r.x1 + pad > v.x0 && r.x0 - pad < v.x1 && r.y1 + pad > v.y0 && r.y0 - pad < v.y1;

export class ArenaCanvas {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly dusk = new DuskLighting();
  private readonly fog = new FogLayer();
  private readonly rain = new RainLayer();
  private threats?: ThreatChevrons;
  private aimAngle = 0;
  private readonly view: Rect = { x0: 0, y0: 0, x1: 0, y1: 0 };
  private readonly structures: Structure[] = [];
  private time = 0;
  private frame = 0;
  private assets: Assets | undefined;
  private world: World | undefined;
  private readonly spare: HTMLCanvasElement[] = [];
  private readonly chunks = new LruCache<number, Chunk>(CHUNK_CACHE_LIMIT, chunk => this.spare.push(chunk.canvas));
  private bakes = 0;
  private frameStart = 0;
  private readonly roomAlpha = new WeakMap<Room, number>();
  private readonly canopies = new WeakMap<Tree, Canopy>();
  private readonly canopyAlpha = new WeakMap<Tree, number>();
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

  /** Chunks currently baked and cached. */
  get cachedChunks(): number { return this.chunks.size; }

  /** Installs sprites; chunks are baked lazily as the camera reaches them. */
  setAssets(assets: Assets): void {
    this.assets = assets;
    this.chunks.clear();
    this.warmSprites(assets);
    this.threats ??= new ThreatChevrons(this.canvas);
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

  /** Draws every sprite and silhouette once so GPU uploads happen behind the title. */
  private warmSprites(assets: Assets): void {
    const sprites = [...Object.values(assets.player), ...Object.values(assets.enemies), ...Object.values(assets.tiles).flat()];
    this.prewarm(ctx => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (const sprite of sprites) {
        if (!sprite) continue;
        ctx.drawImage(sprite.image, 0, 0, 2, 2);
        if (sprite.flash) ctx.drawImage(sprite.flash, 0, 0, 2, 2);
      }
    });
  }

  /**
   * dt is in seconds. fx.offset is camera shake in world units. `underlay` draws in
   * world space under the characters (decals); `overlay` draws above them (effects).
   */
  draw(state: GameState, dt: number, fx: FrameFx = {}, overlay?: (ctx: CanvasRenderingContext2D) => void,
    underlay?: (ctx: CanvasRenderingContext2D, view: Rect) => void): void {
    const { canvas, ctx } = this;
    const { width, height } = canvas.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;
    const dpr = canvas.ownerDocument.defaultView?.devicePixelRatio || 1;
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    this.frameStart = performance.now();
    // Clear in backing pixels before camera scaling, then lay opaque grass under every chunk.
    // Biome fades, weather and effect passes may all draw with partial alpha.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = PALETTE.grass;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.time += step;
    this.frame++;

    const world = worldOf(state);
    if (world !== this.world) {
      // A new run means a new map: drop every chunk baked for the old one.
      this.world = world;
      this.chunks.clear();
    }
    const zoom = cameraZoom(width, height);
    const viewWidth = width / zoom, viewHeight = height / zoom;
    const left = state.player.x - viewWidth / 2 - (fx.offset?.x ?? 0);
    const top = state.player.y - viewHeight / 2 - (fx.offset?.y ?? 0);
    const scaleX = pixelWidth / width * zoom, scaleY = pixelHeight / height * zoom;
    const view = this.view;
    view.x0 = left; view.y0 = top; view.x1 = left + viewWidth; view.y1 = top + viewHeight;

    ctx.save();
    try {
      ctx.imageSmoothingEnabled = true;
      ctx.setTransform(scaleX, 0, 0, scaleY, -left * scaleX, -top * scaleY);
      this.drawChunks(world, view);
      const tint = drawBiomeAtmosphere(ctx, state, view, this.time);
      ctx.beginPath();
      const nearby = this.structuresNear(world, view);
      this.shadeRooms(state, nearby, view, step);
      ctx.beginPath();
      underlay?.(ctx, view);
      for (const structure of nearby) {
        for (const d of structure.doors) if (d.leaf) this.drawProp(state, d.leaf, view);
        for (const cover of structure.cover) if (cover.destructibles) {
          for (const prop of cover.destructibles) this.drawProp(state, prop, view);
        }
      }
      const mod = state.waveModifier;
      const obscured = mod === 'dusk' || mod === 'fog';
      if (state.biome.hazard) drawHazardTiles(ctx, state, view, obscured ? 'ground' : 'all');
      this.drawEntities(state, step, fx, world, obscured, tint);
      this.drawCanopies(state, world, view, step);
      if (obscured) {
        if (mod === 'dusk') this.dusk.draw(ctx, state, view, width, height, fx, this.time);
        else this.fog.draw(ctx, state, view, width, height, nearby, fx, this.time);
        // Attack telegraphs always read above the darkness or haze: no cheap unseen hits.
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        if (state.biome.hazard) drawHazardTiles(ctx, state, view, 'marker');
        for (const h of state.hazards) if (impactRing(h) && hazardVisible(h, view)) drawHazard(ctx, h, this.time);
        drawTelegraphs(ctx, state, this.time);
      }
      ctx.beginPath();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      overlay?.(ctx);
      if (mod === 'heavy_rain') this.rain.draw(ctx, width, height, pixelWidth / width, pixelHeight / height, step);
      if (fx.threats) {
        this.threats ??= new ThreatChevrons(canvas);
        ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
        this.threats.draw(ctx, state, view, width, height, this.time);
      }
    } finally {
      // The current path isn't part of the saved context state.
      ctx.beginPath();
      ctx.restore();
    }
    const { dataset } = canvas;
    const cached = String(this.chunks.size), baked = String(this.bakes);
    if (dataset.chunks !== cached) dataset.chunks = cached;
    if (dataset.chunkBakes !== baked) dataset.chunkBakes = baked;
  }

  /**
   * Blits the visible chunks, baking any that are missing now. Chunks in a one-chunk
   * ring around the view are baked ahead at a small per-frame budget, so walking into
   * new ground rarely has to bake on the frame it appears.
   */
  private drawChunks(world: World, view: Rect): void {
    const { ctx } = this;
    const c0 = Math.floor(view.x0 / CHUNK), c1 = Math.floor(view.x1 / CHUNK);
    const r0 = Math.floor(view.y0 / CHUNK), r1 = Math.floor(view.y1 / CHUNK);
    const visible = (c1 - c0 + 1) * (r1 - r0 + 1);
    // Never let the cache be smaller than what one screen needs.
    if (this.chunks.capacity < visible) this.chunks.resize(visible);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const chunk = this.chunk(world, c, r, true)!;
      // Draw a hair larger than the chunk so seams never show at fractional zoom.
      ctx.drawImage(chunk.canvas, chunk.x, chunk.y, CHUNK + 0.5, CHUNK + 0.5);
    }
    if (!this.assets || this.chunks.capacity - visible < 1) return;
    // Bake ahead only while this frame still has headroom, so walking stays smooth.
    if (performance.now() - this.frameStart > 4) return;
    let budget = BUFFER_BAKES_PER_FRAME;
    for (let r = r0 - 1; r <= r1 + 1 && budget > 0; r++) for (let c = c0 - 1; c <= c1 + 1 && budget > 0; c++) {
      if (r >= r0 && r <= r1 && c >= c0 && c <= c1) continue;
      if (this.chunks.peek(key(c, r))) continue;
      this.chunk(world, c, r, true);
      budget--;
    }
  }

  private chunk(world: World, c: number, r: number, bake: boolean): Chunk | undefined {
    const k = key(c, r);
    const hit = this.chunks.get(k);
    if (hit || !bake) return hit;
    const canvas = this.spare.pop() ?? document.createElement('canvas');
    if (canvas.width !== CHUNK) canvas.width = CHUNK;
    if (canvas.height !== CHUNK) canvas.height = CHUNK;
    canvas.dataset.layer = 'floor';
    const x = c * CHUNK, y = r * CHUNK;
    const g = canvas.getContext('2d');
    if (g) {
      g.setTransform(1, 0, 0, 1, -x, -y);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      g.save();
      try {
        g.beginPath();
        g.rect(x, y, CHUNK, CHUNK);
        g.clip();
        // paintWorld starts with an opaque fill, including when a chunk canvas is recycled.
        paintWorld(g, { x0: x, y0: y, x1: x + CHUNK, y1: y + CHUNK }, world, this.assets);
      } finally {
        g.restore();
      }
    }
    this.bakes++;
    const chunk = { x, y, canvas };
    this.chunks.set(k, chunk);
    return chunk;
  }

  private drawProp(state: GameState, prop: Destructible, view: Rect): void {
    if (!overlaps(prop.rect, view, 6)) return;
    const damage = state.propDamage.get(prop.key);
    if (damage?.hp === 0) return;
    drawDestructible(this.ctx, prop, damage ? 1 - damage.hp / prop.maxHp : 0,
      damage ? state.time - damage.time : Infinity, this.assets?.tiles.crate[0]);
  }

  private structuresNear(world: World, view: Rect): Structure[] {
    const out = this.structures;
    out.length = 0;
    for (let cy = Math.floor(view.y0 / CELL); cy <= Math.floor(view.y1 / CELL); cy++) {
      for (let cx = Math.floor(view.x0 / CELL); cx <= Math.floor(view.x1 / CELL); cx++) {
        for (const s of world.cell(cx, cy).structures) if (overlaps(s.bounds, view)) out.push(s);
      }
    }
    return out;
  }

  /**
   * Rooms the player isn't in get a light cool tint, eased so walking through a door
   * fades it. One translucent fill per visible room; never dark enough to hide anyone.
   */
  private shadeRooms(state: GameState, structures: readonly Structure[], view: Rect, dt: number): void {
    const { ctx } = this;
    const { x, y } = state.player;
    let here: Room | undefined, home: Structure | undefined;
    for (const s of structures) for (const r of s.rooms) if (inside(r.rect, x, y)) { here = r; home = s; }
    const ease = dt > 0 ? Math.min(1, dt * 6) : 0;
    for (const s of structures) for (const room of s.rooms) {
      const target = !here ? ROOM_SHADE.outside : room === here ? 0 : s === home ? ROOM_SHADE.sameBuilding : ROOM_SHADE.other;
      let alpha = this.roomAlpha.get(room) ?? target;
      alpha += (target - alpha) * ease;
      this.roomAlpha.set(room, alpha);
      const rr = room.rect;
      if (alpha < 0.01 || !overlaps(rr, view)) continue;
      ctx.fillStyle = `rgba(44, 58, 84, ${alpha.toFixed(3)})`;
      ctx.fillRect(rr.x0, rr.y0, rr.x1 - rr.x0, rr.y1 - rr.y0);
    }
  }

  /**
   * Tree canopies sit above everyone. A canopy over the player or a live enemy eases to
   * CANOPY_FADE so silhouettes never vanish under the leaves.
   */
  private drawCanopies(state: GameState, world: World, view: Rect, dt: number): void {
    const { ctx } = this;
    const ease = dt > 0 ? Math.min(1, dt * 8) : 1;
    for (let cy = Math.floor((view.y0 - 80) / CELL); cy <= Math.floor((view.y1 + 80) / CELL); cy++) {
      for (let cx = Math.floor((view.x0 - 80) / CELL); cx <= Math.floor((view.x1 + 80) / CELL); cx++) {
        for (const t of world.cell(cx, cy).trees) {
          if (t.x + t.radius < view.x0 || t.x - t.radius > view.x1 || t.y + t.radius < view.y0 || t.y - t.radius > view.y1) continue;
          const reach = (t.radius + 14) ** 2;
          let under = (state.player.x - t.x) ** 2 + (state.player.y - t.y) ** 2 < reach;
          for (let i = 0; !under && i < this.live.length; i++) {
            const e = this.live[i];
            under = (e.x - t.x) ** 2 + (e.y - t.y) ** 2 < (t.radius + e.radius) ** 2;
          }
          const target = under ? CANOPY_FADE : 1;
          let alpha = this.canopyAlpha.get(t) ?? target;
          alpha += (target - alpha) * ease;
          this.canopyAlpha.set(t, alpha);
          let canopy = this.canopies.get(t);
          if (!canopy) this.canopies.set(t, canopy = canopyOf(t));
          drawCanopy(ctx, canopy, alpha);
        }
      }
    }
  }

  private drawEntities(
    state: GameState,
    dt: number,
    fx: FrameFx,
    world: World,
    obscured: boolean,
    tint: number,
  ): void {
    const { ctx, time, assets } = this;
    const { player } = state;
    const flash = fx.flash;
    const live = this.live;
    live.length = 0;
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0) continue;
      if (!obscured || enemy.spawnTime > 0) drawWarning(ctx, enemy, time);
      if (enemy.spawnTime <= 0) live.push(enemy);
    }
    for (const h of state.hazards) {
      if ((!obscured || !impactRing(h)) && hazardVisible(h, this.view)) drawHazard(ctx, h, time);
    }
    if (state.objective) drawObjective(ctx, state.objective, time);
    for (const enemy of live) if (enemy.kind === 'apex') drawTethers(ctx, enemy, live, time);
    for (const enemy of live) drawEnemyBase(ctx, enemy, time, tint);
    for (const turret of state.turrets) drawTurret(ctx, turret, time);
    drawPlayerBase(ctx, player, time, tint);
    for (const enemy of live) drawShadow(ctx, enemy.x, enemy.y, enemy.radius);
    drawShadow(ctx, player.x, player.y, player.radius);
    const scrap = assets?.tiles.scrap[0];
    for (const gem of state.gems) drawGem(ctx, gem, time, scrap);
    for (const item of state.pickups) drawPickup(ctx, item, time);
    for (const barrel of state.barrels) drawBarrel(ctx, barrel, time);

    for (const enemy of live) {
      const charging = (enemy.kind === 'charger' || enemy.kind === 'apex') && (enemy.chargeTell > 0 || enemy.chargeTime > 0);
      const target = charging
        ? Math.atan2(enemy.chargeHeading.y, enemy.chargeHeading.x)
        : Math.atan2(player.y - enemy.y, player.x - enemy.x);
      const track = this.track(enemy.id, enemy.x, enemy.y, target, dt);
      const flashing = flash?.has(enemy.id) ?? false;
      const sprite = assets?.enemies[enemy.kind];
      if (!sprite) { drawEnemyVector(ctx, enemy, time, flashing); }
      else {
        this.setPose(track, flashing ? 1 : 0, 0);
        drawSprite(ctx, sprite, enemy.x, enemy.y, enemy.radius * ENEMY_SCALE, this.pose,
          enemy.kind === 'brute' || enemy.kind === 'apex' || enemy.kind === 'shielder' || enemy.kind === 'suppressor' ? 0.035 : 0.06);
      }
      drawEnemyGear(ctx, enemy, track.angle, time, !obscured);
      if (enemy.marked) drawReconMark(ctx, enemy, time);
    }

    const aim = this.aim(world, player, live);
    const track = this.track(PLAYER_TRACK, player.x, player.y, aim, dt);
    this.aimAngle = track.angle;
    const flashing = flash?.has(PLAYER_FLASH_ID) ?? false;
    const primary = player.weapons[0]?.kind ?? 'pulse';
    const pose = WEAPON_POSE[primary];
    // Prefer the unarmed 'hold' torso so procedural tiered weapons anchor cleanly without double-stacking.
    const sprite = assets ? assets.player.hold ?? assets.player[pose] ?? assets.player.gun : null;
    const primaryRecoil = fx.slotRecoil ? fx.slotRecoil[0] : (fx.recoil ?? 0);
    if (!sprite) {
      drawPlayerVector(ctx, player, track.angle, flashing);
    } else {
      const kick = primaryRecoil * primaryRecoil * 2.2;
      this.setPose(track, flashing ? 0.9 : 0, kick);
      const scale = player.radius * PLAYER_SCALE;
      drawSprite(ctx, sprite, player.x, player.y, scale, this.pose);
    }
    drawPlayerGear(ctx, player, track.angle);
    drawPlayerLoadout(ctx, player, track.angle, fx.slotRecoil, fx.slotAngle, fx.slotHasAim);
    for (const shot of state.projectiles) drawProjectile(ctx, shot);

    for (const [id, entry] of this.tracks) if (entry.seen !== this.frame) this.tracks.delete(id);
  }

  /** Faces the nearest enemy any weapon could reach with a clear line, like the engine's auto-aim; otherwise the move heading. */
  private aim(world: World, player: GameState['player'], live: readonly Enemy[]): number {
    const range = player.weapons.reduce((best, w) => Math.max(best, WEAPONS[w.kind][w.tier].range), 0) || MAX_RANGE;
    let best: Enemy | undefined, limit = range * range;
    for (const enemy of live) {
      const d = (enemy.x - player.x) ** 2 + (enemy.y - player.y) ** 2;
      if (d < limit && !lineBlocked(world, player.x, player.y, enemy.x, enemy.y)) { limit = d; best = enemy; }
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

/** Packs signed chunk coordinates into one numeric cache key. */
function key(c: number, r: number): number {
  return (c + 0x8000) * 0x10000 + (r + 0x8000);
}

export { PALETTE };
