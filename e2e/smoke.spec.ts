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
  await expectViewportFit(page, '.shop-panel');
  await expectImagesLoaded(page, '.shop-panel');
  await expectButtonLabelsUnbroken(page);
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
  await expect(shop.locator('.loadout-row .loadout-name')).toHaveText(['M870 Tier 1']);
  await expect(shop.getByRole('button', { name: /^M870 Tier 1: your last weapon/ })).toBeDisabled();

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

declare global {
  interface Window { __gridbreakFrameWork?: number[] }
}

test('sells a weapon at full inventory and starts the next wave without frame spikes', async ({ page, isMobile }) => {
  await page.goto('/?testWaveDuration=3&testFullLoadout=1');
  const title = page.getByRole('dialog', { name: 'GRIDBREAK' });
  await expect(page.locator('#arena')).toHaveAttribute('data-assets', 'ready');
  const play = title.getByRole('button', { name: 'Play' });
  if (isMobile) await play.tap(); else await play.click();

  const shop = page.getByRole('dialog', { name: 'Armory' });
  await expect(shop).toBeVisible({ timeout: 10_000 });
  await expectViewportFit(page, '.shop-panel');
  const rows = shop.locator('.loadout-row');
  await expect(rows).toHaveCount(6);
  await expect(shop.getByRole('heading', { name: 'Weapons (6/6)' })).toBeVisible();
  if (isMobile) {
    // The narrowest phones: Buy and the other Armory labels must still fit on one line.
    await page.setViewportSize({ width: 320, height: 700 });
    await expectViewportFit(page, '.shop-panel');
    await expectButtonLabelsUnbroken(page);
    await page.setViewportSize({ width: 390, height: 844 });
  } else await expectButtonLabelsUnbroken(page);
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
  while (await next.isDisabled()) {
    const choose = shop.getByRole('button', { name: /: Choose$/ }).first();
    if (isMobile) await choose.tap(); else await choose.click();
  }
  const samples = await page.evaluate(() => window.__gridbreakFrameWork!.length);
  expect(samples).toBeGreaterThan(0);
  if (isMobile) await next.tap();
  else {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('[data-hud="wave"]')).toHaveText('Wave 2');
  await page.waitForTimeout(1200);
  // Main-thread work for the first frames of the wave, newest last.
  const work = await page.evaluate(() => window.__gridbreakFrameWork!.slice(-60));
  const worst = Math.max(...work);
  console.info(`wave-start frame work: worst ${worst.toFixed(1)} ms over ${work.length} frames`);
  expect(work.length).toBeGreaterThan(20);
  expect(worst).toBeLessThan(16); // One 60 Hz frame budget.
});
