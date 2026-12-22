const { test, expect } = require('@playwright/test');

test('any key on the title screen opens the game', async ({ page, isMobile }) => {
  test.skip(isMobile, 'no keyboard on phones');
  await page.goto('./');
  await page.keyboard.press('Space');
  await expect(page).toHaveURL(/game\/?(index\.html)?$/);
});

test('clicking START opens the game', async ({ page, isMobile }) => {
  test.skip(isMobile, 'covered by tap test');
  await page.goto('./');
  await page.locator('#start').click();
  await expect(page).toHaveURL(/game\/?(index\.html)?$/);
});

test.describe('touch', () => {
  test.use({ hasTouch: true });
  test('tapping START opens the game', async ({ page }) => {
    await page.goto('./');
    await page.locator('#start').tap();
    await expect(page).toHaveURL(/game\/?(index\.html)?$/);
  });
});

test('game starts with 1:30 centered on top and 00000 on the top right', async ({ page }) => {
  await page.goto('./game/');
  const vp = page.viewportSize();
  const timer = page.locator('#timer');
  const score = page.locator('#score');
  await expect(timer).toHaveText('1:30');
  await expect(score).toHaveText('00000');
  // Measure the rendered text, not the grid cell that contains it
  const textBox = (loc) => loc.evaluate(e => {
    const r = document.createRange();
    r.selectNodeContents(e);
    const b = r.getBoundingClientRect();
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  });
  const t = await textBox(timer);
  const s = await textBox(score);
  expect(Math.abs(t.x + t.width / 2 - vp.width / 2)).toBeLessThan(2); // centered
  expect(t.y).toBeLessThan(vp.height * 0.15);                           // on top
  expect(s.x).toBeGreaterThan(t.x + t.width);                           // no overlap
  expect(s.x + s.width).toBeLessThanOrEqual(vp.width);                  // inside the screen
  expect(s.x + s.width).toBeGreaterThan(vp.width * 0.9);               // top right
  expect(s.y).toBeLessThan(vp.height * 0.15);
  expect(t.height).toBeGreaterThan(vp.height * 0.02);                   // big, not tiny
});

test('HUD uses the same retro font as START', async ({ page }) => {
  await page.goto('./game/');
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('16px "Press Start 2P"'))).toBe(true);
  expect(await page.locator('#timer').evaluate(e => getComputedStyle(e).fontFamily)).toContain('Press Start 2P');
});

test('timer and score are JavaScript variables of the page', async ({ page }) => {
  await page.goto('./game/');
  expect(await page.evaluate(() => [timeLeft, score])).toEqual([90, 0]);
  await page.evaluate(() => { setScore(1234); });
  await expect(page.locator('#score')).toHaveText('01234');
  await page.evaluate(() => { addScore(10); });
  await expect(page.locator('#score')).toHaveText('01244');
});

test('timer counts down each second and stops at 0:00', async ({ page }) => {
  await page.clock.install();
  await page.goto('./game/');
  await expect(page.locator('#timer')).toHaveText('1:30');
  await page.clock.runFor(1000);
  await expect(page.locator('#timer')).toHaveText('1:29');
  await page.clock.runFor(29000);
  await expect(page.locator('#timer')).toHaveText('1:00');
  await page.clock.runFor(60000);
  await expect(page.locator('#timer')).toHaveText('0:00');
  await page.clock.runFor(5000);
  await expect(page.locator('#timer')).toHaveText('0:00');
  expect(await page.evaluate(() => timeLeft)).toBe(0);
});
