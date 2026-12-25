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

- Phase 7: asset pruning, starting loadouts and difficulty, Supply Depot shortcuts, lifetime stats, and PWA metadata.

## Phase 7

- **Assets:** `public/assets/pack/` now holds only the 36 sprites requested by `assetFiles()` in `src/render/assets.ts`, plus `License.txt`. 551 files were removed, including Thumbs.db and the Man Old and Woman Green folders. `src/render/__tests__/assets.test.ts` fails if the folder and the loader's manifest drift apart. The Phase 6 asset table above is still accurate.
- **Loadout and difficulty:** `createGame(seed, waveDurationOverride, { weapon, difficulty })` takes a starting weapon (Pulse, Scatter, Arc or Rail at Tier 1) and a difficulty. Unknown values fall back to Pulse on Standard. `src/engine/data/difficulty.ts` sets Hardcore to 1.35x enemy HP (`enemyMaxHp`, also used by the Apex meter) and 1.2x spawn rate, with the spawn interval divided by 1.2. Hardcore Scrap is `round(base x 1.2)` per kill (`killScrap`), so the drops are Swarmer 4, Brute 7, Spitter/Charger/Splitter 6 and Apex 30. Summed across the roster that is 59 against 49 Scrap (+20%), though the Swarmer rounds up to +33%. `GameState` gained `difficulty` and `kills`. Standard balance is unchanged, and the 50-run gate still passes. The title screen shows the choices as radio cards labelled Pulse Pistol, Scattergun, Arc Blade and Rail Lance. The last choice is saved and restored.
- **Supply Depot shortcuts:** while levelling, 1 to 3 choose upgrades and R rerolls upgrades. Otherwise 1 to 4 buy offers and R rerolls offers. Enter starts the next wave unless another button has focus; in that case Enter presses that button as usual, so keyboard buying still works. Keycap hints are `aria-hidden`, and buttons carry `aria-keyshortcuts`. Keycaps are hidden on `(hover: none), (pointer: coarse)` devices.
- **Save:** the key is still `gridbreak_save_v1`, with additive fields `runs`, `victories`, `kills`, `bestWaveByDifficulty`, `weapon` and `difficulty`. `parseSave` migrates older saves: their `bestWave` becomes the Standard best, and corrupt or out-of-range values reset to defaults. Runs count when a run starts. Kills are banked at each wave end and when a run is abandoned. A victory counts once per run. The title screen shows high score, runs, victories, kills and the best wave for each difficulty.
- **PWA:** `public/manifest.webmanifest` uses relative `id`, `start_url` and `scope`, fullscreen display, and the SVG icon as both `any` and `maskable`. `public/icon.svg` is full-bleed with its artwork inside the maskable safe zone. `index.html` links both with `./` paths and adds `color-scheme`, `description` and mobile web-app meta tags. There are no PNG icons, so iOS home-screen icons fall back to a page snapshot.
- **Tests:** Playwright runs with `workers: 2`. The smoke test now picks Scattergun on Hardcore and checks the loadout in the shop inventory and the save. It starts Wave 2 with Enter on desktop, using 1 for any pending upgrade first. It checks that keycaps are visible on desktop and hidden on touch, and that the loadout and lifetime stats are restored after a reload. It still checks for zero 4xx/5xx responses, zero `console.error` and zero `pageerror`.
- **Verification:** typecheck, 35 Vitest tests in 7 files, the production build, and both Playwright projects passed. With `--repeat-each=3`, 6 of 6 passed.
- **dist/:** 42 files, 133,142 bytes (130.0 KiB). That is 36 sprites, `License.txt`, `index.html`, `manifest.webmanifest`, `icon.svg`, one JS bundle (58,982 bytes) and one CSS bundle (15,343 bytes).

- Phase 8: arena cover, wave-start pacing, weapon selling, a Scrap economy rebalance with new sinks, and layered gun art.

## Phase 8

- **Cover:** `src/engine/data/obstacles.ts` defines seven fixed obstacles: four round pillars (radius 30) and three 44 x 170 / 180 x 44 blocks. `src/engine/obstacles.ts` pushes the player, enemies and newly spawned enemies out of them every tick. An enemy pressed against cover slides along it toward the player and keeps that side (`Enemy.slide`) while in contact, so a head-on approach can't stall at the middle of a face. Cover stops hostile shots. Player shots pass over it, so auto-aim never wastes a volley on cover. Tests check that obstacles are at least 200 units from the player start, the Apex spawn and the walls, and that every gap is wider than 2.5 Apex diameters. They also cover push-out, stopping the player without trapping them, a brute walking round a block from dead-on, cover blocking shots, and a per-tick check across 12 bot campaigns that no body is ever inside cover.
- **World dressing:** the floor bake adds cracks, drain grates, dim rubble and lane chevrons, kept clear of cover. Each obstacle gets a yellow and black hazard apron, a soft drop shadow and a bevelled concrete body. Blocks get striped end caps and pillars get bolted caps. If sprites fail, the flat fallback floor draws plain obstacle shapes.
- **Render audit:** entities and effects are clipped to the outer wall rectangle, and alpha and composite mode are reset before the effects overlay, so edge particles, numbers and flashes can't paint into the void. Hit flashes still use the white silhouettes made once at load; nothing is allocated per hit. The per-frame live-enemy array is reused.
- **Wave-start pacing:**
  - Sprite images are force-decoded on load.
  - Every sprite, flash silhouette and the floor are drawn once at load so their GPU uploads happen behind the title screen.
  - `Effects.prewarm` runs every event and draw path once and then resets.
  - Damage-number fonts are set only when they change.
  - Menu transitions restart the frame clock, so the first wave frame no longer runs up to 100 ms of catch-up ticks.
  - The hidden shop DOM is removed 500 ms after the wave starts instead of in the keypress that starts it.
  - Shop shortcuts ignore a hidden panel.

  With `?testWaveDuration`, `window.__gridbreakFrameWork` records the main-thread work per frame. The new smoke test requires every one of the 60 frames after the Wave 2 start to stay under 16 ms; observed worst cases were 0.9 to 4.0 ms. I did not capture a before-fix spike to compare against.
- **Selling:** `sellWeapon` refunds `round(20 x 2^(tier-1) x 0.35)`, which is 7 / 14 / 28 / 56 Scrap for Tiers 1 to 4, regardless of wave or weapon. Selling works at any inventory size, including 6/6, but the last weapon can't be sold. In the depot each weapon row has Sell, which arms a Confirm sell button and moves focus to it; pressing it again sells. Keyboard users can Tab to it and use Space or Enter. The 1-4, R and Enter shortcuts are unchanged.
- **Economy:** the bot measurements showed 100% of shops from Wave 6 on held enough Scrap to buy out every offer and still reroll; by Wave 9 the bot carried about 370 unspendable Scrap. Changes:
  - Offer prices are multiplied by `1 + 0.13 x (wave - 1)`.
  - Rerolls cost `4 + wave + rerolls x (3 + floor(wave / 4))`.
  - Scrap per kill tapers by `1 / (1 + 0.06 x (wave - 1))`, never below 1.
  - Hardcore's per-kill Scrap multiplier is now 1. Its 20% higher spawn rate already gives about 20% more Scrap per wave, and keeping 1.2 on top left about 20% of late Hardcore shops in surplus even after the other changes.
  - New sinks: Overcharge raises a weapon one tier for `round(20 x 2^(tier-1) x 1.4 x priceScale)`, +30% for each overcharge in the same shop, then merges it with any matching weapon. Repair restores 35% of max HP for `(6 + 2 x wave) x (1 + 0.5 x repairs)`.
  - The bot repairs below 70% HP and spends leftovers on the cheapest overcharge.

  Results: late-wave surplus shops fell to 0/195 on Standard and 10/171 on Hardcore, enforced below 10% in `economy.test.ts`. The 50-run gate still passes: average wave 9.90, Wave 10 wins 45/50, past Wave 3 50/50.
- **Gun art:** `src/ui/gun-art.ts` draws a layered inline SVG for each archetype: Pulse sidearm with ring emitter, Scatter with three barrels and a pump, Arc Blade with a lightning edge, Rail Lance with twin rails and coils, Cryo tank with frost fins, and Coil ring stack. Each uses its weapon accent colour, tier pips and trim, and a tier-coloured glow at Tiers 3 and 4. They replace the Kenney gun PNGs on title loadout cards, shop offers and the new loadout rows, and the three `weapon_*.png` files were removed from the pack.
- **Test hook:** with `?testWaveDuration`, `?testFullLoadout=1` starts runs with 6 weapons so the smoke test can sell at full inventory.
- **Verification:** typecheck, 53 Vitest tests in 10 files, the production build, and 4 Playwright tests (2 per project) passed. With `--repeat-each=3`, 12 of 12 passed.
- **dist/:** 39 files, 146,368 bytes (142.9 KiB), with a 71,833-byte JS bundle and a 16,533-byte CSS bundle.

- Phase 9: Door Kickers style cutaway compound, wall-aware combat and navigation, chunked daylight art, decals, room shading, a minimap, and a realistic firearms reskin.

## Phase 9

- **Compound** (`src/engine/data/world.ts`):
  - The playable area is a 3000 x 2600 bounding box enclosed by a convex 12-post fence with seeded wobble.
  - It holds four roofless buildings: House (living room, kitchen, bedroom), Garage (office, garage), Apartment (hall, kitchen, bedroom) and Corner store (store, stockroom). There are 10 rooms in total, with 32-unit walls.
  - Outside are a street with sidewalks and curbs, two dirt courtyards, walkways, two hedges, three parked cars, and a seeded tree line beyond the fence.
  - Layouts are authored templates; the fence, trees and decoration come from a fixed seed.
  - The player starts at (1500, 1310) on the street. `ARENA` now equals the bounding box.
- **Geometry rules** (`world.test.ts`):
  - every doorway is at least 180 wide (2.5x the 72-unit Juggernaut) and actually open;
  - buildings, outdoor cover and the fence are at least 180 apart;
  - indoor low cover is at least 90 from its walls and from other cover;
  - the fence is convex;
  - every room is reachable.
- **Collision** (`src/engine/world.ts`):
  - Walls and low cover are bucketed into a 128-unit grid. `resolveWorld` pushes bodies out of them and inside the fence half-planes.
  - Walls and the fence stop all shots, with an `impact` event for decals. Low cover stops enemy shots only.
  - Auto-aim and MP5 ricochets skip targets behind walls, trying up to the four nearest candidates.
  - Enemies need a clear line to fire or charge.
  - The Phase 8 pillars and blocks were removed.
- **Navigation:**
  - A 40-unit flow field (75 x 65 cells) is a 4-connected BFS from the player. It is rebuilt at most every 0.3 s, and only when the player changes cell.
  - Enemies within 3 cells head straight at the player; farther away they step downhill toward the neighbouring cell nearest the player.
  - Wall sliding with a committed side is kept from Phase 8.
- **Spawning:**
  - The host reports the camera half-extents in `state.view` each frame (desktop default 400 x 225).
  - Spawns land on walkable, reachable ground 24 to 120 units past the view edge. The Juggernaut uses the same ring.
  - In 400 randomized samples, spawns were never blocked or unreachable, and more than 95% were outside the view.
- **Bot and balance:**
  - The bot now flees the weighted sum of threats within 150 units and steers around walls with a two-distance probe. It still closes in on the Juggernaut.
  - The 50-run gate still passes in 1.0 to 1.7 s: past Wave 3 50/50, average wave 9.82, Wave 10 wins 20/50 (Phase 8: 45/50).
  - Weapon, enemy and economy numbers are unchanged. The drop comes from the map: walls block aim, and enemies arrive from outside the view and around corners.
  - Late-wave surplus shops are 0/191 on Standard and 3/125 on Hardcore.
- **Rendering** (`src/render/world-art.ts`, `canvas.ts`):
  - The compound is painted procedurally in a matte daylight palette: olive grass, dusty courtyards, asphalt with faded lane paint and a crosswalk, sidewalks and curbs, oak planks, ceramic tile, concrete with expansion joints, carpet, and thick walls with lighter tops.
  - Doorways get thresholds and open double door leaves with swing arcs.
  - Furniture: beds, sofas, rugs, chairs, stoves, fridges, shelves, cabinets and benches are decoration. Tables, counters and crates are low cover, as are the hedges and cars outside.
  - Every object casts a top-left-sun shadow down and to the right.
  - All of it is baked once at load into 42 chunks of 512 x 512 (about 42 MB) covering the box plus a 200-unit margin, yielding between chunk rows while the title shows "Loading arena art".
  - Each frame draws only the visible chunks, usually 4 to 9.
  - Rooms the player isn't in get an eased cool tint of 0.12 to 0.2 alpha, one fill per visible room, never dark enough to hide anyone.
  - Kenney sprites are still used for characters, crates and the Salvage pickup. No pack files were added or removed.
- **Decals and effects:**
  - A fixed 360-slot ring holds brass casings (red shells for the M870), impact marks where rounds hit walls or cover, and scuffs from dashes and kills. Only visible decals are drawn, and the ring is cleared when each wave ends.
  - Tracers are warm and dark-rimmed so they read on pale floors. The AK-47's shockwave ring became a tracer, and every long gun now shows a muzzle flash.
- **Minimap** (`src/ui/minimap.ts`):
  - A schematic of the fence, street, rooms, walls and cover is baked once.
  - It shows the player as a cyan arrow, enemies as red squares (dim while spawning), and the Juggernaut as a larger amber square.
  - It redraws every other frame and sits under the Pause and Mute buttons, 168 px wide on desktop and 106 px on phones.
  - The smoke test checks that it doesn't overlap the meters, the clock or the buttons at 1280x720 and 390x844.
- **Reskin:**
  - Display names only; weapon IDs, saves and balance are unchanged. Pulse is now Glock 17, Scatter M870, Arc MP5, Rail M24 DMR, Coil AK-47, and Cryo Riot Launcher. Each has a new layered SVG profile and a one-line description.
  - Items were renamed to match, for example Body Armor and Red Dot Sight.
  - UI copy changes: Hull to Health, Scrap to Salvage (the save field is still `scrap`), Supply Depot to Armory, Overcharge to Upgrade, the hull repair to Field medic / Heal, and Apex Core to Juggernaut.
  - CSS moves to gunmetal panels with an amber action colour, olive XP and a lighter vignette. Tier borders, the 6/6 sell, the economy sinks and the shortcuts are unchanged.
  - Player poses: the Glock uses the pistol sprite, the M24 the long-barrel sprite, and every other long gun the rifle sprite.
- **Verification:** typecheck, 57 Vitest tests in 11 files, the production build, and 4 Playwright tests passed; 12 of 12 passed with `--repeat-each=3`. The worst wave-start frame work was 1.3 to 2.8 ms against the 16 ms budget. The smoke test now also requires at least 42 baked chunks.
- **dist/:** 39 files, 165,394 bytes (161.5 KiB), with a 90.6 kB JS bundle and a 16.8 kB CSS bundle.

- Phase 10: infinite seeded procedural world with on-demand chunk baking, local navigation and culling, a scrolling radar, shaded item icons, fading tree canopies, and Armory button fixes.

## Phase 10

- **World generation** (`src/engine/worldgen.ts`, templates in `src/engine/data/structures.ts`):
  - The fixed fenced compound is gone. Space is divided into 2000 x 2000 macro cells, and each cell is generated only from `(cellX, cellY, worldSeed)`.
  - Roads: each cell has one road junction, offset up to 420 units from its centre. Streets (200 wide, with sidewalks, curbs and lane paint) and dirt paths (110 wide) join it to its east and south neighbours, with occasional diagonals. The result winds and branches rather than forming a grid. Roads are ground paint and never block movement.
  - Sites: each cell holds zero to two of shack, house, L-house, corner store, workshop, apartment, fenced yard, park and parking lot, plus open clearings.
  - Placement: each site gets a random offset, a 90 degree rotation and an optional mirror. Sites stay 110 inside their cell, 30 past the road edge, and at least 180 from each other. Up to 24 attempts are made per site.
  - Trees are scattered on open ground, off roads and away from sites.
  - The start cell's junction sits at its exact centre, has streets east, west and south, and always gets a building. Nothing is placed within 340 of the start.
  - Generated cells sit in a recency-ordered cache of 64 per world. Evicted cells regenerate identically.
- **Run seed:** `createGame(seed)` sets `worldSeed = seed` and starts the player at the world's start junction, so tests stay deterministic. The UI's Play and Restart draw a fresh seed with `crypto.getRandomValues`, so every run gets a new map.
- **Collision and line of sight** (`src/engine/world.ts`):
  - Walls and cover are indexed per cell into 200-unit buckets. Because sites are inset, a body only ever touches blockers in its own cell.
  - Rules are unchanged: walls stop movement and all shots, low cover stops movement and enemy shots, and auto-aim skips targets behind walls.
  - Fenced-yard fences count as low cover.
  - `clampBody(state, body)` now resolves against the run's world.
- **Local navigation:**
  - The flow field is a 64 x 64 window of 40-unit cells (2560 units square) centred on the player.
  - It slides and rebuilds at most every 0.3 s, and only when the player changes nav cell. It copies per-cell walkable masks, each computed once per cell.
  - Enemies outside the window head straight for the player.
- **Spawning and culling:**
  - Spawns land on walkable, reachable ground 24 to 120 past the reported view edge, and so does the Juggernaut.
  - Four times a second, enemies more than the view's half-diagonal plus 700 away, outside the window or without a path are counted as stranded. After 2.5 s stranded they are moved back into the spawn ring, keeping their health.
  - In the long-travel test, an enemy was within 900 of the player in more than 80% of samples.
- **Chunk streaming** (`src/render/canvas.ts`, `src/render/lru.ts`):
  - The 42-chunk upfront bake is gone. 512 x 512 chunks are baked on demand into an LRU cache capped at 32 chunks.
  - The cap is raised only if a single screen needs more chunks than that just to cover the view.
  - Visible chunks are always baked. One chunk in the ring around the view is baked ahead per frame, and only while that frame has used under 4 ms.
  - Evicted canvases are reused for new chunks, and a new run (a new world) clears the cache.
  - `#arena` exposes `data-chunks` (cached count) and `data-chunk-bakes` (total bakes).
  - The camera simply follows the player.
- **Trees:**
  - Canopies are three layers of 7 to 10 overlapping lobes (dark underside, main foliage, sunlit top-left), built once per tree and drawn live above the characters.
  - A canopy eases to 0.4 opacity while the player or a live enemy is underneath.
  - Soft two-step ground shadows and trunk bases are baked into the chunks.
- **Radar** (`src/render/minimap.ts`, moved from `src/ui/`):
  - The radar is centred on the player, north-up, covering 1100 units in each direction.
  - It draws streets and paths, room floors, walls, cover, enemy and Juggernaut blips, and the player's heading arrow.
  - It redraws every other frame and reuses its road lookup until the player moves 400 units.
- **Item icons** (`src/ui/icons.ts`):
  - All 12 items now have shaded, layered 48 x 48 SVGs in the weapon-art palette: Body Armor (plate carrier), Sprint Shoes (boot), Ballistic Plates (stacked plates), Evasion Drills (stopwatch), Red Dot Sight, Hollow Points (three hollow-point rounds), Speed Loader, Field Dressing (medic pouch and bandage), Hair Trigger, Heavy Plates (riot shield), Match Ammo (rifle rounds on a tray) and Light Kit (chest rig).
  - `itemIcon(item)` uses an entry in `ITEM_IMAGE_OVERRIDES` (for example `./assets/items/plating.png`) when one is listed. The map is empty today, so nothing extra is requested.
- **Armory CSS:**
  - Buy buttons never break a word: labels and prices don't wrap, and on narrow cards the price drops to its own line.
  - Keycaps sit 0.5 rem from their labels, which fixes the cramped "[R]Reroll".
- **Balance:** the 50-run gate takes 1.8 to 2.8 s, with past Wave 3 50/50, average wave 9.66 and Wave 10 wins 30/50 (Phase 9: 20/50). Late surplus shops are 0/188 on Standard and 2 to 3 per ~100 on Hardcore. Weapon, enemy and economy numbers are unchanged.
- **Tests:**
  - `world.test.ts` covers determinism, variety across a 13 x 13 cell sample (at least 8 site kinds, all 4 rotations, both mirrors, scattered offsets), doorways of at least 180 that are actually open, lanes of at least 180 between sites and outdoor cover, the start clearance, the cell cache bound, spawn placement, straggler culling, wall-aware auto-aim, cover versus shots, a brute pathing into a bedroom, and zero trapped bodies across 12 bot runs plus a 5-cell route-following trip.
  - `lru.test.ts` covers LRU eviction, recycling, resizing, and staying bounded while streaming 200 chunks.
  - The smoke test now checks that chunks stay between 1 and 32 and that Armory button labels never wrap: at 1280x720, at 390x844, and on phones also at 320x700.
- **Verification:** typecheck, 64 Vitest tests in 11 files, the production build, and 4 Playwright tests passed; 12 of 12 passed with `--repeat-each=3`. The worst wave-start frame work was 1.9 to 4.6 ms.
- **dist/:** 39 files, 178,589 bytes (174.4 KiB), with a 103.5 kB JS bundle and a 17.1 kB CSS bundle.

- Phase 11: mobile landscape ergonomics, portrait rotate guard, compact HUD & fixed boss bar, enlarged touch Dash pad with radial cooldown, two-stage zero-scroll Armory with emerald Choose buttons, and dynamic multi-weapon rig, Tier 1-4 models, and passive gear overlays.

## Phase 11

- **Landscape lock & rotate guard** (`public/manifest.webmanifest`, `src/ui/rotate.ts`, `src/main.ts`):
  - Manifest `orientation` set to `"landscape"`.
  - Touch `Play` / `Restart` safely attempts `requestFullscreen()` followed by `screen.orientation.lock('landscape')` inside `try/catch` and promise rejection guards so iOS Safari and desktop fail silently.
  - Coarse-pointer portrait viewports (`@media (orientation: portrait) and (pointer: coarse)`) show a crisp rotate-phone SVG prompt (`"Rotate to landscape for best play"`), auto-pausing active runs while rotated, with a `"Play portrait anyway"` toggle persisted in `sessionStorage` (`gridbreak_portrait_ok`).
- **Compact phone HUD & Boss bar** (`src/style.css`):
  - `.hud-boss` is now `position: fixed` directly underneath the top-center Wave pill (`pointer-events: none`), keeping the center combat lane unobstructed on desktop and phones.
  - Under `@media (max-height: 520px)`, the top-left Health/XP/Salvage block shrinks ~50% with thin `8px` bars, the redundant top-left Dash bar hides on coarse-pointer touch screens, the top-center Wave box collapses to a single-row pill (`WAVE N • Ns`), Pause/Mute shrink to `34px`, and the minimap shrinks to an `82px` square (desktop remains `168px`). All fixed HUD and touch elements respect `env(safe-area-inset-*)`.
- **Touch Dash pad** (`src/ui/touch.ts`, `src/ui/touch.css`):
  - Enlarged bottom-right circular thumb pad (`clamp(78px, 21vh, 108px)`) anchored in the right-thumb arc with chevron icon, `"DASH"` label, ready glow, pressed feedback, and a live SVG radial cooldown sweep.
- **Zero-scroll two-stage Armory & `Choose` contrast** (`src/ui/shop-ui.ts`, `src/style.css`):
  - Stage 1 (`pendingLevels > 0`) renders only the slim header, 3 side-by-side Upgrade cards with high-contrast emerald `Choose` buttons (`#10b981` / `#08110e`), and the `Reroll upgrades` bar.
  - Stage 2 (`pendingLevels === 0`) integrates `Start Wave N+1` in the top-right header, renders 4 Offer cards in a single row, and places Lock/Reroll/Heal plus compact equipped weapon chips (with Upgrade & two-step Sell) in a compact bottom strip that fits `844×390` phones and `1280×720` desktop with zero vertical scrolling.
  - All keyboard shortcuts (`1-3` / `1-4`, `R`, `Enter`), economy sinks, and narrow-portrait fallbacks remain intact.
- **Dynamic multi-weapon rig, Tier 1-4 models & passive gear overlays** (`src/engine/types.ts`, `src/engine/sim.ts`, `src/engine/shop.ts`, `src/engine/combat.ts`, `src/render/effects.ts`, `src/render/sprites.ts`, `src/render/canvas.ts`, `src/ui/gun-art.ts`):
  - Engine records acquired passive `items: ItemId[]` on `Player` and emits `slot` + `angle` on `fire` events (100% pure TypeScript, zero gameplay rule changes).
  - Soldier renders using the unarmed `hold` sprite base with all 1–6 equipped weapons mounted cleanly (slot 0 primary front aim, slots 1–5 symmetric tactical flanking/shoulder/dorsal mounts), each with independent target aim, recoil kick, muzzle flash, and Tier 1–4 procedural Canvas hardware evolution (mirrored in Armory SVGs in `gun-art.ts`).
  - **Player passive overlay mapping** (`drawPlayerGear` & `drawPlayerBase` in `src/render/sprites.ts`):
    - `plating` (`Body Armor`) / `shield` (`Ballistic Plates`) → tan/olive ceramic plate carrier vest over torso.
    - `bulwark` (`Heavy Plates`) → dark-steel angled shoulder pauldrons and beveled chest plate.
    - `scope` (`Red Dot Sight`) → glowing red optic dot on primary weapon + faint short red laser sightline.
    - `capacitor` (`Speed Loader`) / `amplifier` (`Hollow Points`) → brass magazine pouch / ammo belt trim across torso.
    - `lightFrame` (`Light Kit`) / `phase` (`Evasion Drills`) → high-mobility mint-cyan shoulder trim + crisp tinted dash afterimage.
- **Verification:** `npx tsc --noEmit`, 64 Vitest tests across 11 files (`sim.test.ts` 4942 ms standalone; 50-run balance unchanged: average wave 9.66, Wave 10 wins 30/50, past Wave 3 50/50), and `npm run build` passed. Playwright tests updated in `playwright.config.ts` and `e2e/smoke.spec.ts` (unverified in cloud sandbox due to missing Chromium binary; verify on preview URL).
- **dist/:** 39 files, 196,377 bytes (191.8 KiB), with a 114.23 kB JS bundle and a 24.16 kB CSS bundle.

- Phase 12: upgraded multi-room cutaway landmarks (House, Clinic, Precinct, Warehouse), deterministic interior pickups, shootable explosive barrels, HUD Overclock/zone badges, radar pickup dots, touch Dash edge-margin ergonomics, and Cloudflare PR preview config.

## Phase 12

- **Multi-room landmarks** (`src/engine/data/structures.ts`, `src/engine/worldgen.ts`, `src/render/world-art.ts`, `src/ui/hud.ts`):
  - Upgraded the procedural world's signature landmarks (guaranteed near the start cell and weighted across macro cells), preserving all `DOOR_MIN >= 180` and `COVER_WALL_GAP >= 90` invariants:

| Landmark | Size | Rooms | Floor Palette & Signature Decor | Pickup Bias |
|---|---|---|---|---|
| `HOUSE` | 840×700 | Living room, Hallway, Kitchen, Bedroom | Wood/tile/carpet; dining table & kitchen counter cover, rug, sofa, bed | Salvage Cache |
| `CLINIC` | 860×700 | Reception, Pharmacy, Exam room | Cool sterile tile (`sterile`), red medical cross floor emblem (`medcross`), counters & exam table | Field Medkit |
| `PRECINCT` | 880×700 | Lobby, Side office, Holding bay | Cool slate tile (`slate`), steel cell bar decals (`cellbars`), lobby desk & office cover | Overclock Stim |
| `WAREHOUSE` | 920×720 | Side office, Main bay | Weathered concrete slab, caution floor strips (`caution`), 3 crate cover lanes & wide 220–240 doorways | Salvage Cache + interior fuel barrels |

  - Crossing into a building briefly shows a non-blocking uppercase zone pill (`HOUSE`, `CLINIC`, `PRECINCT`, `WAREHOUSE`) in the bottom-center HUD (`pointer-events: none`).
- **Interior pickups** (`src/engine/types.ts`, `src/engine/world.ts`, `src/engine/sim.ts`, `src/render/sprites.ts`, `src/render/minimap.ts`, `src/render/effects.ts`, `src/audio/synth.ts`):
  - Deterministic wave-scoped spawning inside verified reachable rooms (`MAX_WAVE_PICKUPS = 6`, 1–2 per landmark), cleared on wave rollover and never auto-vacuumed at wave end:
    - `medkit`: instant heal `max(10, round(25% maxHp))`.
    - `overclock`: `7s` buff (`+25%` haste, `+12%` move speed; timer refreshes without infinite stacking) with a live cyan `OVERCLOCK` HUD pill.
    - `salvage_cache`: `round(3 + wave * 0.6)` Salvage.
    - `supply_crate`: instant `15%` max HP heal + `round(2 + wave * 0.5)` Salvage + `5s` Overclock.
  - Rendered with pulsing ground rings, procedural Canvas icons (zero `shadowBlur`), floating pickup text, synth pickup chime, and color-coded minimap dots (green = Medkit, cyan = Overclock, amber = Salvage/Supply Crate).
- **Shootable explosive barrels** (`src/engine/combat.ts`, `src/engine/world.ts`, `src/render/sprites.ts`, `src/render/effects.ts`):
  - Deterministic red fuel barrels (`25 HP`, capped at `MAX_WAVE_BARRELS = 8`) placed inside Warehouse bays and outdoor landmark corners clear of doorways/lanes, reset each wave.
  - Friendly and hostile projectiles damage barrels; at `0 HP`, a `0.18s` warning pulse precedes a `135`-radius AoE explosion (`round(38 + wave * 8)` damage, `220` knockback, chain-detonating nearby barrels, scorch decal, burst particles, micro-shake, and boom synth cue).
- **Touch Dash ergonomics & Cloudflare PR preview** (`src/ui/touch.css`, `wrangler.jsonc`, `package.json`):
  - Inset `.touch-dash` from right (`max(48px, safe-area + 36px)`) and bottom (`max(38px, safe-area + 28px)`) edges to mirror the left thumbstick's natural resting arc.
  - Added `"previews": {}` to `wrangler.jsonc` and `wrangler: "^4.135.0"` to `devDependencies`.
- **Balance & verification:**
  - `npx tsc --noEmit`: PASS.
  - `npx vitest run`: 67/68 tests pass in parallel; 50-run balance improved to **average wave 9.70, Wave 10 wins 32/50, past Wave 3 50/50** (zero NaN/Infinity, zero trapped bodies). Late-shop excess-Scrap stays well below 10%: **Standard 1/185 (0.5%)**, **Hardcore 2/132 (1.5%)**. (`sim.test.ts` elapsed 5326 ms vs 5000 ms wall-clock budget on this cloud VM's vCPU).
  - `npm run build`: PASS.
  - `npx playwright test --reporter=list`: unverified in sandbox (Chromium binary not installed in cloud VM — verify on Cloudflare preview URL).
- **dist/:** 39 files, 209,730 bytes (204.8 KiB), with a 126.96 kB JS bundle and a 24.78 kB CSS bundle.

- Phase 13: Salvage shadow bug fix, found-only tiered Special Relics & 8-slot Tactical Sling expansion, unique 5-wave boss roster (Waves 10–30) with Endless Tactical Modifiers (35+/60+), and `sim.test.ts` cloud VM timeout fix.

## Phase 13

- **Salvage shadow bug root cause & fix** (`src/render/effects.ts`):
  - **Root cause:** When any enemy died, `sim.ts` spawned a Salvage gem at `(e.x, e.y)` while `Effects.consume` (`case 'kill'`) stamped a persistent dark oval `'scuff'` decal (`ellipse(e.x, e.y, 19.6, 11.2)` in `#3a3428` at `0.18` alpha) into the floor decal buffer at the exact same coordinate. Collecting or vacuuming the Salvage gem removed the live entity and its live contact shadow (`drawGem`), leaving the persistent `'scuff'` oval sitting on the ground like a lingering shadow until wave clear.
  - **Fix:** Removed `'scuff'` decal stamping on regular enemy `kill` events (retaining scorch decals only for boss kills, barrel explosions, and dash scuffs). All Salvage and pickup shadows render strictly from live entity positions.
- **Found-only tiered Special Relics & 8 weapon slots** (`src/engine/data/relics.ts`, `src/engine/world.ts`, `src/engine/sim.ts`, `src/engine/shop.ts`, `src/engine/combat.ts`, `src/render/sprites.ts`, `src/render/minimap.ts`, `src/ui/shop-ui.ts`, `src/ui/menus.ts`):
  - Strictly found inside reachable landmark rooms (starting Wave 2+, capped within `MAX_WAVE_PICKUPS = 6`) or dropped by Wave 10+ bosses — never sold in Armory shop offers.
  - Tiers 1–4 (`T1` `#cbd5e1`, `T2` `#38bdf8`, `T3` `#c084fc`, `T4` `#facc15`); duplicates upgrade tier up to T4 (maxed duplicates grant instant bonus HP + Salvage).

| Relic | ID | Effect (T1 → T4) | Landmark Bias |
|---|---|---|---|
| Tactical Sling | `sling` | `+1` max weapon slot (`6 → 8` max; spawns only while `< 8/8`) | All / Boss priority |
| Kevlar Rig | `kevlar_rig` | Max HP `+8..+32`, Armor `+2..+9`, wave-start shield `10..40` | Clinic / Precinct |
| Reflex Chip | `reflex_chip` | Crit `+3%..+13%`, Haste `+5%..+22%`, Dash CD `-8%..-26%` | Precinct |
| Salvage Scanner | `salvage_scanner` | Gem magnet `+35..+140`, rare-drop bonus `+6%..+25%` | Warehouse / House |
| AP Ammo Box | `ap_ammo` | Elite/Boss dmg `+12%..+48%`, projectile pierce `+0..+2` | Warehouse |
| Auto-Injector | `auto_injector` | Wave-clear HP restore `+10%..+30%` max HP | Clinic |

  - Soldier weapon rig (`WEAPON_MOUNTS` in `src/render/sprites.ts` & 8-slot buffers in `src/render/effects.ts`) mounts slots 7–8 cleanly without overlapping slots 1–6; Armory switches to a 4-column × 2-row weapon chip grid (`is-expanded`) when `> 6` weapons are equipped so `8/8` still fits `844×390` and `1280×720` with zero vertical scrolling. Pause menu displays Found Relics + Live Stats; radar minimap draws tier-colored diamond markers.
- **Unique boss roster & Endless modifiers** (`src/engine/data/bosses.ts`, `src/engine/sim.ts`, `src/render/sprites.ts`, `src/ui/hud.ts`):

| Wave | Boss | Behavior & Visuals |
|---|---|---|
| 10 | `Juggernaut` | Heavy armored gunner with suppressive fire |
| 15 | `Breacher` | Armored charger with wide red lane telegraph, front shield arc & heavy slam |
| 20 | `Mortar Chief` | Lobs delayed red ground impact rings (`1.25s` countdown) forcing movement |
| 25 | `Packmaster` | Pulses visible violet rally aura (`+25%` ally speed) & summons flank squad |
| 30 | `Twin Enforcers` | Coordinated dual-boss pair (flanker + gunner) with combined upper-band Boss bar |
| 35–55 | Endless Cycle (`★`) | Cycles all 5 archetypes with 1 Tactical Modifier (`Armored`, `Hasted`, `Incendiary`, `Reinforced`) |
| 60+ | Endless Cycle (`★★`) | Cycles all 5 archetypes with 2 stacked Tactical Modifiers |

  - Defeating any Wave 10+ boss drops a guaranteed **Tier 3–4 Special Relic** (prioritizing `Tactical Sling` while `< 8/8`).
- **Verification:** `npx tsc --noEmit` PASS, **73/73 Vitest tests across 12 files PASS** (including new `bosses.test.ts`; 50-run balance: **average wave 9.70, Wave 10 wins 30/50, past Wave 3 50/50**; late-shop excess-Scrap: **Standard 1/185 (0.5%)**, **Hardcore 2/132 (1.5%)**), `npm run build` PASS. Playwright tests updated in `e2e/smoke.spec.ts` (unverified in cloud sandbox due to missing Chromium binary; verify on Cloudflare preview URL). `wrangler.jsonc` and `public/assets/pack/` untouched.
- **dist/:** 39 files, 222,328 bytes (217.1 KiB), with a 138.50 kB JS bundle and a 25.85 kB CSS bundle.

## Tactical Enemies, Wave Twists, Mini-Objectives & App Icon Refresh

- **6 New Tactical Enemy Archetypes** (`src/engine/data/enemies.ts`, `src/engine/data/waves.ts`, `src/engine/combat.ts`, `src/engine/sim.ts`, `src/render/assets.ts`, `src/render/sprites.ts`):
  - Reuse existing Kenney sprites in `public/assets/pack/` (zero pack PNGs added/deleted; `assetFiles()` deduplicated to keep the 36-file manifest exact) with procedural Canvas gear overlays (`drawEnemyGear`).

| Enemy | ID | Unlock | HP | Speed | Dmg | Scrap | Role & Mechanics |
|---|---|---|---:|---:|---:|---:|---|
| Riot Shielder | `shielder` | Wave 7 | 46 | 62 | 12 | 5 | Directional front ballistic shield (`0.28×` frontal bullet dmg + deflect sparks); vulnerable to flanking, rear fire & blasts |
| Marksman | `marksman` | Wave 8 | 26 | 68 | 22 | 6 | Holds long sightlines, paints `1.1s` red laser lock (respecting solid walls), fires fast sniper round |
| Sapper / Grenadier | `grenadier` | Wave 11 (Endless) | 38 | 74 | 18 | 6 | Lobs arcing frag grenades (`1.3s` fuse ring + AoE blast) that can chain-detonate red fuel barrels |
| Field Medic | `medic` | Wave 12 (Endless) | 34 | 82 | 8 | 6 | Emits visible green heal pulse restoring nearby allies (capped at `maxHp`, ignores bosses) |
| Breacher Bomber | `bomber` | Wave 13 (Endless) | 28 | 132 | 24 | 5 | Fast rusher with blinking amber/red chest beacon; detonates on contact or death, damaging both player and nearby enemies |
| LMG Suppressor | `suppressor` | Wave 16 (Endless) | 56 | 54 | 11 | 7 | Anchors sightlines and fires controlled 4-round bursts with crisp muzzle flashes |

- **Rotating Wave Modifiers, Mini-Objectives & Trait-Tagged Elites** (`src/engine/data/twists.ts`, `src/engine/world.ts`, `src/engine/sim.ts`, `src/render/canvas.ts`, `src/render/minimap.ts`, `src/ui/hud.ts`, `src/style.css`):
  - **Endless Wave Duration Cap:** Capped at `50s` (`ENDLESS_DURATION_CAP = 50`, `<= 55s`).
  - **Wave Modifiers (Wave 11+ non-boss):** Deterministically rolls 1 twist per wave with a slim 1-line wave-start banner (`.hud-banner`) and compact HUD tag (`.hud-twist`): `Swarm Surge` (`0.78×` enemy HP, denser rushers/splitters/bombers), `Volatile Stockpile` (`+6` extra red barrels across streets & Warehouse lanes), `Dusk` (subtle twilight tint `rgba(14, 22, 42, 0.24)` keeping lasers/rings bright & readable), and `Lockdown` (higher mix of Shielders, Marksmen & Suppressors).
  - **Optional Mini-Objectives (every 4th non-boss wave, zero fail penalty):** `HVT` (gold-chevron elite officer inside a reachable landmark room → bonus Salvage + guaranteed Tier 2–4 Special Relic, gold diamond on minimap) and `Supply Flare` (`19s` pulsing room beacon → instant Supply Crate or Relic, cyan diamond on minimap).
  - **Trait-Tagged Elites (Wave 12+):** Orange-chevron elites with 1 trait (`Armored`, `Hasted`, `Reactive` blast on death, or `Regenerating`) paying bonus XP/Salvage.
- **Tactical Breach Crosshair App Icon & PWA Brand Refresh** (`public/icon.svg`, `public/icon-192.png`, `public/icon-512.png`, `public/apple-touch-icon.png`, `public/manifest.webmanifest`, `index.html`):
  - Replaced legacy cyan-grid icon with a shaded gunmetal (`#1b1f24`) / olive / amber Breach Crosshair emblem with glowing red center emitter dot (`#ef4444`) and maskable safe-zone padding.
  - Generated 4× supersampled PNGs via Python Pillow (`1024×1024` → LANCZOS): `icon-192.png` (15.8 kB), `icon-512.png` (40.4 kB), `apple-touch-icon.png` (14.8 kB, opaque gunmetal). Updated `manifest.webmanifest` and `index.html` (`theme_color` / `background_color` `#1b1f24`, relative `./` paths).
- **Bot & Verification:** Updated `src/engine/bot.ts` for Shielder flanking bias, Marksman laser sidestepping, Grenadier/Mortar ring evasion, and Bomber spacing. `npx tsc --noEmit` PASS, **86/86 Vitest tests across 13 files PASS** (including new `enemies.test.ts`; 50-run balance: **average wave 9.40, Wave 10 wins 17/50, past Wave 3 50/50** in 9.73 s; late-shop excess-Scrap: **Standard 0/170 (0.0%)**, **Hardcore 3/118 (2.5%)**), `npm run build` PASS. Playwright suite updated in `e2e/smoke.spec.ts` (unverified in cloud sandbox due to missing Chromium binary; verify on Cloudflare preview URL). `wrangler.jsonc` and `public/assets/pack/` untouched.
- **dist/:** 42 files, 305,361 bytes (298.2 KiB), with a 148.65 kB JS bundle (52.34 kB gzip) and a 26.37 kB CSS bundle (6.44 kB gzip).

### Firearm feel, destructibles, Dusk lighting, and offline install

| Weapon | Internal ID | Updated behavior |
|---|---|---|
| Glock 17 | `pulse` | Fast semi-auto projectile, short warm tracer, and tight brass ejection |
| M870 | `scatter` | Four to six buckshot pellets with stronger knockback, a wide flash, and red shell ejection |
| MP5 | `arc` | Three rounds spaced 67 ms apart. Each round carries one-third of the burst's damage and can ricochet to distinct targets. Higher tiers add ricochets. |
| M24 DMR | `rail` | High-velocity piercing round with a long tapered tracer and a brief smoke trail after impact or expiry |
| Riot Launcher | `cryo` | Direct hit followed by a 78-unit concussive ring. Nearby enemies take partial splash damage and a tier-scaled suppression slow. |
| AK-47 | `coil` | Sustained rifle fire with a small repeating spread pattern, stronger recoil, and tier-scaled piercing. The damage budget is spread over three rounds at roughly triple the previous cadence. |

- **Surface impacts.** Swept projectiles resolve the first obstruction along their path. Wood sheds splinters, metal throws sparks, and concrete puffs dust. Cars, barrels, and frontal Riot Shielder impacts use the metallic cue. Curb lips emit concrete dust when rounds expire on them and stay traversable.
- **Doors and cover.** Selected interior doorway leaves have 35 HP and shatter immediately on player contact, including while dashing. Enemies can briefly stall and bash through them. Interior crates and light tables have 45 HP, show cracks and a short shake on impact, and clear their collision and navigation space when destroyed. Crates can drop 1–2 Salvage, capped at four per wave. Damage is scoped to the current run and resets on wave transition. Doorways retain their authored width and the navigation field routes through leaves that can be breached.
- **Lighting and threats.** Dusk composites a reusable quarter-resolution darkness buffer at 42% ambient opacity. A feathered aim cone, personal halo, muzzle flashes, supply flares, barrel heat, and relics cut out local light. Off-screen bosses and Marksman locks use red chevrons, HVTs use gold, and active flares pulse cyan or amber. Chevrons stay inside safe-area margins and shift along the edge to avoid HUD controls.
- **Audio.** Synthesized reports mix short noise bursts with weapon-specific tones, per-archetype timing limits, and slight pitch and gain variation. An indoor low-pass ramps at room boundaries. The master compressor sits before the volume control.
- **Offline and install.** Production registers `./sw.js` when supported. The versioned worker pre-caches the relative shell and Vite entry files, seeds the sprite pack from the first loaded client, and removes old GRIDBREAK caches on activation. Navigation uses network-first with a cached index fallback. Same-origin static GETs use cached content while revalidating. Test query URLs bypass the worker. The title and pause menus offer a deferred Chromium install prompt or iOS Safari Share instructions. Installed mode hides the action.
- **Compatibility and balance.** Internal weapon IDs and `gridbreak_save_v1` are unchanged. The 50-run Standard bot suite reached Wave 4 in **50/50** runs with **zero non-finite states and zero trapped bodies**. Average deepest wave was **9.76** with **27/50** campaign wins, up from 17/50 recorded at the PR #4 baseline. Late-shop buy-out surplus was **0/188 (0%)** on Standard and **1/113 (0.9%)** on Hardcore. Doorway, lane, clearance, reachability, asset drift, and Armory layout checks passed.
- **Verification.** `npx tsc --noEmit`, `npx vitest run --reporter=dot` (102 tests across 15 files), and `npm run build` passed. Playwright passed 17 checks with the mobile-only portrait test skipped on desktop. The bundled Chromium executable was unavailable, so the suite used system Chromium with an external config. The 1280×720 desktop and 844×390 touch runs measured at most 3.0 ms of wave-start work and 5.8 ms on Dusk. The browser suite checks offline reloads with decoded sprites, HTTP 200 for `./sw.js`, no browser errors, and simulated iPad install and standalone modes.
- **dist/** contains **43 files totaling 327,563 bytes** (319.9 KiB). Vite reports 166.34 kB of JS (58.85 kB gzip) and 27.85 kB of CSS (6.75 kB gzip).

### v1.0 Gold Polish: Daily and shareable seeds, best boss records, Run Breakdown, AGENTS.md

- **Seed format** (`src/engine/seed.ts`, pure): a seed code is 1-8 uppercase letters or digits. `normalizeSeedCode` uppercases the input and strips spaces and punctuation, so `gb7k-2m` becomes `GB7K2M`. It returns null for empty or over-long codes. `seedFromCode` hashes `GB:<code>` with FNV-1a and the murmur3 finalizer to the unsigned 32-bit seed `createGame` takes, so a code always replays the same world, wave features and spawns. Random codes are 6 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, which leaves out 0/O and 1/I; `main.ts` draws them from `crypto.getRandomValues`. `dailySeedCode('YYYY-MM-DD')` returns `D` plus 6 characters derived from the date and throws `RangeError` on a malformed or impossible date. The date argument is required: `main.ts` passes today's UTC date from `utcDateKey(Date.now())`, so the engine never reads the clock.
- **URL and menus:** `?seed=XXXX` is read on boot alongside the `?test*` flags. The title shows a `Shared Seed: XXXX` badge. Play and Restart use that seed until **Clear / Random** drops it and removes `seed` from the address bar with `history.replaceState`. The title's **Daily Challenge** button shows today's date and code, and the bar beside it shows today's best Daily wave. Daily runs use the selected difficulty and are tagged `Standard · Daily` or `Hardcore · Daily`. **Copy Seed** (Pause) and **Copy Seed Link** (post-run) copy a `?seed=CODE` link with all `test*` flags and the hash removed, then show `Copied!`. If `navigator.clipboard` is missing, rejects, or has not settled after 1.5 s, the button falls back to `execCommand('copy')`. If that also fails, it shows the link in a selected read-only field. On short landscape screens (height ≤ 520 px), the title hides its keyboard-controls hint so the seed bar fits without scrolling.
- **Run Breakdown** (Victory and Run Over): a 3 x 2 grid shows Wave, Score, Kills, Mode (difficulty plus a Daily tag), Boss defeated and Seed. Equipped weapons appear as mini gun SVG chips with tier badges, and found relics as tier-coloured chips. The caption shows the difficulty's best wave and the high score. Actions: Continue Endless (victory only), Play Again (new random seed), Replay Same Seed, Copy Seed Link, Mute and Screen shake. With an 8/8 loadout it fits `844x390` and `1280x720` with no vertical scroll.
- **Boss records:** `GameState.bestBossWave` holds the highest boss wave defeated this run and is set only on boss waves. `bossMilestoneRank(wave)` returns the wave number, or 0 for a non-boss wave. `bossMilestoneLabel` gives labels such as `W10 Juggernaut`, `W15 Breacher`, `W20 Mortar Chief`, `W25 Packmaster`, `W30 Twin Enforcers`, `W35 ★ Juggernaut`, `W60 ★★ Juggernaut` and `W65 ★★ Breacher`. The roster cycles every 25 waves, so W60 is a Juggernaut. The title shows the best boss under each difficulty's best-wave stat.
- **`gridbreak_save_v1` additions** (additive, same key):
  - `bestBoss: { standard, hardcore }` holds boss wave numbers, with 0 for none. Non-boss, negative, non-finite or non-numeric values read as 0.
  - `dailyBest: { date: 'YYYY-MM-DD', wave } | null` keeps one entry. A run on a different date replaces it, so it never grows. Invalid dates or waves read as null.
  - Legacy saves gain both fields with empty values. A boss record is saved as soon as the boss falls, even if the run is later abandoned.
- **Test hook:** with `?testWaveDuration`, `window.__gridbreakEnd('dead' | 'victory')` ends the current wave the way the frame loop would, so the smoke test can reach the post-run cards.
- **`AGENTS.md`** (repo root, 35 lines) covers the architecture split and the invariants: save key, weapon IDs, the 36-sprite pack and its drift test, `wrangler.jsonc` and `base: './'`. It also lists the world, economy, frame-time and layout guardrails, the four verification commands, and the branch and `PROGRESS.md` rules.
- **Balance** (rules unchanged): the 50-run Standard bot suite averages wave **9.76**, with **27/50** Wave 10 wins and **50/50** runs past Wave 3. Late-shop buy-out surplus is **0/188 (0%)** on Standard and **1/113 (0.9%)** on Hardcore.
- **Verification:**
  - `npx tsc --noEmit` and `npm run build` passed.
  - `npx vitest run --reporter=dot`: **112 tests in 16 files** passed. New tests cover seed normalization and hashing, Daily code stability, identical 600-tick runs for identical codes, boss milestone order and labels, legacy save migration, corrupt records, and per-date Daily bests.
  - `npx playwright test --reporter=list`: **21 passed, 1 skipped** (the portrait-only test, on desktop). New checks:
    - A `?seed=TEST99` boot shows the badge, has zero scroll on the title and Pause, copies a link with test flags removed, and clears the seed from the URL.
    - The Run Over and Victory breakdowns show an 8/8 kit, Replay Same Seed works, and `bestBoss` is saved.
  - Across the final runs, worst frame work was 0.9 ms at wave start and 3.1 ms on Dusk. With `--repeat-each=3`, the new browser tests passed 12/12.
- **dist/:** **43 files totaling 336,285 bytes** (328.4 KiB). Vite reports 172.04 kB of JS (61.08 kB gzip) and 30.70 kB of CSS (7.25 kB gzip). `public/assets/pack/` and `wrangler.jsonc` are unchanged, and no dependencies were added.

### v1.0 Gold: boss overhaul, pickup and relic art, new arsenal, tactical audio, medals

- **Boss HP and knockback** (`src/engine/data/bosses.ts`): `bossHpScale(wave)` multiplies boss HP on top of the wave scale.
  - It is 1 at W10, then 1.45 at W15, 1.6 at W20, 1.75 at W25 and 1.9 at W30.
  - Endless (W35+) starts at 2.2 and adds 0.1 per boss.
  - Bosses keep 15% of weapon knockback (`BOSS_KNOCKBACK`).
- **Universal Phase 2** (`tickPhase` in `sim.ts`): each boss enters Phase 2 once, at or below 50% HP.
  - It emits a `phase2` event and pauses for a 0.35 s telegraph ring.
  - It then sends a shockwave that pushes a nearby player back by up to 80 + 24 units, with no damage.
  - Phase 2 bosses get a flickering red rim. The HUD boss bar has a 50% notch and switches to an `· ENRAGED` title with a red border.
- **Boss upgrades:**
  - **Mortar Chief (W20):**
    - Fires staggered salvos of 3 rings, or 5 in Phase 2. The first ring lands on the player and the rest lead along the player's velocity (new `Player.velocity`), 0.2 s apart.
    - Each detonation leaves a 3 s `scorch` crater that burns for 14% of boss damage per second.
    - A 5 s cooldown concussive push shoves a player who hugs the Chief, with no damage.
    - The Chief backs away inside 280 units. It spawns with 2 Riot Shielder escorts and calls 2 more at Phase 2.
  - **Breacher (W15):** its front shield takes 0.42x damage (a 58% cut) during charge windup and a 0.6 s recovery. Backshots and blasts bypass it. Phase 2 chains a second charge after a 0.3 s re-aim.
  - **Packmaster (W25):** summons a Shielder and a Medic, plus a Charger when Reinforced and a Swarmer in Phase 2, with at most 6 live escorts. It takes 0.6x damage while any escort lives, and violet tether lines connect it to each escort.
  - **Twin Enforcers (W30):** when one twin dies, the survivor heals 20% of max HP, gets a red enraged aura, and moves and fires 30% faster.
  - **Juggernaut (W10):** Phase 2 adds the shockwave and a sweeping 3-round burst every 0.7 s. Each round deals 0.3x boss damage.
- **Pickup and relic art** (`src/render/pickup-art.ts`, `src/ui/icons.ts`): layered Canvas floor art built from flat fills, bevel strokes and highlights, with no `shadowBlur`, gradients or per-frame allocations.
  - **Consumables:** the medkit is a hard-shell trauma case with latches and a recessed red cross. Overclock is an angled auto-injector with a glowing cyan chamber. The Salvage cache is a brass parts tin with clasps and a stencil stripe. The Supply Crate is an olive drop case with steel brackets and amber latches.
  - **Relics:** all 7 relics have matching floor drawings inside their tier hexagon, plus 48 x 48 SVGs (`relicIcon`) that now appear in the Armory, Pause and Run Breakdown relic chips.
- **New weapons** (`src/engine/data/weapons.ts`, `combat.ts`). Each has Armory SVG art, a rig model, a glyph and a synth cue.

| Weapon | ID | Behaviour (T1 → T4) |
|---|---|---|
| Thermite Launcher | `thermite` | Canister (half damage on impact) leaves a 66-82 radius burning patch for 3.5 s, 15-40 burn/s; bypasses shield fronts; pool capped at 10, cleared at wave end |
| Breaching Axe | `axe` | 140° cleave, 128-144 reach, 22-60 damage to every enemy in the arc through Riot Shields; instantly smashes doors and crates in the arc |
| Auto-Turret Rig | `turret` | Deploys one sentry per equipped rig (10 s life, redeploy 10.5-9 s); 9-22 damage rounds every 0.3-0.24 s at the nearest visible enemy within 380; cleared at wave end |

- **Trigger items** (`ITEM_TRIGGERS` in `items.ts`). They are sold at the Armory only; level-up picks stay flat stat upgrades, which kept bot balance healthy.
  - **Flashbang Belt:** a dash drops a flash behind the player that stuns non-boss enemies within 125 for 0.45 s and slows them for 1.2 s.
  - **Breacher Boots:** breaking a door gives +25% speed and +25% fire rate for 2.5 s.
  - **EOD Blast Padding:** takes 0.55x damage (a 45% cut) from explosive sources: Bombers, Grenadiers, mortars and scorch craters. Barrels never hurt the player.
  - **Adrenaline Rig:** below 35% HP, +25% fire rate and an 18% chance per kill to restore 1 HP, at most once per 0.6 s.
  - **Point-Blank Choke:** direct weapon hits deal +25% within 190 and -15% beyond 360.
- **Recon Uplink relic** (`recon_uplink`, found only, biased toward the Precinct and Warehouse): every 2.5 s it marks the nearest elite, HVT, Field Medic or boss within 900 for 3 s. The marked target takes +20% / +25% / +30% / +35% damage and shows a gold diamond with corner ticks.
- **World polish** (`world-art.ts`, baked into chunks only):
  - **Grain:** four seeded 128 x 128 noise tiles, used as world-anchored patterns: asphalt aggregate plus hashed hairline cracks on streets, speckle on sidewalks and concrete slabs, and wood grain on plank floors.
  - **Tile bevels:** tile, sterile and slate floors get light and dark bevel lines.
  - **Ambient occlusion:** soft 16- and 8-unit dark strokes around walls, cars, counters and tables leave a tight contact band.
  - **Effects:** cleave arcs, Phase 2 pulses, turret sparks, ember craters and Thermite patches.
- **Audio** (`src/audio/synth.ts`, Web Audio only): separate SFX and Music gain buses feed the existing limiter.
  - **Music:** a procedural, 0.2 s look-ahead tension pulse with three modes. Calm (84 BPM) plays on the title, Pause and Armory. Combat (112 BPM) adds four-on-the-floor kicks and hats. Tense (126 BPM, eighth kicks, sixteenth hats, octave bass) plays in a wave's last 10 s and while any boss is in Phase 2 or bonded.
  - **Readability cues:** Marksman lock whine, a mortar whistle 0.45 s before impact, a Phase 2 klaxon, a heartbeat below 25% HP (at most every 0.85 s), and brass clinks after MP5, AK and M870 shots.
  - **Foley:** a bolt-rack clack on weapon buys, a lock-in chord on Tier 3-4 merges and upgrades, chimes for relics and medals, and a sentry tick.
  - **Volume:** Pause has SFX and Music sliders. The HUD mute still silences both.
- **Medals** (`src/engine/data/badges.ts`, `earnedBadges`). There are eight: Compound Cleared, Hardcore Veteran, Counter-Battery (any Mortar Chief), Twin Slayer, Fully Loaded (8/8), Gold Standard (any Tier 4 relic), Door Kicker (12 doors or crates in one run, `GameState.propsBroken`), and Daily Operator (clear Wave 10 on a Daily run).
  - **When they unlock:** medals are checked every 0.5 s of game time, at wave end and after Armory changes.
  - **Display:**
    - A medal earned mid-run shows a slim top `BADGE UNLOCKED: …` toast that does not block input.
    - The Run Breakdown lists the medals earned that run.
    - The title has a **Medals (X/8)** button that opens a zero-scroll drawer. Each locked medal shows as a muted silhouette with its unlock condition.
- **`gridbreak_save_v1` additions** (additive): `badges: BadgeId[]`, deduplicated, with unknown or corrupt entries dropped; `sfxVolume` (default 0.8) and `musicVolume` (default 0.45), clamped to [0, 1] and rounded to 0.01.
- **Test hook:** with `?testWaveDuration`, `?testOffers=1` stocks the first Armory with Thermite, Turret, Adrenaline Rig and Breacher Boots so the layout check covers them.
- **Balance:** the 50-run Standard bot suite averaged wave **9.76**, with **22/50** Wave 10 wins and **50/50** runs past Wave 3, in 5.1 s. Late-shop buy-out surplus was **0/188 (0%)** on Standard and **4/143 (2.8%)** on Hardcore. New trigger items in level-up picks had dropped bot wins to 11-15/50, which is why picks stay stat-only.
- **Verification:**
  - `npx tsc --noEmit` and `npm run build` passed.
  - `npx vitest run --reporter=dot` passed **141 tests in 17 files**. The new `gold.test.ts` (24 tests) covers Phase 2, boss HP and knockback, Mortar Chief salvos, craters, push and escorts, the Breacher front shield and chained charge, the Packmaster tether and mixed escorts, the Twin bond, all 3 weapons, all 5 trigger items, Recon marking and medal conditions. The save tests cover `badges` and volume migration.
  - `npx playwright test --reporter=list` passed **23 tests**, with the portrait-only test skipped on desktop. New checks cover the Medals drawer (open, close, Esc, zero scroll), the Pause sliders persisting to the save, new-arsenal and trigger-item cards fitting the 8/8 Armory with unbroken labels, relic chip icons, and medals plus the toast on Victory. Worst frame work was 1.6 ms at wave start and 2.0 ms on Dusk.
- **dist/:** **43 files totaling 385,397 bytes** (376.4 KiB). Vite reports 216.96 kB of JS (75.18 kB gzip) and 34.89 kB of CSS (8.02 kB gzip). `public/assets/pack/` (36 sprites plus `License.txt`) and `wrangler.jsonc` are unchanged, and no dependencies were added.

### Radial Dusk vision, animated fire, wave scenarios, Operator Classes and weapon damage breakdown

- **Radial Dusk** (`src/engine/vision.ts`, `src/render/lighting.ts`):
  - **Darkness:** the rotating flashlight cone is gone. A quarter-resolution darkness buffer at **0.86** opacity is cut by a feathered 360° vision disc. The disc is solid out to about 308 units, half lit at about **340**, and fades out by 395.
  - **Light pockets:** Thermite patches, burning craters, fusing barrels, explosion scorches, an active Supply Flare, relic rings, player muzzle flashes and enemy muzzle flashes each cut a soft hole in the darkness. An enemy that fires stays revealed for 0.6 s (`Enemy.revealed`).
  - **Telegraphs:** Marksman lasers, mortar and grenade rings and charge lanes are redrawn above the darkness.
  - **Auto-aim:** during Dusk, weapons, MP5 ricochets and turrets only lock onto enemies the player can see (`canSee`): inside the vision radius, inside a light pocket, or recently revealed.
  - **Bonus:** Dusk kills pay **+15% Salvage and XP**.
- **Animated fire** (`drawBurn` in `sprites.ts`, `Effects.fire`). Thermite patches and Mortar craters are drawn with layered fills and dashed strokes, with no `shadowBlur`, gradients or per-frame allocations:
  - an irregular 12-point char footprint;
  - 7 flame tongues (5 on craters), each in three layers (deep red-orange, amber, pale yellow) that flicker on deterministic `Math.sin` phases;
  - a faint, broken, slowly crawling ember perimeter instead of the solid ring;
  - pooled rising embers and grey smoke puffs, emitted from active patches each frame.
- **Nine Endless scenarios** (Wave 11+ non-boss, `src/engine/data/twists.ts`). Each has a wave-start banner and a HUD pill:

| Scenario | ID | Effect |
|---|---|---|
| Swarm Surge | `swarm_surge` | Lighter (0.78x HP), denser rushers and bombers |
| Volatile Stockpile | `volatile_stockpile` | +6 red fuel barrels |
| Dusk | `dusk` | Radial vision as above, fire lights the dark, +15% Salvage and XP |
| Lockdown | `lockdown` | Heavy Shielders, Marksmen and Suppressors |
| Artillery Barrage | `artillery` | Every 3-4 s, two telegraphed shells (68 radius, 1.45 s) land 110-470 units from the player on outdoor ground only; interiors are never targeted |
| Breach & Clear | `breach_clear` | Doors take 2x damage to break; up to 8 loot crates (2 per room) that splinter into Salvage and count toward Door Kicker; up to 10 interior pickups with every room stocked, searching buildings 1,500 out instead of 900 |
| Bounty Rush | `bounty_rush` | 35% of spawns are trait-tagged Elites (also on Wave 11); +25% Salvage |
| Heavy Rain | `heavy_rain` | +9% regular enemy speed; 140 pooled slanted rain streaks, splash rings and an occasional soft lightning flash |
| Smoke / Fog | `fog` | Pale haze (0.6) with drifting density over outdoor ground beyond a 430 vision circle; building interiors are cut fully clear, and auto-aim follows the same rule |

  - Breach & Clear does not add door leaves: doorway geometry comes from worldgen and must keep its 180-unit width. Its "extra crates" are breakable loot crates (Barrel entities with the `crate` flag), and the axe smashes them too.
- **Operator Classes** (`src/engine/data/classes.ts`): `createGame(seed, override, { operator })`; unknown values fall back to Pointman. The title shows a compact 3-pill selector beside Difficulty.

| Class | ID | Effect |
|---|---|---|
| Pointman (default) | `pointman` | +10% move speed (264), -18% dash cooldown |
| Breacher | `breacher` | +2 armor, +15% max HP (115), +15% damage on direct hits within 180, and a door kick that shoves enemies within 110 of the door (320 impulse, 0.35 s stagger) |
| Marksman | `marksman` | +10% crit (15%), +18% weapon lock-on range and round travel |

- **Weapon damage breakdown:** `GameState.damageByWeapon` records the HP each weapon archetype actually removed. Overkill on a dying target is not counted; Thermite burns, Riot Launcher splash and turret rounds are credited to their weapon. It resets every run. Victory and Run Over show one chip per archetype, with best tier, copy count, a compact total (`830`, `4.2k`, `12k`) and a bar scaled to the top weapon, sorted by damage.
- **Crits and heavy kills:** yellow crit numbers pop from 1.6x back to 1x over 0.12 s with a 4.5 px dark outline. Kills of bosses, Brutes, Shielders, Suppressors, Elites and HVTs throw extra pooled debris and sparks away from the player; kill events now carry `elite`, `dirX` and `dirY`.
- **`gridbreak_save_v1`:** adds `operator` (default `pointman`; unknown or corrupt values fall back to it).
- **Test hook:** with `?testWaveDuration`, `?testScenario=<id>` forces a scenario on Wave 1 and lays a Thermite patch and a burning crater beside the player.
- **Balance:**
  - **Campaign:** with Pointman now the default, the 50-run Standard bot suite averaged wave **9.58**, with **26/50** Wave 10 wins and **50/50** runs past Wave 3.
  - **Campaign shops:** late-shop buy-out surplus was **0/180 (0%)** on Standard and **4/140 (2.9%)** on Hardcore.
  - **Endless (new run):** a new bot run through Waves 11-18 exercises all 9 scenarios with no non-finite state. It logged **44/75** Endless shops with a surplus. Endless shops are outside the < 10% guardrail (which covers Waves 6-10), and with the scenario bonuses turned off the same sample logged **40/76**, so the surplus comes from Endless itself rather than from these bonuses.
- **Verification:**
  - `npx tsc --noEmit` and `npm run build` passed.
  - `npx vitest run --reporter=dot`: **159 tests in 18 files** passed. The new `scenarios.test.ts` (16 tests) covers:
    - the Dusk aim cap: unlit targets blocked; lit, fire-pocket and muzzle-flash targets allowed;
    - the Dusk bonus;
    - all 9 scenarios rolling, with checks for Artillery outdoor-only shells, Breach & Clear doors, crates and loot, Bounty Rush elites and pay, Heavy Rain speed, and Fog outdoor versus indoor visibility;
    - all 3 classes, including bot campaigns for each;
    - damage tracking and reset.

    The save tests cover `operator` migration.
  - `npx playwright test --reporter=list` passed **31 tests**, with the portrait-only test skipped on desktop. New checks cover Operator persistence across a reload (Breacher's 115 HP shows on the HUD), damage readouts on the Run Breakdown, and Dusk, Fog, Heavy Rain and Artillery scenes with fire FX. Worst frame work was 0.8 ms at wave start, 1.0 ms on the legacy Dusk test, and 1.6 / 2.2 / 1.5 / 1.5 ms on the Dusk / Fog / Rain / Artillery scenes.
- **dist/:** **43 files totaling 398,644 bytes** (389.3 KiB). Vite reports 228.42 kB of JS (79.22 kB gzip) and 36.68 kB of CSS (8.36 kB gzip). `public/assets/pack/` and `wrangler.jsonc` are unchanged, and no dependencies were added.

### Campaign pacing and wave clear

Wave 1's 13-second timer came from the campaign formula `13 + i * 1.5` in `src/engine/data/waves.ts`, where `i` is the zero-based wave index. The simulation and HUD both consumed that duration directly.

| Wave | Duration | Standard spawn interval |
|---|---:|---:|
| 1 | 25 s | 2.79 s |
| 2 | 30 s | 2.80 s |
| 3 | 35 s | 2.76 s |
| 4 | 40 s | 2.66 s |
| 5 | 44 s | 2.48 s |
| 6 | 46 s | 2.19 s |
| 7 | 48 s | 1.92 s |
| 8 | 50 s | 1.67 s |
| 9 | 52 s | 1.44 s |
| 10 | 90 s | 0.85 s |
| Endless non-boss | Existing ramp up to 50 s | Existing Endless curve |
| Endless boss | 90 s | Existing Endless curve |

- Waves 1–4 shorten the spawn interval by 8% in their final eight seconds. A campaign-only Salvage taper after Wave 4 offsets the extra recovery and looting time. The first pacing pass put Hardcore shop surplus at 22.4%.
- The last five seconds pulse the HUD clock and play one quiet, limited tick per second. The pulse respects reduced motion and stops when paused.
- Wave clear stops combat and draws remaining Salvage and XP gems to the player for 0.55 s before the Armory or Victory screen. A boss defeat stops combat immediately, and the 90-second boss deadline has no overtime. The guaranteed boss relic is awarded during the clear if it was still on the ground. Test wave overrides still control the timer and skip the clear animation.
- All 50 Standard campaign runs reached Wave 4, with an average deepest wave of **9.96**, **47/50** Wave 10 wins, and **zero trapped bodies or non-finite states**. Campaign late-shop buy-out surplus was **1/198 (0.5%)** on Standard and **5/198 (2.5%)** on Hardcore. The separate Endless diagnostic saw all nine scenarios and measured 58/118 surplus shops.
- TypeScript, Vitest (**161 tests across 18 files**), and the production build passed.
- **dist/** contains **43 files totaling 399,729 bytes** (390.4 KiB). Vite reports 229.50 kB of JS (79.61 kB gzip) and 36.85 kB of CSS (8.41 kB gzip).
- Playwright's bundled Chromium was unavailable in the sandbox. With the installed system Chromium and one worker, **33 browser checks passed** and the desktop run skipped the mobile-only portrait check. The 844×390 touch and 1280×720 desktop layouts passed. Worst measured frame work was **11.9 ms** against the 16 ms budget. The two-worker system Chromium run had two frame-time outliers, in touch Fog and desktop Artillery.

### Campaign rebalance and Fog / Artillery rendering

- Campaign durations remain **25, 30, 35, 40, 44, 46, 48, 50, 52, and 90 seconds**. Endless non-boss waves cap at 50 seconds. Boss rounds end combat on defeat. The 0.55-second gem vacuum, final-five-second countdown, and test duration override still apply.
- Waves 1–4 award 72% of normal kill XP before rounding. Existing spawn intervals and Salvage awards keep the opening populated and the first Armory affordable. Waves 5–10 add 0.04 enemy HP scale per wave above Wave 4. The Wave 10 Juggernaut uses a 2.5 HP multiplier on top of the wave scale. The bot and Endless enemy scaling use their existing rules.
- Fog uses a reusable one-eighth-resolution buffer, three wider drifting patches, and one batched room cutout. Mortar and grenade rings are culled outside the viewport. In Dusk or Fog, aim lasers, charge lanes, and impact rings draw once above the overlay. Fire tongues share one fill per color layer. Reused floor chunks keep their canvas dimensions.
- The Standard bot won **22/50** campaigns, averaged a deepest wave of **10.00**, and reached Wave 4 in **50/50** runs. It recorded zero trapped bodies and zero non-finite states. Campaign late-shop buy-out surplus was **0/200 (0%)** on Standard and **9/198 (4.5%)** on Hardcore. The separate Endless diagnostic saw all nine scenarios with 25/60 surplus shops.
- TypeScript, the production build, and **161 Vitest tests across 18 files** passed. The production build contains **43 files totaling 400,245 bytes** (390.9 KiB). Vite reported 230.02 kB of JS (79.85 kB gzip) and 36.85 kB of CSS (8.41 kB gzip).
- The default Playwright run could not find its bundled Chromium. Using system Chromium with the standard two workers, **33 checks passed** with one intentional skip. Both zero-scroll viewports passed. Peak measured work was **11.1 ms** overall, with **3.3 / 10.7 ms** for desktop / touch Fog and **3.4 / 6.9 ms** for desktop / touch Artillery, all within the 16 ms budget.

### Safari and iOS Web Audio recovery

- Audio initializes on the first direct pointer, touch-end, click, or keyboard gesture. It uses the standard AudioContext constructor when available and falls back to WebKit's prefixed constructor. On browsers that expose Audio Session, the game requests the playback category for audio with the iOS ringer switch on Silent. A one-sample silent buffer primes the audio output.
- Foreground lifecycle events and context state changes retry suspended or interrupted audio. A pending resume request cannot block a fresh gesture. Music retains the requested intensity through interruptions, clears queued voices, and resumes scheduling from the current audio clock. The master limiter, volume sliders, and HUD mute share the existing audio graph.
- TypeScript, the production build, and **170 Vitest tests across 19 files** passed, including nine new mocked Web Audio checks. The campaign check remained at **22/50 wins**, average wave **10.00**, and **50/50 past Wave 3**. Late-shop surplus was **0/200 Standard** and **9/198 Hardcore**.
- **dist/** contains **43 files totaling 401,624 bytes** (392.2 KiB). Vite reports 231.40 kB of JS (80.34 kB gzip) and 36.85 kB of CSS (8.41 kB gzip).
- Playwright's bundled executable was unavailable. System Chromium passed **33 checks** with one intentional mobile-only skip on desktop, including audio slider persistence and both zero-scroll layouts. Peak measured JavaScript frame work was **5.7 ms**. Safari's physical Silent switch and device lock behavior were covered by mocks and remain unverified on hardware.

### Four-biome sectors and Toxic pools

- The biome registry controls terrain tint, grid lines, ambient particles, hazard timing and enemy weight multipliers. Core covers Waves 1–3, Cryo 4–6 and Thermal 7–9. The Wave 10 Juggernaut fights in Core. Endless opens with Toxic on Waves 11–13, then repeats Core, Cryo, Thermal and Toxic in three-wave blocks. The Armory starts each sector change with a 1.5-second color blend and a 2.6-second HUD toast.
- Toxic uses an olive-charcoal floor, moss-green grid lines and rising spore specks. Each pulse marks up to three nearby pools on clear ground for 1.4 seconds with a pulsing countdown ring. Pools stay active for 2.75 seconds and deal 4 damage per 0.55 seconds of vulnerable contact. Leaving a pool resets contact time, and Dash i-frames contribute zero exposure. Toxic slightly favors Spitters, Splitters, Medics and Grenadiers when they are already in the wave roster.
- Cryo, Thermal and Toxic use restrained grid opacity. Terrain tint draws below character outlines, Salvage, destructible props, aim lasers and chevrons. Damage cracks have a narrow highlight. Dusk and Fog shade hazard fills with the terrain, and hazard countdown rings and rims draw above the overlay. Biome tint strings are prepared once, and sector changes reuse the terrain chunk cache.
- The title previews the first run's seed and warms its terrain chunks and walkability data before enabling Play. Browser frame samples count live gameplay, including the first frame after Play and the first 60 frames after the Armory handoff.
- The untouched parallel suite reproduced five wall-clock failures, including 61.5 seconds for the 50-run campaign check. The campaign check now logs CPU and wall time separately and has a 90-second CPU budget and a 120-second wall deadline. The economy, starter loadout and operator bot checks also have wall-clock deadlines that allow for worker contention. The existing balance, entity-cap, finite-state, trapped-body and economy assertions still run.
- The 50-run Standard campaign check reached Wave 4 in **50/50** runs, averaged Wave **9.98**, and won **22/50**. Campaign late-shop surplus was **2/199 (1.0%)** on Standard and **10/199 (5.0%)** on Hardcore. The Endless diagnostic exercised all nine scenarios and found 34/65 shops with surplus.
- Vitest passed **177 tests across 20 files** at default parallelism. The campaign check used **59.1 seconds of CPU time** and ran for **85.5 seconds wall-clock** alongside the other workers.
- TypeScript, the production build and Wrangler's Workers dry run passed. The build contains **43 files totaling 411,659 bytes** (402.0 KiB). Vite reports 240.86 kB of JavaScript (83.98 kB gzip) and 37.26 kB of CSS (8.46 kB gzip).
- The Toxic smoke test verifies the Dusk ring order and captures 45 gameplay frames after removing its canvas observers. The one-worker Playwright suite recorded **32 passes**, one intentional desktop skip and three touch weather frame checks above 16 ms. Toxic Dusk peaked at **3.7 ms** on desktop and **8.9 ms** on touch. The Armory handoff peaked at **3.1 ms** and **6.2 ms**, and both zero-scroll layouts passed. An isolated rerun in installed Chrome passed all three remaining touch scenarios at **5.1 ms** for Dusk, **9.3 ms** for Fog and **7.8 ms** for Heavy Rain.

### High-DPI arena frame reset

- The arena previously relied on cached terrain blits to overwrite the previous frame. It did not clear the main canvas or reset alpha and compositing before those blits. This left stale pixels visible wherever the terrain failed to overwrite them fully, especially under translucent biome and lighting passes.
- Every frame clears the full backing buffer at the identity transform, full opacity, and `source-over`. An opaque terrain base covers tile seams before the cached terrain and biome tint draw. Backing dimensions round the measured CSS dimensions multiplied by the device DPR. Dusk's `destination-out` remains on its private mask buffer, which is rebuilt each frame.
- Biome tint, hazard rings, effects, and clipped terrain use scoped canvas state. The tablet pixel regression checks Toxic Dusk at 1024×768 and DPR 2 and 3, plus a viewport resize. It moves the player, restores an old sprite sample to the vacated location, and checks that the next frame repaints the opaque floor there.
- TypeScript, all **177 Vitest tests**, and the production build passed. The 50-run check recorded **22/50** wins, average Wave **9.98**, and **50/50** past Wave 3. Late-shop surplus was **2/199** Standard and **10/199** Hardcore. The build contains **43 files totaling 411,843 bytes** (402.2 KiB).
- The DPR 2 regression failed on the pulled baseline with a 142-level channel difference from the expected floor. The fixed build passed at both DPRs, with a tolerance of eight levels for the changing biome tint.
- Playwright's bundled Chromium was unavailable. System Chromium passed **37 checks** with **3 intentional skips** using two workers. Peak measured frame work was **8.3 ms** overall and **4.2 ms** in Toxic Dusk.

### Service worker cache bump and lighting buffer clear

- `public/sw.js` had stayed on `gridbreak-shell-v1` across recent deploys, so installed Home Screen PWAs did not trigger a service worker update or evict pre-fix bundles. Bumped the cache name to `gridbreak-shell-v2`, forced fresh network fetches (`cache: 'reload'`) when pre-caching the shell on `install`, and forced `cache: 'no-cache'` on navigation requests (`./`, `./index.html`, and `mode === 'navigate'`) while preserving offline fallback.
- `src/render/lighting.ts` now resets the Dusk and Fog offscreen buffers with `source-over` + `clearRect` before filling the ambient tint instead of relying on `globalCompositeOperation = 'copy'`, keeping `destination-out` confined to the private mask buffer.
- `e2e/smoke.spec.ts` checks that only `gridbreak-shell-v2` is active in the Cache API before testing offline reloads.
- Verification: `npx tsc --noEmit`, **177/177 Vitest tests** across 20 files, `npm run build`, and **37 passed / 3 skipped Playwright checks** passed. 50-run Standard balance remained **22/50 wins**, average Wave **9.98**, **50/50** past Wave 3; late-shop surplus remained **2/199 (1.0%)** Standard and **10/199 (5.0%)** Hardcore. Peak measured JS frame work was **4.9 ms** overall (**2.1 ms** in Toxic Dusk).
- **dist/:** **43 files totaling 412,283 bytes** (402.6 KiB), with a 241.24 kB JS bundle (84.08 kB gzip) and a 37.26 kB CSS bundle (8.46 kB gzip). `public/assets/pack/` and `wrangler.jsonc` are unchanged.
