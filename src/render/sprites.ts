/// <reference lib="dom" />

import { CHARGE_TELEGRAPH, SPAWN_TELEGRAPH } from '../engine/data/enemies';
import type { Enemy, EnemyId, Gem, Player, Projectile, WeaponId } from '../engine/types';
import type { Sprite } from './assets';

type Context = CanvasRenderingContext2D;
const TAU = 2 * Math.PI;
const INK = '#111728';
export const PLAYER_RING = '#73eaff';
export const ENEMY_STYLE: Record<EnemyId, { sides: number; color: string }> = {
  swarmer: { sides: 3, color: '#ff708a' },
  brute: { sides: 4, color: '#ffab66' },
  spitter: { sides: 5, color: '#bc88ff' },
  charger: { sides: 3, color: '#ffe170' },
  splitter: { sides: 6, color: '#ef83dd' },
  apex: { sides: 8, color: '#ff566e' },
};
export const WEAPON_COLOR: Record<WeaponId, string> = {
  // Matte accent per firearm, used for UI trim and tier art.
  pulse: '#d9a441', scatter: '#c8673a', arc: '#9aae6c', rail: '#86a9c6', cryo: '#6fb4c9', coil: '#c08a52',
};

/** Per-frame presentation state the canvas tracks for one body. */
export interface Pose {
  angle: number;
  /** Squash-and-stretch amount in [-1, 1]; scaled by the caller's intensity. */
  bob: number;
  /** 0..1 white flash strength. */
  flash: number;
  /** World units the sprite is pushed back along its facing. */
  kick: number;
}

function ring(ctx: Context, x: number, y: number, radius: number): void {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
}

function polygon(ctx: Context, sides: number, radius: number, angle: number): void {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = angle + i * TAU / sides;
    const x = Math.cos(a) * radius, y = Math.sin(a) * radius;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/** Soft two-step contact shadow, offset down-right to match the pack's lighting. */
export function drawShadow(ctx: Context, x: number, y: number, radius: number): void {
  ctx.beginPath();
  ctx.ellipse(x + radius * 0.16, y + radius * 0.3, radius * 1.18, radius * 0.92, 0, 0, TAU);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x + radius * 0.12, y + radius * 0.22, radius * 0.92, radius * 0.7, 0, 0, TAU);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.26)';
  ctx.fill();
}

/** Draws a sprite around its pivot, scaled so the body spans `diameter` world units. */
export function drawSprite(ctx: Context, sprite: Sprite, x: number, y: number, scale: number, pose: Pose, squash = 0.05): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(pose.angle);
  if (pose.kick) ctx.translate(-pose.kick, 0);
  const stretch = pose.bob * squash, punch = 1 + pose.flash * 0.08;
  ctx.scale(scale * (1 + stretch) * punch, scale * (1 - stretch) * punch);
  ctx.drawImage(sprite.image, -sprite.pivotX, -sprite.pivotY);
  if (pose.flash > 0 && sprite.flash) {
    ctx.globalAlpha *= Math.min(1, pose.flash);
    ctx.drawImage(sprite.flash, -sprite.pivotX, -sprite.pivotY);
  }
  ctx.restore();
}

export function drawWarning(ctx: Context, enemy: Enemy, time: number): void {
  const { x, y, radius, spawnTime, chargeTell, chargeHeading } = enemy;
  if (spawnTime <= 0 && chargeTell <= 0) return;
  ctx.save();
  if (spawnTime > 0) {
    const progress = 1 - Math.min(1, spawnTime / SPAWN_TELEGRAPH);
    const r = (radius + 8) * (1 + 0.07 * Math.sin(time * 14));
    ring(ctx, x, y, r);
    ctx.fillStyle = `rgba(255, 70, 104, ${0.16 + 0.14 * progress})`;
    ctx.fill();
    // A dark under-stroke keeps the marker legible on both asphalt and concrete.
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(6, 8, 14, 0.7)';
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ff5f7e';
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(x, y, r - 5, -Math.PI / 2, -Math.PI / 2 + TAU * progress);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffd0da';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 5, y); ctx.lineTo(x + 5, y);
    ctx.moveTo(x, y - 5); ctx.lineTo(x, y + 5);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ff5f7e';
    ctx.stroke();
  } else {
    const progress = 1 - Math.min(1, chargeTell / CHARGE_TELEGRAPH);
    const length = enemy.speed * 4.6 * 0.32;
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(chargeHeading.y, chargeHeading.x));
    ctx.fillStyle = `rgba(255, 214, 64, ${0.16 + progress * 0.26})`;
    ctx.fillRect(0, -radius, length * progress, radius * 2);
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(6, 8, 14, 0.7)';
    ctx.strokeRect(0, -radius, length, radius * 2);
    ctx.strokeStyle = '#ffe170';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 5]);
    ctx.strokeRect(0, -radius, length, radius * 2);
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(length - 14, -8); ctx.lineTo(length - 4, 0); ctx.lineTo(length - 14, 8);
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  ctx.restore();
}

/** Ground ring that tags each archetype by colour beneath its sprite. */
export function drawEnemyBase(ctx: Context, enemy: Enemy, time: number): void {
  const { color } = ENEMY_STYLE[enemy.kind];
  ctx.save();
  ctx.translate(enemy.x, enemy.y);
  if (enemy.kind === 'apex') {
    const pulse = 0.5 + 0.5 * Math.sin(time * 5);
    ring(ctx, 0, 0, enemy.radius * (1.15 + 0.08 * pulse));
    ctx.fillStyle = `rgba(255, 60, 90, ${0.12 + 0.1 * pulse})`;
    ctx.fill();
    polygon(ctx, 8, enemy.radius + 9, time * 0.7);
    ctx.lineWidth = 3;
    ctx.strokeStyle = color;
    ctx.setLineDash([10, 6]);
    ctx.stroke();
    ctx.setLineDash([]);
  } else {
    ring(ctx, 0, 0, enemy.radius + 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.75;
    ctx.stroke();
  }
  if (enemy.slow > 0) {
    ctx.globalAlpha = 1;
    ring(ctx, 0, 0, enemy.radius + 6);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#a8ccff';
    ctx.setLineDash([6, 4]);
    ctx.stroke();
  }
  ctx.restore();
}

/** Procedural fallback when an enemy sprite failed to load. */
export function drawEnemyVector(ctx: Context, enemy: Enemy, time: number, flash: boolean): void {
  const { sides, color } = ENEMY_STYLE[enemy.kind];
  const { radius } = enemy;
  const angle = enemy.kind === 'charger' && (enemy.chargeTell > 0 || enemy.chargeTime > 0)
    ? Math.atan2(enemy.chargeHeading.y, enemy.chargeHeading.x)
    : enemy.kind === 'apex' ? time * 0.7 : -Math.PI / 2;
  ctx.save();
  ctx.translate(enemy.x, enemy.y);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2;
  polygon(ctx, sides, radius, angle);
  ctx.fillStyle = flash ? '#ffffff' : color;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.stroke();
  polygon(ctx, enemy.kind === 'splitter' ? 4 : sides, radius * 0.48, angle + Math.PI / sides);
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.restore();
}

/**
 * Player ground ring and dash trail. Drawn with the transform translated to the
 * player position; the browser smoke test reads that transform to locate the player.
 */
export function drawPlayerBase(ctx: Context, player: Player, time: number): void {
  ctx.save();
  ctx.translate(player.x, player.y);
  const heading = Math.atan2(player.heading.y, player.heading.x);
  const r = player.radius;
  if (player.dashTime > 0) {
    ctx.save();
    ctx.rotate(heading);
    ctx.beginPath();
    ctx.ellipse(-r * 1.2, 0, r * 2.6, r * 0.85, 0, 0, TAU);
    ctx.fillStyle = 'rgba(115, 234, 255, 0.3)';
    ctx.fill();
    ctx.restore();
  }
  ring(ctx, 0, 0, r + 5);
  ctx.fillStyle = 'rgba(115, 234, 255, 0.1)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = PLAYER_RING;
  ctx.stroke();
  // Loadout pips orbit the ring: one per weapon, coloured by kind, sized by tier.
  player.weapons.forEach((weapon, i, weapons) => {
    const a = time * 1.1 + TAU * i / weapons.length;
    ring(ctx, Math.cos(a) * (r + 5), Math.sin(a) * (r + 5), 1.6 + weapon.tier * 0.5);
    ctx.fillStyle = WEAPON_COLOR[weapon.kind];
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = INK;
    ctx.stroke();
  });
  // Facing tick on the ring, rotating with movement.
  ctx.rotate(heading);
  ctx.beginPath();
  ctx.moveTo(r + 9, 0); ctx.lineTo(r + 3, -4); ctx.lineTo(r + 3, 4);
  ctx.closePath();
  ctx.fillStyle = PLAYER_RING;
  ctx.globalAlpha = 0.6 + 0.4 * Math.sin(time * 6) ** 2;
  ctx.fill();
  ctx.restore();
}

/** Procedural fallback body when the player sprite failed to load. */
export function drawPlayerVector(ctx: Context, player: Player, angle: number, flash: boolean): void {
  ctx.save();
  ctx.translate(player.x, player.y);
  const r = player.radius;
  ring(ctx, 0, 0, r);
  ctx.fillStyle = flash ? '#ffffff' : INK;
  ctx.fill();
  polygon(ctx, 3, r * 0.75, angle);
  ctx.fillStyle = '#d9faff';
  ctx.fill();
  ctx.restore();
}

/** Brief starburst at the gun tip, in world space. */
export function drawMuzzle(ctx: Context, x: number, y: number, angle: number, weapon: WeaponId, strength: number): void {
  if (strength <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.globalAlpha *= Math.min(1, strength * 1.4);
  const length = 7 + 9 * strength;
  ctx.beginPath();
  ctx.moveTo(0, -4); ctx.lineTo(length, 0); ctx.lineTo(0, 4); ctx.lineTo(-2, 0);
  ctx.closePath();
  ctx.fillStyle = weapon === 'cryo' ? '#bfe3ff' : '#ffc55a';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(1.5, 0, length * 0.45, 2.2, 0, 0, TAU);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();
}

export function drawGem(ctx: Context, gem: Gem, time: number, sprite: Sprite | undefined): void {
  const lift = 1.5 * Math.sin(time * 4 + gem.x * 0.05);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(gem.x + 1, gem.y + 4, 6, 3, 0, 0, TAU);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fill();
  ctx.translate(gem.x, gem.y + lift - 1);
  ring(ctx, 0, 0, 9);
  ctx.fillStyle = 'rgba(255, 168, 64, 0.16)';
  ctx.fill();
  if (sprite) {
    const scale = 15 / Math.max(sprite.width, sprite.height);
    ctx.rotate((gem.x * 7.3 + gem.y * 3.1) % TAU);
    ctx.scale(scale, scale);
    ctx.drawImage(sprite.image, -sprite.pivotX, -sprite.pivotY);
  } else {
    polygon(ctx, 4, gem.radius + 1, 0);
    ctx.fillStyle = '#ffb04a';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
}

export function drawProjectile(ctx: Context, shot: Projectile): void {
  ctx.save();
  ctx.translate(shot.x, shot.y);
  ctx.rotate(Math.atan2(shot.velocity.y, shot.velocity.x));
  const r = shot.radius;
  // Player rounds are warm tracers with a dark rim so they read on pale floors; enemy fire is red.
  const color = shot.hostile ? '#e2553f' : shot.slow > 0 ? '#9fd0ff' : '#ffd36a';
  ctx.beginPath();
  ctx.ellipse(-r * 1.6, 0, shot.hostile ? r * 1.8 : r * 3.8, r * 1.1, 0, 0, TAU);
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.45;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.ellipse(0, 0, shot.hostile ? r : r * 2.1, r, 0, 0, TAU);
  ctx.fillStyle = shot.hostile ? color : '#fff6d8';
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = 'rgba(30, 24, 16, 0.75)';
  ctx.stroke();
  ctx.restore();
}