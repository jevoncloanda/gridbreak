import type { Body } from './types';
export class SpatialHash<T extends Body> {
  private readonly cells = new Map<number, Map<number, T[]>>();
  private maxRadius = 0;
  constructor(readonly cellSize = 64) {
    if (!(cellSize > 0 && Number.isFinite(cellSize))) throw new RangeError('Invalid cell size');
  }
  clear(): void { this.cells.clear(); this.maxRadius = 0; }
  insert(body: T): void {
    const x = Math.floor(body.x / this.cellSize), y = Math.floor(body.y / this.cellSize);
    let column = this.cells.get(x);
    if (!column) this.cells.set(x, column = new Map());
    let cell = column.get(y);
    if (!cell) column.set(y, cell = []);
    cell.push(body);
    this.maxRadius = Math.max(this.maxRadius, body.radius);
  }
  query(x: number, y: number, radius: number, result: T[] = []): T[] {
    const reach = radius + this.maxRadius, size = this.cellSize;
    result.length = 0;
    for (let i = Math.floor((x - reach) / size); i <= Math.floor((x + reach) / size); i++) {
      const column = this.cells.get(i);
      if (!column) continue;
      for (let j = Math.floor((y - reach) / size); j <= Math.floor((y + reach) / size); j++) {
        const cell = column.get(j);
        if (!cell) continue;
        for (const b of cell) if ((b.x - x) ** 2 + (b.y - y) ** 2 <= (radius + b.radius) ** 2) result.push(b);
      }
    }
    return result;
  }
}
