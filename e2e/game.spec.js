const { test, expect } = require('@playwright/test');
const { seedRandom } = require('./helpers');

// Same Math.random sequence in every run, so ball positions and rainbow balls are reproducible.
test.beforeEach(async ({ page }) => { await seedRandom(page); });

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

test('game starts with timer on the top left and 00000 on the top right', async ({ page }) => {
  await page.goto('./game/');
  const vp = page.viewportSize();
  const timer = page.locator('#timer');
  const score = page.locator('#score');
  await expect(timer).toHaveText(/^(1:00|0:59)\.\d{3}$/);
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
  expect(t.x).toBeGreaterThanOrEqual(0);                                // inside the screen
  expect(t.x).toBeLessThan(vp.width * 0.1);                             // top left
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
  const [t, sc] = await page.evaluate(() => [timeLeft, score]);
  expect(t).toBeGreaterThan(59);
  expect(t).toBeLessThanOrEqual(60);
  expect(sc).toBe(0);
  await page.evaluate(() => { setScore(1234); });
  await expect(page.locator('#score')).toHaveText('01234');
  await page.evaluate(() => { addScore(10); });
  await expect(page.locator('#score')).toHaveText('01244');
});

test('timer counts down with milliseconds and stops at 0:00.000', async ({ page }) => {
  await page.clock.install();
  await page.goto('./game/');
  await page.evaluate(() => { spiders.length = 0; window.spawnSpider = () => {}; }); // test the clock, not the spiders
  await expect(page.locator('#timer')).toHaveText(/^(1:00|0:59)\.\d{3}$/);
  await page.clock.runFor(1500);
  await expect(page.locator('#timer')).toHaveText(/^0:58\.[45]\d\d$/);
  await page.clock.runFor(70000);
  await expect(page.locator('#timer')).toHaveText('0:00.000');
  expect(await page.evaluate(() => timeLeft)).toBe(0);
});

test('at zero it shows GAME OVER in red retro font', async ({ page }) => {
  await page.clock.install();
  await page.goto('./game/');
  await page.evaluate(() => { spiders.length = 0; window.spawnSpider = () => {}; }); // test the clock, not the spiders
  const go = page.locator('#gameover');
  await expect(go).toBeHidden();
  await page.clock.runFor(61000);
  await expect(go).toBeVisible();
  await expect(go).toHaveText('GAME OVER');
  await expect(page.locator('#timer')).toHaveText('0:00.000');
  expect(await go.evaluate(e => getComputedStyle(e).color)).toBe('rgb(255, 31, 31)');
  expect(await go.evaluate(e => getComputedStyle(e).fontFamily)).toContain('Press Start 2P');
});

test('GAME OVER plays the squish + retro jingle once', async ({ page }) => {
  await page.clock.install();
  await page.goto('./game/');
  expect(await page.evaluate(() => gameOverSoundPlayed)).toBe(false);
  await page.clock.runFor(61000);
  await expect(page.locator('#gameover')).toBeVisible();
  expect(await page.evaluate(() => gameOverSoundPlayed)).toBe(true);
});

test('butterfly is an SVG sized 20% x 10% of the screen', async ({ page }) => {
  await page.goto('./game/');
  const img = page.locator('#butterfly');
  await expect(img).toBeVisible();
  expect(await img.evaluate(e => e.currentSrc)).toContain('/game/assets/img/butterfly.svg');
  expect(await img.evaluate(e => e.complete && e.naturalWidth > 0)).toBe(true);
  const vp = page.viewportSize();
  const b = await img.boundingBox();
  expect(Math.abs(b.width - vp.width * 0.2)).toBeLessThan(1.5);
  expect(Math.abs(b.height - vp.height * 0.1)).toBeLessThan(1.5);
});

test('butterfly position is a game.js variable, starting bottom-center', async ({ page }) => {
  await page.goto('./game/');
  expect(await page.evaluate(() => butterfly)).toEqual({ x: 0.5, y: 0.9 });
  const vp = page.viewportSize();
  const b = await page.locator('#butterfly').boundingBox();
  expect(Math.abs(b.x + b.width / 2 - vp.width / 2)).toBeLessThan(1.5);
  expect(b.y + b.height / 2).toBeGreaterThan(vp.height * 0.85);
  await page.evaluate(() => { butterfly.x = 0.25; butterfly.y = 0.3; renderButterfly(); });
  const c = await page.locator('#butterfly').boundingBox();
  expect(Math.abs(c.x + c.width / 2 - vp.width * 0.25)).toBeLessThan(1.5);
  expect(Math.abs(c.y + c.height / 2 - vp.height * 0.3)).toBeLessThan(1.5);
});

test('butterfly is actually painted on screen (not hidden behind the background)', async ({ page }) => {
  await page.goto('./game/');
  const hit = await page.evaluate(() => {
    const r = document.getElementById('butterfly').getBoundingClientRect();
    return document.elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2).map(e => e.id);
  });
  expect(hit[0]).toBe('butterfly');
  const shot = await page.screenshot();
  const px = await page.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const k = img.width / innerWidth;
    const r = document.getElementById('butterfly').getBoundingClientRect();
    const d = x.getImageData(Math.round(r.x * k), Math.round(r.y * k), Math.round(r.width * k), Math.round(r.height * k)).data;
    let lit = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) lit++;
    return lit;
  }, shot.toString('base64'));
  expect(px).toBeGreaterThan(50);
});

test('butterfly collects a ball on top of it: a new ball appears and score +1', async ({ page }) => {
  await page.goto('./game/');
  const before = await page.evaluate(() => balls.length);
  await page.evaluate(() => { balls[0].x = butterfly.x; balls[0].y = butterfly.y; });
  await expect(page.locator('#score')).toHaveText(/^0000[1-9]$/);
  expect(await page.evaluate(() => balls.length)).toBe(before); // a new ball replaces it
  expect(await page.locator('#balls i').count()).toBe(await page.evaluate(() => balls.length));
});

test('a rainbow ball adds 5 seconds when collected; a white one does not', async ({ page }) => {
  await page.goto('./game/');
  const run = (rainbow) => page.evaluate((r) => {
    const b = balls[0];
    b.rainbow = r;
    b.el.className = r ? 'rainbow' : '';
    b.x = butterfly.x; b.y = butterfly.y;
  }, rainbow);
  await run(false);
  await expect(page.locator('#score')).toHaveText('00001');
  expect(await page.evaluate(() => timeLeft)).toBeLessThanOrEqual(60);
  await run(true);
  await expect(page.locator('#score')).toHaveText('00002');
  await expect.poll(() => page.evaluate(() => timeLeft)).toBeGreaterThan(63);
});

test('rainbow ball shows a rainbow around the butterfly and a white one does not', async ({ page }) => {
  await page.goto('./game/');
  const collect = (rainbow) => page.evaluate((r) => {
    const b = balls[0];
    b.rainbow = r;
    b.x = butterfly.x; b.y = butterfly.y;
  }, rainbow);
  await collect(false);
  await expect(page.locator('#score')).toHaveText('00001');
  await expect(page.locator('#rainbow')).not.toHaveClass(/show/);
  await collect(true);
  await expect(page.locator('#rainbow')).toHaveClass(/show/);
  const r = await page.locator('#rainbow').boundingBox();
  const b = await page.locator('#butterfly').boundingBox();
  expect(Math.abs((r.x + r.width / 2) - (b.x + b.width / 2))).toBeLessThan(2);
});

test('game starts with 15 balls at random positions, none under the butterfly', async ({ page }) => {
  await page.goto('./game/');
  const info = await page.evaluate(() => ({
    n: balls.length,
    dom: document.querySelectorAll('#balls i').length,
    inBounds: balls.every(b => b.x >= 0 && b.x <= 1 && b.y >= 0 && b.y <= 1),
    under: balls.some(b => Math.abs(b.x - butterfly.x) <= 0.1 && Math.abs(b.y - butterfly.y) <= 0.05),
    distinct: new Set(balls.map(b => b.x.toFixed(4))).size,
  }));
  expect(info.n).toBe(15);
  expect(info.dom).toBe(15);
  expect(info.inBounds).toBe(true);
  expect(info.under).toBe(false);
  expect(info.distinct).toBe(15);
  // white balls are white
  const white = page.locator('#balls i:not(.rainbow)').first();
  expect(await white.evaluate(e => getComputedStyle(e).backgroundColor)).toBe('rgb(255, 255, 255)');
});

test('the seeded random makes ball layouts reproducible', async ({ page }) => {
  const layout = () => page.evaluate(() => balls.map(b => [b.x, b.y, b.rainbow]));
  await page.goto('./game/');
  const a = await layout();
  await page.reload();
  expect(await layout()).toEqual(a);
});

test('about 1 in 5 balls is rainbow, painted with a gradient', async ({ page }) => {
  await page.goto('./game/');
  const r = await page.evaluate(() => {
    const before = balls.length;
    for (let i = 0; i < 2000; i++) spawnBall();
    const added = balls.slice(before);
    return added.filter(b => b.rainbow).length / added.length;
  });
  expect(r).toBeGreaterThan(0.17);
  expect(r).toBeLessThan(0.23);
  await page.evaluate(() => { balls[0].rainbow = true; balls[0].el.className = 'rainbow'; });
  expect(await page.locator('#balls i').first().evaluate(e => getComputedStyle(e).backgroundImage)).toContain('conic-gradient');
});

test('rainbow ball plays a happy sound, white ball does not', async ({ page }) => {
  await page.goto('./game/');
  await page.evaluate(() => {
    window.rainbowSounds = 0;
    const orig = playRainbowSound;
    window.playRainbowSound = () => { window.rainbowSounds++; orig(); };
  });
  const collect = (rainbow) => page.evaluate((r) => {
    balls[0].rainbow = r; balls[0].x = butterfly.x; balls[0].y = butterfly.y;
  }, rainbow);
  await collect(false);
  await expect(page.locator('#score')).toHaveText('00001');
  expect(await page.evaluate(() => window.rainbowSounds)).toBe(0);
  await collect(true);
  await expect(page.locator('#score')).toHaveText('00002');
  expect(await page.evaluate(() => window.rainbowSounds)).toBe(1);
});

test('rainbow bonus really extends the game by 5 seconds', async ({ page }) => {
  await page.clock.install();
  await page.goto('./game/');
  await page.evaluate(() => { spiders.length = 0; window.spawnSpider = () => {}; balls[0].rainbow = true; balls[0].x = butterfly.x; balls[0].y = butterfly.y; });
  await page.clock.runFor(100);
  await page.clock.runFor(60000);   // normally over by now
  await expect(page.locator('#gameover')).toBeHidden();
  await page.clock.runFor(5000);
  await expect(page.locator('#gameover')).toBeVisible();
});

test('arrow keys move the butterfly, also diagonally, and stop at the screen edges', async ({ page }) => {
  await page.clock.install();
  await page.goto('./game/');
  await page.keyboard.down('ArrowLeft');
  await page.clock.runFor(250);
  await page.keyboard.up('ArrowLeft');
  let b = await page.evaluate(() => ({ ...butterfly }));
  expect(b.x).toBeGreaterThan(0.25);
  expect(b.x).toBeLessThan(0.4);
  expect(b.y).toBe(0.9);
  const x0 = b.x;
  await page.clock.runFor(300); // keys released: no more movement
  expect((await page.evaluate(() => butterfly.x))).toBe(x0);

  await page.keyboard.down('ArrowUp');
  await page.keyboard.down('ArrowRight');
  await page.clock.runFor(250);
  await page.keyboard.up('ArrowUp');
  await page.keyboard.up('ArrowRight');
  b = await page.evaluate(() => ({ ...butterfly }));
  expect(b.y).toBeLessThan(0.9);
  expect(b.x).toBeGreaterThan(x0);

  await page.keyboard.down('ArrowDown');
  await page.keyboard.down('ArrowRight');
  await page.clock.runFor(3000);
  await page.keyboard.up('ArrowDown');
  await page.keyboard.up('ArrowRight');
  expect(await page.evaluate(() => ({ ...butterfly }))).toEqual({ x: 1, y: 1 });
  // the picture follows the variable
  const vp = page.viewportSize();
  const box = await page.locator('#butterfly').boundingBox();
  expect(Math.abs(box.x + box.width / 2 - vp.width)).toBeLessThan(1.5);
});

test('the butterfly cannot move after GAME OVER', async ({ page }) => {
  await page.clock.install();
  await page.goto('./game/');
  await page.evaluate(() => { spiders.length = 0; window.spawnSpider = () => {}; });
  await page.clock.runFor(61000);
  await expect(page.locator('#gameover')).toBeVisible();
  await page.keyboard.down('ArrowLeft');
  await page.clock.runFor(500);
  await page.keyboard.up('ArrowLeft');
  await page.mouse.move(10, 10);
  await page.mouse.down();
  await page.mouse.up();
  expect(await page.evaluate(() => ({ ...butterfly }))).toEqual({ x: 0.5, y: 0.9 });
});

test('dragging with the mouse moves the butterfly to the pointer', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse test');
  await page.goto('./game/');
  const vp = page.viewportSize();
  await page.mouse.move(vp.width * 0.2, vp.height * 0.4); // no button: ignored
  expect(await page.evaluate(() => ({ ...butterfly }))).toEqual({ x: 0.5, y: 0.9 });
  await page.mouse.down();
  await page.mouse.move(vp.width * 0.7, vp.height * 0.3);
  await page.mouse.up();
  const b = await page.evaluate(() => ({ ...butterfly }));
  expect(b.x).toBeCloseTo(0.7, 2);
  expect(b.y).toBeCloseTo(0.3, 2);
});

test.describe('touch gameplay', () => {
  test.use({ hasTouch: true });
  test('touching the screen with a finger moves the butterfly there', async ({ page }) => {
    await page.goto('./game/');
    const vp = page.viewportSize();
    await page.touchscreen.tap(vp.width * 0.25, vp.height * 0.6);
    const b = await page.evaluate(() => ({ ...butterfly }));
    expect(b.x).toBeCloseTo(0.25, 2);
    expect(b.y).toBeCloseTo(0.6, 2);
    const box = await page.locator('#butterfly').boundingBox();
    expect(Math.abs(box.x + box.width / 2 - vp.width * 0.25)).toBeLessThan(1.5);
  });

  test('the game page disables browser scroll/zoom gestures', async ({ page }) => {
    await page.goto('./game/');
    expect(await page.evaluate(() => getComputedStyle(document.body).touchAction)).toBe('none');
  });
});

test('red spiders hop toward the butterfly', async ({ page }) => {
  await page.clock.install();
  await page.goto('./game/');
  await expect(page.locator('#spiders img')).toHaveCount(1);
  const dist = () => page.evaluate(() => spiders.map(s =>
    Math.hypot((s.x - butterfly.x) * innerWidth, (s.y - butterfly.y) * innerHeight)));
  const before = await dist();
  await page.clock.runFor(2500);
  expect(await dist()).toEqual(before);   // still waiting at the start
  await page.clock.runFor(1500);
  const after = await dist();
  after.forEach((d, i) => expect(d).toBeLessThan(before[i]));
});

test('touching a spider kills the butterfly: GAME OVER', async ({ page }) => {
  await page.clock.install();
  await page.goto('./game/');
  await expect(page.locator('#gameover')).toBeHidden();
  await page.evaluate(() => { spiders[0].x = butterfly.x; spiders[0].y = butterfly.y; });
  await page.clock.runFor(100);
  await expect(page.locator('#gameover')).toBeVisible();
  await expect(page.locator('#gameover')).toHaveText('GAME OVER');
});

test('more spiders appear over time and hop slower than the butterfly', async ({ page }) => {
  await page.clock.install();
  await page.goto('./game/');
  await page.clock.runFor(100);
  const count = () => page.evaluate(() => spiders.length);
  const c0 = await count();
  await page.clock.runFor(20000);
  expect(await count()).toBeGreaterThan(c0);
  expect(await page.evaluate(() => (SPIDER_HOP_DIST / SPIDER_HOP_SECONDS) < BUTTERFLY_SPEED)).toBe(true);
});

test.describe('drained butterfly', () => {
  const widthOf = (page) => page.locator('#butterfly').evaluate(e => e.getBoundingClientRect().width);

  test('butterfly is normal while playing', async ({ page }) => {
    await page.goto('./game/');
    await expect(page.locator('#butterfly')).not.toHaveClass(/drained/);
    expect(await page.locator('#butterfly').evaluate(e => getComputedStyle(e).animationName)).toBe('none');
  });

  test('a spider kill starts the drained animation', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { spiders[0].x = butterfly.x; spiders[0].y = butterfly.y; });
    await page.clock.runFor(100);
    const b = page.locator('#butterfly');
    await expect(b).toHaveClass(/drained/);
    expect(await b.evaluate(e => getComputedStyle(e).animationName)).toBe('butterfly-drained');
  });

  test('it ends squeezed narrow and with its colour drained', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    const full = await widthOf(page);
    await page.evaluate(() => { spiders[0].x = butterfly.x; spiders[0].y = butterfly.y; });
    await page.clock.runFor(100);
    await expect.poll(() => widthOf(page), { timeout: 6000 }).toBeLessThan(full * 0.35);
    const b = page.locator('#butterfly');
    await expect.poll(() => b.evaluate(e => getComputedStyle(e).filter), { timeout: 6000 }).toContain('saturate(0.05)');
    // the husk stays squeezed after the animation ends
    expect(await widthOf(page)).toBeLessThan(full * 0.35);
  });

  test('it passes through intermediate frames (a real sequence)', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    const full = await widthOf(page);
    await page.evaluate(() => { spiders[0].x = butterfly.x; spiders[0].y = butterfly.y; });
    await page.clock.runFor(100);
    await page.waitForTimeout(700);
    const mid = await widthOf(page);
    expect(mid).toBeGreaterThan(full * 0.3);
    await expect.poll(() => widthOf(page), { timeout: 6000 }).toBeLessThan(full * 0.35);
  });

  test('running out of time drains it too', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { spiders.length = 0; window.spawnSpider = () => {}; });
    await page.clock.runFor(61000);
    await expect(page.locator('#butterfly')).toHaveClass(/drained/);
  });

  test('the rainbow ring is hidden when the butterfly dies', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { showRainbow(); spiders[0].x = butterfly.x; spiders[0].y = butterfly.y; });
    await page.clock.runFor(100);
    await expect(page.locator('#rainbow')).not.toHaveClass(/show/);
  });
});

test.describe('try again', () => {
  const dieBySpider = async (page) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { window.__marker = 1; spiders[0].x = butterfly.x; spiders[0].y = butterfly.y; });
    await page.clock.runFor(100);
    await expect(page.locator('#gameover')).toBeVisible();
  };

  test('TRY AGAIN is hidden while playing and shown under GAME OVER', async ({ page }) => {
    await page.goto('./game/');
    await expect(page.locator('#tryagain')).toBeHidden();
    await dieBySpider(page);
    const t = page.locator('#tryagain');
    await expect(t).toBeVisible();
    await expect(t).toHaveText('TRY AGAIN');
    const go = await page.locator('#gameover').evaluate(e => {
      const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().bottom;
    });
    expect((await t.boundingBox()).y).toBeGreaterThan(go);
  });

  test('it is a rainbow gradient that moves', async ({ page }) => {
    await dieBySpider(page);
    const t = page.locator('#tryagain');
    const css = await t.evaluate(e => { const c = getComputedStyle(e); return [c.backgroundImage, c.animationName, c.color]; });
    expect(css[0]).toContain('linear-gradient');
    expect(css[0]).toContain('255, 0, 0');
    expect(css[1]).toBe('rainbow-slide');
    expect(css[2]).toBe('rgba(0, 0, 0, 0)');
    const pos = () => t.evaluate(e => getComputedStyle(e).backgroundPositionX);
    const a = await pos();
    await expect.poll(pos).not.toBe(a);
  });

  test('also shown when time runs out', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { spiders.length = 0; window.spawnSpider = () => {}; });
    await page.clock.runFor(61000);
    await expect(page.locator('#tryagain')).toBeVisible();
  });

  test('input right after game over is ignored', async ({ page }) => {
    await dieBySpider(page);
    await page.keyboard.press('ArrowLeft');
    await page.mouse.click(50, 300);
    expect(await page.evaluate(() => window.__marker)).toBe(1);
    await expect(page.locator('#gameover')).toBeVisible();
  });

  test('any key starts a new game', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await dieBySpider(page);
    await page.clock.runFor(1000);
    await page.keyboard.press('KeyX');
    await page.waitForFunction(() => window.__marker === undefined);
    await expect(page.locator('#gameover')).toBeHidden();
    await expect(page.locator('#tryagain')).toBeHidden();
    await expect(page.locator('#score')).toHaveText('00000');
    await expect(page.locator('#butterfly')).not.toHaveClass(/drained/);
  });

  test('a mouse click starts a new game', async ({ page, isMobile }) => {
    test.skip(isMobile, 'covered by tap test');
    await dieBySpider(page);
    await page.clock.runFor(1000);
    await page.mouse.click(200, 200);
    await page.waitForFunction(() => window.__marker === undefined);
    await expect(page.locator('#gameover')).toBeHidden();
  });

  test.describe('touch', () => {
    test.use({ hasTouch: true });
    test('a tap starts a new game', async ({ page }) => {
      await dieBySpider(page);
      await page.clock.runFor(1000);
      await page.touchscreen.tap(200, 200);
      await page.waitForFunction(() => window.__marker === undefined);
      await expect(page.locator('#gameover')).toBeHidden();
    });
  });
});
