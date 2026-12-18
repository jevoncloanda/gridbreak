# GRIDBREAK agent guide

Browser top-down shooter: Vite + strict TypeScript, Canvas 2D, Web Audio. Read `PROGRESS.md` first; it records every system, balance number and test gate.

## Architecture
- `src/engine/`: 100% pure TypeScript simulation. Zero DOM, Canvas or Audio imports, no clock reads; the host passes in seeds, dates and view size. Deterministic for a given seed.
- `src/render/`: Canvas drawing only; never mutates `GameState`.
- `src/ui/`: DOM menus, HUD, Armory, touch controls. `src/audio/`: procedural Web Audio. `src/storage/`: the save file.
- `src/main.ts`: fixed 60 Hz loop and wiring. Test-only hooks are gated on `?testWaveDuration`.

## Invariants (do not break)
- Save key `gridbreak_save_v1` stays backwards-compatible: new fields are additive, and `parseSave` must default missing or corrupt values without throwing.
- Internal weapon IDs stay `pulse`, `scatter`, `arc`, `rail`, `cryo`, `coil` (display names may change).
- `public/assets/pack/` holds exactly the 36 sprites in `assetFiles()` plus `License.txt`; the drift test in `src/render/__tests__/assets.test.ts` fails on any add or delete.
- Do not modify `wrangler.jsonc`. Keep `base: './'` and relative `./` paths everywhere (manifest, SW, assets).
- Add no npm dependencies without explicit approval.

## World and economy guardrails
- Doorway and lane width >= 180; indoor cover-to-wall clearance >= 90; zero trapped bodies in bot runs.
- Late-shop excess-Scrap < 10% on Standard and Hardcore (`economy.test.ts`).
- < 16 ms JS work per frame (smoke test reads `window.__gridbreakFrameWork`).
- Zero vertical scroll in the Armory and menus at `844x390` and `1280x720`.

## Verify before committing
```
npx tsc --noEmit
npx vitest run --reporter=dot
npm run build
npx playwright test --reporter=list
```
Use concise reporters and do not capture screenshots.

## Branching and docs
- Work on `feat/`, `fix/` or `chore/` branches and open a PR; never push directly to `main`.
- Update `PROGRESS.md` with what changed, the 50-run balance and surplus numbers, and the final `dist/` file count and size.
