/// <reference lib="dom" />

import { CHARGE_TELEGRAPH, MARKSMAN_LOCK, SPAWN_TELEGRAPH } from '../engine/data/enemies';
import { PHASE_TELL } from '../engine/data/bosses';
import { RELIC_TIER_COLOR } from '../engine/data/relics';
import { WEAPONS } from '../engine/data/weapons';
import type { Barrel, Enemy, EnemyId, Gem, Hazard, Pickup, Player, Projectile, Tier, Turret, WaveObjective, Weapon, WeaponId } from '../engine/types';
import type { Destructible } from '../engine/data/structures';
import type { Sprite } from './assets';
import { drawConsumable, drawRelicArt } from './pickup-art';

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
  shielder: { sides: 4, color: '#60a5fa' },
  marksman: { sides: 3, color: '#f87171' },
  grenadier: { sides: 5, color: '#fb923c' },
  medic: { sides: 6, color: '#4ade80' },
  bomber: { sides: 4, color: '#fbbf24' },
  suppressor: { sides: 6, color: '#a78bfa' },
};
export const WEAPON_COLOR: Record<WeaponId, string> = {
  // Matte accent per firearm, used for UI trim and tier art.
  pulse: '#d9a441', scatter: '#c8673a', arc: '#9aae6c', rail: '#86a9c6', cryo: '#6fb4c9', coil: '#c08a52',
  thermite: '#e8742c', axe: '#c9b28a', turret: '#7cc7a4',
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
    const isBossCharge = enemy.kind === 'apex';
    const progress = 1 - Math.min(1, chargeTell / (isBossCharge ? 0.75 : CHARGE_TELEGRAPH));
    const length = enemy.speed * (isBossCharge ? 4.2 * 0.42 : 4.6 * 0.32);
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(chargeHeading.y, chargeHeading.x));
    ctx.fillStyle = isBossCharge ? `rgba(255, 62, 82, ${0.22 + progress * 0.3})` : `rgba(255, 214, 64, ${0.16 + progress * 0.26})`;
    ctx.fillRect(0, -radius, length * progress, radius * 2);
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(6, 8, 14, 0.75)';
    ctx.strokeRect(0, -radius, length, radius * 2);
    ctx.strokeStyle = isBossCharge ? '#ff5268' : '#ffe170';
    ctx.lineWidth = isBossCharge ? 3 : 2;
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

/** Retain a dark edge around bright entity rings on tinted floors and hazard fills. */
function strokeBaseOutline(ctx: Context, tint: number): void {
  if (!tint) return;
  ctx.globalAlpha = Math.min(1, tint * 1.5);
  ctx.lineWidth = 5;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** Ground ring that tags each archetype by colour beneath its sprite. */
export function drawEnemyBase(ctx: Context, enemy: Enemy, time: number, tint = 0): void {
  const { color } = ENEMY_STYLE[enemy.kind];
  ctx.save();
  ctx.translate(enemy.x, enemy.y);
  if (enemy.kind === 'apex') {
    const pulse = 0.5 + 0.5 * Math.sin(time * 5);
    const arch = enemy.bossArchetype ?? 'juggernaut';
    const ringCol = arch === 'breacher' ? '#ff4d5a'
      : arch === 'mortar_chief' ? '#ff9f38'
      : arch === 'packmaster' ? '#c084fc'
      : arch === 'twin_enforcers' ? (enemy.bossRole === 'flanker' ? '#38bdf8' : '#fbbf24')
      : color;
    ring(ctx, 0, 0, enemy.radius * (1.15 + 0.08 * pulse));
    ctx.fillStyle = `rgba(255, 60, 90, ${0.12 + 0.1 * pulse})`;
    ctx.fill();
    polygon(ctx, arch === 'packmaster' ? 6 : 8, enemy.radius + 9, time * 0.7);
    strokeBaseOutline(ctx, tint);
    ctx.lineWidth = 3;
    ctx.strokeStyle = ringCol;
    ctx.setLineDash([10, 6]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (arch === 'breacher') {
      // Broad armored shield arc around front hemisphere; bright while the shield is up.
      const heading = Math.atan2(enemy.chargeHeading.y || 0, enemy.chargeHeading.x || 1);
      const raised = enemy.chargeTell > 0 || (enemy.recoverTime ?? 0) > 0;
      ctx.beginPath();
      ctx.arc(0, 0, enemy.radius + 5, heading - 1.05, heading + 1.05);
      ctx.lineWidth = raised ? 7 : 5;
      ctx.strokeStyle = raised ? '#f1f6fb' : '#d4dde8';
      ctx.stroke();
    }
    if (enemy.phase2 || enemy.bonded) {
      // Enraged rim: a crisp double ring that flickers, red for Phase 2 and the bonded twin.
      const flicker = 0.55 + 0.45 * Math.sin(time * 11);
      ring(ctx, 0, 0, enemy.radius + 14);
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = `rgba(255, 56, 72, ${0.5 + flicker * 0.45})`;
      ctx.stroke();
      ring(ctx, 0, 0, enemy.radius + 18);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = `rgba(255, 196, 160, ${0.35 * flicker})`;
      ctx.stroke();
    }
    if ((enemy.phaseTell ?? 0) > 0) {
      const t = 1 - (enemy.phaseTell ?? 0) / PHASE_TELL;
      ring(ctx, 0, 0, enemy.radius * (1 + t * 1.6));
      ctx.lineWidth = 4;
      ctx.strokeStyle = `rgba(255, 236, 220, ${0.9 - t * 0.6})`;
      ctx.stroke();
    }
    if (arch === 'packmaster' && (enemy.tether ?? 0) > 0) {
      // Tether shield bubble while escorts live.
      ring(ctx, 0, 0, enemy.radius + 4);
      ctx.fillStyle = 'rgba(192, 132, 252, 0.16)';
      ctx.fill();
    }
  } else {
    ring(ctx, 0, 0, enemy.radius + 2);
    strokeBaseOutline(ctx, tint);
    ctx.lineWidth = 2;
    ctx.strokeStyle = enemy.rallyTime && enemy.rallyTime > 0 ? '#facc15' : color;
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
    ctx.setLineDash([]);
  }
  ctx.restore();
}

/** Recon Uplink mark: a gold targeting diamond with corner ticks floating above the target. */
export function drawReconMark(ctx: Context, enemy: Enemy, time: number): void {
  if (!enemy.marked) return;
  const bob = Math.sin(time * 5) * 1.5;
  const size = 6 + Math.min(1, enemy.marked) * 1.5;
  ctx.save();
  ctx.translate(enemy.x, enemy.y - enemy.radius - 16 + bob);
  polygon(ctx, 4, size + 2.5, 0);
  ctx.fillStyle = 'rgba(10, 12, 16, 0.75)';
  ctx.fill();
  polygon(ctx, 4, size, 0);
  ctx.fillStyle = '#facc15';
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = '#111728';
  ctx.stroke();
  ctx.translate(0, enemy.radius + 16 - bob);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
  const r = enemy.radius + 8, tick = 6;
  ctx.beginPath();
  for (const [sx, sy] of CORNERS) {
    ctx.moveTo(sx * r, sy * (r - tick)); ctx.lineTo(sx * r, sy * r); ctx.lineTo(sx * (r - tick), sy * r);
  }
  ctx.stroke();
  ctx.restore();
}
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;

/** Faint violet tether lines from a Packmaster to each live escort. */
export function drawTethers(ctx: Context, boss: Enemy, enemies: readonly Enemy[], time: number): void {
  if (boss.bossArchetype !== 'packmaster' || !boss.tether) return;
  ctx.save();
  ctx.lineWidth = 1.6;
  ctx.setLineDash([7, 6]);
  ctx.lineDashOffset = -time * 30;
  ctx.strokeStyle = 'rgba(192, 132, 252, 0.55)';
  ctx.beginPath();
  for (const e of enemies) {
    if (e.escortOf !== boss.id || e.hp <= 0) continue;
    ctx.moveTo(boss.x, boss.y);
    ctx.lineTo(e.x, e.y);
  }
  ctx.stroke();
  ctx.restore();
}

/** Deployed Auto-Turret sentry: tripod, rotating head, status lamp and a life ring. */
export function drawTurret(ctx: Context, turret: Turret, time: number): void {
  ctx.save();
  ctx.translate(turret.x, turret.y);
  ctx.beginPath();
  ctx.ellipse(2, 4, 13, 6.5, 0, 0, TAU);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = '#262a30';
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const a = i * TAU / 3 + 0.5;
    ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * 12, Math.sin(a) * 12);
  }
  ctx.stroke();
  const life = Math.max(0, Math.min(1, turret.life / WEAPONS.turret[turret.tier].turretLife));
  ctx.beginPath();
  ctx.arc(0, 0, 14, -Math.PI / 2, -Math.PI / 2 + life * TAU);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(124, 199, 164, 0.7)';
  ctx.stroke();
  ctx.rotate(turret.angle);
  ctx.fillStyle = '#3d434b';
  ctx.strokeStyle = '#111728';
  ctx.lineWidth = 1.2;
  ctx.fillRect(-6, -5, 11, 10);
  ctx.strokeRect(-6, -5, 11, 10);
  ctx.fillStyle = '#262a30';
  ctx.fillRect(5, -1.4, 9, 2.8);
  ctx.fillStyle = Math.sin(time * 8) > 0 ? '#7cc7a4' : '#3d7a5d';
  ctx.fillRect(-4, -1.6, 3.2, 3.2);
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
export function drawPlayerBase(ctx: Context, player: Player, time: number, tint = 0): void {
  ctx.save();
  ctx.translate(player.x, player.y);
  const heading = Math.atan2(player.heading.y, player.heading.x);
  const r = player.radius;
  if (player.dashTime > 0) {
    let agile = false;
    for (let i = 0; i < player.items.length; i++) {
      const id = player.items[i];
      if (id === 'lightFrame' || id === 'phase') { agile = true; break; }
    }
    ctx.save();
    ctx.rotate(heading);
    ctx.beginPath();
    ctx.ellipse(-r * 1.2, 0, r * 2.6, r * 0.85, 0, 0, TAU);
    ctx.fillStyle = agile ? 'rgba(94, 240, 168, 0.36)' : 'rgba(115, 234, 255, 0.3)';
    ctx.fill();
    if (agile) {
      ctx.beginPath();
      ctx.ellipse(-r * 1.9, 0, r * 1.4, r * 0.55, 0, 0, TAU);
      ctx.fillStyle = 'rgba(167, 243, 208, 0.28)';
      ctx.fill();
    }
    ctx.restore();
  }
  ring(ctx, 0, 0, r + 5);
  ctx.fillStyle = 'rgba(115, 234, 255, 0.1)';
  ctx.fill();
  strokeBaseOutline(ctx, tint);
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

const TIER_ACCENT: Record<Tier, string> = {
  1: '#8e99a6',
  2: '#4ea6ff',
  3: '#b77bff',
  4: '#ffc23d',
};

/** Symmetric tactical mount positions (local x, y relative to player heading/aim) for slots 0..7. */
const WEAPON_MOUNTS: readonly (readonly [number, number])[] = [
  [8.5, 4.0],     // Slot 0: primary front aim mount
  [3.0, -15.5],   // Slot 1: left flank tactical rig
  [3.0, 15.5],    // Slot 2: right flank tactical rig
  [-9.5, -15.0],  // Slot 3: rear-left shoulder mount
  [-9.5, 15.0],   // Slot 4: rear-right shoulder mount
  [-16.5, 0.0],   // Slot 5: dorsal rear mount
  [-14.5, -10.5], // Slot 6: sling left-rear auxiliary mount
  [-14.5, 10.5],  // Slot 7: sling right-rear auxiliary mount
];

/**
 * Deterministic layered Canvas overlays for equipped passive gear/modules on the soldier.
 * Zero per-frame allocations and zero shadowBlur.
 */
export function drawPlayerGear(ctx: Context, player: Player, angle: number): void {
  const items = player.items;
  if (!items.length) return;
  let hasVest = false, hasHeavy = false, hasAmmo = false, hasMobility = false;
  for (let i = 0; i < items.length; i++) {
    const id = items[i];
    if (id === 'plating' || id === 'shield') hasVest = true;
    else if (id === 'bulwark') hasHeavy = true;
    else if (id === 'capacitor' || id === 'amplifier') hasAmmo = true;
    else if (id === 'lightFrame' || id === 'phase') hasMobility = true;
  }
  if (!hasVest && !hasHeavy && !hasAmmo && !hasMobility) return;

  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.rotate(angle);

  // Body Armor / Ballistic Plates: tan/olive ceramic plate carrier vest over torso.
  if (hasVest) {
    ctx.fillStyle = '#7b8256';
    ctx.strokeStyle = '#14181c';
    ctx.lineWidth = 1.2;
    ctx.fillRect(-6.5, -8.5, 12, 17);
    ctx.strokeRect(-6.5, -8.5, 12, 17);
    ctx.fillStyle = '#5c6340';
    ctx.fillRect(-4, -6, 7.5, 12);
    // Shoulder straps
    ctx.fillStyle = '#363b2d';
    ctx.fillRect(-7.5, -7.5, 13.5, 2.2);
    ctx.fillRect(-7.5, 5.3, 13.5, 2.2);
  }

  // Heavy Plates: thicker dark-steel angled shoulder & chest plates.
  if (hasHeavy) {
    ctx.fillStyle = '#353d47';
    ctx.strokeStyle = '#10141a';
    ctx.lineWidth = 1.3;
    // Left & right angled pauldron plates
    ctx.beginPath();
    ctx.moveTo(-6, -12.5); ctx.lineTo(5, -11.5); ctx.lineTo(4, -7); ctx.lineTo(-7, -8.5);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-6, 12.5); ctx.lineTo(5, 11.5); ctx.lineTo(4, 7); ctx.lineTo(-7, 8.5);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    // Chest bevel plate
    ctx.fillStyle = '#4e5966';
    ctx.fillRect(0.5, -5.5, 5.5, 11);
    ctx.strokeRect(0.5, -5.5, 5.5, 11);
  }

  // Speed Loader / Hollow Points: brass magazine pouch / ammo belt trim on torso.
  if (hasAmmo) {
    ctx.fillStyle = '#24292e';
    ctx.fillRect(-2.5, -7, 4, 14);
    ctx.fillStyle = '#d4a644';
    ctx.fillRect(-1.8, -5.8, 2.6, 2.2);
    ctx.fillRect(-1.8, -1.1, 2.6, 2.2);
    ctx.fillRect(-1.8, 3.6, 2.6, 2.2);
  }

  // Light Kit / Evasion Drills: high-mobility shoulder trim stripes.
  if (hasMobility) {
    ctx.fillStyle = '#5ef0a8';
    ctx.fillRect(-4.5, -10.5, 7.5, 1.8);
    ctx.fillRect(-4.5, 8.7, 7.5, 1.8);
  }

  ctx.restore();
}

/**
 * Draws one top-down procedural weapon model in local space (+X = muzzle) with
 * distinct Tier 1-4 hardware evolution. Returns barrel tip X coordinate.
 */
function drawWeaponModel(ctx: Context, weapon: Weapon, hasRedDot: boolean): number {
  const { kind, tier } = weapon;
  const accent = TIER_ACCENT[tier];
  const dark = '#12161b';
  const poly = '#252a30';
  const steel = '#454d56';
  const wood = '#8f5d34';

  let bodyLen = 13;
  let bodyHalfW = 2.1;
  let barrelLen = 4;
  let barrelHalfW = 1.1;

  ctx.lineWidth = 1;
  ctx.strokeStyle = dark;

  switch (kind) {
    case 'pulse': // Glock 17: compact squared slide
      bodyLen = 11.5; bodyHalfW = 1.9; barrelLen = 2.5; barrelHalfW = 1.0;
      ctx.fillStyle = steel;
      ctx.fillRect(-2, -bodyHalfW, bodyLen, bodyHalfW * 2);
      ctx.strokeRect(-2, -bodyHalfW, bodyLen, bodyHalfW * 2);
      ctx.fillStyle = poly;
      ctx.fillRect(bodyLen - 2, -barrelHalfW, barrelLen, barrelHalfW * 2);
      break;
    case 'scatter': // M870: wide receiver, twin barrel/tube, pump forend
      bodyLen = 15; bodyHalfW = 2.5; barrelLen = 7; barrelHalfW = 1.5;
      ctx.fillStyle = '#5a6342';
      ctx.fillRect(-5, -2.1, 5, 4.2);
      ctx.fillStyle = steel;
      ctx.fillRect(0, -bodyHalfW, 8.5, bodyHalfW * 2);
      ctx.strokeRect(0, -bodyHalfW, 8.5, bodyHalfW * 2);
      ctx.fillStyle = steel;
      ctx.fillRect(8.5, -barrelHalfW, barrelLen, barrelHalfW * 2);
      ctx.fillStyle = WEAPON_COLOR.scatter;
      ctx.fillRect(7.5, -2.3, 5.5, 4.6);
      ctx.strokeRect(7.5, -2.3, 5.5, 4.6);
      bodyLen = 8.5;
      break;
    case 'arc': // MP5: compact SMG body, side curved mag hint, slim handguard
      bodyLen = 13; bodyHalfW = 2.1; barrelLen = 5; barrelHalfW = 1.1;
      ctx.fillStyle = poly;
      ctx.fillRect(-3.5, -1.6, 3.5, 3.2);
      ctx.fillStyle = steel;
      ctx.fillRect(0, -bodyHalfW, bodyLen, bodyHalfW * 2);
      ctx.strokeRect(0, -bodyHalfW, bodyLen, bodyHalfW * 2);
      ctx.fillStyle = poly;
      ctx.fillRect(bodyLen, -barrelHalfW, barrelLen, barrelHalfW * 2);
      // Curved side mag hint
      ctx.fillStyle = '#31373f';
      ctx.fillRect(5, 1.8, 3.2, 3.2);
      break;
    case 'rail': // M24 DMR: long stock, heavy long barrel, top scope tube
      bodyLen = 14; bodyHalfW = 2.0; barrelLen = 11; barrelHalfW = 1.1;
      ctx.fillStyle = '#5c6543';
      ctx.fillRect(-6, -2.0, 8, 4.0);
      ctx.fillStyle = steel;
      ctx.fillRect(2, -bodyHalfW, 12, bodyHalfW * 2);
      ctx.strokeRect(2, -bodyHalfW, 12, bodyHalfW * 2);
      ctx.fillStyle = '#383f47';
      ctx.fillRect(14, -barrelHalfW, barrelLen, barrelHalfW * 2);
      // Scope tube
      ctx.fillStyle = poly;
      ctx.fillRect(3, -1.4, 9.5, 2.8);
      break;
    case 'cryo': // Riot Launcher: wide cylindrical drum & stubby thick 40mm barrel
      bodyLen = 11; bodyHalfW = 3.2; barrelLen = 6.5; barrelHalfW = 2.2;
      ctx.fillStyle = poly;
      ctx.fillRect(-4, -1.8, 5, 3.6);
      ctx.fillStyle = steel;
      ctx.beginPath();
      ctx.arc(4.5, 0, 3.8, 0, TAU);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#5b6442';
      ctx.fillRect(7.5, -barrelHalfW, barrelLen, barrelHalfW * 2);
      ctx.strokeRect(7.5, -barrelHalfW, barrelLen, barrelHalfW * 2);
      bodyLen = 7.5;
      break;
    case 'coil': // AK-47: wood stock & handguard, steel receiver, brake
      bodyLen = 14; bodyHalfW = 2.2; barrelLen = 7.5; barrelHalfW = 1.15;
      ctx.fillStyle = wood;
      ctx.fillRect(-5.5, -2.0, 6, 4.0);
      ctx.fillStyle = steel;
      ctx.fillRect(0.5, -bodyHalfW, 8.5, bodyHalfW * 2);
      ctx.strokeRect(0.5, -bodyHalfW, 8.5, bodyHalfW * 2);
      ctx.fillStyle = '#a8713e';
      ctx.fillRect(9, -2.0, 5.5, 4.0);
      ctx.fillStyle = steel;
      ctx.fillRect(14.5, -barrelHalfW, barrelLen, barrelHalfW * 2);
      bodyLen = 14.5;
      break;
    case 'thermite': // Thermite Launcher: olive break-action tube with an orange canister band
      bodyLen = 10; bodyHalfW = 2.6; barrelLen = 7; barrelHalfW = 2.4;
      ctx.fillStyle = poly;
      ctx.fillRect(-4.5, -1.8, 5, 3.6);
      ctx.fillStyle = '#5b6442';
      ctx.fillRect(0, -bodyHalfW, bodyLen, bodyHalfW * 2);
      ctx.strokeRect(0, -bodyHalfW, bodyLen, bodyHalfW * 2);
      ctx.fillStyle = steel;
      ctx.fillRect(bodyLen, -barrelHalfW, barrelLen, barrelHalfW * 2);
      ctx.strokeRect(bodyLen, -barrelHalfW, barrelLen, barrelHalfW * 2);
      ctx.fillStyle = WEAPON_COLOR.thermite;
      ctx.fillRect(4, -bodyHalfW, 2.2, bodyHalfW * 2);
      break;
    case 'axe': // Breaching Axe: wood haft with a steel head and spike
      bodyLen = 12; bodyHalfW = 1.1; barrelLen = 0; barrelHalfW = 0;
      ctx.fillStyle = wood;
      ctx.fillRect(-3, -1.1, 15, 2.2);
      ctx.strokeRect(-3, -1.1, 15, 2.2);
      ctx.fillStyle = '#6f7882';
      ctx.beginPath();
      ctx.moveTo(10, -1.2); ctx.lineTo(16, -6.2); ctx.lineTo(17.5, -1.2); ctx.lineTo(17.5, 1.2); ctx.lineTo(14, 1.2); ctx.lineTo(12.5, 3.6); ctx.lineTo(10, 1.2);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = WEAPON_COLOR.axe;
      ctx.fillRect(15.6, -5.6, 1.4, 4.4);
      bodyLen = 17.5;
      break;
    case 'turret': // Auto-Turret Rig: folded tripod case with a stub barrel and status lamp
      bodyLen = 9; bodyHalfW = 3.4; barrelLen = 4.5; barrelHalfW = 1;
      ctx.fillStyle = '#3d434b';
      ctx.fillRect(-2, -bodyHalfW, bodyLen + 2, bodyHalfW * 2);
      ctx.strokeRect(-2, -bodyHalfW, bodyLen + 2, bodyHalfW * 2);
      ctx.fillStyle = poly;
      ctx.fillRect(bodyLen, -barrelHalfW, barrelLen, barrelHalfW * 2);
      ctx.fillStyle = WEAPON_COLOR.turret;
      ctx.beginPath();
      ctx.arc(2.5, 0, 1.4, 0, TAU);
      ctx.fill();
      break;
  }

  let tipX = bodyLen + barrelLen;

  // Tier 2+: extended mag/foregrip + blue/tier-anodized top rail accent.
  if (tier >= 2) {
    ctx.fillStyle = poly;
    ctx.fillRect(3.5, 2.0, 3.4, 2.6);
    ctx.fillStyle = accent;
    ctx.fillRect(1.5, -0.8, Math.max(6, bodyLen * 0.65), 1.6);
  }

  // Tier 3+: suppressor/compensator barrel extension + compact optic box + violet/gold trim.
  if (tier >= 3) {
    const extLen = 5.5;
    ctx.fillStyle = poly;
    ctx.fillRect(tipX - 0.5, -1.55, extLen, 3.1);
    ctx.strokeRect(tipX - 0.5, -1.55, extLen, 3.1);
    ctx.fillStyle = accent;
    ctx.fillRect(tipX + 1.8, -1.4, 1.3, 2.8);
    // Compact optic box on receiver
    ctx.fillStyle = dark;
    ctx.fillRect(2.5, -1.7, 4.6, 3.4);
    ctx.fillStyle = accent;
    ctx.fillRect(3.4, -0.9, 2.8, 1.8);
    tipX += extLen - 0.5;
  }

  // Tier 4: heavy drum mag + fluted rail-wrapped barrel + gold/brass receiver trim + muzzle accent.
  if (tier >= 4) {
    ctx.fillStyle = steel;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(5.5, 3.4, 2.8, 0, TAU);
    ctx.fill(); ctx.stroke();
    // Gold/brass receiver trim & fluted shroud
    ctx.fillStyle = accent;
    ctx.fillRect(0.5, -bodyHalfW - 0.3, Math.max(8, bodyLen * 0.8), 1.1);
    ctx.fillRect(0.5, bodyHalfW - 0.8, Math.max(8, bodyLen * 0.8), 1.1);
    ctx.fillRect(tipX - 1.2, -1.6, 1.8, 3.2);
  }

  // Red Dot Sight passive item: visible glowing red optic dot + short laser sightline.
  if (hasRedDot) {
    ctx.strokeStyle = 'rgba(255, 58, 72, 0.34)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(tipX, 0);
    ctx.lineTo(tipX + 64, 0);
    ctx.stroke();
    ctx.fillStyle = '#ff3b4a';
    ctx.beginPath();
    ctx.arc(5.2, 0, 1.45, 0, TAU);
    ctx.fill();
  }

  return tipX;
}

/**
 * Draws ALL equipped weapons (slots 0..5): primary at front aim mount, additional weapons
 * in symmetric tactical flanking mounts around the soldier, each with independent aim,
 * recoil kick, Tier 1-4 model, and muzzle flash.
 */
export function drawPlayerLoadout(
  ctx: Context,
  player: Player,
  primaryAngle: number,
  slotRecoil?: Float32Array,
  slotAngle?: Float32Array,
  slotHasAim?: Uint8Array,
): void {
  const weapons = player.weapons;
  if (!weapons.length) return;
  let hasRedDot = false;
  for (let i = 0; i < player.items.length; i++) {
    if (player.items[i] === 'scope') { hasRedDot = true; break; }
  }
  const cosP = Math.cos(primaryAngle), sinP = Math.sin(primaryAngle);
  const count = Math.min(weapons.length, WEAPON_MOUNTS.length);

  // Draw flanking mounts first (slots 1..5), then primary (slot 0) cleanly on top.
  for (let pass = 0; pass < 2; pass++) {
    const start = pass === 0 ? 1 : 0;
    const end = pass === 0 ? count : 1;
    for (let i = start; i < end; i++) {
      const weapon = weapons[i];
      const [lx, ly] = WEAPON_MOUNTS[i];
      const wx = player.x + cosP * lx - sinP * ly;
      const wy = player.y + sinP * lx + cosP * ly;
      const recoil = slotRecoil ? slotRecoil[i] : 0;
      const kick = recoil * recoil * (weapon.kind === 'scatter' ? 6 : weapon.kind === 'rail' || weapon.kind === 'coil' ? 4.5 : 2.8);
      const aim = slotHasAim?.[i] && slotAngle && (i > 0 || recoil > 0.35) ? slotAngle[i] : primaryAngle;

      ctx.save();
      ctx.translate(wx, wy);
      // Subtle tactical rig anchor for flanking mounts so they read as intentional harnesses.
      if (i > 0) {
        ctx.fillStyle = 'rgba(18, 22, 26, 0.72)';
        ctx.strokeStyle = TIER_ACCENT[weapon.tier];
        ctx.lineWidth = 1;
        ring(ctx, 0, 0, 3.2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.rotate(aim);
      if (kick > 0) ctx.translate(-kick, 0);
      const scale = i === 0 ? 1 : 0.84;
      ctx.scale(scale, scale);
      const tipX = drawWeaponModel(ctx, weapon, i === 0 && hasRedDot);
      ctx.restore();

      if (recoil > 0.35) {
        const muzzleDist = tipX * scale - kick;
        const cosA = Math.cos(aim), sinA = Math.sin(aim);
        drawMuzzle(ctx, wx + cosA * muzzleDist, wy + sinA * muzzleDist, aim, weapon.kind, recoil - 0.35);
      }
    }
  }
}

/** Brief starburst at the gun tip, in world space. */
export function drawMuzzle(ctx: Context, x: number, y: number, angle: number, weapon: WeaponId, strength: number): void {
  if (strength <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.globalAlpha *= Math.min(1, strength * 1.4);
  const profile = TRACER[weapon];
  const length = profile.flash * (0.6 + strength);
  const flare = profile.flare;
  ctx.beginPath();
  ctx.moveTo(-2, 0);
  ctx.lineTo(length * 0.2, -flare);
  ctx.lineTo(length * 0.55, -flare * 0.36);
  ctx.lineTo(length, 0);
  ctx.lineTo(length * 0.55, flare * 0.36);
  ctx.lineTo(length * 0.2, flare);
  ctx.closePath();
  ctx.fillStyle = profile.color;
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

const TRACER = {
  pulse: { length: 18, width: 1.7, color: '#ffd27a', flash: 12, flare: 3 },
  scatter: { length: 14, width: 1.4, color: '#ff9f51', flash: 23, flare: 9 },
  arc: { length: 24, width: 1.4, color: '#ffe6aa', flash: 13, flare: 4 },
  rail: { length: 76, width: 2.2, color: '#fff1d1', flash: 29, flare: 4 },
  cryo: { length: 13, width: 3.8, color: '#9fd0ff', flash: 15, flare: 6 },
  coil: { length: 35, width: 2.1, color: '#ffb45f', flash: 21, flare: 5 },
  thermite: { length: 12, width: 3.6, color: '#ff8a3d', flash: 14, flare: 6 },
  axe: { length: 0, width: 0, color: '#e8dcc0', flash: 0, flare: 0 },
  turret: { length: 15, width: 1.3, color: '#b6f0d3', flash: 9, flare: 3 },
};
const HOSTILE_TRACER = { length: 18, width: 3.2, color: '#ff6653' };

export function drawProjectile(ctx: Context, shot: Projectile): void {
  const style = shot.hostile ? HOSTILE_TRACER : TRACER[shot.weapon ?? 'pulse'];
  ctx.save();
  ctx.translate(shot.x, shot.y);
  ctx.rotate(Math.atan2(shot.velocity.y, shot.velocity.x));
  if (shot.weapon === 'rail') {
    ctx.fillStyle = '#cbd6dc55';
    ctx.fillRect(-style.length * 1.5, -2.6, style.length * 1.5, 5.2);
  }
  ctx.beginPath();
  ctx.moveTo(-style.length, 0);
  ctx.lineTo(-3, -style.width);
  ctx.lineTo(3, 0);
  ctx.lineTo(-3, style.width);
  ctx.closePath();
  ctx.fillStyle = style.color;
  ctx.fill();
  ctx.strokeStyle = '#26221c88';
  ctx.lineWidth = 0.75;
  ctx.stroke();
  ctx.fillStyle = shot.hostile ? '#ffc4a6' : '#fff8e5';
  ctx.fillRect(-5, -0.65, 6, 1.3);
  ctx.restore();
}

export function drawDestructible(ctx: Context, prop: Destructible, damage: number, age: number, crate?: Sprite): void {
  const r = prop.rect, w = r.x1 - r.x0, h = r.y1 - r.y0;
  const shake = age < 0.14 ? Math.sin(age * 100) * (1 - age / 0.14) * 3 : 0;
  const x = r.x0 + shake, y = r.y0;
  ctx.fillStyle = '#16120d55';
  ctx.fillRect(x + 4, y + 5, w, h);
  if (prop.kind === 'crate' && crate) ctx.drawImage(crate.image, x, y, w, h);
  else {
    ctx.fillStyle = prop.kind === 'door' ? '#91623c' : '#8a5f3c';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#c08b54';
    if (w >= h) ctx.fillRect(x + 3, y + 2, w - 6, 3);
    else ctx.fillRect(x + 2, y + 3, 3, h - 6);
  }
  ctx.strokeStyle = '#39281e';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x, y, w, h);
  if (damage > 0) {
    ctx.beginPath();
    ctx.moveTo(x + w * 0.18, y + h * 0.26);
    ctx.lineTo(x + w * 0.47, y + h * 0.56);
    ctx.lineTo(x + w * 0.64, y + h * 0.42);
    ctx.lineTo(x + w * (0.7 + damage * 0.25), y + h * 0.79);
    if (damage > 0.5) {
      ctx.moveTo(x + w * 0.47, y + h * 0.56);
      ctx.lineTo(x + w * 0.36, y + h * 0.96);
    }
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = '#e7ab76';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

/**
 * Draws an interior pickup with a pulsing ground ring and distinct procedural tactical icon
 * (no shadowBlur, zero per-frame allocations).
 */
export function drawPickup(ctx: Context, item: Pickup, time: number): void {
  const pulse = 0.5 + 0.5 * Math.sin(time * 5.2 + item.id);
  const lift = Math.sin(time * 3.6 + item.id) * 1.4;
  if (item.kind === 'relic') {
    const tierCol = RELIC_TIER_COLOR[item.tier ?? 1];
    ctx.save();
    ctx.translate(item.x, item.y);
    // Pulsing hexagonal/diamond tier floor ring (no shadowBlur).
    polygon(ctx, 6, item.radius + 5 + pulse * 4, time * 0.8);
    ctx.fillStyle = 'rgba(15, 22, 34, 0.38)';
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = tierCol;
    ctx.globalAlpha = 0.65 + pulse * 0.35;
    ctx.stroke();
    ctx.globalAlpha = 1;
    // Live contact shadow
    ctx.beginPath();
    ctx.ellipse(1.5, 4, 11, 5.5, 0, 0, TAU);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    ctx.fill();
    // Layered relic art inside its tier-coloured hexagonal halo.
    ctx.translate(0, lift - 1);
    ctx.scale(0.92, 0.92);
    if (item.relic) drawRelicArt(ctx, item.relic, tierCol, time);
    ctx.restore();
    return;
  }
  const ringColor = item.kind === 'medkit' ? '#4ade80'
    : item.kind === 'overclock' ? '#38bdf8'
    : item.kind === 'supply_crate' ? '#fbbf24'
    : '#f59e0b';
  ctx.save();
  ctx.translate(item.x, item.y);
  // Pulsing ground ring
  ring(ctx, 0, 0, item.radius + 3 + pulse * 3.5);
  ctx.fillStyle = item.kind === 'medkit' ? 'rgba(74, 222, 128, 0.14)'
    : item.kind === 'overclock' ? 'rgba(56, 189, 248, 0.14)'
    : 'rgba(251, 191, 36, 0.15)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = ringColor;
  ctx.globalAlpha = 0.55 + pulse * 0.4;
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Contact shadow
  ctx.beginPath();
  ctx.ellipse(1.5, 4, 10, 5.5, 0, 0, TAU);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
  ctx.fill();

  ctx.translate(0, lift - 1);
  ctx.scale(0.85, 0.85);
  drawConsumable(ctx, item.kind, time);
  ctx.restore();
}

const EMBER_DASH = [5, 9] as const;
const NO_DASH: number[] = [];
const FLAME_LAYERS = [
  { color: '#b93a16', scale: 1, alpha: 0.85 },
  { color: '#f08a1c', scale: 0.68, alpha: 0.92 },
  { color: '#ffe48a', scale: 0.36, alpha: 0.95 },
] as const;

/** One teardrop flame tongue rising from (x, y), `h` tall and `w` wide at its base. */
function flameTongue(ctx: Context, x: number, y: number, w: number, h: number, sway: number): void {
  ctx.moveTo(x - w, y);
  ctx.quadraticCurveTo(x - w * 0.9, y - h * 0.55, x + sway, y - h);
  ctx.quadraticCurveTo(x + w * 0.9, y - h * 0.55, x + w, y);
  ctx.quadraticCurveTo(x, y + w * 0.6, x - w, y);
  ctx.closePath();
}

/**
 * Burning crater (Mortar Chief scorch) or Thermite patch: an irregular char footprint,
 * 5-7 layered flame tongues flickering on deterministic phases, and a faint broken ember
 * perimeter marking the damage area. Embers and smoke are pooled particles in Effects.
 */
function drawBurn(ctx: Context, hazard: Hazard, time: number, progress: number): void {
  const r = hazard.radius;
  // Flare up over the first 0.2 s, die down over the last third.
  const fade = Math.min(1, (1 - progress) * 3, 0.2 + (hazard.maxTimer - hazard.timer) * 4);
  const hot = hazard.kind === 'thermite';
  const base = ctx.globalAlpha;
  ctx.globalAlpha = base * fade;
  // Char footprint: a lumpy dark polygon from hashed radii.
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = i * TAU / 12;
    const k = 0.82 + 0.22 * Math.abs(Math.sin(hazard.id * 12.9898 + i * 78.233));
    const x = Math.cos(a) * r * k, y = Math.sin(a) * r * k * 0.92;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(22, 16, 12, 0.58)';
  ctx.fill();
  ring(ctx, 0, 0, r * 0.55);
  ctx.fillStyle = hot ? 'rgba(255, 120, 40, 0.22)' : 'rgba(255, 90, 40, 0.16)';
  ctx.fill();
  // Layered flames: deep red-orange outer, amber mid, pale yellow core.
  const tongues = hot ? 7 : 5;
  const height = r * (hot ? 0.5 : 0.36);
  for (const layer of FLAME_LAYERS) {
    ctx.fillStyle = layer.color;
    ctx.globalAlpha = base * fade * layer.alpha;
    ctx.beginPath();
    for (let i = 0; i < tongues; i++) {
      const seed = hazard.id * 1.7 + i * 2.39;
      const a = seed % TAU, d = r * (0.12 + ((i * 0.618 + hazard.id * 0.13) % 0.5));
      const flicker = 0.72 + 0.28 * Math.sin(time * (8 + (i % 3)) + seed);
      const x = Math.cos(a) * d, y = Math.sin(a) * d * 0.9 + 4;
      const h = height * flicker * layer.scale * (0.75 + (i % 3) * 0.15);
      flameTongue(ctx, x, y, r * 0.11 * layer.scale + 2, h, Math.sin(time * 5 + seed) * 3 * layer.scale);
    }
    ctx.fill();
  }
  // Faint broken ember perimeter: the hitbox reads without looking like a debug circle.
  ctx.globalAlpha = base * fade * (0.35 + 0.15 * Math.sin(time * 6 + hazard.id));
  ring(ctx, 0, 0, r);
  ctx.setLineDash(EMBER_DASH as unknown as number[]);
  ctx.lineDashOffset = -time * 8;
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = hot ? '#ffb15a' : '#ff8a4a';
  ctx.stroke();
  ctx.setLineDash(NO_DASH);
  ctx.globalAlpha = base;
}

/** Draws Mortar/Grenade impact rings, Packmaster rally pulses, and Medic heal pulses. */
export function drawHazard(ctx: Context, hazard: Hazard, time: number): void {
  const progress = 1 - Math.max(0, Math.min(1, hazard.timer / Math.max(0.01, hazard.maxTimer)));
  ctx.save();
  ctx.translate(hazard.x, hazard.y);
  if (hazard.kind === 'mortar' || hazard.kind === 'grenade') {
    const r = hazard.radius;
    const isGrenade = hazard.kind === 'grenade';
    ring(ctx, 0, 0, r);
    ctx.fillStyle = isGrenade
      ? `rgba(251, 146, 60, ${0.15 + progress * 0.25})`
      : `rgba(255, 58, 74, ${0.14 + progress * 0.24})`;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(10, 12, 16, 0.72)';
    ctx.stroke();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = isGrenade ? '#fb923c' : '#ff5268';
    ctx.stroke();
    ring(ctx, 0, 0, Math.max(4, r * progress));
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = Math.sin(time * 30) > 0 ? '#ffd0d6' : (isGrenade ? '#fdba74' : '#ff6b7d');
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-7, 0); ctx.lineTo(7, 0);
    ctx.moveTo(0, -7); ctx.lineTo(0, 7);
    ctx.lineWidth = 2;
    ctx.strokeStyle = isGrenade ? '#fb923c' : '#ff5268';
    ctx.stroke();
  } else if (hazard.kind === 'heal') {
    ring(ctx, 0, 0, hazard.radius * (0.2 + progress * 0.8));
    ctx.lineWidth = 3;
    ctx.strokeStyle = `rgba(74, 222, 128, ${(1 - progress) * 0.85})`;
    ctx.stroke();
  } else if (hazard.kind === 'scorch' || hazard.kind === 'thermite') {
    drawBurn(ctx, hazard, time, progress);
  } else if (hazard.kind === 'flash') {
    ring(ctx, 0, 0, hazard.radius * (0.35 + progress * 0.65));
    ctx.fillStyle = `rgba(255, 250, 225, ${(1 - progress) * 0.42})`;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = `rgba(255, 255, 255, ${(1 - progress) * 0.9})`;
    ctx.stroke();
  } else if (hazard.kind === 'push') {
    ring(ctx, 0, 0, hazard.radius * (0.3 + progress * 0.7));
    ctx.lineWidth = 5 * (1 - progress) + 1;
    ctx.strokeStyle = `rgba(255, 120, 96, ${(1 - progress) * 0.8})`;
    ctx.stroke();
  } else {
    ring(ctx, 0, 0, hazard.radius * (0.25 + progress * 0.75));
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = `rgba(192, 132, 252, ${(1 - progress) * 0.85})`;
    ctx.stroke();
  }
  ctx.restore();
}

/** Procedural tactical gear overlays for the 6 new enemy archetypes plus Elite/HVT chevrons. */
/** Marksman lock-on sightline, drawn from the enemy's local origin. */
function drawLaser(ctx: Context, enemy: Enemy): void {
  if (enemy.kind !== 'marksman' || !(enemy.laserTime ?? 0) || !enemy.laserHeading) return;
  // Crisp red laser sightline locking onto player while LOS holds.
  const lockProgress = 1 - Math.min(1, (enemy.laserTime ?? 0) / MARKSMAN_LOCK);
  const lx = enemy.laserHeading.x * 560, ly = enemy.laserHeading.y * 560;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(lx, ly);
  ctx.lineWidth = 1.6 + lockProgress * 1.4;
  ctx.strokeStyle = `rgba(255, 52, 72, ${0.42 + lockProgress * 0.5})`;
  ctx.stroke();
}

/**
 * Attack telegraphs drawn above the Dusk darkness or Fog haze: Marksman lasers, mortar and
 * grenade impact rings, and charge lanes, so no hit lands unseen.
 */
export function drawTelegraphs(ctx: Context, state: { enemies: readonly Enemy[] }, time: number): void {
  for (const e of state.enemies) {
    if (e.hp <= 0 || e.spawnTime > 0) continue;
    if (e.chargeTell > 0) drawWarning(ctx, e, time);
    if (e.kind === 'marksman' && (e.laserTime ?? 0) > 0) {
      ctx.save();
      ctx.translate(e.x, e.y);
      drawLaser(ctx, e);
      ctx.restore();
    }
  }
}

export function drawEnemyGear(ctx: Context, enemy: Enemy, angle: number, time: number, drawAimLaser = true): void {
  const { kind, x, y, radius } = enemy;
  const hasOverlay = kind === 'shielder' || kind === 'marksman' || kind === 'grenadier'
    || kind === 'medic' || kind === 'bomber' || kind === 'suppressor'
    || Boolean(enemy.eliteTrait) || Boolean(enemy.isHvt);
  if (!hasOverlay) return;

  ctx.save();
  ctx.translate(x, y);
  if (drawAimLaser) drawLaser(ctx, enemy);

  ctx.rotate(angle);
  switch (kind) {
    case 'shielder':
      // Directional front ballistic riot shield arc.
      ctx.beginPath();
      ctx.arc(0, 0, radius + 3.5, -1.05, 1.05);
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#1e293b';
      ctx.stroke();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#94a3b8';
      ctx.stroke();
      break;
    case 'medic':
      // White/green medical cross pack on torso.
      ctx.fillStyle = '#eef2f1';
      ctx.fillRect(-7, -5.5, 9, 11);
      ctx.fillStyle = '#16a34a';
      ctx.fillRect(-4, -4, 3, 8);
      ctx.fillRect(-6.5, -1.5, 8, 3);
      break;
    case 'bomber': {
      // Blinking amber/red chest beacon.
      const blink = Math.sin(time * 26) > 0;
      ctx.fillStyle = blink ? '#ff4d3d' : '#fbbf24';
      ring(ctx, 2, 0, blink ? 5.2 : 3.8);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#14181c';
      ctx.stroke();
      break;
    }
    case 'grenadier':
      // Olive/amber grenade bandolier.
      ctx.fillStyle = '#3f4b32';
      ctx.fillRect(-5, -8, 6, 16);
      ctx.fillStyle = '#fb923c';
      ctx.fillRect(-3.5, -6, 3, 3.2);
      ctx.fillRect(-3.5, -1.6, 3, 3.2);
      ctx.fillRect(-3.5, 2.8, 3, 3.2);
      break;
    case 'suppressor':
      // Heavy LMG barrel shroud + side ammo box.
      ctx.fillStyle = '#272c33';
      ctx.fillRect(4, -2.6, 17, 5.2);
      ctx.fillStyle = '#a78bfa';
      ctx.fillRect(8, -1.2, 10, 2.4);
      ctx.fillStyle = '#475569';
      ctx.fillRect(3, 2.8, 7, 5);
      break;
  }

  // Crisp gold/orange chevron above HVT or Trait-Tagged Elite.
  if (enemy.isHvt || enemy.eliteTrait) {
    ctx.rotate(-angle);
    ctx.translate(0, -radius - 9);
    ctx.beginPath();
    ctx.moveTo(-6, 3); ctx.lineTo(0, -4); ctx.lineTo(6, 3);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#10141a';
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = enemy.isHvt ? '#facc15' : '#fb923c';
    ctx.stroke();
  }
  ctx.restore();
}

/** Draws the pulsing Supply Flare mini-objective beacon inside a landmark room. */
export function drawObjective(ctx: Context, obj: WaveObjective, time: number): void {
  if (obj.completed || obj.kind !== 'supply_flare') return;
  const pulse = 0.5 + 0.5 * Math.sin(time * 7);
  ctx.save();
  ctx.translate(obj.x, obj.y);
  ring(ctx, 0, 0, 26 + pulse * 10);
  ctx.fillStyle = `rgba(56, 189, 248, ${0.12 + pulse * 0.14})`;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#38bdf8';
  ctx.setLineDash([7, 5]);
  ctx.stroke();
  ctx.setLineDash([]);
  // Inner amber flare core
  ring(ctx, 0, 0, 7 + pulse * 2.5);
  ctx.fillStyle = '#fbbf24';
  ctx.fill();
  ctx.restore();
}

/** Draws a shootable red fuel barrel with a bright warning pulse while its fuse is burning. */
export function drawBarrel(ctx: Context, barrel: Barrel, time: number): void {
  if (barrel.exploded) return;
  const priming = barrel.hp <= 0 && barrel.fuse > 0;
  ctx.save();
  ctx.translate(barrel.x, barrel.y);
  // Contact shadow
  ctx.beginPath();
  ctx.ellipse(3, 5, barrel.radius * 1.05, barrel.radius * 0.85, 0, 0, TAU);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  ctx.fill();

  if (priming) {
    const flash = Math.sin(time * 55) > 0;
    ring(ctx, 0, 0, barrel.radius + 12);
    ctx.fillStyle = flash ? 'rgba(255, 86, 60, 0.32)' : 'rgba(255, 210, 80, 0.22)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = flash ? '#ff4d3d' : '#ffe170';
    ctx.stroke();
  }

  ring(ctx, 0, 0, barrel.radius);
  ctx.fillStyle = priming ? (Math.sin(time * 55) > 0 ? '#ffffff' : '#ff5630') : '#c2362a';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#1a1414';
  ctx.stroke();

  // Hazard band & top bung cap
  ring(ctx, 0, 0, barrel.radius * 0.66);
  ctx.strokeStyle = priming ? '#ffe170' : '#f0b844';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.fillStyle = '#241d1d';
  ring(ctx, 4.5, -3.5, 2.4);
  ctx.fill();
  ctx.restore();
}
