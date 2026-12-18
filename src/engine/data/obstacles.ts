/**
 * Fixed arena cover, identical every run. Axis-aligned blocks and round pillars stay
 * at least 200 units from the player start (800, 600) and the Apex spawn (800, 200),
 * at least 200 units from the walls, and far enough apart that every gap fits the Apex
 * (radius 36) with room to spare, so no pocket can trap a body.
 */
export type Obstacle =
  | { kind: 'pillar'; x: number; y: number; radius: number }
  | { kind: 'block'; x: number; y: number; width: number; height: number };

export const OBSTACLES: readonly Obstacle[] = [
  { kind: 'pillar', x: 440, y: 320, radius: 30 },
  { kind: 'pillar', x: 1160, y: 320, radius: 30 },
  { kind: 'pillar', x: 440, y: 880, radius: 30 },
  { kind: 'pillar', x: 1160, y: 880, radius: 30 },
  { kind: 'block', x: 270, y: 600, width: 44, height: 170 },
  { kind: 'block', x: 1330, y: 600, width: 44, height: 170 },
  { kind: 'block', x: 800, y: 970, width: 180, height: 44 },
];

/** Clear radius kept around the player start and the Apex spawn. */
export const SPAWN_CLEARANCE = 200;
