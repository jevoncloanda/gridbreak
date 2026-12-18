# GRIDBREAK — Technical & Gameplay Specification

## 1. Overview
A fast, playable, single-player 2D top-down arena survivor (Brotato-style) built for web browsers (desktop + mobile touch). Runs 100% client-side with zero external art or audio assets—all visuals are crisp DPR-scaled geometric Canvas 2D vectors and all audio is synthesized via Web Audio API.

## 2. Tech Stack & Hosting Constraints
- **Language / Bundler:** TypeScript (`strict: true`), Vite (`base: './'` in `vite.config.ts` so `dist/` deploys cleanly to any root domain or subpath on Cloudflare Workers or Nginx/VPS).
- **Rendering:** HTML5 Canvas 2D (no Pixi/Phaser/Three overhead).
- **UI Overlay:** Lightweight semantic HTML + CSS (no heavy UI framework needed).
- **Persistence:** Versioned `localStorage` (`vector_swarm_save_v1`) for high score, best wave, unlocked stats, and audio/visual settings.
- **Testing:** `vitest` (unit tests + headless balance simulation) and `playwright` (E2E browser smoke test).

## 3. Architecture (Strict Separation)
```text
src/
├── engine/          # 100% pure TypeScript. ZERO DOM, Canvas, or Audio imports.
│   ├── rng.ts       # Seeded PRNG (mulberry32) for deterministic simulation & tests
│   ├── types.ts     # Entities, weapons, items, enemy defs, state snapshot
│   ├── data/        # Declarative catalogs: weapons.ts, items.ts, enemies.ts, waves.ts
│   ├── spatial.ts   # Uniform spatial hash grid for O(n) collision & targeting
│   ├── combat.ts    # Damage formula, crits, armor, knockback, status effects
│   ├── shop.ts      # Shop rolls, locking, reroll cost scaling, weapon merging
│   ├── sim.ts       # Fixed-timestep step(state, input, dt = 1/60)
│   └── bot.ts       # Simple headless kiting/buying bot for balance tests
├── render/          # Canvas 2D renderer (reads engine state; never mutates rules)
│   ├── canvas.ts    # DPR scaling, arena camera, grid floor, boundary walls
│   ├── effects.ts   # Object-pooled particles, floating damage numbers, screen shake, hit-stop
│   └── sprites.ts   # Procedural geometric vector drawing for player, enemies, weapons, gems
├── audio/
│   └── synth.ts     # Web Audio API procedural SFX + mute toggle + first-gesture unlock
├── ui/
│   ├── hud.ts       # Wave timer, HP bar, XP bar, Scrap count, Dash cooldown
│   ├── shop-ui.ts   # Between-wave level-up modal + 4-slot shop + weapon inventory
│   ├── menus.ts     # Title screen, pause menu (Esc), victory / game-over summary
│   └── touch.ts     # Virtual floating thumbstick (auto-shown on touch input)
├── storage/
│   └── save.ts      # Safe JSON localStorage wrapper with schema fallback
└── main.ts          # Game loop (fixed accumulator + render interpolation), input binding