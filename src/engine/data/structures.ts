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
export type FloorKind = 'wood' | 'tile' | 'concrete' | 'carpet' | 'sterile' | 'slate';
export type GroundKind = 'dirt' | 'asphalt' | 'lawn';
export type CoverKind = 'table' | 'counter' | 'crate' | 'hedge' | 'car' | 'fence';
export type DecorKind =
  | 'bed' | 'rug' | 'chair' | 'sofa' | 'nightstand' | 'shelf' | 'stove' | 'fridge' | 'desk' | 'bench' | 'cabinet' | 'parking'
  | 'medcross' | 'cellbars' | 'caution';
export interface Room { rect: Rect; floor: FloorKind; name: string }
/** An opening in a wall line. `axis` is the wall's direction; the gap spans from..to along it at `at`. */
export interface Door { leaf?: Destructible; axis: 'h' | 'v'; at: number; from: number; to: number }
export type Surface = 'wood' | 'metal' | 'concrete';
export const COVER_SURFACE: Record<CoverKind, Surface> = {
  table: 'wood', crate: 'wood', fence: 'wood', hedge: 'wood', car: 'metal', counter: 'concrete',
};
export const BARREL_SURFACE: Surface = 'metal';
export const SHIELD_SURFACE: Surface = 'metal';
export interface Destructible {
  key: string;
  kind: 'door' | 'crate' | 'table';
  rect: Rect;
  maxHp: number;
}
export interface Cover { kind: CoverKind; rects: Rect[]; destructibles?: Destructible[] }
export interface Decor { kind: DecorKind; rect: Rect }
export interface Tree { x: number; y: number; radius: number; seed: number }

export const WALL_THICKNESS = 32;
/** 2.5x the Juggernaut's 72-unit width. */
export const DOOR_MIN = 180;
export const COVER_WALL_GAP = 90;

export type Box = readonly [number, number, number, number];
export interface WallLine { axis: 'h' | 'v'; at: number; from: number; to: number; doors?: readonly (readonly [number, number])[] }
export type TemplateKind =
  | 'house' | 'clinic' | 'precinct' | 'warehouse'
  | 'garage' | 'apartment' | 'store' | 'shack' | 'lhouse' | 'yard' | 'park' | 'parking';
export interface Template {
  kind: TemplateKind;
  name: string;
  /** Short uppercase zone tag displayed briefly when the player crosses inside. */
  landmarkLabel?: string;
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
  kind: 'house', name: 'House', landmarkLabel: 'HOUSE', size: [840, 700],
  walls: [
    { axis: 'h', at: 0, from: 0, to: 840 },
    { axis: 'h', at: 700, from: 0, to: 840, doors: [[100, 280]] },
    { axis: 'v', at: 0, from: 0, to: 700, doors: [[250, 430]] },
    { axis: 'v', at: 840, from: 0, to: 700, doors: [[440, 620]] },
    { axis: 'v', at: 420, from: 0, to: 700, doors: [[90, 270], [440, 620]] },
    { axis: 'h', at: 350, from: 420, to: 840, doors: [[530, 710]] },
  ],
  rooms: [
    { box: [0, 0, 420, 440], floor: 'wood', name: 'Living room' },
    { box: [0, 440, 420, 700], floor: 'wood', name: 'Hallway' },
    { box: [420, 0, 840, 350], floor: 'tile', name: 'Kitchen' },
    { box: [420, 350, 840, 700], floor: 'carpet', name: 'Bedroom' },
  ],
  cover: [
    { kind: 'table', boxes: [[150, 140, 270, 210]] },
    { kind: 'counter', boxes: [[540, 120, 700, 160]] },
  ],
  decor: [
    { kind: 'rug', box: [95, 85, 325, 265] },
    { kind: 'chair', box: [120, 160, 142, 188] }, { kind: 'chair', box: [278, 160, 300, 188] },
    { kind: 'chair', box: [196, 110, 224, 132] }, { kind: 'chair', box: [196, 216, 224, 238] },
    { kind: 'sofa', box: [24, 480, 72, 650] },
    { kind: 'stove', box: [760, 24, 816, 76] }, { kind: 'fridge', box: [444, 24, 498, 80] },
    { kind: 'bed', box: [500, 550, 650, 676] }, { kind: 'nightstand', box: [662, 626, 704, 670] },
  ],
};

const CLINIC: Template = {
  kind: 'clinic', name: 'Clinic', landmarkLabel: 'CLINIC', size: [860, 700],
  walls: [
    { axis: 'h', at: 0, from: 0, to: 860, doors: [[110, 290]] },
    { axis: 'h', at: 700, from: 0, to: 860, doors: [[110, 290]] },
    { axis: 'v', at: 0, from: 0, to: 700, doors: [[260, 440]] },
    { axis: 'v', at: 860, from: 0, to: 700, doors: [[440, 620]] },
    { axis: 'v', at: 440, from: 0, to: 700, doors: [[90, 270], [440, 620]] },
    { axis: 'h', at: 350, from: 440, to: 860, doors: [[560, 740]] },
  ],
  rooms: [
    { box: [0, 0, 440, 700], floor: 'sterile', name: 'Reception' },
    { box: [440, 0, 860, 350], floor: 'sterile', name: 'Pharmacy' },
    { box: [440, 350, 860, 700], floor: 'sterile', name: 'Exam room' },
  ],
  cover: [
    { kind: 'counter', boxes: [[160, 290, 300, 350]] },
    { kind: 'counter', boxes: [[570, 120, 720, 165]] },
    { kind: 'table', boxes: [[580, 480, 720, 540]] },
  ],
  decor: [
    { kind: 'medcross', box: [180, 110, 280, 210] },
    { kind: 'bench', box: [24, 490, 64, 650] },
    { kind: 'cabinet', box: [796, 24, 836, 170] },
    { kind: 'shelf', box: [464, 24, 520, 70] },
    { kind: 'cabinet', box: [796, 374, 836, 430] },
    { kind: 'chair', box: [216, 360, 244, 386] },
  ],
};

const PRECINCT: Template = {
  kind: 'precinct', name: 'Precinct', landmarkLabel: 'PRECINCT', size: [880, 700],
  walls: [
    { axis: 'h', at: 0, from: 0, to: 880, doors: [[120, 300]] },
    { axis: 'h', at: 700, from: 0, to: 880, doors: [[120, 300]] },
    { axis: 'v', at: 0, from: 0, to: 700, doors: [[260, 440]] },
    { axis: 'v', at: 880, from: 0, to: 700, doors: [[440, 620]] },
    { axis: 'v', at: 440, from: 0, to: 700, doors: [[90, 270], [440, 620]] },
    { axis: 'h', at: 350, from: 440, to: 880, doors: [[570, 750]] },
  ],
  rooms: [
    { box: [0, 0, 440, 700], floor: 'slate', name: 'Lobby' },
    { box: [440, 0, 880, 350], floor: 'carpet', name: 'Side office' },
    { box: [440, 350, 880, 700], floor: 'slate', name: 'Holding bay' },
  ],
  cover: [
    { kind: 'counter', boxes: [[160, 280, 310, 345]] },
    { kind: 'table', boxes: [[580, 125, 730, 175]] },
  ],
  decor: [
    { kind: 'bench', box: [24, 490, 64, 650] },
    { kind: 'cabinet', box: [816, 24, 856, 170] },
    { kind: 'chair', box: [640, 185, 668, 212] },
    { kind: 'cellbars', box: [470, 648, 840, 678] },
    { kind: 'bench', box: [500, 598, 630, 634] },
    { kind: 'bench', box: [680, 598, 810, 634] },
  ],
};

const WAREHOUSE: Template = {
  kind: 'warehouse', name: 'Warehouse', landmarkLabel: 'WAREHOUSE', size: [920, 720],
  walls: [
    { axis: 'h', at: 0, from: 0, to: 920, doors: [[420, 660]] },
    { axis: 'h', at: 720, from: 0, to: 920, doors: [[420, 660]] },
    { axis: 'v', at: 0, from: 0, to: 720, doors: [[270, 450]] },
    { axis: 'v', at: 920, from: 0, to: 720, doors: [[250, 470]] },
    { axis: 'v', at: 340, from: 0, to: 720, doors: [[270, 450]] },
  ],
  rooms: [
    { box: [0, 0, 340, 720], floor: 'carpet', name: 'Side office' },
    { box: [340, 0, 920, 720], floor: 'concrete', name: 'Main bay' },
  ],
  cover: [
    { kind: 'table', boxes: [[115, 130, 225, 190]] },
    { kind: 'crate', boxes: [[490, 180, 580, 260]] },
    { kind: 'crate', boxes: [[490, 460, 580, 540]] },
    { kind: 'crate', boxes: [[710, 310, 795, 395]] },
  ],
  decor: [
    { kind: 'chair', box: [156, 200, 184, 226] },
    { kind: 'cabinet', box: [24, 520, 64, 676] },
    { kind: 'shelf', box: [276, 520, 316, 676] },
    { kind: 'caution', box: [430, 28, 650, 58] },
    { kind: 'caution', box: [430, 662, 650, 692] },
    { kind: 'shelf', box: [856, 36, 896, 220] },
    { kind: 'shelf', box: [856, 500, 896, 684] },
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
  house: HOUSE, clinic: CLINIC, precinct: PRECINCT, warehouse: WAREHOUSE,
  garage: GARAGE, apartment: APARTMENT, store: STORE, shack: SHACK, lhouse: LHOUSE,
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
