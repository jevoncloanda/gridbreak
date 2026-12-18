import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { expect, it } from 'vitest';
import { assetFiles, assetUrl, SCRAP_ICON, WEAPON_ICON } from '../assets';

const PACK = join(process.cwd(), 'public', 'assets', 'pack');

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [relative(PACK, join(dir, entry.name)).split(sep).join('/')]);
}

it('ships exactly the sprite files the loader requests, plus the licence', () => {
  const files = assetFiles();
  expect(new Set(files).size).toBe(files.length);
  expect(walk(PACK).filter(file => file !== 'Thumbs.db' && !file.endsWith('/Thumbs.db')).sort())
    .toEqual([...files, 'License.txt'].sort());
});

it('points UI thumbnails at loaded files', () => {
  const urls = new Set(assetFiles().map(assetUrl));
  for (const url of [SCRAP_ICON, ...Object.values(WEAPON_ICON)]) if (url) expect(urls).toContain(url);
});
