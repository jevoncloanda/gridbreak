/**
 * Building and site templates for the procedural world. Every template is authored in
 * local coordinates (origin top-left, axis-aligned) and can be placed with a 90 degree
 * rotation and an optional mirror; rotated rectangles stay axis-aligned.
 *
 * Template rules, enforced by `world.test.ts` on generated cells:
 * - every doorway is at least DOOR_MIN wide (2.5x the 72-unit Juggernaut);
 * - indoor low cover sits at least COVER_WALL_GAP from walls and other cover;
 * - outdoor cover pieces within a site are at least DOOR_MIN apart.
 */

export interface Rect { x0: number; y0: number; x1: number; y1: number }
export type FloorKind = 'wood' | 'tile' | 'concrete' | 'carpet';
export type GroundKind = 'dirt' | 'asphalt' | 'lawn';
export type CoverKind = 'table' | 'counter' | 'crate' | 'hedge' | 'car' | 'fence';
export type DecorKind = 'bed' | 'rug' | 'chair' | 'sofa' | 'nightstand' | 'shelf' | 'stove' | 'fridge' | 'desk' | 'bench' | 'cabinet' | 'parking';
export interface Room { rect: Rect; floor: FloorKind; name: string }
/** An opening in a wall line. `axis` is the wall's direction; the gap spans from..to along it at `at`. */
export interface Door { axis: 'h' | 'v'; at: number; from: number; to: number }
export interface Cover { kind: CoverKind; rects: Rect[] }
export interface Decor { kind: DecorKind; rect: Rect }
export interface Tree { x: number; y: number; radius: number; seed: number }

export const WALL_THICKNESS = 32;
/** 2.5x the Juggernaut's 72-unit width. */
export const DOOR_MIN = 180;
export const COVER_WALL_GAP = 90;

export type Box = readonly [number, number, number, number];
export interface WallLine { axis: 'h' | 'v'; at: number; from: number; to: number; doors?: readonly (readonly [number, number])[] }
export type TemplateKind = 'house' | 'garage' | 'apartment' | 'store' | 'shack' | 'lhouse' | 'yard' | 'park' | 'parking';
export interface Template {
  kind: TemplateKind;
  name: string;
  size: readonly [number, number];
  walls: readonly WallLine[];
  rooms: readonly { box: Box; floor: FloorKind; name: string }[];
  cover: readonly { kind: CoverKind; boxes: readonly Box[] }[];
  decor: readonly { kind: DecorKind; box: Box }[];
  /** Ground patch painted under an open site (yards, parks, lots). */
  ground?: GroundKind;
  /** Spots for decorative trees, as [x, y, radius]. */
  trees?: readonly (readonly [number, number, number])[];
}

const HOUSE: Template = {
  kind: 'house', name: 'House', size: [780, 680],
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
  kind: 'garage', name: 'Workshop', size: [780, 680],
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
  kind: 'apartment', name: 'Apartment', size: [780, 680],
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
  kind: 'store', name: 'Corner store', size: [780, 680],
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

const SHACK: Template = {
  kind: 'shack', name: 'Shack', size: [420, 340],
  walls: [
    { axis: 'h', at: 0, from: 0, to: 420 },
    { axis: 'h', at: 340, from: 0, to: 420, doors: [[120, 300]] },
    { axis: 'v', at: 0, from: 0, to: 340 },
    { axis: 'v', at: 420, from: 0, to: 340 },
  ],
  rooms: [{ box: [0, 0, 420, 340], floor: 'wood', name: 'Shack' }],
  cover: [{ kind: 'table', boxes: [[160, 120, 260, 180]] }],
  decor: [
    { kind: 'bed', box: [24, 24, 120, 200] }, { kind: 'shelf', box: [300, 24, 396, 60] },
    { kind: 'chair', box: [196, 186, 224, 212] },
  ],
};

/** L-shaped house: a two-room top wing and a bedroom wing down the left. */
const LHOUSE: Template = {
  kind: 'lhouse', name: 'L-house', size: [800, 760],
  walls: [
    { axis: 'h', at: 0, from: 0, to: 800 },
    { axis: 'v', at: 800, from: 0, to: 360, doors: [[100, 280]] },
    { axis: 'h', at: 360, from: 0, to: 800, doors: [[110, 290]] },
    { axis: 'v', at: 400, from: 0, to: 760, doors: [[90, 270], [470, 650]] },
    { axis: 'h', at: 760, from: 0, to: 400, doors: [[110, 290]] },
    { axis: 'v', at: 0, from: 0, to: 760, doors: [[100, 280]] },
  ],
  rooms: [
    { box: [0, 0, 400, 360], floor: 'wood', name: 'Living room' },
    { box: [400, 0, 800, 360], floor: 'tile', name: 'Kitchen' },
    { box: [0, 360, 400, 760], floor: 'carpet', name: 'Bedroom' },
  ],
  cover: [
    { kind: 'table', boxes: [[145, 145, 255, 215]] },
    { kind: 'counter', boxes: [[510, 110, 650, 150], [610, 150, 650, 230]] },
  ],
  decor: [
    { kind: 'rug', box: [100, 100, 300, 260] },
    { kind: 'stove', box: [720, 24, 776, 76] },
    { kind: 'bed', box: [40, 560, 186, 736] }, { kind: 'nightstand', box: [196, 696, 232, 736] },
  ],
};

/** Fenced yard: low fence with two 220-wide gates, a crate stack and a bench inside. */
const YARD: Template = {
  kind: 'yard', name: 'Fenced yard', size: [700, 600], ground: 'dirt',
  walls: [],
  rooms: [],
  cover: [
    { kind: 'fence', boxes: [[0, 0, 240, 14], [460, 0, 700, 14], [0, 586, 240, 600], [460, 586, 700, 600], [0, 0, 14, 600], [686, 0, 700, 600]] },
    { kind: 'crate', boxes: [[315, 265, 385, 335]] },
  ],
  decor: [{ kind: 'bench', box: [60, 260, 100, 380] }],
};

const PARK: Template = {
  kind: 'park', name: 'Park', size: [880, 760], ground: 'lawn',
  walls: [],
  rooms: [],
  cover: [
    { kind: 'hedge', boxes: [[120, 120, 300, 170]] },
    { kind: 'hedge', boxes: [[580, 590, 760, 640]] },
  ],
  decor: [{ kind: 'bench', box: [400, 360, 520, 396] }],
  trees: [[90, 640, 60], [770, 110, 64], [470, 140, 52], [220, 470, 56]],
};

/** Parking lot: two staggered rows of cars, with 180+ lanes between every car. */
const PARKING: Template = {
  kind: 'parking', name: 'Parking lot', size: [800, 500], ground: 'asphalt',
  walls: [],
  rooms: [],
  cover: [
    { kind: 'car', boxes: [[40, 40, 230, 130]] },
    { kind: 'car', boxes: [[420, 40, 610, 130]] },
    { kind: 'car', boxes: [[230, 310, 420, 400]] },
    { kind: 'car', boxes: [[610, 310, 760, 400]] },
  ],
  decor: [
    { kind: 'parking', box: [20, 20, 780, 150] },
    { kind: 'parking', box: [20, 290, 780, 420] },
  ],
};

export const TEMPLATES: Record<TemplateKind, Template> = {
  house: HOUSE, garage: GARAGE, apartment: APARTMENT, store: STORE, shack: SHACK, lhouse: LHOUSE,
  yard: YARD, park: PARK, parking: PARKING,
};

/** A 90 degree rotation count (0-3) and an optional mirror across the local x axis. */
export interface Orientation { turns: 0 | 1 | 2 | 3; mirror: boolean }

/** Size of a template after orientation. */
export function orientedSize(t: Template, o: Orientation): [number, number] {
  const [w, h] = t.size;
  return o.turns % 2 ? [h, w] : [w, h];
}

/** Maps a local point into world space for a template placed at (ox, oy). */
export function orientPoint(t: Template, o: Orientation, ox: number, oy: number, x: number, y: number): [number, number] {
  const [w, h] = t.size;
  let px = o.mirror ? w - x : x, py = y;
  for (let i = 0; i < o.turns; i++) {
    // Rotate 90 degrees clockwise within the current bounding box.
    const height = i % 2 ? w : h;
    [px, py] = [height - py, px];
  }
  return [ox + px, oy + py];
}

export function orientRect(t: Template, o: Orientation, ox: number, oy: number, [x0, y0, x1, y1]: Box): Rect {
  const [ax, ay] = orientPoint(t, o, ox, oy, x0, y0), [bx, by] = orientPoint(t, o, ox, oy, x1, y1);
  return { x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by) };
}
