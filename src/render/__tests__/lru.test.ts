import { expect, it } from 'vitest';
import { LruCache } from '../lru';

it('keeps at most `limit` entries, evicting the least recently used and recycling it', () => {
  const evicted: number[] = [];
  const cache = new LruCache<number, number>(3, value => evicted.push(value));
  cache.set(1, 10); cache.set(2, 20); cache.set(3, 30);
  expect(cache.get(1)).toBe(10); // 1 is now the freshest
  cache.set(4, 40);
  expect(evicted).toEqual([20]);
  expect([...cache.keys()]).toEqual([3, 1, 4]);
  expect(cache.peek(3)).toBe(30);
  cache.set(5, 50); // peek did not refresh 3
  expect(evicted).toEqual([20, 30]);
  expect(cache.size).toBe(3);
});

it('stays bounded while a camera streams across hundreds of chunks', () => {
  let evictions = 0;
  const cache = new LruCache<string, number>(32, () => evictions++);
  // A 5x4 view plus its one-chunk ring, scrolled 200 chunks to the right.
  for (let x = 0; x < 200; x++) for (let r = -1; r <= 4; r++) for (let c = x - 1; c <= x + 5; c++) {
    if (cache.get(`${c},${r}`) === undefined) cache.set(`${c},${r}`, 0);
    expect(cache.size).toBeLessThanOrEqual(32);
  }
  expect(evictions).toBeGreaterThan(1000);
});

it('can grow when one screen needs more chunks than the limit, and clears through onEvict', () => {
  const evicted: number[] = [];
  const cache = new LruCache<number, number>(2, v => evicted.push(v));
  cache.resize(4);
  for (let i = 0; i < 4; i++) cache.set(i, i);
  expect(cache.size).toBe(4);
  cache.clear();
  expect(cache.size).toBe(0);
  expect(evicted.sort()).toEqual([0, 1, 2, 3]);
});
