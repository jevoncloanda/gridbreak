/// <reference lib="dom" />

import type { EnemyId, WeaponId } from '../engine/types';

/**
 * Kenney Top-Down Shooter sprites, loaded from `public/assets/pack/` through
 * document-relative URLs so the build works from a root domain or a subpath.
 * Every image is optional: a failed load leaves its slot null and the renderer
 * falls back to the procedural vector art for that entity.
 */

const ROOT = './assets/pack/';

/** Encodes folder names with spaces ("Soldier 1") without touching the path separators. */
export function assetUrl(path: string): string {
  return ROOT + path.split('/').map(encodeURIComponent).join('/');
}

export type Pose = 'gun' | 'machine' | 'silencer' | 'hold';

export interface Sprite {
  readonly image: CanvasImageSource;
  /** White silhouette of the same pixels, for hit flashes. */
  readonly flash: HTMLCanvasElement | null;
  readonly width: number;
  readonly height: number;
  /** Rotation pivot in source pixels: the body centre for characters, the centre for props. */
  readonly pivotX: number;
  readonly pivotY: number;
  /** Source pixels from pivot to the muzzle, along +x (forward) and +y. */
  readonly muzzleX: number;
  readonly muzzleY: number;
}

// Character sheets face +x. The torso circle sits 17 px from the left edge, plus
// a backpack offset on some characters; the head is vertically centred in 43 px.
const BODY_X = 17, BODY_Y = 21.5, BODY_DIAMETER = 33;
const CHARACTERS = {
  soldier: { folder: 'Soldier 1', file: 'soldier1', backpack: 3 },
  zombie: { folder: 'Zombie 1', file: 'zoimbie1', backpack: 0 },
  manBrown: { folder: 'Man Brown', file: 'manBrown', backpack: 0 },
  manBlue: { folder: 'Man Blue', file: 'manBlue', backpack: 0 },
  hitman: { folder: 'Hitman 1', file: 'hitman1', backpack: 0 },
  survivor: { folder: 'Survivor 1', file: 'survivor1', backpack: 2 },
  robot: { folder: 'Robot 1', file: 'robot1', backpack: 0 },
} as const;
type Character = keyof typeof CHARACTERS;
const MUZZLE: Record<Pose, [number, number]> = { gun: [31, 10], machine: [31, 10], silencer: [36, 10], hold: [17, 0] };

/** Primary weapon -> player pose. Coil is a close-range shockwave, so the player braces with open hands. */
export const WEAPON_POSE: Record<WeaponId, Pose> = {
  pulse: 'gun', arc: 'gun', scatter: 'machine', cryo: 'machine', rail: 'silencer', coil: 'hold',
};

const GUNS = ['gun', 'machine', 'silencer'] as const;
type Gun = typeof GUNS[number];

/** Shop thumbnails reuse the pack's three gun sprites; Coil has no gun, so the UI draws its own glyph. */
export const WEAPON_ICON: Record<WeaponId, string | null> = {
  pulse: assetUrl('weapon_gun.png'), arc: assetUrl('weapon_gun.png'),
  scatter: assetUrl('weapon_machine.png'), cryo: assetUrl('weapon_machine.png'),
  rail: assetUrl('weapon_silencer.png'), coil: null,
};

export const SCRAP_ICON = assetUrl('Tiles/tile_290.png');

const ENEMY_SPRITES: Record<EnemyId, [Character, Pose | 'stand']> = {
  swarmer: ['zombie', 'hold'],
  brute: ['manBrown', 'hold'],
  spitter: ['manBlue', 'gun'],
  charger: ['hitman', 'silencer'],
  splitter: ['survivor', 'machine'],
  apex: ['robot', 'machine'],
};

export const TILES = {
  floor: [86, 93],
  floorDecal: [87, 94],
  stain: [320],
  wall: [7, 8, 9, 10, 11],
  crate: [129, 130, 156, 157],
  barrel: [316, 317, 318],
  rock: [237, 238, 239],
  bush: [235, 236],
  scrap: [290],
} as const;
type TileGroup = keyof typeof TILES;

export interface Assets {
  readonly weapons: Record<Gun, Sprite | null>;
  readonly player: Record<Pose, Sprite | null>;
  readonly enemies: Record<EnemyId, Sprite | null>;
  readonly tiles: Record<TileGroup, Sprite[]>;
  readonly loaded: number;
  readonly failed: number;
}

/** Sprite body diameter in source pixels, so callers can scale to a hit radius. */
export const CHARACTER_DIAMETER = BODY_DIAMETER;

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image.naturalWidth > 0 ? image : null);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

function silhouette(image: CanvasImageSource, width: number, height: number): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  return canvas;
}

/** Tiles are 64 px squares with transparent padding around props; crop to the opaque bounds. */
function trimmed(image: HTMLImageElement): Sprite {
  const { naturalWidth: w, naturalHeight: h } = image;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let x0 = 0, y0 = 0, x1 = w, y1 = h;
  if (ctx) {
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, w, h);
    x0 = w; y0 = h; x1 = 0; y1 = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] <= 8) continue;
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x >= x1) x1 = x + 1;
        if (y >= y1) y1 = y + 1;
      }
    }
    if (x1 <= x0 || y1 <= y0) { x0 = 0; y0 = 0; x1 = w; y1 = h; }
  }
  const width = x1 - x0, height = y1 - y0;
  let source: CanvasImageSource = image;
  if (width !== w || height !== h) {
    const crop = document.createElement('canvas');
    crop.width = width;
    crop.height = height;
    crop.getContext('2d')?.drawImage(image, -x0, -y0);
    source = crop;
  }
  return {
    image: source, flash: silhouette(source, width, height), width, height,
    pivotX: width / 2, pivotY: height / 2, muzzleX: 0, muzzleY: 0,
  };
}

function character(image: HTMLImageElement, who: Character, pose: Pose | 'stand'): Sprite {
  const pivotX = BODY_X + CHARACTERS[who].backpack;
  const [muzzleX, muzzleY] = pose === 'stand' ? [0, 0] : MUZZLE[pose];
  return {
    image, flash: silhouette(image, image.naturalWidth, image.naturalHeight),
    width: image.naturalWidth, height: image.naturalHeight, pivotX, pivotY: BODY_Y, muzzleX, muzzleY,
  };
}

let pending: Promise<Assets> | undefined;

const PLAYER_POSES: Pose[] = ['gun', 'machine', 'silencer', 'hold'];
const characterPath = (who: Character, pose: Pose | 'stand') => `${CHARACTERS[who].folder}/${CHARACTERS[who].file}_${pose}.png`;
const tilePath = (id: number) => `Tiles/tile_${String(id).padStart(2, '0')}.png`;
const gunPath = (gun: Gun) => `weapon_${gun}.png`;

/**
 * Every pack file the game requests, relative to `public/assets/pack/`. This is the
 * single source for the loader and for the pruning test that keeps the folder exact.
 */
export function assetFiles(): string[] {
  return [
    ...PLAYER_POSES.map(pose => characterPath('soldier', pose)),
    ...Object.values(ENEMY_SPRITES).map(([who, pose]) => characterPath(who, pose)),
    ...Object.values(TILES).flatMap(ids => ids.map(tilePath)),
    ...GUNS.map(gunPath),
  ];
}

/** Starts (once) and returns the preload. Never rejects; missing files are counted in `failed`. */
export function loadAssets(): Promise<Assets> {
  return pending ??= (async () => {
    let loaded = 0, failed = 0;
    const count = <T>(value: T | null): T | null => { if (value) loaded++; else failed++; return value; };
    const loadCharacter = async (who: Character, pose: Pose | 'stand') => {
      const image = count(await loadImage(assetUrl(characterPath(who, pose))));
      return image ? character(image, who, pose) : null;
    };
    const loadTrimmed = async (path: string) => {
      const image = count(await loadImage(assetUrl(path)));
      return image ? trimmed(image) : null;
    };
    const poses = PLAYER_POSES;
    const enemyIds = Object.keys(ENEMY_SPRITES) as EnemyId[];
    const groups = Object.keys(TILES) as TileGroup[];
    const [playerSprites, enemySprites, tileSprites, weaponSprites] = await Promise.all([
      Promise.all(poses.map(pose => loadCharacter('soldier', pose))),
      Promise.all(enemyIds.map(id => loadCharacter(...ENEMY_SPRITES[id]))),
      Promise.all(groups.map(group => Promise.all(TILES[group].map(id => loadTrimmed(tilePath(id)))))),
      // The shop shows these as <img> thumbnails; preloading keeps them in the memory cache.
      Promise.all(GUNS.map(gun => loadTrimmed(gunPath(gun)))),
    ]);
    return {
      weapons: Object.fromEntries(GUNS.map((gun, i) => [gun, weaponSprites[i]])) as Record<Gun, Sprite | null>,
      player: Object.fromEntries(poses.map((pose, i) => [pose, playerSprites[i]])) as Record<Pose, Sprite | null>,
      enemies: Object.fromEntries(enemyIds.map((id, i) => [id, enemySprites[i]])) as Record<EnemyId, Sprite | null>,
      tiles: Object.fromEntries(groups.map((group, i) =>
        [group, tileSprites[i].filter((sprite): sprite is Sprite => sprite !== null)])) as Record<TileGroup, Sprite[]>,
      loaded, failed,
    };
  })();
}
