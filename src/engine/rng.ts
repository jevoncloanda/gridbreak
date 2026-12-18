export interface Random { next(): number }
export function mulberry32(seed: number): Random {
  let cursor = seed | 0;
  return { next() {
    cursor = (cursor + 0x6d2b79f5) | 0;
    let t = Math.imul(cursor ^ (cursor >>> 15), cursor | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  } };
}
