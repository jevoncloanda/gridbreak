import { OBSTACLES, type Obstacle } from './data/obstacles';
import type { Body, Vec } from './types';

/**
 * Signed distance from a point to an obstacle's surface (negative inside), and the
 * outward surface normal at the closest point.
 */
export function obstacleDistance(o: Obstacle, x: number, y: number, normal?: Vec): number {
  if (o.kind === 'pillar') {
    const dx = x - o.x, dy = y - o.y, d = Math.sqrt(dx * dx + dy * dy);
    if (normal) {
      normal.x = d ? dx / d : 1;
      normal.y = d ? dy / d : 0;
    }
    return d - o.radius;
  }
  const hw = o.width / 2, hh = o.height / 2;
  const dx = x - o.x, dy = y - o.y;
  const qx = Math.abs(dx) - hw, qy = Math.abs(dy) - hh;
  if (qx > 0 || qy > 0) {
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0), d = Math.sqrt(ox * ox + oy * oy);
    if (normal) {
      normal.x = Math.sign(dx) * ox / d;
      normal.y = Math.sign(dy) * oy / d;
    }
    return d;
  }
  // Inside: leave through the nearest face.
  if (normal) {
    if (qx > qy) { normal.x = dx < 0 ? -1 : 1; normal.y = 0; }
    else { normal.x = 0; normal.y = dy < 0 ? -1 : 1; }
  }
  return Math.max(qx, qy);
}

const scratch: Vec = { x: 0, y: 0 };

/**
 * Pushes a body out of every obstacle it overlaps. Returns the outward normal of the
 * last contact in `contact` (when given) and whether any push happened.
 */
export function resolveObstacles(body: Body, contact?: Vec): boolean {
  let touched = false;
  for (const o of OBSTACLES) {
    const depth = body.radius - obstacleDistance(o, body.x, body.y, scratch);
    if (depth <= 0) continue;
    body.x += scratch.x * depth;
    body.y += scratch.y * depth;
    if (contact) { contact.x = scratch.x; contact.y = scratch.y; }
    touched = true;
  }
  return touched;
}

/** Whether a circle of `radius` at (x, y) overlaps any obstacle. */
export function hitsObstacle(x: number, y: number, radius: number): boolean {
  for (const o of OBSTACLES) if (obstacleDistance(o, x, y) < radius) return true;
  return false;
}
