import { mulberry32 } from '../rng';
import type { Vec } from '../types';

/**
 * The compound: a fenced neighbourhood block with four roofless buildings, a street,
 * courtyards and parked cars. Building interiors are authored templates; the fence
 * outline, tree line and decor jitter come from a fixed seed, so every run and every
 * device sees the same map.
 *
 * Geometry rules, enforced by `world.test.ts`:
 * - every doorway and every exterior lane is at least DOOR_MIN wide (2.5x the boss);
 * - low cover inside a building stays at least COVER_WALL_GAP from its walls;
 * - the fence is convex, so containment is a set of half-planes.
 */

export interface Rect { x0: number; y0: number; x1: number; y1: number }
export type FloorKind = 'wood' | 'tile' | 'concrete' | 'carpet';
export type CoverKind = 'table' | 'counter' | 'crate' | 'hedge' | 'car';
export type DecorKind = 'bed' | 'rug' | 'chair' | 'sofa' | 'nightstand' | 'shelf' | 'stove' | 'fridge' | 'desk' | 'bench' | 'cabinet';
export interface Room { rect: Rect; floor: FloorKind; name: string }
/** An opening in a wall line. `axis` is the wall's direction; the gap spans from..to along it at `at`. */
export interface Door { axis: 'h' | 'v'; at: number; from: number; to: number }
export interface Cover { kind: CoverKind; rects: Rect[] }
export interface Decor { kind: DecorKind; rect: Rect }
export interface Building { name: string; bounds: Rect; rooms: Room[]; walls: Rect[]; doors: Door[]; cover: Cover[]; decor: Decor[] }
export interface Tree { x: number; y: number; radius: number }

export const WALL_THICKNESS = 32;
/** 2.5x the Juggernaut's 72-unit width. */
export const DOOR_MIN = 180;
export const COVER_WALL_GAP = 90;
const WORLD_SEED = 0x9e1d;

type Box = readonly [number, number, number, number];
interface WallLine { axis: 'h' | 'v'; at: number; from: number; to: number; doors?: readonly (readonly [number, number])[] }
interface Template {
  walls: readonly WallLine[];
  rooms: readonly { box: Box; floor: FloorKind; name: string }[];
  cover: readonly { kind: CoverKind; boxes: readonly Box[] }[];
  decor: readonly { kind: DecorKind; box: Box }[];
}

// Templates are 780 x 680 in local coordinates; wall lines run along their centre.
const HOUSE: Template = {
  walls: [
    { axis: 'h', at: 0, from: 0, to: 780 },
    { axis: 'h', at: 680, from: 0, to: 780, doors: [[100, 280]] },
    { axis: 'v', at: 0, from: 0, to: 680, doors: [[250, 430]] },
    { axis: 'v', at: 780, from: 0, to: 680, doors: [[430, 610]] },
    { axis: 'v', at: 400, from: 0, to: 680, doors: [[90, 270], [430, 610]] },
    { axis: 'h', at: 340, from: 400, to: 780, doors: [[500, 680]] },
  ],
  rooms: [
    { box: [0, 0, 400, 680], floor: 'wood', name: 'Living room' },
    { box: [400, 0, 780, 340], floor: 'tile', name: 'Kitchen' },
    { box: [400, 340, 780, 680], floor: 'carpet', name: 'Bedroom' },
  ],
  cover: [
    { kind: 'table', boxes: [[145, 135, 255, 205]] },
    { kind: 'counter', boxes: [[510, 110, 650, 150], [610, 150, 650, 230]] },
  ],
  decor: [
    { kind: 'rug', box: [95, 85, 305, 255] },
    { kind: 'chair', box: [118, 156, 140, 184] }, { kind: 'chair', box: [260, 156, 282, 184] },
    { kind: 'chair', box: [186, 108, 214, 130] }, { kind: 'chair', box: [186, 210, 214, 232] },
    { kind: 'sofa', box: [24, 470, 70, 630] },
    { kind: 'stove', box: [700, 24, 756, 76] }, { kind: 'fridge', box: [424, 24, 478, 80] },
    { kind: 'bed', box: [470, 540, 610, 660] }, { kind: 'nightstand', box: [620, 616, 660, 656] },
  ],
};

const GARAGE: Template = {
  walls: [
    { axis: 'h', at: 0, from: 0, to: 780 },
    { axis: 'h', at: 680, from: 0, to: 780, doors: [[90, 270], [440, 700]] },
    { axis: 'v', at: 0, from: 0, to: 680, doors: [[260, 440]] },
    { axis: 'v', at: 780, from: 0, to: 680 },
    { axis: 'v', at: 360, from: 0, to: 680, doors: [[250, 430]] },
  ],
  rooms: [
    { box: [0, 0, 360, 680], floor: 'carpet', name: 'Office' },
    { box: [360, 0, 780, 680], floor: 'concrete', name: 'Garage' },
  ],
  cover: [
    { kind: 'table', boxes: [[120, 120, 240, 180]] },
    { kind: 'crate', boxes: [[535, 115, 605, 185]] },
    { kind: 'crate', boxes: [[535, 385, 605, 455]] },
  ],
  decor: [
    { kind: 'chair', box: [166, 190, 194, 218] },
    { kind: 'cabinet', box: [24, 500, 64, 650] },
    { kind: 'shelf', box: [296, 520, 340, 656] },
    { kind: 'bench', box: [704, 180, 756, 400] },
  ],
};

const APARTMENT: Template = {
  walls: [
    { axis: 'h', at: 0, from: 0, to: 780, doors: [[300, 480]] },
    { axis: 'h', at: 680, from: 0, to: 780 },
    { axis: 'v', at: 0, from: 0, to: 680 },
    { axis: 'v', at: 780, from: 0, to: 680, doors: [[80, 260]] },
    { axis: 'h', at: 330, from: 0, to: 780, doors: [[100, 280], [500, 680]] },
    { axis: 'v', at: 390, from: 330, to: 680, doors: [[420, 600]] },
  ],
  rooms: [
    { box: [0, 0, 780, 330], floor: 'wood', name: 'Hall' },
    { box: [0, 330, 390, 680], floor: 'tile', name: 'Kitchen' },
    { box: [390, 330, 780, 680], floor: 'carpet', name: 'Bedroom' },
  ],
  cover: [
    { kind: 'table', boxes: [[545, 130, 655, 200]] },
    { kind: 'counter', boxes: [[135, 480, 255, 530]] },
  ],
  decor: [
    { kind: 'rug', box: [470, 70, 730, 260] },
    { kind: 'chair', box: [520, 151, 542, 179] }, { kind: 'chair', box: [658, 151, 680, 179] },
    { kind: 'sofa', box: [24, 60, 70, 220] },
    { kind: 'stove', box: [24, 604, 80, 656] }, { kind: 'fridge', box: [310, 352, 366, 406] },
    { kind: 'bed', box: [640, 400, 756, 530] }, { kind: 'nightstand', box: [700, 540, 740, 580] },
  ],
};

const STORE: Template = {
  walls: [
    { axis: 'h', at: 0, from: 0, to: 780, doors: [[100, 280], [500, 680]] },
    { axis: 'h', at: 680, from: 0, to: 780 },
    { axis: 'v', at: 0, from: 0, to: 680, doors: [[300, 480]] },
    { axis: 'v', at: 780, from: 0, to: 680 },
    { axis: 'v', at: 420, from: 0, to: 680, doors: [[250, 430]] },
  ],
  rooms: [
    { box: [0, 0, 420, 680], floor: 'tile', name: 'Store' },
    { box: [420, 0, 780, 680], floor: 'concrete', name: 'Stockroom' },
  ],
  cover: [
    { kind: 'counter', boxes: [[120, 520, 300, 560], [120, 420, 160, 520]] },
    { kind: 'crate', boxes: [[565, 165, 635, 235]] },
    { kind: 'crate', boxes: [[565, 445, 635, 515]] },
  ],
  decor: [
    { kind: 'shelf', box: [24, 40, 60, 250] },
    { kind: 'shelf', box: [220, 120, 340, 156] }, { kind: 'shelf', box: [220, 260, 340, 296] },
    { kind: 'shelf', box: [720, 40, 756, 300] }, { kind: 'shelf', box: [720, 380, 756, 640] },
  ],
};

const rect = (x0: number, y0: number, x1: number, y1: number): Rect => ({ x0, y0, x1, y1 });

function place(name: string, t: Template, ox: number, oy: number): Building {
  const box = ([x0, y0, x1, y1]: Box) => rect(ox + x0, oy + y0, ox + x1, oy + y1);
  const walls: Rect[] = [], doors: Door[] = [];
  const half = WALL_THICKNESS / 2;
  for (const line of t.walls) {
    const gaps = [...(line.doors ?? [])].sort((a, b) => a[0] - b[0]);
    const offset = line.axis === 'h' ? ox : oy, at = (line.axis === 'h' ? oy : ox) + line.at;
    let start = line.from;
    const segment = (a: number, b: number) => {
      // Outer ends overlap the crossing wall; ends at a doorway stop flush at the jamb.
      const a0 = offset + a - (a === line.from ? half : 0), b0 = offset + b + (b === line.to ? half : 0);
      if (b0 - a0 <= 0) return;
      walls.push(line.axis === 'h' ? rect(a0, at - half, b0, at + half) : rect(at - half, a0, at + half, b0));
    };
    for (const [a, b] of gaps) {
      segment(start, a);
      doors.push({ axis: line.axis, at, from: offset + a, to: offset + b });
      start = b;
    }
    segment(start, line.to);
  }
  return {
    name, bounds: rect(ox - half, oy - half, ox + 780 + half, oy + 680 + half), walls, doors,
    rooms: t.rooms.map(r => ({ rect: box(r.box), floor: r.floor, name: r.name })),
    cover: t.cover.map(c => ({ kind: c.kind, rects: c.boxes.map(box) })),
    decor: t.decor.map(d => ({ kind: d.kind, rect: box(d.box) })),
  };
}

const rng = mulberry32(WORLD_SEED);
const jitter = (amount: number) => (rng.next() * 2 - 1) * amount;

/** Convex fence outline, clockwise in screen space, with seeded wobble on every post. */
const BOUNDARY: Vec[] = [
  [340, 40], [1500, 16], [2660, 40], [2960, 340], [2984, 1300], [2960, 2260], [2660, 2560], [1500, 2584], [340, 2560], [40, 2260], [16, 1300], [40, 340],
].map(([x, y]) => ({ x: x + jitter(8), y: y + jitter(8) }));

const BUILDINGS: Building[] = [
  place('House', HOUSE, 440, 320),
  place('Garage', GARAGE, 1780, 320),
  place('Apartment', APARTMENT, 440, 1620),
  place('Corner store', STORE, 1780, 1620),
];

const OUTDOOR_COVER: Cover[] = [
  { kind: 'hedge', rects: [rect(1430, 560, 1570, 610)] },
  { kind: 'hedge', rects: [rect(1430, 1900, 1570, 1950)] },
  { kind: 'car', rects: [rect(755, 1205, 945, 1295)] },
  { kind: 'car', rects: [rect(2155, 1325, 2345, 1415)] },
  { kind: 'car', rects: [rect(2555, 1205, 2745, 1295)] },
];

/** A ring of trees just outside the fence. Decorative only: nothing reaches them. */
const TREES: Tree[] = [];
for (let i = 0; i < BOUNDARY.length; i++) {
  const a = BOUNDARY[i], b = BOUNDARY[(i + 1) % BOUNDARY.length];
  const length = Math.hypot(b.x - a.x, b.y - a.y), nx = (b.y - a.y) / length, ny = -(b.x - a.x) / length;
  for (let d = 60 + rng.next() * 60; d < length - 40; d += 110 + rng.next() * 90) {
    const t = d / length, out = 70 + rng.next() * 70;
    TREES.push({ x: a.x + (b.x - a.x) * t - nx * out, y: a.y + (b.y - a.y) * t - ny * out, radius: 44 + rng.next() * 26 });
  }
}

export const WORLD = {
  width: 3000,
  height: 2600,
  seed: WORLD_SEED,
  start: { x: 1500, y: 1310 } as Vec,
  boundary: BOUNDARY,
  buildings: BUILDINGS,
  outdoorCover: OUTDOOR_COVER,
  trees: TREES,
  road: rect(-300, 1190, 3300, 1430),
  sidewalks: [rect(-300, 1130, 3300, 1190), rect(-300, 1430, 3300, 1490)],
  courtyards: [rect(1236, 40, 1764, 1130), rect(1236, 1490, 1764, 2570)],
  paths: [rect(540, 1016, 720, 1130), rect(2220, 1016, 2480, 1130), rect(740, 1490, 920, 1604), rect(1880, 1490, 2060, 1604), rect(2280, 1490, 2460, 1604)],
} as const;

/** All low cover: furniture inside buildings plus hedges and cars outside. */
export const ALL_COVER: readonly Cover[] = [...BUILDINGS.flatMap(b => b.cover), ...OUTDOOR_COVER];
/** All full-height walls. */
export const ALL_WALLS: readonly Rect[] = BUILDINGS.flatMap(b => b.walls);
