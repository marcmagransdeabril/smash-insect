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
