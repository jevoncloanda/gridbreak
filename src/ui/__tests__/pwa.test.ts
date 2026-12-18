import { expect, it } from 'vitest';
import { isIOSSafari } from '../pwa';

it('recognizes iOS Safari and desktop-mode iPad Safari without matching desktop Safari or iOS wrappers', () => {
  expect(isIOSSafari('Mozilla/5.0 (iPhone) Mobile Safari/604.1', 'iPhone', 5)).toBe(true);
  expect(isIOSSafari('Mozilla/5.0 (Macintosh) Version/18.0 Safari/605.1.15', 'MacIntel', 5)).toBe(true);
  expect(isIOSSafari('Mozilla/5.0 (Macintosh) Version/18.0 Safari/605.1.15', 'MacIntel', 0)).toBe(false);
  for (const wrapper of ['CriOS', 'FxiOS', 'EdgiOS', 'OPiOS', 'GSA']) {
    expect(isIOSSafari(`Mozilla/5.0 (iPhone) ${wrapper}/123 Mobile Safari/604.1`, 'iPhone', 5)).toBe(false);
  }
});
