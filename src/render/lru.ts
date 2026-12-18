/**
 * Small least-recently-used cache. `get` refreshes an entry; inserting past the limit
 * evicts the stalest entry and hands it to `onEvict` so callers can recycle resources
 * (the chunk cache reuses evicted canvases). Pure TypeScript, so it is unit-testable.
 */
export class LruCache<K, V> {
  private readonly entries = new Map<K, V>();

  constructor(private limit: number, private readonly onEvict?: (value: V, key: K) => void) {}

  get size(): number { return this.entries.size; }
  get capacity(): number { return this.limit; }

  /** Raises (never lowers below the current size) the limit, e.g. for a very large screen. */
  resize(limit: number): void {
    this.limit = Math.max(1, limit);
    this.trim();
  }

  get(key: K): V | undefined {
    const value = this.entries.get(key);
    if (value === undefined) return undefined;
    this.entries.delete(key);
    this.entries.set(key, value);
    return value;
  }

  /** Reads without changing recency. */
  peek(key: K): V | undefined {
    return this.entries.get(key);
  }

  set(key: K, value: V): void {
    this.entries.delete(key);
    this.entries.set(key, value);
    this.trim();
  }

  clear(): void {
    for (const [key, value] of this.entries) this.onEvict?.(value, key);
    this.entries.clear();
  }

  keys(): IterableIterator<K> {
    return this.entries.keys();
  }

  private trim(): void {
    while (this.entries.size > this.limit) {
      const [key, value] = this.entries.entries().next().value!;
      this.entries.delete(key);
      this.onEvict?.(value, key);
    }
  }
}
