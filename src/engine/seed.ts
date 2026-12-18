import { mulberry32 } from './rng';

/**
 * Shareable map seeds. A seed code is 1-8 uppercase letters or digits (for example `GB7K2M`
 * or `2026`) and hashes to the 32-bit run seed that `createGame` takes, so the same code
 * always plays the same world and waves. Generated codes skip the look-alike 0/O and 1/I.
 */
export const SEED_CODE_MAX = 8;
export const SEED_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Uppercases, drops spaces and punctuation, and returns null unless 1-8 characters remain. */
export function normalizeSeedCode(input: unknown): string | null {
  if (typeof input !== 'string' && typeof input !== 'number') return null;
  const code = String(input).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return code.length >= 1 && code.length <= SEED_CODE_MAX ? code : null;
}

/** FNV-1a over the code, finished with the murmur3 avalanche, as an unsigned 32-bit seed. */
export function seedFromCode(code: string): number {
  const normalized = normalizeSeedCode(code) ?? '';
  let h = 0x811c9dc5;
  for (const ch of `GB:${normalized}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** A fresh code from any uniform [0, 1) source; the host passes a crypto-backed one. */
export function randomSeedCode(next: () => number, length = 6): string {
  let code = '';
  for (let i = 0; i < length; i++) code += SEED_ALPHABET[Math.floor(next() * SEED_ALPHABET.length) % SEED_ALPHABET.length];
  return code;
}

/** `YYYY-MM-DD` for a UTC timestamp. The host calls this so the engine never reads the clock. */
export function utcDateKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function isDateKey(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DATE_KEY.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/**
 * The Daily Challenge code everyone shares for a UTC date: `D` plus 6 characters derived
 * from the date. Throws on anything that is not a real `YYYY-MM-DD` date.
 */
export function dailySeedCode(dateStr: string): string {
  if (!isDateKey(dateStr)) throw new RangeError(`Daily seed needs a YYYY-MM-DD date, got ${String(dateStr)}`);
  const rng = mulberry32(seedFromCode(dateStr.replace(/-/g, '')));
  return `D${randomSeedCode(() => rng.next(), 6)}`;
}
