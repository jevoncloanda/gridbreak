/// <reference lib="dom" />

import { CHARGE_TELEGRAPH, SPAWN_TELEGRAPH } from '../engine/data/enemies';
import type { Enemy, EnemyId, Gem, Player, Projectile, WeaponId } from '../engine/types';

type Context = CanvasRenderingContext2D;
const TAU = 2 * Math.PI;
const INK = '#111728';
const ENEMY_STYLE: Record<EnemyId, { sides: number; color: string }> = {
  swarmer: { sides: 3, color: '#ff708a' },
  brute: { sides: 4, color: '#ffab66' },
  spitter: { sides: 5, color: '#bc88ff' },
  charger: { sides: 3, color: '#ffe170' },
  splitter: { sides: 6, color: '#ef83dd' },
  apex: { sides: 8, color: '#ff566e' },
};
const WEAPON_COLOR: Record<WeaponId, string> = {
  pulse: '#73eaff', scatter: '#ffb270', arc: '#c7a2ff', rail: '#ff90bf', cryo: '#a8ccff', coil: '#ffe170',
};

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

export function drawWarning(ctx: Context, enemy: Enemy): void {
  const { x, y, radius, spawnTime, chargeTell, chargeHeading } = enemy;
  if (spawnTime <= 0 && chargeTell <= 0) return;
  ctx.save();
  if (spawnTime > 0) {
    const progress = 1 - Math.min(1, spawnTime / SPAWN_TELEGRAPH);
    const r = radius + 7;
    ring(ctx, x, y, r);
    ctx.fillStyle = 'rgba(255, 98, 125, 0.14)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ff768b';
    ctx.setLineDash([4, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(x, y, r - 4, -Math.PI / 2, -Math.PI / 2 + TAU * progress);
    ctx.stroke();
  } else {
    const progress = 1 - Math.min(1, chargeTell / CHARGE_TELEGRAPH);
    const length = enemy.speed * 4.6 * 0.32;
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(chargeHeading.y, chargeHeading.x));
    ctx.fillStyle = `rgba(255, 225, 112, ${0.12 + progress * 0.2})`;
    ctx.fillRect(0, -radius, length, radius * 2);
    ctx.strokeStyle = '#ffe170';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 5]);
    ctx.strokeRect(0, -radius, length, radius * 2);
  }
  ctx.restore();
}

export function drawEnemy(ctx: Context, enemy: Enemy, time: number, flash: boolean): void {
  const { sides, color } = ENEMY_STYLE[enemy.kind];
  const { radius } = enemy;
  const angle = enemy.kind === 'charger' && (enemy.chargeTell > 0 || enemy.chargeTime > 0)
    ? Math.atan2(enemy.chargeHeading.y, enemy.chargeHeading.x)
    : enemy.kind === 'apex' ? time * 0.7 : -Math.PI / 2;
  ctx.save();
  ctx.translate(enemy.x, enemy.y);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2;
  if (enemy.kind === 'apex' || enemy.slow > 0) {
    ring(ctx, 0, 0, radius + 5);
    ctx.strokeStyle = enemy.slow > 0 ? '#a8ccff' : color;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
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

export function drawPlayer(ctx: Context, player: Player, time: number): void {
  ctx.save();
  ctx.translate(player.x, player.y);
  const heading = Math.atan2(player.heading.y, player.heading.x);
  const r = player.radius;
  if (player.dashTime > 0) {
    ctx.save();
    ctx.rotate(heading);
    ctx.beginPath();
    ctx.ellipse(-r, 0, r * 2.5, r * 0.8, 0, 0, TAU);
    ctx.fillStyle = 'rgba(115, 234, 255, 0.28)';
    ctx.fill();
    ctx.restore();
  }
  ring(ctx, 0, 0, r);
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#73eaff';
  ctx.stroke();
  polygon(ctx, 3, r * 0.75, heading);
  ctx.fillStyle = '#d9faff';
  ctx.fill();

  // Inventory markers orbit for readability; they do not represent attack origins.
  player.weapons.forEach((weapon, i, weapons) => {
    const a = time * 1.2 + TAU * i / weapons.length;
    ctx.save();
    ctx.rotate(a);
    ctx.translate(r + 11, 0);
    ctx.fillStyle = INK;
    ctx.fillRect(-5, -6, 11, 12);
    ctx.fillStyle = WEAPON_COLOR[weapon.kind];
    ctx.fillRect(-3, -4, 7, 8);
    ctx.fillStyle = INK;
    for (let pip = 0; pip < weapon.tier; pip++) ctx.fillRect(-2, -3 + pip * 2, 3, 1);
    ctx.restore();
  });
  ctx.restore();
}

export function drawGem(ctx: Context, gem: Gem, time: number): void {
  ctx.save();
  ctx.translate(gem.x, gem.y + 1.5 * Math.sin(time * 4 + gem.x * 0.05));
  polygon(ctx, 4, gem.radius + 1, 0);
  ctx.fillStyle = '#75efae';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

export function drawProjectile(ctx: Context, shot: Projectile): void {
  ctx.save();
  ctx.translate(shot.x, shot.y);
  ctx.rotate(Math.atan2(shot.velocity.y, shot.velocity.x));
  const r = shot.radius;
  ctx.fillStyle = shot.hostile ? '#ff768b' : shot.slow > 0 ? '#a8ccff' : '#d9faff';
  ctx.beginPath();
  ctx.ellipse(0, 0, shot.hostile ? r : r * 2.1, r, 0, 0, TAU);
  ctx.fill();
  if (shot.hostile) {
    ring(ctx, 0, 0, r * 0.4);
    ctx.fillStyle = INK;
    ctx.fill();
  }
  ctx.restore();
}
