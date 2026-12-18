import type { PickupKind, RelicId } from '../engine/types';

/*
 * Layered, shaded floor art for interior pickups and Special Relics, drawn around (0, 0)
 * in about a 26 x 22 box. Flat fills, bevel strokes and highlight lines only: no shadowBlur,
 * no gradients, nothing allocated per frame. Colours follow the Armory SVG palette.
 */

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
const INK = '#0d1014';
const STEEL = '#3d434b', STEEL_LIGHT = '#6f7882', STEEL_DARK = '#262a30';
const OLIVE = '#5d6541', OLIVE_DARK = '#454b30', OLIVE_LIGHT = '#7b8556';
const BRASS = '#c9a24a', BRASS_DARK = '#8f6f2a';

function rounded(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function box(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string, line = 1.4): void {
  rounded(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = line;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

function highlight(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, alpha = 0.38, width = 1.2): void {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineWidth = width;
  ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
  ctx.stroke();
}

function dot(ctx: Ctx, x: number, y: number, r: number, fill: string): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

/** Hard-shell trauma case: off-white shell on an olive base, latches, handle and a recessed red cross. */
function medkit(ctx: Ctx): void {
  box(ctx, -12, -6, 24, 15, 3, OLIVE_DARK);
  box(ctx, -12, -9, 24, 14, 3, '#e9ece4');
  // Carry handle.
  rounded(ctx, -5, -12.5, 10, 4.5, 2);
  ctx.lineWidth = 2.2; ctx.strokeStyle = INK; ctx.stroke();
  ctx.lineWidth = 1; ctx.strokeStyle = STEEL_LIGHT; ctx.stroke();
  // Side latches.
  box(ctx, -12.8, -4, 3, 5, 1, STEEL, 1);
  box(ctx, 9.8, -4, 3, 5, 1, STEEL, 1);
  // Recessed cross: dark inset then red face.
  ctx.fillStyle = '#8f1d1d';
  ctx.fillRect(-2.6, -7.2, 5.6, 10.6); ctx.fillRect(-5.4, -4.4, 11.2, 5.6);
  ctx.fillStyle = '#d93b3b';
  ctx.fillRect(-2.2, -7, 4.6, 9.8); ctx.fillRect(-5, -4, 10.4, 4.8);
  highlight(ctx, -9.5, -7.6, 9.5, -7.6, 0.6);
}

/** Angled adrenaline auto-injector: steel body, glowing cyan chamber, grip collar and red safety cap. */
function injector(ctx: Ctx, time: number): void {
  ctx.save();
  ctx.rotate(-0.55);
  box(ctx, -12, -3.6, 18, 7.2, 3, STEEL);
  // Fluid chamber with a slow glow.
  const glow = 0.55 + 0.45 * Math.sin(time * 6);
  box(ctx, -7.5, -2.4, 9, 4.8, 1.6, '#0f2b3a', 1);
  ctx.fillStyle = `rgba(56, 214, 255, ${0.65 + glow * 0.35})`;
  ctx.fillRect(-6.6, -1.5, 7.2 * (0.6 + glow * 0.4), 3);
  // Grip collar and needle end.
  box(ctx, 3.5, -4.6, 3.4, 9.2, 1, STEEL_DARK, 1);
  ctx.fillStyle = STEEL_LIGHT;
  ctx.fillRect(6, -1, 4.5, 2);
  // Safety cap.
  box(ctx, -15.5, -3, 4.5, 6, 1.6, '#c2412d', 1.2);
  highlight(ctx, -10.5, -2.4, 2.5, -2.4, 0.45, 1);
  ctx.restore();
}

/** Brass ammo and parts tin with corner clasps, a lid seam and a dark stencil stripe. */
function cache(ctx: Ctx): void {
  box(ctx, -12, -8, 24, 17, 2.5, BRASS_DARK);
  box(ctx, -12, -9.5, 24, 6, 2.5, BRASS);
  ctx.fillStyle = '#2b2416';
  ctx.fillRect(-12, 0.5, 24, 3.4);
  ctx.fillStyle = '#e7d39a';
  ctx.fillRect(-4.5, 1.2, 9, 2);
  // Corner clasps.
  for (const x of [-11, 8]) box(ctx, x, -5.5, 3, 4, 0.8, STEEL, 0.9);
  // Lid seam.
  ctx.beginPath(); ctx.moveTo(-11, -3.5); ctx.lineTo(11, -3.5);
  ctx.lineWidth = 1; ctx.strokeStyle = INK; ctx.stroke();
  highlight(ctx, -10, -8.4, 10, -8.4, 0.5);
}

/** Reinforced olive drop case: steel corner brackets, amber hazard latches and a cross strap. */
function dropCase(ctx: Ctx): void {
  box(ctx, -13, -10, 26, 20, 2.5, OLIVE);
  ctx.fillStyle = OLIVE_DARK;
  ctx.fillRect(-12.3, 2.5, 24.6, 6.8);
  // Webbing strap.
  ctx.fillStyle = '#2f3322';
  ctx.fillRect(-2.2, -9.3, 4.4, 18.6);
  ctx.fillStyle = STEEL_LIGHT;
  ctx.fillRect(-2.8, -1.6, 5.6, 3.2);
  // Steel corner brackets.
  ctx.fillStyle = STEEL;
  for (const [x, y] of [[-13, -10], [9, -10], [-13, 6], [9, 6]] as const) {
    ctx.fillRect(x, y, 4, 4);
    ctx.strokeStyle = INK; ctx.lineWidth = 0.9; ctx.strokeRect(x, y, 4, 4);
  }
  // Amber hazard latches.
  for (const x of [-9, 5.5]) {
    ctx.fillStyle = '#f5b324';
    ctx.fillRect(x, -10.8, 3.5, 3);
    ctx.fillStyle = INK;
    ctx.fillRect(x + 1.2, -10.8, 1, 3);
  }
  highlight(ctx, -11, -8.6, 11, -8.6, 0.42);
}

/** Draws one consumable pickup body. */
export function drawConsumable(ctx: Ctx, kind: Exclude<PickupKind, 'relic'>, time: number): void {
  switch (kind) {
    case 'medkit': medkit(ctx); break;
    case 'overclock': injector(ctx, time); break;
    case 'salvage_cache': cache(ctx); break;
    case 'supply_crate': dropCase(ctx); break;
  }
}

/** Layered relic icon about 22 units across, tinted by its tier colour where the art carries trim. */
export function drawRelicArt(ctx: Ctx, relic: RelicId, tier: string, time: number): void {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  switch (relic) {
    case 'sling': {
      // Olive nylon strap at an angle, a steel quick-release clip and a carabiner ring.
      ctx.save(); ctx.rotate(-0.6);
      box(ctx, -12, -2.6, 24, 5.2, 2, OLIVE);
      ctx.fillStyle = OLIVE_DARK;
      for (let x = -9; x < 10; x += 4) ctx.fillRect(x, -2, 1.4, 4);
      box(ctx, -3, -3.6, 6, 7.2, 1.2, STEEL_LIGHT, 1.1);
      ctx.fillStyle = tier; ctx.fillRect(-1.4, -1.2, 2.8, 2.4);
      ctx.restore();
      ctx.beginPath(); ctx.arc(8.5, 6.5, 4.2, 0, TAU);
      ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke();
      ctx.lineWidth = 1.6; ctx.strokeStyle = STEEL_LIGHT; ctx.stroke();
      break;
    }
    case 'kevlar_rig': {
      // Plate carrier with MOLLE rows and ceramic shoulder pads.
      ctx.beginPath();
      ctx.moveTo(-9, -8); ctx.lineTo(-4, -10); ctx.lineTo(4, -10); ctx.lineTo(9, -8);
      ctx.lineTo(10, 9); ctx.lineTo(-10, 9); ctx.closePath();
      ctx.fillStyle = '#b89a6a'; ctx.fill(); ctx.lineWidth = 1.4; ctx.strokeStyle = INK; ctx.stroke();
      ctx.fillStyle = '#8c7148';
      for (const y of [-3, 1, 5]) ctx.fillRect(-7.5, y, 15, 1.6);
      box(ctx, -12, -10, 5, 6, 1.6, '#d8d2c2', 1.1);
      box(ctx, 7, -10, 5, 6, 1.6, '#d8d2c2', 1.1);
      ctx.fillStyle = tier; ctx.fillRect(-2.5, -7.5, 5, 2.6);
      highlight(ctx, -6, -8.2, 6, -8.2, 0.4);
      break;
    }
    case 'reflex_chip': {
      // Matte PCB with gold edge pins and a glowing cyan core.
      ctx.fillStyle = BRASS;
      for (let i = -6; i <= 6; i += 3) {
        ctx.fillRect(i - 0.7, -12, 1.4, 3); ctx.fillRect(i - 0.7, 9, 1.4, 3);
        ctx.fillRect(-12, i - 0.7, 3, 1.4); ctx.fillRect(9, i - 0.7, 3, 1.4);
      }
      box(ctx, -9.5, -9.5, 19, 19, 2, '#1c2a24');
      ctx.strokeStyle = '#2f5546'; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(-7, -3); ctx.lineTo(-3, -3); ctx.moveTo(3, 5); ctx.lineTo(7, 5); ctx.stroke();
      const glow = 0.6 + 0.4 * Math.sin(time * 5);
      box(ctx, -4.5, -4.5, 9, 9, 1.2, '#0b1b24', 1);
      ctx.fillStyle = `rgba(56, 214, 255, ${glow})`;
      ctx.fillRect(-3, -3, 6, 6);
      ctx.fillStyle = tier; ctx.fillRect(-8, 6.5, 3, 1.6);
      break;
    }
    case 'salvage_scanner': {
      // Rugged handheld radar with a sweep screen and stub antenna.
      ctx.fillStyle = STEEL_DARK; ctx.fillRect(4, -14, 2.4, 6);
      dot(ctx, 5.2, -14.5, 1.6, tier);
      box(ctx, -9, -9, 18, 20, 3, OLIVE_DARK);
      box(ctx, -6.5, -6.5, 13, 10, 1.6, '#0d1d14', 1);
      ctx.beginPath(); ctx.arc(0, -1.5, 4.2, 0, TAU);
      ctx.lineWidth = 0.8; ctx.strokeStyle = '#2e7d4f'; ctx.stroke();
      const a = time * 3;
      ctx.beginPath(); ctx.moveTo(0, -1.5); ctx.lineTo(Math.cos(a) * 4.2, -1.5 + Math.sin(a) * 4.2);
      ctx.lineWidth = 1.4; ctx.strokeStyle = '#4ade80'; ctx.stroke();
      dot(ctx, 2.2, -3, 0.9, '#fbbf24');
      for (const x of [-4, 0, 4]) dot(ctx, x, 7.2, 1.2, STEEL_LIGHT);
      break;
    }
    case 'ap_ammo': {
      // Open steel cartridge box with brass rounds and black steel penetrator tips.
      box(ctx, -12, -2, 24, 11, 1.6, STEEL);
      for (let i = 0; i < 5; i++) {
        const x = -9.5 + i * 4.75;
        ctx.fillStyle = BRASS; ctx.fillRect(x - 1.6, -9, 3.2, 9);
        ctx.strokeStyle = INK; ctx.lineWidth = 0.8; ctx.strokeRect(x - 1.6, -9, 3.2, 9);
        ctx.beginPath(); ctx.moveTo(x - 1.6, -9); ctx.lineTo(x, -13); ctx.lineTo(x + 1.6, -9); ctx.closePath();
        ctx.fillStyle = '#1b1d21'; ctx.fill(); ctx.stroke();
      }
      box(ctx, -12, 0, 24, 9, 1.6, STEEL_DARK);
      ctx.fillStyle = tier; ctx.fillRect(-7, 3.4, 14, 2.2);
      highlight(ctx, -10.5, 1.3, 10.5, 1.3, 0.35);
      break;
    }
    case 'auto_injector': {
      // Dual-cartridge injector rig with an emerald gauge and a steel plunger.
      for (const x of [-7, 2]) {
        box(ctx, x, -9, 5, 15, 2, STEEL);
        ctx.fillStyle = '#10b981'; ctx.fillRect(x + 1.2, -5 + (x < 0 ? 0 : 2), 2.6, 8 - (x < 0 ? 0 : 2));
      }
      box(ctx, -9, 5, 18, 5, 1.6, STEEL_DARK);
      ctx.fillStyle = STEEL_LIGHT; ctx.fillRect(-1, -14, 2, 6);
      box(ctx, -4, -15, 8, 2.6, 1, STEEL_LIGHT, 1);
      dot(ctx, 6, 7.5, 1.3, tier);
      break;
    }
    case 'recon_uplink': {
      // Compact comm transceiver with a folding antenna and a gold target reticle diamond.
      ctx.beginPath(); ctx.moveTo(-5, -6); ctx.lineTo(-11, -14);
      ctx.lineWidth = 2.2; ctx.strokeStyle = INK; ctx.stroke();
      ctx.lineWidth = 1.1; ctx.strokeStyle = STEEL_LIGHT; ctx.stroke();
      box(ctx, -9, -7, 18, 17, 2.5, OLIVE_LIGHT);
      box(ctx, -6.5, -4.5, 13, 6, 1.2, '#11181c', 1);
      ctx.fillStyle = '#7cc7a4'; ctx.fillRect(-5, -3, 6, 1.2);
      for (const x of [-4.5, 0, 4.5]) dot(ctx, x, 6, 1.3, STEEL_DARK);
      ctx.save(); ctx.translate(7.5, -8); ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#facc15'; ctx.fillRect(-3.2, -3.2, 6.4, 6.4);
      ctx.strokeStyle = INK; ctx.lineWidth = 1; ctx.strokeRect(-3.2, -3.2, 6.4, 6.4);
      ctx.restore();
      dot(ctx, 7.5, -8, 1, tier === '#facc15' ? INK : tier);
      break;
    }
  }
}
