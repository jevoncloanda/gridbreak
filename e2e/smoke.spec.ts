import { expect, test, type Page } from '@playwright/test';

const runURL = '/?testWaveDuration=3';
const saveKey = 'gridbreak_save_v1';

declare global {
  interface Window { __drawnPlayerX?: number }
}

// Observe the actual player outline draw in arena coordinates. Using screen pixels
// alone would miss movement while the camera tracks the player. No image capture.
async function observePlayer(page: Page) {
  await page.addInitScript(() => {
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
      if (arena && this.strokeStyle === '#73eaff') {
        window.__drawnPlayerX = arena.inverse().multiply(this.getTransform()).e;
      }
      if (path === undefined) Reflect.apply(stroke, this, []);
      else stroke.call(this, path);
    };
  });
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
  await observePlayer(page);
  await page.goto(runURL);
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
  const title = page.getByRole('dialog', { name: 'GRIDBREAK' });
  await expect(title).toBeVisible();
  await expectViewportFit(page, '.menu-title');
  // The sprite pack preloads before Play unlocks; every requested sprite must decode.
  const arena = page.locator('#arena');
  await expect(arena).toHaveAttribute('data-assets', 'ready');
  await expect(arena).toHaveAttribute('data-assets-failed', '0');
  expect(Number(await arena.getAttribute('data-assets-loaded'))).toBeGreaterThan(20);
  const mute = title.getByRole('button', { name: 'Mute audio' });
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  // Non-default loadout: the choice must reach the engine and persist.
  const scattergun = title.getByRole('radio', { name: /^Scattergun/ });
  const hardcore = title.getByRole('radio', { name: /^Hardcore/ });
  await expect(title.getByRole('radio', { name: /^Pulse Pistol/ })).toBeChecked();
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
  const dash = page.getByRole('progressbar', { name: 'Dash' });
  await expect(wave).toHaveText('Wave 1');
  await expect(canvas).toBeVisible();
  await expectViewportFit(page, '#arena');
  await expect.poll(async () => Number.isFinite(await drawnX(page))).toBe(true);
  const startX = await drawnX(page);
  const movedRight = () => expect.poll(() => drawnX(page), { timeout: 2_000 }).toBeGreaterThan(startX + 24);

  if (isMobile) {
    const zone = page.locator('.stick-zone');
    await expect(zone).toBeVisible();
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
    await page.getByRole('button', { name: 'Dash', exact: true }).tap();
  } else {
    await expect(page.locator('#touch')).toBeHidden();
    await page.keyboard.down('d');
    try { await movedRight(); } finally { await page.keyboard.up('d'); }
    await page.keyboard.press('Shift');
  }
  await expect.poll(() => dash.evaluate((meter: HTMLProgressElement) => meter.value / meter.max),
    { timeout: 2_000 }).toBeLessThan(0.8);

  if (isMobile) await page.getByRole('button', { name: 'Pause' }).tap();
  else await page.keyboard.press('Escape');
  const pause = page.getByRole('dialog', { name: 'Paused' });
  await expect(pause).toBeVisible();
  await expectViewportFit(page, '.menu-pause');
  // The HUD stays up behind the pause menu, so layout checks run with the clock frozen.
  await expectViewportFit(page, '#hud');
  await expectImagesLoaded(page, '#hud');
  expect(await page.evaluate(() => {
    const boxes = ['.hud-left', '.hud-clock', '.hud-actions'].map(s => document.querySelector(s)!.getBoundingClientRect());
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

  const shop = page.getByRole('dialog', { name: 'Supply Depot' });
  await expect(shop).toBeVisible({ timeout: 8_000 });
  await expect(shop.getByText('Wave 1 complete')).toBeVisible();
  await expectViewportFit(page, '.shop-panel');
  await expectImagesLoaded(page, '.shop-panel');
  await expect(shop.locator('.wallet')).toBeVisible();
  const offers = shop.locator('.shop-grid:not(.upgrade-grid) .shop-card');
  await expect(offers).toHaveCount(4);
  expect(await shop.textContent()).not.toContain('\uFFFD');
  const offerNames = await offers.getByRole('heading').allTextContents();
  await shop.getByRole('button', { name: 'Lock offers' }).click();
  await expect(shop.getByRole('button', { name: /^Reroll offers/ })).toBeDisabled();
  await expect(offers.getByRole('heading')).toHaveText(offerNames);
  await shop.getByRole('button', { name: 'Unlock offers' }).click();
  await expect(shop.getByRole('button', { name: 'Lock offers' })).toBeVisible();
  await expect(shop.locator('.inv-chip')).toHaveText(['Scatter Tier 1']);

  const next = shop.getByRole('button', { name: 'Start Wave 2' });
  if (isMobile) {
    await expect(shop.locator('.keycap').first()).toBeHidden();
    while (await next.isDisabled()) await shop.getByRole('button', { name: /: Choose$/ }).first().tap();
    await next.tap();
  } else {
    // Keyboard shortcuts: 1 takes the first upgrade, Enter starts the wave from anywhere but another button.
    await expect(next.locator('.keycap')).toBeVisible();
    while (await next.isDisabled()) {
      const note = shop.locator('.section-note', { hasText: 'remaining' });
      const before = await note.textContent();
      await page.keyboard.press('1');
      await expect.poll(async () => await next.isEnabled() || await note.textContent() !== before).toBe(true);
    }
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
  await expect(title.locator('.run-summary dd')).toHaveText(
    [String(record.highScore), '1', '0', String(record.kills), '0', '1']);
});
