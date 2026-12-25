import { expect, test, type Page } from '@playwright/test';
import { BIOMES } from '../src/engine/data/biomes';
import { assetFiles } from '../src/render/assets';

const runURL = './?testWaveDuration=3';
const saveKey = 'gridbreak_save_v1';

interface TrailProbe {
  camera: DOMMatrix;
  player: DOMPoint;
  origin?: { position: DOMPoint; pixels: ImageData };
}

declare global {
  interface Window {
    __drawnPlayerX?: number;
    __gridbreakTrailProbe?: TrailProbe;
    __gridbreakFrameWork?: number[];
    __gridbreakDuskFrames?: number;
    __gridbreakFlareChevronX?: number;
    __gridbreakEnd?: (kind: 'dead' | 'victory') => void;
  }
}

// Observe the actual player outline draw in arena coordinates. Using screen pixels
// alone would miss movement while the camera tracks the player. No image capture.
async function observePlayer(page: Page, trackTrail = false) {
  await page.addInitScript(trackTrail => {
    const proto = CanvasRenderingContext2D.prototype;
    const fillRect = proto.fillRect;
    const drawImage = proto.drawImage;
    const stroke = proto.stroke;
    const arenaTransforms = new WeakMap<CanvasRenderingContext2D, DOMMatrix>();
    // The world transform is captured from the baked floor blit, or from the
    // flat fallback floor fill when sprites are unavailable.
    proto.fillRect = function (x, y, width, height) {
      if (this.canvas.id === 'arena' && this.fillStyle === '#101726') {
        arenaTransforms.set(this, this.getTransform());
      }
      return fillRect.call(this, x, y, width, height);
    };
    proto.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
      const image = args[0];
      if (this.canvas.id === 'arena' && image instanceof HTMLCanvasElement && image.dataset.layer === 'floor') {
        arenaTransforms.set(this, this.getTransform());
      }
      return Reflect.apply(drawImage, this, args);
    } as typeof proto.drawImage;
    proto.stroke = function (path?: Path2D) {
      const arena = arenaTransforms.get(this);
      if (arena && this.strokeStyle === '#73eaff' && this.lineWidth === 2) {
        const position = arena.inverse().multiply(this.getTransform());
        window.__drawnPlayerX = position.e;
        if (trackTrail) {
          const player = new DOMPoint(position.e, position.f);
          const probe = window.__gridbreakTrailProbe ??= { camera: arena, player };
          probe.camera = arena;
          probe.player = player;
        }
      }
      if (path === undefined) Reflect.apply(stroke, this, []);
      else stroke.call(this, path);
    };
  }, trackTrail);
}

async function observeDusk(page: Page, trackFlare = false) {
  await page.addInitScript(trackFlare => {
    const proto = CanvasRenderingContext2D.prototype;
    const { drawImage, stroke } = proto;
    proto.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
      const image = args[0];
      if (this.canvas.id === 'arena' && image instanceof HTMLCanvasElement && image.dataset.layer === 'dusk') {
        window.__gridbreakDuskFrames = (window.__gridbreakDuskFrames ?? 0) + 1;
      }
      Reflect.apply(drawImage, this, args);
    } as typeof proto.drawImage;
    if (!trackFlare) return;

    proto.stroke = function (path?: Path2D) {
      const { canvas, lineWidth, strokeStyle } = this;
      if (canvas.id === 'arena' && strokeStyle === '#73eaff' && Math.abs(lineWidth - 2.2) < 0.01) {
        window.__gridbreakFlareChevronX = this.getTransform().e * canvas.clientWidth / canvas.width;
      }
      if (path === undefined) Reflect.apply(stroke, this, []);
      else stroke.call(this, path);
    };
  }, trackFlare);
}

const drawnX = (page: Page) => page.evaluate(() => window.__drawnPlayerX ?? NaN);

async function expectViewportFit(page: Page, selector: string) {
  await expect.poll(() => page.locator(selector).evaluate(element => {
    const bounds = element.getBoundingClientRect();
    const viewport = document.documentElement;
    return bounds.left >= -1 && bounds.right <= viewport.clientWidth + 1
      && viewport.scrollWidth <= viewport.clientWidth + 1;
  })).toBe(true);
}

/** Verifies zero vertical overflow in the modal/Armory at the current viewport. */
async function expectZeroVerticalScroll(page: Page) {
  const overflow = await page.locator('#modal').evaluate(el => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  expect(overflow.scrollHeight, 'Armory should fit without vertical scrolling').toBeLessThanOrEqual(overflow.clientHeight + 1);
}

/** Every Armory button label (Buy, Choose, Sell...) renders on one line, never split mid-word. */
async function expectButtonLabelsUnbroken(page: Page) {
  const broken = await page.locator('.shop-panel .button-label').evaluateAll(labels => labels
    .filter(label => {
      const style = getComputedStyle(label);
      const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5;
      return label.getBoundingClientRect().height > line * 1.4 || label.scrollWidth > label.clientWidth + 1;
    })
    .map(label => label.textContent));
  expect(broken, 'button labels wrapped mid-word').toEqual([]);
}

const errors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const messages: string[] = [];
  errors.set(page, messages);
  page.on('console', message => {
    if (message.type() === 'error') messages.push(`console.error: ${message.text()}`);
  });
  page.on('pageerror', error => messages.push(`pageerror: ${error.message}`));
  page.on('response', response => {
    if (response.status() >= 400) messages.push(`HTTP ${response.status()}: ${response.url()}`);
  });
  page.on('requestfailed', request => {
    // Reloads abort in-flight requests; real misses surface as HTTP errors above.
    if (request.failure()?.errorText !== 'net::ERR_ABORTED') messages.push(`request failed: ${request.url()}`);
  });
});

test.afterEach(({ page }) => {
  expect(errors.get(page), 'Browser console, uncaught page errors, and failed requests').toEqual([]);
});

/** All decoded <img> sprites in the current overlays must have pixels. */
async function expectImagesLoaded(page: Page, selector: string) {
  await expect.poll(() => page.locator(`${selector} img`).evaluateAll(images =>
    images.length > 0 && images.every(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0),
  )).toBe(true);
}

test('play, move and dash, visit the shop, and retain the record', async ({ page, context, isMobile }) => {
  await observePlayer(page);
  await page.goto(runURL);
  const title = page.getByRole('dialog', { name: 'GRIDBREAK' });
  await expect(title).toBeVisible();
  await expectViewportFit(page, '.menu-title');
  // The sprite pack preloads before Play unlocks; every requested sprite must decode.
  const arena = page.locator('#arena');
  await expect(arena).toHaveAttribute('data-assets', 'ready');
  await expect(arena).toHaveAttribute('data-assets-failed', '0');
  expect(Number(await arena.getAttribute('data-assets-loaded'))).toBeGreaterThan(20);
  // World chunks are baked on demand around the camera and kept in a bounded LRU cache.
  await expect.poll(async () => Number(await arena.getAttribute('data-chunks'))).toBeGreaterThan(0);
  expect(Number(await arena.getAttribute('data-chunks'))).toBeLessThanOrEqual(32);
  const mute = title.getByRole('button', { name: 'Mute audio' });
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  // Non-default loadout: the choice must reach the engine and persist.
  const scattergun = title.getByRole('radio', { name: /^M870/ });
  const hardcore = title.getByRole('radio', { name: /^Hardcore/ });
  await expect(title.getByRole('radio', { name: /^Glock 17/ })).toBeChecked();
  await expect(title.getByRole('radio', { name: /^Standard/ })).toBeChecked();
  await scattergun.check();
  await hardcore.check();
  await expect(scattergun).toBeChecked();
  await expect(hardcore).toBeChecked();
  await expectViewportFit(page, '.menu-title');
  if (isMobile) {
    await mute.tap();
    await title.getByRole('button', { name: 'Play' }).tap();
  } else {
    await mute.click();
    await title.getByRole('button', { name: 'Play' }).click();
  }
  const canvas = page.locator('#arena');
  const wave = page.locator('[data-hud="wave"]');
  await expect(wave).toHaveText('Wave 1');
  await expect(page.locator('[data-hud="clock"]')).toHaveClass(/is-countdown/);
  await expect(canvas).toBeVisible();
  await expectViewportFit(page, '#arena');
  await expect.poll(async () => Number.isFinite(await drawnX(page))).toBe(true);
  const startX = await drawnX(page);
  const movedRight = () => expect.poll(() => drawnX(page), { timeout: 2_000 }).toBeGreaterThan(startX + 24);

  if (isMobile) {
    const zone = page.locator('.stick-zone');
    await expect(zone).toBeVisible();
    // Touch Dash button must be >= 76x76 at 844x390, inset from screen edges, and not overlap minimap or Pause/Mute.
    const dashBtn = page.getByRole('button', { name: 'Dash', exact: true });
    await expect(dashBtn).toBeVisible();
    const dashBox = await dashBtn.boundingBox();
    expect(dashBox!.width).toBeGreaterThanOrEqual(76);
    expect(dashBox!.height).toBeGreaterThanOrEqual(76);
    const viewport = page.viewportSize()!;
    expect(viewport.width - (dashBox!.x + dashBox!.width)).toBeGreaterThanOrEqual(32);
    expect(viewport.height - (dashBox!.y + dashBox!.height)).toBeGreaterThanOrEqual(24);
    expect(await page.evaluate(() => {
      const boxes = ['.touch-dash', '.hud-minimap', '.hud-actions'].map(s => document.querySelector(s)!.getBoundingClientRect());
      return boxes.every((a, i) => boxes.every((b, j) => i === j || a.right <= b.left || b.right <= a.left
        || a.bottom <= b.top || b.bottom <= a.top));
    }), 'Touch Dash overlaps minimap or HUD actions').toBe(true);

    const bounds = await zone.boundingBox();
    if (!bounds) throw new Error('Touch movement zone has no bounds');
    const x = Math.round(bounds.x + bounds.width * 0.25);
    const y = Math.round(bounds.y + bounds.height * 0.55);
    const cdp = await context.newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 60, y }] });
      await expect(page.locator('.stick-base')).toBeVisible();
      await movedRight();
    } finally {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
    }
    await expect(page.locator('.stick-base')).toBeHidden();
    await dashBtn.tap();
    await expect.poll(() => dashBtn.evaluate(el => Number(el.getAttribute('data-dash-charge') ?? '1')),
      { timeout: 2_000 }).toBeLessThan(0.8);
  } else {
    await expect(page.locator('#touch')).toBeHidden();
    const dash = page.getByRole('progressbar', { name: 'Dash' });
    await page.keyboard.down('d');
    try { await movedRight(); } finally { await page.keyboard.up('d'); }
    await page.keyboard.press('Shift');
    await expect.poll(() => dash.evaluate((meter: HTMLProgressElement) => meter.value / meter.max),
      { timeout: 2_000 }).toBeLessThan(0.8);
  }

  if (isMobile) await page.getByRole('button', { name: 'Pause' }).tap();
  else await page.keyboard.press('Escape');
  const pause = page.getByRole('dialog', { name: 'Paused' });
  await expect(pause).toBeVisible();
  await expectViewportFit(page, '.menu-pause');
  // The HUD stays up behind the pause menu, so layout checks run with the clock frozen.
  await expectViewportFit(page, '#hud');
  await expectImagesLoaded(page, '#hud');
  expect(Number(await page.locator('#arena').getAttribute('data-chunks'))).toBeLessThanOrEqual(32);
  expect(await page.evaluate(() => {
    const boxes = ['.hud-left', '.hud-clock', '.hud-actions', '.hud-minimap'].map(s => document.querySelector(s)!.getBoundingClientRect());
    return boxes.every((a, i) => boxes.every((b, j) => i === j || a.right <= b.left || b.right <= a.left
      || a.bottom <= b.top || b.bottom <= a.top));
  }), 'HUD groups overlap').toBe(true);
  const pausedTime = await page.locator('[data-hud=time]').textContent();
  const pausedX = await drawnX(page);
  await page.waitForTimeout(1100); // Countdown displays whole seconds.
  await expect(page.locator('[data-hud=time]')).toHaveText(pausedTime!);
  expect(await drawnX(page)).toBeCloseTo(pausedX);
  if (isMobile) await pause.getByRole('button', { name: 'Resume' }).tap();
  else await page.keyboard.press('Escape');
  await expect(pause).toBeHidden();

  const shop = page.getByRole('dialog', { name: 'Armory' });
  await expect(shop).toBeVisible({ timeout: 8_000 });
  await expect(shop.getByText('Wave 1 complete')).toBeVisible();
  // Resolve any pending level-up stage first (Stage 1 of two-stage Armory).
  while (await shop.locator('.upgrade-grid').count() > 0) {
    await expectZeroVerticalScroll(page);
    if (isMobile) await shop.getByRole('button', { name: /: Choose$/ }).first().tap();
    else await page.keyboard.press('1');
  }
  await expectViewportFit(page, '.shop-panel');
  await expectZeroVerticalScroll(page);
  await expectImagesLoaded(page, '.shop-panel');
  await expectButtonLabelsUnbroken(page);
  await expect(shop.locator('.wallet')).toBeVisible();
  const offers = shop.locator('.offers-grid .shop-card');
  await expect(offers).toHaveCount(4);
  expect(await shop.textContent()).not.toContain('\uFFFD');
  const offerNames = await offers.getByRole('heading').allTextContents();
  await shop.getByRole('button', { name: 'Lock offers' }).click();
  await expect(shop.getByRole('button', { name: /^Reroll offers/ })).toBeDisabled();
  await expect(offers.getByRole('heading')).toHaveText(offerNames);
  await shop.getByRole('button', { name: 'Unlock offers' }).click();
  await expect(shop.getByRole('button', { name: 'Lock offers' })).toBeVisible();
  await expect(shop.locator('.loadout-row .loadout-name')).toHaveText(['M870 T1']);
  await expect(shop.getByRole('button', { name: /^M870 Tier 1: your last weapon/ })).toBeDisabled();

  const next = shop.getByRole('button', { name: 'Start Wave 2' });
  if (isMobile) {
    await expect(shop.locator('.keycap').first()).toBeHidden();
    await next.tap();
  } else {
    await expect(next.locator('.keycap')).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Enter');
  }
  await expect(shop).toBeHidden();
  await expect(wave).toHaveText('Wave 2');

  const record = await page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null'), saveKey);
  expect(record).toMatchObject({
    bestWave: 1, muted: true, runs: 1, victories: 0, weapon: 'scatter', difficulty: 'hardcore',
    bestWaveByDifficulty: { standard: 0, hardcore: 1 },
  });
  expect(record.highScore).toBeGreaterThan(0);
  expect(record.kills).toBeGreaterThanOrEqual(0);
  await page.reload();
  await expect(title).toBeVisible();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await expect(scattergun).toBeChecked();
  await expect(hardcore).toBeChecked();
  await expect(title.locator('.run-summary dd:not(.stat-sub)')).toHaveText(
    [String(record.highScore), '1', '0', String(record.kills), '0', '1']);
  await expect(title.locator('.run-summary .stat-sub')).toHaveText(['Boss —', 'Boss —']);
  expect(record).toMatchObject({ bestBoss: { standard: 0, hardcore: 0 }, dailyBest: null });
});

test('boots a shared ?seed= link, locks it on the title, and copies it from Pause', async ({ page, context, isMobile }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('./?seed=test99&testWaveDuration=30');
  const title = page.getByRole('dialog', { name: 'GRIDBREAK' });
  await expect(page.locator('#arena')).toHaveAttribute('data-assets', 'ready');
  const badge = title.locator('.seed-badge');
  await expect(badge).toHaveText('Shared Seed: TEST99');
  await expect(title.getByRole('button', { name: 'Clear / Random' })).toBeVisible();
  await expect(title.getByRole('button', { name: /^Daily Challenge \d{4}-\d{2}-\d{2} · D[A-Z2-9]{6}$/ })).toBeEnabled();
  await expectViewportFit(page, '.menu-title');
  await expectZeroVerticalScroll(page);
  const play = title.getByRole('button', { name: 'Play', exact: true });
  if (isMobile) await play.tap(); else await play.click();
  await expect(page.locator('[data-hud="wave"]')).toHaveText('Wave 1');
  if (isMobile) await page.getByRole('button', { name: 'Pause' }).tap();
  else await page.keyboard.press('Escape');
  const pause = page.getByRole('dialog', { name: 'Paused' });
  await expect(pause.locator('.pause-seed')).toHaveText('Seed TEST99');
  await expectViewportFit(page, '.menu-pause');
  await expectZeroVerticalScroll(page);
  const copy = pause.getByRole('button', { name: 'Copy Seed' });
  if (isMobile) await copy.tap(); else await copy.click();
  await expect(copy).toHaveAttribute('data-copied', 'yes');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const link = new URL(copied);
  expect(link.searchParams.get('seed')).toBe('TEST99');
  expect([...link.searchParams.keys()].filter(key => key.startsWith('test')), 'test flags stripped from the share link').toEqual([]);
  // Clearing the shared seed restores random maps and strips it from the address bar.
  await page.goto('./?seed=TEST99&testWaveDuration=30');
  await expect(page.locator('#arena')).toHaveAttribute('data-assets', 'ready');
  await page.getByRole('button', { name: 'Clear / Random' }).click();
  await expect(page.locator('.seed-badge')).toHaveCount(0);
  await expect(page.locator('.seed-note')).toHaveText('Random map each run');
  expect(new URL(page.url()).searchParams.get('seed')).toBeNull();
  expect(new URL(page.url()).searchParams.get('testWaveDuration')).toBe('30');
});

test('opens and closes the Medals drawer and persists Pause SFX and Music sliders', async ({ page, isMobile }) => {
  await page.goto(runURL);
  const title = page.getByRole('dialog', { name: 'GRIDBREAK' });
  await expect(page.locator('#arena')).toHaveAttribute('data-assets', 'ready');
  await expectZeroVerticalScroll(page);
  const medals = title.getByRole('button', { name: 'Medals (0/8)' });
  if (isMobile) await medals.tap(); else await medals.click();
  const drawer = page.getByRole('dialog', { name: 'Medals 0/8' });
  await expect(drawer).toBeVisible();
  await expect(drawer.locator('.medal')).toHaveCount(8);
  await expect(drawer.locator('.medal.is-locked')).toHaveCount(8);
  await expect(drawer.getByText('Locked: Win Wave 10 on Hardcore')).toBeVisible();
  await expectViewportFit(page, '.medals-drawer');
  await expectZeroVerticalScroll(page);
  expect(await drawer.evaluate(el => el.scrollHeight - el.clientHeight), 'Medals drawer scrolls').toBeLessThanOrEqual(1);
  const close = drawer.getByRole('button', { name: 'Close' });
  if (isMobile) await close.tap(); else await close.click();
  await expect(drawer).toBeHidden();
  await expect(medals).toBeFocused();
  if (!isMobile) {
    await medals.click();
    await expect(drawer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
  }

  // Operator Class: Pointman by default; a new pick persists across reloads.
  await expect(title.getByRole('radio', { name: /^Pointman/ })).toBeChecked();
  const breacher = title.getByRole('radio', { name: /^Breacher/ });
  await breacher.check();
  await expect(breacher).toBeChecked();
  await expectZeroVerticalScroll(page);
  await expectViewportFit(page, '.menu-title');
  await page.reload();
  await expect(page.locator('#arena')).toHaveAttribute('data-assets', 'ready');
  await expect(title.getByRole('radio', { name: /^Breacher/ })).toBeChecked();

  const play = title.getByRole('button', { name: 'Play', exact: true });
  if (isMobile) await play.tap(); else await play.click();
  await expect(page.locator('[data-hud="wave"]')).toHaveText('Wave 1');
  // Breacher: 115 max HP shows on the HUD.
  await expect(page.locator('.meter-hull .meter-value')).toContainText('/ 115');
  if (isMobile) await page.getByRole('button', { name: 'Pause' }).tap();
  else await page.keyboard.press('Escape');
  const pause = page.getByRole('dialog', { name: 'Paused' });
  await expect(pause).toBeVisible();
  const sfx = pause.getByRole('slider', { name: 'SFX volume' });
  const music = pause.getByRole('slider', { name: 'Music volume' });
  await expect(sfx).toHaveValue('80');
  await expect(music).toHaveValue('45');
  await expectViewportFit(page, '.menu-pause');
  await expectZeroVerticalScroll(page);
  await sfx.fill('30');
  await music.fill('0');
  await expect(pause.locator('.volume-value')).toHaveText(['30%', '0%']);
  const record = await page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null'), saveKey);
  expect(record).toMatchObject({ sfxVolume: 0.3, musicVolume: 0, badges: [], operator: 'breacher' });
});

test('shows a zero-scroll Run Breakdown with kit, seed and replay actions after a run ends', async ({ page, isMobile }) => {
  await page.goto('./?seed=GB7K2M&testWaveDuration=30&testFullLoadout=8');
  await expect(page.locator('#arena')).toHaveAttribute('data-assets', 'ready');
  const play = page.getByRole('button', { name: 'Play', exact: true });
  if (isMobile) await play.tap(); else await play.click();
  await expect(page.locator('[data-hud="wave"]')).toHaveText('Wave 1');
  await page.evaluate(() => window.__gridbreakEnd!('dead'));
  const over = page.getByRole('dialog', { name: 'Run Over' });
  await expect(over).toBeVisible({ timeout: 5_000 });
  const breakdown = over.locator('.run-breakdown');
  await expect(breakdown.locator('dt')).toHaveText(['Wave', 'Score', 'Kills', 'Mode', 'Boss defeated', 'Seed']);
  await expect(breakdown.locator('dd').nth(3)).toHaveText('Standard');
  await expect(breakdown.locator('dd').nth(5)).toHaveText('GB7K2M');
  // One chip per archetype (the 8 test weapons are 6 kinds), each with a damage readout and bar.
  await expect(over.locator('.kit-weapon')).toHaveCount(6);
  await expect(over.locator('.kit-weapon .kit-dmg')).toHaveCount(6);
  for (const text of await over.locator('.kit-dmg').allTextContents()) expect(text).toMatch(/^\d+(\.\d)?[kM]?$/);
  await expect(over.locator('.kit-weapon .kit-bar')).toHaveCount(6);
  await expect(over.locator('.run-kit .relic-chip')).toHaveCount(3);
  for (const name of ['Play Again', 'Replay Same Seed', 'Copy Seed Link']) await expect(over.getByRole('button', { name, exact: true })).toBeVisible();
  await expectViewportFit(page, '.menu-dead');
  await expectZeroVerticalScroll(page);
  const replay = over.getByRole('button', { name: 'Replay Same Seed' });
  if (isMobile) await replay.tap(); else await replay.click();
  await expect(page.locator('[data-hud="wave"]')).toHaveText('Wave 1');
  if (isMobile) await page.getByRole('button', { name: 'Pause' }).tap();
  else await page.keyboard.press('Escape');
  await expect(page.locator('.pause-seed')).toHaveText('Seed GB7K2M');
  if (isMobile) await page.getByRole('button', { name: 'Resume' }).tap();
  else await page.keyboard.press('Escape');

  // Wave 10 victory: the same card plus Continue Endless, the boss record, and the saved best boss.
  await page.evaluate(() => window.__gridbreakEnd!('victory'));
  const victory = page.getByRole('dialog', { name: 'Victory' });
  await expect(victory).toBeVisible();
  await expect(victory.locator('.run-breakdown dd').nth(4)).toHaveText('W10 Juggernaut');
  await expect(victory.getByRole('button', { name: 'Continue Endless' })).toBeVisible();
  await expectViewportFit(page, '.menu-victory');
  await expectZeroVerticalScroll(page);
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null'), saveKey);
  expect(saved.bestBoss).toEqual({ standard: 10, hardcore: 0 });
  // 8/8 slots earned Fully Loaded mid-run; the win adds Compound Cleared, both shown as new on this card.
  expect(saved.badges).toEqual(expect.arrayContaining(['full_kit', 'first_clear']));
  await expect(victory.locator('.run-medals .medal-name')).toContainText(['Compound Cleared']);
  await expect(page.locator('.badge-toast')).toContainText('BADGE UNLOCKED:');
});

test('sells a weapon at full inventory, verifies two-stage zero-scroll Armory, boss bar, and wave-start frame budget', async ({ page, isMobile }) => {
  await page.goto('./?testWaveDuration=3&testFullLoadout=1&testBoss=1&testLevelUp=1');
  const title = page.getByRole('dialog', { name: 'GRIDBREAK' });
  await expect(page.locator('#arena')).toHaveAttribute('data-assets', 'ready');
  const play = title.getByRole('button', { name: 'Play' });
  if (isMobile) await play.tap(); else await play.click();

  // Boss health bar must stay in the upper band (not intersecting the center 40% of viewport height).
  const bossBar = page.locator('.hud-boss');
  await expect(bossBar).toBeVisible();
  const bossCheck = await bossBar.evaluate(el => {
    const r = el.getBoundingClientRect();
    const vh = window.innerHeight;
    return { top: r.top, bottom: r.bottom, centerTop: vh * 0.3, centerBottom: vh * 0.7 };
  });
  expect(bossCheck.bottom, 'Boss bar must stay above the center 40% combat lane').toBeLessThan(bossCheck.centerTop);

  const shop = page.getByRole('dialog', { name: 'Armory' });
  await expect(shop).toBeVisible({ timeout: 10_000 });

  // Stage 1 (Level-Up): only upgrade cards visible, zero vertical scroll, bright Choose button luminance.
  await expect(shop.locator('.upgrade-grid .shop-card')).toHaveCount(3);
  await expect(shop.locator('.offers-grid')).toHaveCount(0);
  await expectZeroVerticalScroll(page);
  await expectButtonLabelsUnbroken(page);
  const lum = await shop.evaluate(el => {
    const rgbLum = (bg: string) => {
      const m = bg.match(/\d+/g)?.map(Number) ?? [0, 0, 0];
      return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2];
    };
    const choose = el.querySelector<HTMLButtonElement>('.buy.choose')!;
    const disabled = el.querySelector<HTMLButtonElement>('button:disabled');
    return {
      chooseLum: rgbLum(getComputedStyle(choose).backgroundColor),
      disabledLum: disabled ? rgbLum(getComputedStyle(disabled).backgroundColor) : 40,
    };
  });
  expect(lum.chooseLum, 'Choose button must have bright computed background luminance vs disabled').toBeGreaterThan(lum.disabledLum + 50);

  // Pick all pending upgrades to transition cleanly to Stage 2 (Offers).
  while (await shop.locator('.upgrade-grid').count() > 0) {
    const choose = shop.getByRole('button', { name: /: Choose$/ }).first();
    if (isMobile) await choose.tap(); else await choose.click();
  }

  // Stage 2 (Offers + 6/6 weapons): fits within viewport height with zero vertical scroll.
  await expectViewportFit(page, '.shop-panel');
  await expectZeroVerticalScroll(page);
  const rows = shop.locator('.loadout-row');
  await expect(rows).toHaveCount(6);
  await expect(shop.getByRole('heading', { name: 'Weapons (6/6)' })).toBeVisible();
  await expectButtonLabelsUnbroken(page);

  const wallet = shop.locator('.wallet strong');
  const before = Number(await wallet.textContent());

  // Selling takes two presses: the first arms the button, the second confirms.
  const sell = rows.nth(1).getByRole('button', { name: /^Sell .+ for \d+ Salvage$/ });
  const refund = Number(/for (\d+) Salvage/.exec((await sell.getAttribute('aria-label'))!)![1]);
  expect(refund).toBeGreaterThan(0);
  if (isMobile) await sell.tap(); else await sell.click();
  const confirm = rows.nth(1).getByRole('button', { name: /^Confirm selling / });
  await expect(confirm).toBeFocused();
  await expect(wallet).toHaveText(String(before));
  if (isMobile) await confirm.tap(); else await page.keyboard.press('Space');
  await expect(rows).toHaveCount(5);
  await expect(shop.getByRole('heading', { name: 'Weapons (5/6)' })).toBeVisible();
  await expect(wallet).toHaveText(String(before + refund));

  const next = shop.getByRole('button', { name: 'Start Wave 2' });
  const samples = await page.evaluate(() => {
    const frameWork = window.__gridbreakFrameWork!;
    const count = frameWork.length;
    frameWork.length = 0;
    return count;
  });
  expect(samples).toBeGreaterThan(0);
  if (isMobile) await next.tap();
  else {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('[data-hud="wave"]')).toHaveText('Wave 2');
  await page.waitForFunction(() => window.__gridbreakFrameWork!.length >= 60);
  const work = await page.evaluate(() => window.__gridbreakFrameWork!.slice(0, 60));
  const worst = Math.max(...work);
  console.info(`wave-start frame work: worst ${worst.toFixed(1)} ms over ${work.length} frames`);
  expect(work.length).toBeGreaterThan(20);
  expect(worst).toBeLessThan(16); // One 60 Hz frame budget.
});

test('portrait mobile shows rotate-to-landscape guard with working dismiss toggle', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Rotate guard only applies to coarse-pointer mobile devices');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(runURL);
  const guard = page.locator('#rotate-guard');
  await expect(guard).toBeVisible();
  await expect(guard.getByText('Rotate to landscape for best play')).toBeVisible();
  await guard.getByRole('button', { name: 'Play portrait anyway' }).tap();
  await expect(guard).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'GRIDBREAK' })).toBeVisible();
});

test('expanded 8/8 weapon slots and relic badges fit Armory without vertical scroll', async ({ page, isMobile }) => {
  await page.goto('./?testWaveDuration=3&testFullLoadout=8&testOffers=1');
  const title = page.getByRole('dialog', { name: 'GRIDBREAK' });
  await expect(page.locator('#arena')).toHaveAttribute('data-assets', 'ready');
  const play = title.getByRole('button', { name: 'Play' });
  if (isMobile) await play.tap(); else await play.click();
  const shop = page.getByRole('dialog', { name: 'Armory' });
  await expect(shop).toBeVisible({ timeout: 10_000 });
  while (await shop.locator('.upgrade-grid').count() > 0) {
    const choose = shop.getByRole('button', { name: /: Choose$/ }).first();
    if (isMobile) await choose.tap(); else await choose.click();
  }
  await expect(shop.getByRole('heading', { name: 'Weapons (8/8)' })).toBeVisible();
  await expect(shop.locator('.loadout-row')).toHaveCount(8);
  await expect(shop.locator('.relic-chip').first()).toBeVisible();
  await expect(shop.locator('.relic-chip .relic-icon svg').first()).toBeVisible();
  // New arsenal and trigger items with their effect chips still fit, labels unbroken.
  await expect(shop.locator('.offers-grid .shop-card h3')).toHaveText(['Thermite Launcher', 'Auto-Turret Rig', 'Adrenaline Rig', 'Breacher Boots']);
  await expect(shop.getByText('Door kick: +25% speed')).toBeVisible();
  await expectZeroVerticalScroll(page);
  await expectButtonLabelsUnbroken(page);
});

test('PWA manifest and app icons resolve cleanly without 404s', async ({ request }) => {
  for (const asset of ['./manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './sw.js']) {
    const res = await request.get(asset);
    expect(res.status(), `${asset} should return HTTP 200`).toBe(200);
    expect((await res.body()).byteLength).toBeGreaterThan(200);
  }
});


test('composites Dusk and places an off-screen flare chevron inside the right edge', async ({ page }) => {
  await observeDusk(page, true);
  await page.goto('./?testWaveDuration=8&testDusk=1');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__gridbreakDuskFrames ?? 0)).toBeGreaterThan(5);
  await expect.poll(() => page.evaluate(() => {
    const x = window.__gridbreakFlareChevronX ?? 0;
    return x > innerWidth - 60 && x < innerWidth - 8;
  })).toBe(true);
  await page.waitForFunction(() => (window.__gridbreakDuskFrames ?? 0) >= 60);
  const worst = await page.evaluate(() => Math.max(...window.__gridbreakFrameWork!.slice(-45)));
  console.info(`Dusk frame work: worst ${worst.toFixed(1)} ms over 45 frames`);
  expect(worst).toBeLessThan(16);
});

test('announces Toxic from the Armory and draws acid rings after Dusk darkness', async ({ page }) => {
  // This shared seed rolls Dusk on Wave 11. The victory hook leaves the real Armory transition intact.
  await page.goto('./?seed=TOXIC11&testWaveDuration=8&testFullLoadout=8');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const arena = page.locator('#arena');
  const { warningColor, activeColor } = BIOMES.toxic.hazard!;
  await arena.evaluate((element, colors) => {
    const canvas = element as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    const { drawImage, stroke } = ctx;
    let afterDusk = false;
    ctx.drawImage = ((...args: unknown[]) => {
      const image = args[0];
      if (image instanceof HTMLCanvasElement) {
        if (image.dataset.layer === 'floor') afterDusk = false;
        if (image.dataset.layer === 'dusk') afterDusk = true;
      }
      Reflect.apply(drawImage, ctx, args);
    }) as typeof drawImage;
    ctx.stroke = (path?: Path2D) => {
      if (afterDusk && ctx.strokeStyle === colors.warning && ctx.getLineDash().length) {
        canvas.dataset.acidWarning = 'visible';
      }
      if (afterDusk && ctx.strokeStyle === colors.active && canvas.dataset.acidWarning === 'visible') {
        ctx.drawImage = drawImage;
        ctx.stroke = stroke;
        // Start the timing window on the next frame, after removing both canvas observers.
        requestAnimationFrame(() => {
          window.__gridbreakFrameWork!.length = 0;
          canvas.dataset.acidActive = 'visible';
        });
      }
      if (path) stroke.call(ctx, path);
      else Reflect.apply(stroke, ctx, []);
    };
  }, { warning: warningColor, active: activeColor });

  await page.evaluate(() => window.__gridbreakEnd!('victory'));
  await page.getByRole('button', { name: 'Continue Endless' }).click();
  await page.getByRole('button', { name: 'Start Wave 11' }).click();
  await expect(page.locator('[data-hud="wave"]')).toHaveText('Wave 11');
  const sector = page.locator('[data-hud="sector"]');
  await expect(sector).toContainText('Toxic sector');
  await expect(page.locator('[data-hud="banner"]')).toContainText('DUSK');
  await expectViewportFit(page, '[data-hud="sector"]');
  await expect(arena).toHaveAttribute('data-acid-warning', 'visible');
  await expect(arena).toHaveAttribute('data-acid-active', 'visible');
  await expect(sector).toBeEmpty();
  await page.waitForFunction(() => window.__gridbreakFrameWork!.length >= 45);
  const worst = await page.evaluate(() => Math.max(...window.__gridbreakFrameWork!.slice(0, 45)));
  console.info(`Toxic Dusk frame work: worst ${worst.toFixed(1)} ms over 45 frames`);
  expect(worst).toBeLessThan(16);
});

for (const dpr of [2, 3]) {
  test.describe(`tablet at DPR ${dpr}`, () => {
    test.use({ viewport: { width: 1024, height: 768 }, deviceScaleFactor: dpr });

    test('repaints the floor behind the moving player during Toxic Dusk', async ({ page, isMobile }) => {
      test.skip(isMobile, 'The desktop project uses the tablet viewport and DPR for this test');
      await observePlayer(page, true);
      await page.goto('./?seed=TOXIC11&testWaveDuration=8');
      await page.getByRole('button', { name: 'Play', exact: true }).click();
      await page.evaluate(() => window.__gridbreakEnd!('victory'));
      await page.getByRole('button', { name: 'Continue Endless' }).click();
      await page.getByRole('button', { name: 'Start Wave 11' }).click();
      await expect(page.locator('[data-hud="sector"]')).toContainText('Toxic sector');
      await expect(page.locator('[data-hud="banner"]')).toContainText('DUSK');

      const arena = page.locator('#arena');
      const startX = await arena.evaluate(element => {
        const canvas = element as HTMLCanvasElement;
        const probe = window.__gridbreakTrailProbe!;
        const at = probe.camera.transformPoint(probe.player);
        probe.origin = {
          position: probe.player,
          pixels: canvas.getContext('2d')!.getImageData(Math.round(at.x) - 1, Math.round(at.y) - 1, 3, 3),
        };
        return probe.player.x;
      });
      await page.keyboard.down('KeyD');
      try {
        await expect.poll(() => drawnX(page)).toBeGreaterThan(startX + 65);
      } finally {
        await page.keyboard.up('KeyD');
      }

      const result = await arena.evaluate(async element => {
        const canvas = element as HTMLCanvasElement;
        const ctx = canvas.getContext('2d')!;
        // Wait for the final movement tick, then project the old world point through the new camera.
        await new Promise(requestAnimationFrame);
        const probe = window.__gridbreakTrailProbe!;
        const { position, pixels } = probe.origin!;
        const at = probe.camera.transformPoint(position);
        const x = Math.round(at.x) - 1, y = Math.round(at.y) - 1;
        const floor = ctx.getImageData(x, y, 3, 3).data;
        // Reintroduce the old sprite pixels and simulate state left by an earlier compositing pass.
        // The next frame must discard both the stale bitmap and the stale drawing state.
        ctx.putImageData(pixels, x, y);
        ctx.setTransform(2, 0, 0, 2, 10, 12);
        ctx.globalAlpha = 0.25;
        ctx.globalCompositeOperation = 'destination-out';
        let reset = false;
        const clear = ctx.clearRect;
        ctx.clearRect = function (left, top, width, height) {
          reset = this.getTransform().isIdentity && this.globalAlpha === 1
            && this.globalCompositeOperation === 'source-over'
            && left === 0 && top === 0 && width === canvas.width && height === canvas.height;
          clear.call(this, left, top, width, height);
        };
        try {
          await new Promise(requestAnimationFrame);
        } finally {
          ctx.clearRect = clear;
        }
        const repainted = ctx.getImageData(x, y, 3, 3).data;
        const difference = (a: Uint8ClampedArray, b: Uint8ClampedArray) =>
          Math.max(...a.map((value, i) => Math.abs(value - b[i])));
        const { width, height } = canvas.getBoundingClientRect();
        return {
          dpr: devicePixelRatio,
          backing: [canvas.width, canvas.height],
          expectedBacking: [Math.round(width * devicePixelRatio), Math.round(height * devicePixelRatio)],
          reset,
          oldSpriteDifference: difference(pixels.data, floor),
          residual: difference(repainted, floor),
          opaque: repainted.every((value, i) => i % 4 !== 3 || value === 255),
        };
      });
      expect(result.dpr).toBe(dpr);
      expect(result.backing).toEqual(result.expectedBacking);
      expect(result.oldSpriteDifference).toBeGreaterThan(15);
      expect(result.reset).toBe(true);
      expect(result.opaque).toBe(true);
      // A small color delta is expected while the Toxic tint continues its transition.
      expect(result.residual).toBeLessThanOrEqual(8);

      await page.setViewportSize({ width: 1001, height: 751 });
      await expect.poll(() => arena.evaluate(element => {
        const canvas = element as HTMLCanvasElement;
        return [canvas.width, canvas.height];
      })).toEqual([1001 * dpr, 751 * dpr]);
    });
  });
}

for (const scenario of ['dusk', 'fog', 'heavy_rain', 'artillery'] as const) {
  test(`renders the ${scenario} scenario with fire FX inside the frame budget`, async ({ page, isMobile }) => {
    if (scenario === 'dusk') await observeDusk(page);
    await page.goto(`./?seed=GB7K2M&testWaveDuration=8&testScenario=${scenario}`);
    await expect(page.locator('#arena')).toHaveAttribute('data-assets', 'ready');
    const play = page.getByRole('button', { name: 'Play', exact: true });
    if (isMobile) await play.tap(); else await play.click();
    await expect(page.locator('[data-hud="wave"]')).toHaveText('Wave 1');
    await expect(page.locator('.hud-twist')).toBeVisible();
    if (scenario === 'dusk') await expect.poll(() => page.evaluate(() => window.__gridbreakDuskFrames ?? 0)).toBeGreaterThan(5);
    await page.waitForTimeout(1500);
    const work = await page.evaluate(() => window.__gridbreakFrameWork!.slice(-60));
    const worst = Math.max(...work);
    console.info(`${scenario} frame work: worst ${worst.toFixed(1)} ms over ${work.length} frames`);
    expect(work.length).toBeGreaterThan(20);
    expect(worst).toBeLessThan(16);
  });
}

test('reloads the production game offline with decoded sprites', async ({ page, context }) => {
  await page.goto('./');
  const arena = page.locator('#arena');
  await expect(arena).toHaveAttribute('data-assets', 'ready');
  const count = assetFiles().length;
  await expect.poll(() => page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    if (registration?.active?.state !== 'activated') return 0;
    const names = (await caches.keys()).filter(name => name.startsWith('gridbreak-shell-'));
    if (names.length !== 1 || names[0] !== 'gridbreak-shell-v2') return 0;
    const cache = await caches.open(names[0]);
    return (await cache.keys()).filter(request => request.url.includes('/assets/pack/')).length;
  })).toBe(count);
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
    await expect(arena).toHaveAttribute('data-assets-failed', '0');
  } finally {
    await context.setOffline(false);
  }
});

test('offers a native install only when prompted and hides it during combat or after installation', async ({ page }) => {
  await page.addInitScript(() => {
    window.addEventListener('test-install-prompt', () => {
      const event = new Event('beforeinstallprompt', { cancelable: true });
      Object.assign(event, {
        prompt: async () => { document.body.dataset.prompted = 'yes'; },
        userChoice: Promise.resolve({ outcome: 'dismissed' }),
      });
      window.dispatchEvent(event);
    });
  });
  await page.goto(runURL);
  const install = page.getByRole('button', { name: 'Install App' });
  await expect(install).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event('test-install-prompt')));
  await expect(install).toBeVisible();
  await install.click();
  await expect(page.locator('body')).toHaveAttribute('data-prompted', 'yes');
  await expect(install).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event('test-install-prompt')));
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(install).toBeHidden();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(install).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  await expect(install).toBeHidden();
});

test('shows dismissible iPad install instructions and hides the action in standalone mode', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperties(navigator, {
      userAgent: { value: 'Mozilla/5.0 (Macintosh) Version/18.0 Safari/605.1.15' },
      platform: { value: 'MacIntel' },
      maxTouchPoints: { value: 5 },
      standalone: { value: sessionStorage.getItem('test-standalone') === '1' },
    });
  });
  await page.goto(runURL);
  const install = page.getByRole('button', { name: 'Install App' });
  await expect(install).toBeVisible();
  const menu = page.locator('#modal');
  expect(await menu.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  await install.click();
  const dialog = page.getByRole('dialog', { name: 'Install GRIDBREAK' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Add to Home Screen');
  await expectViewportFit(page, '.install-dialog');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(install).toBeFocused();
  await page.evaluate(() => sessionStorage.setItem('test-standalone', '1'));
  await page.reload();
  await expect(install).toBeHidden();
});

test('starts the production opening wave at 25 seconds', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('[data-hud="time"]')).toHaveText('25s');
  await expect(page.locator('[data-hud="clock"]')).not.toHaveClass(/is-countdown/);
});
