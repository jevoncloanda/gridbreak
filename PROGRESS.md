# GRIDBREAK progress

Original engine scope: The supplied SPEC.md ends at the architecture tree; gameplay details not specified there or in the task brief are initial balance defaults.

- Phase 1: strict Vite/TypeScript scaffold, deterministic movement, dash and core contacts. Typecheck and 5 core tests passed.
- Phase 2: combat, content, economy, and headless campaign complete. Typecheck and 18 tests across 4 files passed.

## Phase 3 Handoff

- `src/engine/sim.ts`: `createGame(seed?)`, `step(state, input, dt = FIXED_DT)` (mutates in place), `continueEndless(state)`, `ARENA`, `FIXED_DT`, `DASH_DURATION`, `DASH_COOLDOWN`, `ENTITY_LIMITS`. Run fixed 60 Hz ticks and render the state without mutating it. The engine auto-aims and fires.
- `src/engine/shop.ts`: `chooseUpgrade(state, index)`, `buyOffer(state, index)`, `toggleLock(state)`, `rerollCost(state)`, `rerollShop(state)`, `leaveShop(state)`. `openShop(state)` is engine-driven. Indices are zero-based; `toggleLock` returns the new lock state. Lock carries unsold offers into the next shop and disables rerolls until unlocked. Resolve pending level picks before leaving.
- `src/engine/types.ts`: `GameState`, `RunPhase`, `InputSnapshot`, `Vec`, `Body`, `Player`, `Stats`, `Weapon`, `WeaponId`, `Tier`, `Enemy`, `EnemyId`, `Projectile`, `Gem`, `Shop`, `Offer`, `ItemId`, `ItemDefinition`. Draw ground warnings from `Enemy.spawnTime` and charger warnings from `chargeTell` / `chargeHeading`.
- `src/engine/data/`: `weapons.ts` → `WEAPONS`, `WeaponDefinition`; `items.ts` → `ITEMS`; `enemies.ts` → `ENEMIES`, `EnemyDefinition`, `SPAWN_TELEGRAPH`, `CHARGE_TELEGRAPH`; `waves.ts` → `WAVES`, `waveDefinition(wave)`, `WaveDefinition`, `CAMPAIGN_WAVES`. For the XP meter, the next threshold is `8 + 5 * player.level`.
- Balance, seeds 1–50: average wave reached **10.00**, Wave 10 wins **50/50 (100%)**, past Wave 3 **50/50 (100%)**, **3.820 s** for the 50-run benchmark. Numeric state and entity counts were checked every tick. No enemy or weapon values needed retuning to pass the gate; runtime fixes removed duplicate contact indexing and reflection from per-tick checks. Initial pacing is 13–26.5 s per wave, with spawn interval 1.45–0.595 s; Apex Core has 950 base HP before Wave 10 scaling.
- Wave 10 requires killing Apex Core; players get 25 extra seconds after the regular timer before a timeout loss (phase `dead` can therefore have HP remaining). Wave-end vacuum credits existing gems only; surviving enemies do not drop rewards on cleanup. `continueEndless` opens the Wave 10 victory shop, then `leaveShop` starts Wave 11 and retains the campaign win flag. This describes the Phase 2 baseline.


- Phase 3: DPR canvas, responsive overlays, keyboard and touch, local saves, and fixed-step browser loop. Typecheck, 18 Vitest tests, and production build passed.

- Phase 4: opt-in per-tick combat events, pooled effects, screen shake and hit-stop, and gesture-unlocked procedural audio. Typecheck, 18 Vitest tests, and production build passed.

- Phase 5: Apex health meter, upgrade rerolls, and desktop (1280×720) and touch (390×844) Chromium smoke tests against the production build. Both passed, with no console or uncaught page errors and no screenshots. Vitest: 18 passed.

Run locally with `npm install` and `npm run dev`. For browser tests, install Chromium with `npx playwright install chromium`, then run `npm run test:e2e`. Deploy `dist/` from `npm run build`.

- Phase 6: Kenney Top-Down Shooter sprites, a baked tiled arena, sprite polish, and the Supply Depot and HUD overhaul. `src/engine/` is unchanged.

## Phase 6 asset mapping

All art comes from `public/assets/pack/` (Kenney, CC0) and loads through document-relative `./assets/pack/...` URLs (folder spaces are percent-encoded) in `src/render/assets.ts`. Play stays disabled with a "Loading arena art" status until the 36 images settle. A failed image only drops its own slot, and the renderer then draws that entity with the Phase 3 vector art. `#arena` exposes `data-assets`, `data-assets-loaded` and `data-assets-failed`.

| Game element | Pack file(s) |
|---|---|
| Player | `Soldier 1/soldier1_{gun,machine,silencer,hold}.png`, posed by primary weapon: Pulse and Arc use `gun`, Scatter and Cryo use `machine`, Rail uses `silencer`, Coil uses `hold` |
| Swarmer | `Zombie 1/zoimbie1_hold.png` |
| Brute | `Man Brown/manBrown_hold.png` |
| Spitter | `Man Blue/manBlue_gun.png` |
| Charger | `Hitman 1/hitman1_silencer.png` |
| Splitter | `Survivor 1/survivor1_machine.png` |
| Apex Core | `Robot 1/robot1_machine.png` at about 2.5x, over a pulsing ground glow and rotating octagon |
| Scrap pickup | `Tiles/tile_290.png` (orange scrap plate), also the HUD and wallet icon |
| Shop weapon thumbnails | `weapon_gun.png` (Pulse, Arc), `weapon_machine.png` (Scatter, Cryo), `weapon_silencer.png` (Rail). Coil has no gun sprite and uses an authored SVG glyph |
| Floor | `Tiles/tile_86.png` and `tile_93.png` asphalt, with `tile_87` and `tile_94` marked variants (5%) and `tile_320` oil stains |
| Perimeter wall | `Tiles/tile_07.png` to `tile_11.png` concrete, on a 64 px band outside the 1600x1200 arena |
| Border props | crates `tile_129/130/156/157`, barrels `tile_316/317/318`, rocks `tile_237/238/239`, bushes `tile_235/236` |

The pack has no item art, so the 12 passive modules use authored line icons in `src/ui/icons.ts`. Muzzle flashes are procedural and tinted by weapon colour.

Rendering notes:
- Camera zoom is `clamp(min(w, h) / 450, 0.8, 1.7)`, which gives 1.6x at 1280x720 and about 0.87x at 390x844 (the old mobile zoom was 0.61). The camera can look 80 world units past the arena edge, so the wall stays in view. The backing store is capped at 2x DPR because the art is 1x.
- The floor, markings, walls and props are baked once with a fixed seed into a 1792x1392 offscreen canvas. Each frame draws only the visible part of it with one `drawImage`. The edge vignette is a CSS `body::after` radial gradient. Drawing it on the canvas cost about 7 ms per frame on the software-rendered touch profile.
- Characters get a two-step contact shadow, eased facing (toward the nearest enemy in weapon range, otherwise the move heading), and a walking squash and stretch. The player also gets recoil kick and a muzzle flash. Hit flashes use per-sprite white silhouettes made once with `source-in`, so only the struck sprite flashes. The player flashes on hurt using id `-1`.
- Spawn and charge telegraphs now have dark under-strokes, a pulse, and a fill-progress lane so they stay readable on the tiles.

UI notes: Supply Depot cards show a thumbnail, tier border and glow (Tier 1 slate, Tier 2 blue, Tier 3 purple, Tier 4 gold; modules are neutral), stat chips, and a `MERGE → Tier N` badge that follows the engine's merge chain. Affordable offers get a solid Buy button with the cost. Unaffordable offers are dimmed and show "Need N more". Separators are layout, not glyphs, and the four corrupted U+FFFD characters are gone. The HUD has bold Hull, XP and Dash meters (11 px bars with a low-hull alarm and a Dash ready state) and a Scrap chip at top-left, the wave and timer at top-centre (red in the last 5 s), and Pause and mute icon buttons at top-right.

Verification: typecheck, 18 Vitest tests, the production build, and both Playwright projects passed. The smoke test now also checks that no request returns 400 or above, that no request fails outside reload aborts, that all sprites decode (`data-assets-failed=0`), that HUD and shop images have pixels, that HUD groups don't overlap, and that the shop contains no U+FFFD. The HUD layout checks run while paused so the 3 s test wave can't expire during them. With 6 parallel workers (`--repeat-each=3` on 12 cores) the software-rendered runs can hit the 30 s timeout. With 2 workers, 6 of 6 passed.
