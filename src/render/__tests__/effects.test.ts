import { expect, it } from 'vitest';
import type { FrameEvent } from '../../engine/types';
import { Effects } from '../effects';

/** Canvas stand-in: every method is a no-op and every property accepts writes. */
function stubContext(): CanvasRenderingContext2D {
  const target: Record<string | symbol, unknown> = { globalAlpha: 1 };
  return new Proxy(target, {
    get: (t, key) => key in t ? t[key] : () => undefined,
    set: (t, key, value) => { t[key] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
}

type Pools = Record<'particles' | 'numbers' | 'traces', { entries: unknown[]; count: number }>;

it('keeps effect pools at fixed capacity under a heavy burst', () => {
  const effects = new Effects();
  const pools = effects as unknown as Pools;
  const capacity = { particles: pools.particles.entries.length, numbers: pools.numbers.entries.length, traces: pools.traces.entries.length };
  const before = { particles: pools.particles.entries.slice(), numbers: pools.numbers.entries.slice() };
  const burst: FrameEvent[] = [];
  for (let i = 0; i < 400; i++) {
    burst.push({ type: 'hit', id: i, x: i, y: i, damage: 10, crit: i % 3 === 0 }, { type: 'kill', kind: 'swarmer', x: i, y: 0 },
      { type: 'beam', weapon: 'arc', from: { x: 0, y: 0 }, to: { x: i, y: 1 } });
  }
  effects.consume(burst, true);
  effects.update(1 / 60);
  for (const key of ['particles', 'numbers', 'traces'] as const) {
    expect(pools[key].entries).toHaveLength(capacity[key]);
    expect(pools[key].count).toBeLessThanOrEqual(capacity[key]);
  }
  // Slots are recycled objects, never replaced with new allocations.
  expect(new Set(pools.particles.entries)).toEqual(new Set(before.particles));
  expect(new Set(pools.numbers.entries)).toEqual(new Set(before.numbers));
});

it('prewarms every effect path and returns to a clean state', () => {
  const effects = new Effects();
  effects.prewarm(stubContext());
  const pools = effects as unknown as Pools;
  expect(pools.particles.count + pools.numbers.count + pools.traces.count).toBe(0);
  expect(effects.flash.size).toBe(0);
  expect(effects.hitStop).toBe(0);
  expect(effects.recoil).toBe(0);
  expect(effects.offset).toEqual({ x: 0, y: 0 });
});
