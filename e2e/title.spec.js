const { test, expect } = require('@playwright/test');

test('shows the title', async ({ page }) => {
  await page.goto('./');
  await expect(page).toHaveTitle('Machaca Insectos');
  await expect(page.locator('h1')).toContainText(/machaca\s*insectos/i);
});

test('title fills most of the screen width or height', async ({ page }) => {
  await page.goto('./');
  const vp = page.viewportSize();
  const box = await page.locator('h1').boundingBox();
  expect(box.width / vp.width > 0.6 || box.height / vp.height > 0.6).toBe(true);
});

test('page does not scroll', async ({ page }) => {
  await page.goto('./');
  const overflow = await page.evaluate(() => ({
    x: document.documentElement.scrollWidth > innerWidth,
    y: document.documentElement.scrollHeight > innerHeight,
  }));
  expect(overflow).toEqual({ x: false, y: false });
});

test('shows a blinking START below the title', async ({ page }) => {
  await page.goto('./');
  const start = page.locator('#start');
  await expect(start).toHaveText('START');
  const title = await page.locator('h1').boundingBox();
  const s = await start.boundingBox();
  expect(s.y).toBeGreaterThan(title.y + title.height - 1);
  expect(await start.evaluate(e => getComputedStyle(e).animationName)).toBe('blink');
});

test('background is black', async ({ page }) => {
  await page.goto('./');
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(0, 0, 0)');
});

test('title is a single word on a single line', async ({ page }) => {
  await page.goto('./');
  const h1 = page.locator('h1');
  await expect(h1).toHaveText('MachacaInsectos');
  const lines = await h1.evaluate(e => {
    const r = document.createRange();
    r.selectNodeContents(e);
    return new Set([...r.getClientRects()].map(x => Math.round(x.top))).size;
  });
  expect(lines).toBe(1);
});

test('title and START fit inside the viewport and are centered', async ({ page }) => {
  await page.goto('./');
  const vp = page.viewportSize();
  for (const sel of ['h1', '#start']) {
    const b = await page.locator(sel).boundingBox();
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(vp.width);
    expect(Math.abs(b.x + b.width / 2 - vp.width / 2)).toBeLessThan(2);
  }
});

test('title uses the blackletter font and a rainbow gradient', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('700 40px UnifrakturCook'))).toBe(true);
  const style = await page.locator('h1').evaluate(e => {
    const s = getComputedStyle(e);
    return { font: s.fontFamily, bg: s.backgroundImage, fill: s.webkitTextFillColor };
  });
  expect(style.font).toContain('UnifrakturCook');
  expect(style.bg).toContain('linear-gradient');
  expect(style.fill).toBe('rgba(0, 0, 0, 0)');
});

test('START uses the retro pixel font', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('16px "Press Start 2P"'))).toBe(true);
  expect(await page.locator('#start').evaluate(e => getComputedStyle(e).fontFamily)).toContain('Press Start 2P');
});

test('START actually blinks (opacity changes over time)', async ({ page }) => {
  await page.goto('./');
  const seen = new Set();
  for (let i = 0; i < 12; i++) {
    seen.add(await page.locator('#start').evaluate(e => getComputedStyle(e).opacity));
    await page.waitForTimeout(150);
  }
  expect(seen.has('0')).toBe(true);
  expect(seen.has('1')).toBe(true);
});

test('font files are served', async ({ page }) => {
  for (const f of ['fonts/UnifrakturCook.ttf', 'fonts/PressStart2P.ttf']) {
    const res = await page.request.get(f);
    expect(res.ok()).toBe(true);
  }
});
