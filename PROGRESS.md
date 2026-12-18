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
