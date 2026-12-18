# GRIDBREAK

A top-down arena survivor for desktop and mobile browsers. Survive ten waves, spend Scrap between waves, and defeat the Apex Core. Everything runs client-side: TypeScript, Canvas 2D, and Web Audio synthesis.

## Controls

| Action | Keyboard | Touch |
|---|---|---|
| Move | WASD or arrow keys | Drag on the left side of the screen |
| Dash | Space or Shift | Dash button |
| Pause | Esc or P | Pause button |
| Supply Depot: pick an upgrade | 1 to 3 | Tap Choose |
| Supply Depot: buy an offer | 1 to 4 (once upgrades are picked) | Tap Buy |
| Supply Depot: reroll | R | Tap Reroll |
| Supply Depot: start next wave | Enter | Tap Start Wave |

On the title screen, pick a starting weapon (Pulse Pistol, Scattergun, Arc Blade or Rail Lance) and a difficulty. Hardcore gives enemies 35% more HP and spawns them 20% more often, which also brings about 20% more Scrap per wave. Lifetime runs, victories, kills and the best wave per difficulty are saved in `localStorage`.

In the Supply Depot you can also sell an equipped weapon (press Sell, then Confirm sell) for a fixed refund, overcharge a weapon up one tier, and repair 35% of your hull. Prices rise each wave. Cover blocks and pillars stop enemy shots, while your own shots pass over them.

## Development

Requires Node.js 20.19 or later (Vite 7).

```sh
npm install
npm run dev          # Vite dev server
npm run typecheck    # tsc --noEmit
npm test             # Vitest unit tests and the headless balance simulation
npm run build        # typecheck, then production build into dist/
npm run preview      # serve dist/ locally
```

Browser smoke tests use Playwright with Chromium at 1280x720 and 390x844:

```sh
npx playwright install chromium   # once
npm run test:e2e                  # builds, then runs the smoke tests
```

## Deploying

`npm run build` writes a static site to `dist/`. Every URL in it is relative (`base: './'`), so the folder can be served from a domain root or any subpath, for example from Cloudflare Workers static assets or Nginx. `dist/` includes a web app manifest and an SVG icon, so supporting browsers can install the game.

## Project layout

- `src/engine/`: deterministic game rules in pure TypeScript, with no DOM, Canvas or Audio access.
- `src/render/`: the Canvas renderer, sprite loading and effects.
- `src/ui/`: HUD, menus, Supply Depot and touch controls.
- `src/audio/`: procedural sound effects.
- `src/storage/`: the versioned save file.

## Credits

Sprites and tiles are from the [Top-down Shooter pack](https://kenney.nl/assets/top-down-shooter) by Kenney ([kenney.nl](https://www.kenney.nl)), released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Only the files the game uses are included in `public/assets/pack/`, along with the pack's `License.txt`. The item icons, app icon and sounds were made for this project.
