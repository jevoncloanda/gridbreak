# GRIDBREAK

GRIDBREAK is a top-down tactical survival game that runs in the browser on desktop and mobile. Fight through an endless, procedurally generated neighbourhood for ten waves, spend Salvage at the Armory between waves to build your loadout, and take down the Juggernaut. After a win you can keep going in Endless mode. Every run is a new map.

The game runs entirely on your device. It has no server, account or tracking. It is written in TypeScript, draws with Canvas 2D, and makes its sound effects with the Web Audio API.

## Quick start

You need [Git](https://git-scm.com/) and [Node.js](https://nodejs.org/) version 20.19 or later (Node 22 LTS or newer is recommended). npm comes with Node.

```sh
git clone https://github.com/jevoncloanda/gridbreak.git
cd gridbreak
npm ci
npm run dev
```

Open the address that `npm run dev` prints, usually <http://localhost:5173>, and press Play.

`npm ci` installs the exact dependency versions recorded in `package-lock.json`. If it fails, for example because you changed `package.json`, use `npm install` instead.

## How to play

Your weapons fire automatically at the nearest enemy you can see, so you only need to move, dash and choose upgrades. Each wave lasts a set time. Survive until the timer runs out to reach the Armory. On Wave 10 you must also take down the Juggernaut before overtime runs out.

| Action | Keyboard | Touch |
|---|---|---|
| Move | WASD or arrow keys | Drag on the left side of the screen |
| Dash (brief invulnerability) | Space or Shift | Dash button |
| Pause | Esc or P | Pause button |
| Armory: pick a level-up upgrade | 1, 2 or 3 | Tap Choose |
| Armory: buy an offer | 1 to 4, once level-ups are picked | Tap Buy |
| Armory: reroll | R | Tap Reroll |
| Armory: start the next wave | Enter | Tap Start Wave |

**Before a run**, choose a starting weapon (Glock 17, M870, MP5 or M24 DMR) and a difficulty. Hardcore gives enemies 35% more HP and spawns 20% more of them, which also means about 20% more Salvage per wave.

**In the Armory** you can:

- Buy weapons and gear. Buying a weapon that matches one you have at the same tier merges them into the next tier, up to Tier 4.
- Lock the current offers to keep them for the next visit.
- Upgrade a weapon by one tier.
- Heal 35% of your health with the field medic.
- Sell a weapon for a fixed refund. Press Sell, then Confirm sell. Your last weapon can't be sold.

Prices rise each wave. You can carry six weapons: the Glock 17, M870, MP5, M24 DMR, AK-47 and Riot Launcher, each in four tiers.

**In the neighbourhood**, the world goes on in every direction: winding streets and dirt paths connect scattered shacks, houses, L-shaped homes, corner stores, workshops, apartments, fenced yards, parks and parking lots, each placed and rotated differently every run. Building walls stop movement and every bullet, and your weapons won't fire at an enemy behind a wall. Low cover (tables, counters, crates, hedges, fences and parked cars) blocks movement and enemy fire, but your own shots pass over it. Tree canopies turn see-through when someone stands under them. Enemies arrive from just outside your view and find their way through doorways; any left far behind are brought back near you. The radar in the top-right corner is centred on you and shows nearby streets, walls, cover and every enemy.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Starts the development server with live reload. |
| `npm run build` | Type-checks, then builds the production site into `dist/`. |
| `npm run preview` | Serves the built `dist/` folder at <http://localhost:4173>. |
| `npm run typecheck` | Runs the TypeScript compiler without writing files. |
| `npm test` | Runs the unit tests and a 50-run headless balance simulation (Vitest). |
| `npm run test:e2e` | Builds the game, then runs browser smoke tests at 1280x720 and 390x844 (Playwright). |

The browser tests need Chromium. Install it once per machine:

```sh
npx playwright install chromium
```

On Linux, if Chromium fails to start because of missing system libraries, run `npx playwright install --with-deps chromium` instead.

## Deploying

`npm run build` produces a static site in `dist/`. You can host it on any static file host, such as Cloudflare Pages or Workers static assets, Netlify, GitHub Pages, or Nginx.

Every URL in the build is relative, so `dist/` works from a domain root (`https://example.com/`) or from a subfolder (`https://example.com/games/gridbreak/`) without changing any settings. The build includes a web app manifest and an icon, so supporting browsers can install the game to the home screen.

## Troubleshooting

- **`npm ci` reports an unsupported engine, or Vite fails to start:** check `node --version`. Vite 7 needs Node 20.19+ or 22.12+.
- **npm warns that `esbuild` has install scripts not covered by `allowScripts`:** newer npm versions skip unapproved install scripts. The game still installs, builds and runs without it, so you can ignore the warning or approve it with `npm install-scripts approve esbuild`.
- **Port 5173 or 4173 is already in use:** stop the other process, or run `npm run dev -- --port 5180`.
- **No sound:** browsers only allow audio after you interact with the page. Click or press a key, and check that Mute is off on the title screen.
- **Browser tests say the executable doesn't exist:** run `npx playwright install chromium`.

## Project layout

| Path | Contents |
|---|---|
| `src/engine/` | Game rules: simulation, combat, shop, enemies, waves, the seeded world generator, collision, navigation and the balance bot. Pure TypeScript with no browser APIs, so it can be tested headlessly. |
| `src/render/` | Canvas renderer, procedural world art baked on demand into cached chunks, radar minimap, sprite loading and visual effects. |
| `src/ui/` | HUD, menus, Armory, gun and item art, and touch controls. |
| `src/audio/` | Procedural sound effects. |
| `src/storage/` | Save file and its migrations. |
| `e2e/` | Playwright browser smoke tests. |
| `public/` | Static files copied into the build: sprites, app icon and web manifest. |

`SPEC.md` describes the original design and `PROGRESS.md` records what each development phase changed.

## Credits and licences

The character and tile sprites come from the [Top-down Shooter](https://kenney.nl/assets/top-down-shooter) pack by [Kenney](https://www.kenney.nl), released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Only the files the game uses are included, in `public/assets/pack/`, together with the pack's `License.txt`.

The world art (streets, floors, walls, furniture, vehicles, trees), gun art, item icons, app icon and sound effects are drawn in code for this project. Item icons can later be swapped for painted PNGs in `public/assets/items/` by listing them in `ITEM_IMAGE_OVERRIDES` in `src/ui/icons.ts`.

The source code does not have a licence yet. Until one is added, all rights are reserved by the author.
