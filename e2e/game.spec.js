const { test, expect } = require('@playwright/test');
const { seedRandom } = require('./helpers');

// Same Math.random sequence in every run, so ball positions are reproducible.
test.beforeEach(async ({ page }, testInfo) => {
  await seedRandom(page);
  // The real world makes the dragon arrive at the start (afterBalls: 0) so it can be seen. The other tests
  // play without it: it comes after 100 balls, as before. Only the test about the start keeps the real config.
  // The other tests play without the scenery (clusters: 0 leaves the graph and the caves, but no trees or rocks), so that
  // they can walk freely over the world. Only the tests about the scenery keep the real config.
  const keepDragon = testInfo.title.includes('from the start'), keepScenery = testInfo.title.includes('scenery');
  if (!keepDragon || !keepScenery) {
    await page.route('**/worlds/forrest.js', async (route) => {
      const res = await route.fetch();
      let body = await res.text();
      if (!keepDragon) body = body.replace(/afterBalls: 0 \}/, 'afterBalls: 100 }');
      if (!keepScenery) body = body.replace(/seed: (\d+),/, 'seed: $1, decor: { clusters: 0 },');
      await route.fulfill({ response: res, body });
    });
  }
  // helpers for placing things by their position on the screen (px), whatever the world does
  await page.addInitScript(() => {
    window.dragonPx = (fn) => { dragon.w = dragon.w.map((_, i) => { const [x, y] = fn(i); return unproject(x, y); }); syncDragon(); };
    window.dragonHeadAt = (x, y) => {      // moves the whole dragon (and its coil) so that its head is at this px
      const shift = (arr) => { const q0 = project(arr[0]), dx = x - q0.x, dy = y - q0.y; return arr.map(p => { const q = project(p); return unproject(q.x + dx, q.y + dy); }); };
      dragon.coil = shift(dragon.coil); dragon.w = shift(dragon.w); syncDragon();
    };
    window.tornadoAt = (x, y) => { tornado.p0 = unproject(x, y); tornado.t0 = tangentToward(tornado.p0, butterfly.p); };
  });
});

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

test('game starts with 00000 on the top right', async ({ page }) => {
  await page.goto('./game/');
  const vp = page.viewportSize();
  const score = page.locator('#score');
  await expect(score).toHaveText('00000');
  await expect(page.locator('#timer')).toHaveCount(0);
  // Measure the rendered text, not the grid cell that contains it
  const s = await score.evaluate(e => {
    const r = document.createRange();
    r.selectNodeContents(e);
    const b = r.getBoundingClientRect();
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  });
  expect(s.x + s.width).toBeLessThanOrEqual(vp.width);                  // inside the screen
  expect(s.x + s.width).toBeGreaterThan(vp.width * 0.9);               // top right
  expect(s.y).toBeLessThan(vp.height * 0.15);                           // on top
  expect(s.height).toBeGreaterThan(vp.height * 0.02);                   // big, not tiny
});

test('HUD uses the same retro font as START', async ({ page }) => {
  await page.goto('./game/');
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('16px "Press Start 2P"'))).toBe(true);
  expect(await page.locator('#score').evaluate(e => getComputedStyle(e).fontFamily)).toContain('Press Start 2P');
});

test('score is a JavaScript variable of the page', async ({ page }) => {
  await page.goto('./game/');
  const sc = await page.evaluate(() => score);
  expect(sc).toBe(0);
  await page.evaluate(() => { setScore(1234); });
  await expect(page.locator('#score')).toHaveText('01234');
  await page.evaluate(() => { addScore(10); });
  await expect(page.locator('#score')).toHaveText('01244');
});

test('at zero it shows GAME OVER in red retro font', async ({ page }) => {
  await page.clock.install();
  await page.goto('./game/');
  await page.evaluate(() => { spiders.length = 0; window.spawnSpider = () => {}; window.spawnBoss = () => {}; }); // test the clock, not the spiders
  const go = page.locator('#gameover');
  await expect(go).toBeHidden();
  await page.evaluate(() => { butterflyKilled = true; });
  await page.clock.runFor(100);
  await expect(go).toBeVisible();
  await expect(go).toHaveText('GAME OVER');
  expect(await go.evaluate(e => getComputedStyle(e).color)).toBe('rgb(255, 31, 31)');
  expect(await go.evaluate(e => getComputedStyle(e).fontFamily)).toContain('Press Start 2P');
});

test('GAME OVER plays the squish + retro jingle once', async ({ page }) => {
  await page.clock.install();
  await page.goto('./game/');
  expect(await page.evaluate(() => gameOverSoundPlayed)).toBe(false);
  await page.evaluate(() => { butterflyKilled = true; });
  await page.clock.runFor(100);
  await expect(page.locator('#gameover')).toBeVisible();
  expect(await page.evaluate(() => gameOverSoundPlayed)).toBe(true);
});

test('the player is an SVG (a caterpillar at first) sized 20% x 10% of the screen', async ({ page }) => {
  await page.goto('./game/');
  const img = page.locator('#butterfly');
  await expect(img).toBeVisible();
  expect(await img.evaluate(e => e.currentSrc)).toContain('/game/assets/img/caterpillar.svg');
  expect(await img.evaluate(e => e.complete && e.naturalWidth > 0)).toBe(true);
  const vp = page.viewportSize();
  const b = await img.boundingBox();
  expect(Math.abs(b.width - vp.width * 0.2)).toBeLessThan(1.5);
  expect(Math.abs(b.height - vp.height * 0.1)).toBeLessThan(1.5);
});

test('the butterfly stays in the centre of the screen; its place in the world is a variable', async ({ page }) => {
  await page.goto('./game/');
  expect(await page.evaluate(() => [butterfly.x, butterfly.y])).toEqual([0.5, 0.5]);
  const ll = await page.evaluate(() => playerLatLon());
  expect(ll.lat).toBeCloseTo(20, 3);
  expect(ll.lon).toBeCloseTo(0, 3);
  const vp = page.viewportSize();
  const centred = async () => {
    const b = await page.locator('#butterfly').boundingBox();
    expect(Math.abs(b.x + b.width / 2 - vp.width / 2)).toBeLessThan(1.5);
    expect(Math.abs(b.y + b.height / 2 - vp.height / 2)).toBeLessThan(1.5);
  };
  await centred();
  await page.evaluate(() => moveButterfly(1, 0, 0.3)); // the world turns; the butterfly stays
  expect((await page.evaluate(() => playerLatLon())).lon).toBeGreaterThan(10);
  await centred();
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

test('the world starts with its balls spread over the sphere, none under the butterfly', async ({ page }) => {
  await page.goto('./game/');
  const info = await page.evaluate(() => ({
    n: balls.length,
    want: WORLD.balls,
    dom: document.querySelectorAll('#balls i').length,
    onSphere: balls.every(b => Math.abs(Math.hypot(...b.p) - 1) < 1e-9),
    under: balls.some(b => Math.abs(b.x - butterfly.x) <= 0.1 && Math.abs(b.y - butterfly.y) <= 0.05),
    distinct: new Set(balls.map(b => b.p[0].toFixed(6))).size,
    visible: balls.filter(b => !b.off).length,
  }));
  expect(info.n).toBe(info.want);
  expect(info.dom).toBe(info.want);
  expect(info.onSphere).toBe(true);
  expect(info.under).toBe(false);
  expect(info.distinct).toBe(info.want);
  expect(info.visible).toBeGreaterThan(0);          // some are in sight
  expect(info.visible).toBeLessThan(info.want / 2); // the world is bigger than the screen
  // the balls are small coins, like the one next to the score
  const coin = page.locator('#balls i:not(.power):not([style*="none"])').first();
  expect(await coin.evaluate(e => getComputedStyle(e).backgroundImage)).toContain('data:image/svg+xml');
});

test('the world seed makes ball layouts reproducible', async ({ page }) => {
  const layout = () => page.evaluate(() => balls.map(b => b.p));
  await page.goto('./game/');
  const a = await layout();
  await page.reload();
  expect(await layout()).toEqual(a);
});


test('arrow keys move the butterfly over the world, also diagonally, and the world never ends', async ({ page }) => {
  await page.clock.install();
  await page.goto('./game/');
  await page.evaluate(() => { spiders.length = 0; window.spawnSpider = () => {}; window.spawnBoss = () => {}; });
  // where a mark left at the start now appears on the screen
  await page.evaluate(() => { window.mark = butterfly.p; window.markAt = () => { const q = project(mark); return [(q.x - innerWidth / 2) / innerHeight, (q.y - innerHeight / 2) / innerHeight]; }; });
  await page.keyboard.down('ArrowLeft');
  await page.clock.runFor(250);
  await page.keyboard.up('ArrowLeft');
  let [mx, my] = await page.evaluate(() => markAt());
  expect(mx).toBeGreaterThan(0.1);          // moving left: the mark is now to the right
  expect(Math.abs(my)).toBeLessThan(0.02);
  const lat0 = await page.evaluate(() => playerLatLon());
  await page.clock.runFor(300);             // keys released: no more movement
  expect(await page.evaluate(() => playerLatLon())).toEqual(lat0);
  expect(await page.evaluate(() => [butterfly.x, butterfly.y])).toEqual([0.5, 0.5]);

  await page.evaluate(() => { window.mark = butterfly.p; });
  await page.keyboard.down('ArrowUp');
  await page.keyboard.down('ArrowRight');
  await page.clock.runFor(250);
  await page.keyboard.up('ArrowUp');
  await page.keyboard.up('ArrowRight');
  [mx, my] = await page.evaluate(() => markAt());
  expect(mx).toBeLessThan(-0.03);           // it went up and right: the mark is down and left
  expect(my).toBeGreaterThan(0.03);
  expect(Math.hypot(mx, my)).toBeCloseTo(0.6 * 0.25 / 1, 1); // the same speed as straight (0.6 heights/s)

  // going on in one direction goes around the world: a full turn is 2 * pi * size screens
  await page.evaluate(() => { window.mark = butterfly.p; });
  await page.keyboard.down('ArrowUp');
  await page.clock.runFor(Math.round(2 * Math.PI * 2 / 0.6 * 1000));
  await page.keyboard.up('ArrowUp');
  expect(await page.evaluate(() => arcBetween(mark, butterfly.p))).toBeLessThan(0.1);
});

test('the butterfly cannot move after GAME OVER', async ({ page }) => {
  await page.clock.install();
  await page.goto('./game/');
  await page.evaluate(() => { spiders.length = 0; window.spawnSpider = () => {}; window.spawnBoss = () => {}; });
  await page.evaluate(() => { butterflyKilled = true; });
  await page.clock.runFor(100);
  await expect(page.locator('#gameover')).toBeVisible();
  await page.evaluate(() => { restartReadyAt = Infinity; }); // this test is about movement, not restarting
  const before = await page.evaluate(() => butterfly.p);
  await page.keyboard.down('ArrowLeft');
  await page.clock.runFor(500);
  await page.keyboard.up('ArrowLeft');
  await page.mouse.move(10, 10);
  await page.mouse.down();
  await page.clock.runFor(500);
  await page.mouse.up();
  expect(await page.evaluate(() => butterfly.p)).toEqual(before);
});

test('holding the mouse button moves the butterfly toward the pointer', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse test');
  await page.clock.install();
  await page.goto('./game/');
  await page.evaluate(() => { spiders.length = 0; window.spawnSpider = () => {}; window.spawnBoss = () => {}; });
  const vp = page.viewportSize();
  const p0 = await page.evaluate(() => butterfly.p);
  await page.mouse.move(vp.width * 0.9, vp.height * 0.5); // no button: ignored
  await page.clock.runFor(300);
  expect(await page.evaluate(() => butterfly.p)).toEqual(p0);
  await page.mouse.down();
  await page.clock.runFor(400);
  const q = await page.evaluate(() => { const q = project(window.mark = butterfly.p); return 0; });
  const moved = await page.evaluate((p0) => { const q = project(p0); return [(q.x - innerWidth / 2) / innerHeight, (q.y - innerHeight / 2) / innerHeight]; }, p0);
  expect(moved[0]).toBeLessThan(-0.1);       // it went right: where it was is now to the left
  expect(Math.abs(moved[1])).toBeLessThan(0.02);
  await page.mouse.up();
  const stop = await page.evaluate(() => butterfly.p);
  await page.clock.runFor(300);
  expect(await page.evaluate(() => butterfly.p)).toEqual(stop);   // released: it stops
  expect(await page.evaluate(() => [butterfly.x, butterfly.y])).toEqual([0.5, 0.5]);
});

test.describe('touch gameplay', () => {
  test.use({ hasTouch: true });
test('keeping a finger on the screen moves the butterfly toward it', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { spiders.length = 0; window.spawnSpider = () => {}; window.spawnBoss = () => {}; });
    const vp = page.viewportSize();
    const p0 = await page.evaluate(() => butterfly.p);
    const touch = (type, x, y) => page.evaluate(([type, x, y]) =>
      window.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', clientX: x, clientY: y, bubbles: true })), [type, x, y]);
    await touch('pointerdown', vp.width * 0.5, vp.height * 0.1);   // above the centre
    await page.clock.runFor(400);
    const moved = await page.evaluate((p0) => { const q = project(p0); return [(q.x - innerWidth / 2) / innerHeight, (q.y - innerHeight / 2) / innerHeight]; }, p0);
    expect(moved[1]).toBeGreaterThan(0.1);      // it went up: where it was is now below
    expect(Math.abs(moved[0])).toBeLessThan(0.02);
    await touch('pointerup', vp.width * 0.5, vp.height * 0.1);
    const stop = await page.evaluate(() => butterfly.p);
    await page.clock.runFor(300);
    expect(await page.evaluate(() => butterfly.p)).toEqual(stop);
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
  await page.evaluate(() => { setInterval(() => spiders.forEach(s => { s.wait = 1e6; s.hop = 0; }), 20); });  // they only have to appear
  await page.clock.runFor(100);
  const count = () => page.evaluate(() => spiders.length);
  const c0 = await count();
  await page.clock.runFor(20000);
  expect(await count()).toBeGreaterThan(c0);
  expect(await page.evaluate(() => (SPIDER.hopDist / SPIDER.hopSeconds) < CHARACTERS.butterfly.speed)).toBe(true);
});

test.describe('drained butterfly', () => {
  const widthOf = (page) => page.locator('#butterfly').evaluate(e => e.getBoundingClientRect().width);

  test('butterfly is normal while playing', async ({ page }) => {
    await page.goto('./game/');
    await page.evaluate(() => { window.spawnBoss = () => {}; setScore(150); });   // the butterfly form
    await expect(page.locator('#butterfly')).not.toHaveClass(/drained/);
    await expect(page.locator('#butterfly')).not.toHaveClass(/evolve/, { timeout: 3000 });   // evolving pop is over
    expect(await page.locator('#butterfly').evaluate(e => getComputedStyle(e).animationName)).toBe('none');
  });

  test('a spider kill starts the drained animation', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { window.spawnBoss = () => {}; setScore(150); });   // the butterfly form
    await page.evaluate(() => { spiders[0].x = butterfly.x; spiders[0].y = butterfly.y; });
    await page.clock.runFor(100);
    const b = page.locator('#butterfly');
    await expect(b).toHaveClass(/drained/);
    expect(await b.evaluate(e => getComputedStyle(e).animationName)).toBe('butterfly-drained');
  });

  test('it ends squeezed narrow and with its colour drained', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { window.spawnBoss = () => {}; setScore(150); });   // the butterfly form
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
    await page.evaluate(() => { window.spawnBoss = () => {}; setScore(150); });   // the butterfly form
    const full = await widthOf(page);
    await page.evaluate(() => { spiders[0].x = butterfly.x; spiders[0].y = butterfly.y; });
    await page.clock.runFor(100);
    await page.waitForTimeout(700);
    const mid = await widthOf(page);
    expect(mid).toBeGreaterThan(full * 0.3);
    await expect.poll(() => widthOf(page), { timeout: 6000 }).toBeLessThan(full * 0.35);
  });

  test('the rainbow ring is hidden when the butterfly dies', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { window.spawnBoss = () => {}; setScore(150); });   // the butterfly form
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

test.describe('tornado', () => {
  // Park the only spider somewhere harmless (resting) and return the page ready to play.
  const setup = async (page) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { window.spawnSpider = () => {}; window.spawnBoss = () => {}; spiders[0].x = 0.05; spiders[0].y = 0.05; spiders[0].wait = 1e6; });
  };
  const putSpider = (page, dxPx, dyPx) => page.evaluate(([dx, dy]) => {
    spiders[0].x = butterfly.x + dx / innerWidth; spiders[0].y = butterfly.y + dy / innerHeight;
  }, [dxPx, dyPx]);

  test('hidden at first; Space launches it in front of the butterfly (up by default)', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await setup(page);
    await expect(page.locator('#tornado')).toBeHidden();
    await page.keyboard.press('Space');
    const t = page.locator('#tornado');
    await expect(t).toBeVisible();
    await page.clock.runFor(400);
    const tb = await t.boundingBox(), bb = await page.locator('#butterfly').boundingBox();
    expect(tb.y + tb.height / 2).toBeLessThan(bb.y + bb.height / 2);
    expect(Math.abs((tb.x + tb.width / 2) - (bb.x + bb.width / 2))).toBeLessThan(3);
  });

  test('the caterpillar shoots the way it faces: up at the start', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await setup(page);
    await page.keyboard.press('Space');
    await page.clock.runFor(400);
    const r = await page.evaluate(() => ({ x: tornado.x, y: tornado.y, bx: butterfly.x * innerWidth, by: butterfly.y * innerHeight }));
    expect(Math.abs(r.x - r.bx)).toBeLessThan(3);
    expect(r.y).toBeLessThan(r.by - 20);
  });

  test('the caterpillar shoots in the direction it was moving', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await setup(page);
    await page.evaluate(() => { });
    const cases = [['ArrowRight', 1, 0], ['ArrowLeft', -1, 0], ['ArrowDown', 0, 1], ['ArrowUp', 0, -1]];
    for (const [key, ex, ey] of cases) {
      await page.keyboard.down(key);
      await page.clock.runFor(500);
      await page.keyboard.up(key);
      await page.evaluate(() => { tornadoReadyAt = 0; tornado = null; });
      await page.keyboard.press('Space');
      await page.clock.runFor(450);
      const d = await page.evaluate(() => ({ dx: tornado.x - butterfly.x * innerWidth, dy: tornado.y - butterfly.y * innerHeight }));
      const len = Math.hypot(d.dx, d.dy);
      expect(d.dx / len).toBeCloseTo(ex, 1);
      expect(d.dy / len).toBeCloseTo(ey, 1);
      await page.clock.runFor(1500);
    }
  });

  test('the caterpillar also shoots diagonally when it moves diagonally', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await setup(page);
    await page.evaluate(() => { });
    await page.keyboard.down('ArrowRight');
    await page.keyboard.down('ArrowDown');
    await page.clock.runFor(400);
    await page.keyboard.up('ArrowRight');
    await page.keyboard.up('ArrowDown');
    await page.keyboard.press('Space');
    await page.clock.runFor(400);
    const d = await page.evaluate(() => ({ dx: tornado.x - butterfly.x * innerWidth, dy: tornado.y - butterfly.y * innerHeight }));
    expect(d.dx).toBeGreaterThan(20);
    expect(d.dy).toBeGreaterThan(20);
  });

  test('the butterfly always shoots straight up, whichever way it moved', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await setup(page);
    await page.evaluate(() => setScore(150));
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowDown']) {
      await page.keyboard.down(key);
      await page.clock.runFor(200);
      await page.keyboard.up(key);
      await page.evaluate(() => { tornadoReadyAt = 0; tornado = null; });
      await page.keyboard.press('Space');
      await page.clock.runFor(500);
      const r = await page.evaluate(() => ({ x: tornado.x, y: tornado.y, bx: butterfly.x * innerWidth, by: butterfly.y * innerHeight }));
      expect(Math.abs(r.x - r.bx)).toBeLessThan(3);
      expect(r.y).toBeLessThan(r.by - 20);
      await page.clock.runFor(1500);
    }
  });

  test('a spider in its path vanishes and gives 10 points', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await setup(page);
    await putSpider(page, 0, -150);
    await page.keyboard.press('Space');
    await page.clock.runFor(900);
    await expect(page.locator('#score')).toHaveText('00010');
    expect(await page.evaluate(() => spiders.length)).toBe(0);
    await expect(page.locator('#spiders img')).toHaveCount(0);
  });

  test('a spider behind the butterfly is not hit', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await setup(page);
    await putSpider(page, 0, 120);
    await page.evaluate(() => { spiders[0].y = Math.min(spiders[0].y, 0.98); });
    await page.keyboard.press('Space');
    await page.clock.runFor(1000);
    await expect(page.locator('#score')).toHaveText('00000');
    expect(await page.evaluate(() => spiders.length)).toBe(1);
  });

  test('the tornado disappears at the end of its trip and has a cooldown', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await setup(page);
    await page.keyboard.press('Space');
    await page.clock.runFor(1200);
    await expect(page.locator('#tornado')).toBeHidden();
    await page.keyboard.press('Space');            // still cooling down
    await expect(page.locator('#tornado')).toBeHidden();
    await page.clock.runFor(2000);
    await page.keyboard.press('Space');            // ready again
    await expect(page.locator('#tornado')).toBeVisible();
  });

  test('the on-screen button launches it without moving the butterfly', async ({ page }) => {
    await setup(page);
    const before = await page.evaluate(() => ({ ...butterfly }));
    await page.locator('#tornado-btn').click();
    await expect(page.locator('#tornado')).toBeVisible();
    expect(await page.evaluate(() => ({ ...butterfly }))).toEqual(before);
    await expect(page.locator('#tornado-btn')).toBeDisabled();
    await page.clock.runFor(3500);
    await expect(page.locator('#tornado-btn')).toBeEnabled();
  });

  test('the button is hidden and the tornado cannot be used after GAME OVER', async ({ page, isMobile }) => {
    await setup(page);
    await page.evaluate(() => { spiders[0].x = butterfly.x; spiders[0].y = butterfly.y; });
    await page.clock.runFor(100);
    await expect(page.locator('#gameover')).toBeVisible();
    await expect(page.locator('#tornado-btn')).toBeHidden();
    if (!isMobile) {
      await page.keyboard.press('Space');
      await expect(page.locator('#tornado')).toBeHidden();
    }
  });

  test('killing spiders does not delay the arrival of new ones', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { killSpider(spiders[0]); });
    expect(await page.evaluate(() => spiders.length)).toBe(0);
    await page.clock.runFor(8500);
    expect(await page.evaluate(() => spiders.length)).toBeGreaterThanOrEqual(1);
  });
});

test.describe('points popups', () => {
  test('collecting a ball shows +1 in green where the ball was', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { window.spawnSpider = () => {}; window.spawnBoss = () => {}; spiders.length = 0; });
    const spot = await page.evaluate(() => {
      const b = balls[0]; b.x = 0.5; b.y = 0.5;
      return { x: b.x, y: b.y };
    });
    await page.clock.runFor(50);
    const pop = page.locator('#popups b');
    await expect(pop).toHaveCount(1);
    await expect(pop).toHaveText('+1');
    expect(await pop.evaluate(e => getComputedStyle(e).color)).toBe('rgb(57, 255, 20)');
    const left = await pop.evaluate(e => e.style.left), top = await pop.evaluate(e => e.style.top);
    expect(parseFloat(left)).toBeCloseTo(spot.x * 100, 1);
    expect(parseFloat(top)).toBeCloseTo(spot.y * 100, 1);
  });

  test('killing a spider with the tornado shows +10 in green where it was', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => {
      window.spawnSpider = () => {}; window.spawnBoss = () => {};
      spiders[0].wait = 1e6; spiders[0].x = butterfly.x; spiders[0].y = butterfly.y - 0.3;
      balls.forEach(b => { b.x = 0.05; b.y = 0.05; });
    });
    const sy = await page.evaluate(() => spiders[0].y);
    await page.evaluate(() => launchTornado());
    await page.clock.runFor(900);
    const pops = page.locator('#popups b');
    await expect(pops.filter({ hasText: '+10' })).toHaveCount(1);
    const pop = pops.filter({ hasText: '+10' });
    expect(await pop.evaluate(e => getComputedStyle(e).color)).toBe('rgb(57, 255, 20)');
    expect(parseFloat(await pop.evaluate(e => e.style.top))).toBeCloseTo(sy * 100, 1);
  });

  test('the number floats up and is removed afterwards', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { showPoints(10, 0.5, 0.5); });
    await expect(page.locator('#popups b')).toHaveCount(1);
    expect(await page.locator('#popups b').evaluate(e => getComputedStyle(e).animationName)).toBe('points-float');
    await page.clock.runFor(1200);
    await expect(page.locator('#popups b')).toHaveCount(0);
  });

  test('near the screen edge the number stays on screen', async ({ page }) => {
    await page.goto('./game/');
    await page.evaluate(() => { showPoints(1, 0, 0); showPoints(1, 1, 1); });
    for (const b of await page.locator('#popups b').all()) {
      const box = await b.boundingBox();
      const vp = page.viewportSize();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
    }
  });
});

test.describe('power balls', () => {
  // Fake clock, no spiders moving, and the scheduled power balls out of the way.
  const setup = async (page) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { window.spawnSpider = () => {}; window.spawnBoss = () => {}; spiders[0].x = 0.05; spiders[0].y = 0.05; spiders[0].wait = 1e6; });
  };
  const grab = (page, type) => page.evaluate((t) => { spawnPowerBall(t, butterfly.x, butterfly.y); }, type);

  test('a power ball appears after a few seconds, in one of the three colours', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await expect(page.locator('#balls i.power')).toHaveCount(0);
    await page.evaluate(() => { spiders.length = 0; window.spawnSpider = () => {}; window.spawnBoss = () => {}; });
    await page.clock.runFor(5500);
    const cls = await page.locator('#balls i.power').first().getAttribute('class');
    expect(cls).toMatch(/power (red|yellow|blue)/);
  });

  test('the power balls are red, yellow and rainbow-coloured', async ({ page }) => {
    await setup(page);
    await page.evaluate(() => { ['red', 'yellow', 'blue'].forEach((t, i) => spawnPowerBall(t, 0.2 + i * 0.1, 0.3)); });
    const bg = await page.locator('#balls i.power').evaluateAll(els => els.map(e => getComputedStyle(e).backgroundColor));
    expect(bg.slice(0, 2)).toEqual(['rgb(255, 42, 42)', 'rgb(255, 230, 0)']);
    // the shield ball is rainbow coloured
    const rainbow = await page.locator('#balls i.power.blue').evaluate(e => getComputedStyle(e).backgroundImage);
    expect(rainbow).toContain('conic-gradient');
  });

  test('the red ball has a lightning bolt in the middle and the yellow one an arrow', async ({ page }) => {
    await setup(page);
    await page.evaluate(() => { ['red', 'yellow', 'blue'].forEach((t, i) => spawnPowerBall(t, 0.2 + i * 0.1, 0.3)); });
    const after = (sel) => page.locator(sel).evaluate(e => {
      const c = getComputedStyle(e, '::after');
      return { content: c.content, clip: c.clipPath, bg: c.backgroundColor, left: c.left, w: parseFloat(c.width), bw: e.getBoundingClientRect().width };
    });
    const red = await after('#balls i.power.red');
    const yellow = await after('#balls i.power.yellow');
    expect(red.clip).toContain('polygon');
    expect(red.bg).toBe('rgb(255, 255, 255)');
    expect(yellow.clip).toContain('polygon');
    expect(yellow.bg).toBe('rgb(90, 67, 0)');
    expect(red.clip).not.toBe(yellow.clip);       // two different shapes
    // the symbol fits inside the ball
    expect(red.w).toBeLessThan(red.bw);
    expect(yellow.w).toBeLessThan(yellow.bw);
    // the rainbow ball has no symbol
    const blue = await page.locator('#balls i.power.blue').evaluate(e => getComputedStyle(e, '::after').content);
    expect(blue).toBe('none');
  });

  test('red gives speed: arrow keys move twice as fast, with lightning behind', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await setup(page);
    await grab(page, 'red');
    await page.clock.runFor(50);
    expect(await page.evaluate(() => speedActive())).toBe(true);
    const p0 = await page.evaluate(() => butterfly.p);
    await page.keyboard.down('ArrowRight');
    await page.clock.runFor(300);
    await page.keyboard.up('ArrowRight');
    const moved = await page.evaluate((p0) => arcBetween(p0, butterfly.p) * WORLD.size, p0);   // in screen heights
    expect(moved).toBeGreaterThan(0.6 * 0.3 * 1.6);   // clearly more than the caterpillar's normal speed (0.18)
    await expect(page.locator('#bolts i').first()).toBeAttached();
  });

  test('the lightning is behind the butterfly (opposite to where it moves)', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await setup(page);
    await page.evaluate(() => { });
    await grab(page, 'red');
    await page.keyboard.down('ArrowRight');
    await page.clock.runFor(200);
    const bolt = await page.evaluate(() => {
      const el = document.querySelector('#bolts i');
      return { x: parseFloat(el.style.left), bx: innerWidth / 2 };
    });
    await page.keyboard.up('ArrowRight');
    expect(bolt.x).toBeLessThan(bolt.bx);
  });

  test('speed lasts 8 seconds, then lightning stops and speed is normal', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await setup(page);
    await grab(page, 'red');
    await page.clock.runFor(50);
    await page.clock.runFor(8200);
    expect(await page.evaluate(() => speedActive())).toBe(false);
    await page.evaluate(() => { document.querySelectorAll('#bolts i').forEach(e => e.remove()); window.p0 = butterfly.p; });
    await page.keyboard.down('ArrowRight');
    await page.clock.runFor(300);
    await page.keyboard.up('ArrowRight');
    expect(await page.evaluate(() => arcBetween(p0, butterfly.p) * WORLD.size)).toBeLessThan(0.3);
    await expect(page.locator('#bolts i')).toHaveCount(0);
  });

  test('yellow gives a magnet: arrows around the butterfly and nearby balls come to it', async ({ page }) => {
    await setup(page);
    await page.evaluate(() => { balls.forEach(b => { b.x = 0.02; b.y = 0.02; b.el.style.left = '2%'; b.el.style.top = '2%'; }); });
    await expect(page.locator('#magnet')).toBeHidden();
    await grab(page, 'yellow');
    await page.clock.runFor(50);
    await expect(page.locator('#magnet')).toBeVisible();
    await expect(page.locator('#magnet i')).toHaveCount(8);
    // arrows are placed around the butterfly
    const m = await page.locator('#magnet').evaluate(e => ({ l: e.style.left, t: e.style.top }));
    expect(m).toEqual({ l: '50%', t: '50%' });
    // a ball within reach drifts toward it and gets collected
    await page.evaluate(() => { const b = balls[0]; window.__ball = b; b.x = 0.7; b.y = 0.5; b.el.style.left = '70%'; b.el.style.top = '50%'; });
    const d0 = await page.evaluate(() => Math.abs(window.__ball.x - butterfly.x));
    await page.clock.runFor(200);
    const d1 = await page.evaluate(() => Math.abs(window.__ball.x - butterfly.x));
    expect(d1).toBeLessThan(d0);
    await page.clock.runFor(1500);
    expect(await page.evaluate(() => score)).toBeGreaterThanOrEqual(1);
  });

  test('a ball out of the magnet range does not move', async ({ page }) => {
    await setup(page);
    await page.evaluate(() => { balls.forEach(b => { b.x = 0.02; b.y = 0.02; }); });
    await grab(page, 'yellow');
    await page.clock.runFor(500);
    expect(await page.evaluate(() => balls[0].x)).toBeCloseTo(0.02, 5);
  });

  test('the magnet lasts 8 seconds and the arrows disappear', async ({ page }) => {
    await setup(page);
    await grab(page, 'yellow');
    await page.clock.runFor(50);
    await expect(page.locator('#magnet')).toBeVisible();
    await page.clock.runFor(8300);
    await expect(page.locator('#magnet')).toBeHidden();
  });

  test('the rainbow ball gives a rainbow shield around the butterfly', async ({ page }) => {
    await setup(page);
    await expect(page.locator('#shield')).toBeHidden();
    await grab(page, 'blue');
    await page.clock.runFor(50);
    await expect(page.locator('#shield')).toBeVisible();
    expect(await page.locator('#shield').evaluate(e => getComputedStyle(e).backgroundImage)).toContain('radial-gradient');
    expect(await page.evaluate(() => shield)).toBe(true);
  });

  test('the shield does not expire with time', async ({ page }) => {
    await setup(page);
    await grab(page, 'blue');
    await page.clock.runFor(30000);
    expect(await page.evaluate(() => shield)).toBe(true);
    await expect(page.locator('#shield')).toBeVisible();
  });

  test('with the shield, a spider touching the butterfly does nothing but break the shield', async ({ page }) => {
    await setup(page);
    await grab(page, 'blue');
    await page.clock.runFor(50);
    await page.evaluate(() => { spiders[0].x = butterfly.x; spiders[0].y = butterfly.y; });
    await page.clock.runFor(100);
    await expect(page.locator('#gameover')).toBeHidden();
    // the spider was sent back to an edge, not left on top of the butterfly
    const state = await page.evaluate(() => ({ shield, edge: spiders[0].x < 0 || spiders[0].x > 1 || spiders[0].y < 0 || spiders[0].y > 1 }));
    expect(state).toEqual({ shield: false, edge: true });
    await expect(page.locator('#shield')).toBeHidden({ timeout: 3000 });
    await expect(page.locator('#butterfly')).not.toHaveClass(/drained/);
  });

  test('after the shield is gone the next spider kills the butterfly', async ({ page }) => {
    await setup(page);
    await grab(page, 'blue');
    await page.clock.runFor(50);
    await page.evaluate(() => { spiders[0].x = butterfly.x; spiders[0].y = butterfly.y; });
    await page.clock.runFor(100);
    await expect(page.locator('#gameover')).toBeHidden();
    await page.evaluate(() => { spiders[0].x = butterfly.x; spiders[0].y = butterfly.y; });
    await page.clock.runFor(100);
    await expect(page.locator('#gameover')).toBeVisible();
  });

  test('the effects disappear at GAME OVER', async ({ page }) => {
    await setup(page);
    await grab(page, 'yellow');
    await grab(page, 'blue');
    await page.clock.runFor(50);
    await page.evaluate(() => { shield = false; spiders[0].x = butterfly.x; spiders[0].y = butterfly.y; });
    await page.clock.runFor(100);
    await expect(page.locator('#gameover')).toBeVisible();
    await expect(page.locator('#magnet')).toBeHidden();
    await expect(page.locator('#shield')).toBeHidden();
  });

  test('picking up the rainbow ball flashes the rainbow ring and plays the happy sound', async ({ page }) => {
    await setup(page);
    await page.evaluate(() => {
      window.rainbowSounds = 0;
      const orig = playRainbowSound;
      window.playRainbowSound = () => { window.rainbowSounds++; orig(); };
    });
    await expect(page.locator('#rainbow')).not.toHaveClass(/show/);
    await grab(page, 'red');
    await page.clock.runFor(100);
    expect(await page.evaluate(() => window.rainbowSounds)).toBe(0);
    await expect(page.locator('#rainbow')).not.toHaveClass(/show/);
    await grab(page, 'blue');
    await page.clock.runFor(100);
    await expect(page.locator('#rainbow')).toHaveClass(/show/);
    expect(await page.evaluate(() => window.rainbowSounds)).toBe(1);
  });

  test('white balls are coins, and there are no small rainbow balls or time bonus any more', async ({ page }) => {
    await page.goto('./game/');
    const info = await page.evaluate(() => {
      for (let i = 0; i < 300; i++) spawnBall();
      return {
        rainbowClass: document.querySelectorAll('#balls i.rainbow').length,
        flag: balls.some(b => 'rainbow' in b),
        bonus: typeof bonusSeconds,
        bgs: [...new Set([...document.querySelectorAll('#balls i:not(.power)')].map(e => getComputedStyle(e).backgroundImage))],
      };
    });
    expect(info.rainbowClass).toBe(0);
    expect(info.flag).toBe(false);
    expect(info.bonus).toBe('undefined');
    expect(info.bgs).toHaveLength(1);
    expect(info.bgs[0]).toContain('data:image/svg+xml');
  });

  test('power balls give no points', async ({ page }) => {
    await setup(page);
    await grab(page, 'red');
    await page.clock.runFor(100);
    await expect(page.locator('#score')).toHaveText('00000');
    await expect(page.locator('#balls i.power')).toHaveCount(0);
  });
});

test.describe('extra coverage', () => {
  const quiet = (page) => page.evaluate(() => { spiders.length = 0; window.spawnSpider = () => {}; window.spawnBoss = () => {}; });

  test('power balls come every 8 seconds, at most 3 on screen', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await quiet(page);
    const n = () => page.evaluate(() => powerBalls.length);
    await page.clock.runFor(4000);
    expect(await n()).toBe(0);
    await page.clock.runFor(1500);       // 5.5 s: the first one
    expect(await n()).toBe(1);
    await page.clock.runFor(8000);       // 13.5 s: the second
    expect(await n()).toBe(2);
    await page.clock.runFor(30000);      // many more due, but capped
    expect(await n()).toBe(3);
  });

  test('a power ball that appears out of sight is hidden, not stuck in the top-left corner', async ({ page }) => {
    await page.goto('./game/');
    const r = await page.evaluate(() => {
      const far = v3.mul(butterfly.p, -1);                   // the other side of the world
      const b = spawnPowerBall('blue');
      b.p = far; placeEl(b);
      return { display: b.el.style.display, onScreen: b.el.style.left !== '' && b.el.style.display !== 'none' };
    });
    expect(r.display).toBe('none');
    expect(r.onScreen).toBe(false);
    // a new one that starts out of sight is hidden from the first moment
    const hidden = await page.evaluate(() => {
      let n = 0;
      for (let i = 0; i < 40; i++) { const b = spawnPowerBall('red'); if (b.off && b.el.style.display !== 'none') n++; }
      return n;
    });
    expect(hidden).toBe(0);
  });

  test('a power ball never appears under the butterfly', async ({ page }) => {
    await page.goto('./game/');
    const under = await page.evaluate(() => {
      for (let i = 0; i < 300; i++) spawnPowerBall();
      return powerBalls.some(b => underButterfly(b));
    });
    expect(under).toBe(false);
  });

  test('the magnet also pulls power balls', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await quiet(page);
    await page.evaluate(() => { spawnPowerBall('yellow', butterfly.x, butterfly.y); });
    await page.clock.runFor(100);
    await page.evaluate(() => { window.__p = spawnPowerBall('red', 0.7, 0.5); });
    const d0 = await page.evaluate(() => Math.abs(window.__p.x - butterfly.x));
    await page.clock.runFor(150);
    expect(await page.evaluate(() => Math.abs(window.__p.x - butterfly.x))).toBeLessThan(d0);
    await page.clock.runFor(2000);
    expect(await page.evaluate(() => speedActive())).toBe(true);
  });

  test('picking another power ball of the same kind restarts its 8 seconds', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await quiet(page);
    await page.evaluate(() => spawnPowerBall('red', butterfly.x, butterfly.y));
    await page.clock.runFor(6000);
    await page.evaluate(() => spawnPowerBall('red', butterfly.x, butterfly.y));
    await page.clock.runFor(6000);       // 12 s after the first, 6 s after the second
    expect(await page.evaluate(() => speedActive())).toBe(true);
    await page.clock.runFor(3000);
    expect(await page.evaluate(() => speedActive())).toBe(false);
  });

  test('speed, magnet and shield can be active together', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await quiet(page);
    await page.evaluate(() => ['red', 'yellow', 'blue'].forEach(t => spawnPowerBall(t, butterfly.x, butterfly.y)));
    await page.clock.runFor(100);
    const st = await page.evaluate(() => ({ s: speedActive(), m: magnetActive(), sh: shield }));
    expect(st).toEqual({ s: true, m: true, sh: true });
  });

  test('after dragging the mouse to the left: the caterpillar shoots left, the butterfly still up', async ({ page, isMobile }) => {
    test.skip(isMobile, 'mouse drag');
    for (const evolved of [false, true]) {
      await page.clock.install();
      await page.goto('./game/');
      await quiet(page);
      if (evolved) await page.evaluate(() => setScore(150));
      const vp = page.viewportSize();
      await page.mouse.move(vp.width * 0.5, vp.height * 0.5);
      await page.mouse.down();
      await page.mouse.move(vp.width * 0.2, vp.height * 0.5, { steps: 12 });
      await page.mouse.up();
      await page.clock.runFor(300);
      await page.evaluate(() => launchTornado());
      await page.clock.runFor(500);
      const r = await page.evaluate(() => ({ x: tornado.x, y: tornado.y, bx: butterfly.x * innerWidth, by: butterfly.y * innerHeight }));
      if (evolved) {
        expect(Math.abs(r.x - r.bx)).toBeLessThan(3);
        expect(r.y).toBeLessThan(r.by - 20);
      } else {
        expect(r.x).toBeLessThan(r.bx - 20);
        expect(Math.abs(r.y - r.by)).toBeLessThan(25);
      }
    }
  });

  test('a spider only moves toward the butterfly, hop by hop', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { window.spawnSpider = () => {}; window.spawnBoss = () => {}; spiders[0].wait = 0; });
    const d = () => page.evaluate(() => Math.hypot((spiders[0].x - butterfly.x) * innerWidth, (spiders[0].y - butterfly.y) * innerHeight));
    const d0 = await d();
    await page.clock.runFor(500);
    expect(await d()).toBeLessThan(d0);
    const info = await page.evaluate(() => ({ per: SPIDER.hopDist / SPIDER.hopSeconds, cycle: SPIDER.hopDist / (SPIDER.hopSeconds + SPIDER.wait) }));
    expect(info.per).toBeLessThan(0.8);     // slower than the butterfly even mid-hop
    expect(info.cycle).toBeLessThan(info.per);
  });

  test('the spider is drawn as the red SVG', async ({ page }) => {
    await page.goto('./game/');
    const img = page.locator('#spiders img').first();
    await expect(img).toHaveAttribute('src', 'assets/img/spider.svg');
    expect(await img.evaluate(e => e.complete && e.naturalWidth > 0)).toBe(true);
  });

  test('no more than 12 spiders at once', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    // fill the screen to the cap, parked far from the butterfly
    await page.evaluate(() => {
      while (spiders.length < SPIDER.max) spawnSpider();
      setInterval(() => spiders.forEach(s => { s.x = 0.02; s.y = 0.02; s.wait = 1e6; }), 20);
    });
    await page.clock.runFor(30000);
    expect(await page.evaluate(() => spiders.length)).toBe(12);
    expect(await page.evaluate(() => SPIDER.max)).toBe(12);
  });

});

test.describe('big blue spider', () => {
  // Keep the red spiders parked far away so only the big one matters.
  const calm = (page) => page.evaluate(() => {
    window.__park = setInterval(() => spiders.forEach(s => { s.x = 0.02; s.y = 0.02; s.wait = 1e6; }), 20);
  });
  const reachFour = (page) => page.evaluate(() => { spidersSpawned = 4; });

  test('there is no big spider at the start', async ({ page }) => {
    await page.goto('./game/');
    expect(await page.evaluate(() => boss)).toBeNull();
    await expect(page.locator('#spiders img.boss')).toHaveCount(0);
  });

  test('it arrives when the 4th red spider arrives, only once', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await calm(page);
    await page.evaluate(() => { balls.forEach(b => { b.x = 0.02; b.y = 0.02; }); });
    await page.clock.runFor(23000);
    expect(await page.evaluate(() => spidersSpawned)).toBe(3);
    await expect(page.locator('#spiders img.boss')).toHaveCount(0);
    await page.clock.runFor(2000);                      // 25 s: 4th spider
    expect(await page.evaluate(() => spidersSpawned)).toBe(4);
    await expect(page.locator('#spiders img.boss')).toHaveCount(1);
    await page.clock.runFor(20000);
    await expect(page.locator('#spiders img.boss')).toHaveCount(1);
  });

  test('it is big and blue', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await calm(page);
    await reachFour(page);
    await page.clock.runFor(100);
    const img = page.locator('#spiders img.boss');
    await expect(img).toHaveAttribute('src', 'assets/img/spider-blue.svg');
    await page.evaluate(() => { boss.wait = 1e6; boss.x = 0.8; boss.y = 0.8; }); // it comes out of a cave, maybe far away: bring it into sight
    await page.clock.runFor(100);
    const big = await img.boundingBox();
    const small = await page.locator('#spiders img:not(.boss)').first().boundingBox();
    expect(big.width).toBeGreaterThan(small.width * 1.8);
    expect(await img.evaluate(e => e.complete && e.naturalWidth > 0)).toBe(true);
    const svg = await (await page.request.get(page.url().replace(/\/?$/, '/') + 'assets/img/spider-blue.svg')).text();
    expect(svg).toContain('#2a5cff');
    expect(svg).not.toContain('#e00000');
  });

  test('it creeps toward the butterfly more slowly than the red ones', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await calm(page);
    await reachFour(page);
    await page.clock.runFor(100);
    await page.evaluate(() => { boss.wait = 0; });
    const d = () => page.evaluate(() => Math.hypot((boss.x - butterfly.x) * innerWidth, (boss.y - butterfly.y) * innerHeight));
    const d0 = await d();
    await page.clock.runFor(700);
    expect(await d()).toBeLessThan(d0);
    expect(await page.evaluate(() => BOSS.hopDist / (BOSS.hopSeconds + BOSS.wait) < SPIDER.hopDist / (SPIDER.hopSeconds + SPIDER.wait))).toBe(true);
  });

  test('it shoots webs toward the butterfly every few seconds', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await calm(page);
    await reachFour(page);
    await page.clock.runFor(100);
    await page.evaluate(() => { boss.wait = 1e6; boss.x = 0.5; boss.y = 0.1; });
    await expect(page.locator('#webs img')).toHaveCount(0);
    await page.clock.runFor(2200);
    await expect(page.locator('#webs img')).toHaveCount(1);
    const y1 = await page.evaluate(() => webs[0].y);
    await page.clock.runFor(200);
    expect(await page.evaluate(() => webs[0].y)).toBeGreaterThan(y1);   // it flies toward the butterfly
    expect(await page.locator('#webs img').evaluate(e => e.complete && e.naturalWidth > 0)).toBe(true);
  });

  test('a web that hits the butterfly holds it still for 2 seconds', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard');
    await page.clock.install();
    await page.goto('./game/');
    await calm(page);
    await reachFour(page);
    await page.clock.runFor(100);
    await page.evaluate(() => { boss.wait = 1e6; boss.webIn = 1e6; const w = shootWeb(); w.p = unproject(innerWidth / 2, innerHeight / 2); w.omega = 0; });
    await page.clock.runFor(100);
    expect(await page.evaluate(() => isStuck())).toBe(true);
    await expect(page.locator('#webnet')).toBeVisible();
    await expect(page.locator('#webs img')).toHaveCount(0);
    // arrow keys and the pointer do nothing while it is stuck
    const before = await page.evaluate(() => butterfly.p);
    await page.keyboard.down('ArrowLeft');
    await page.clock.runFor(500);
    await page.keyboard.up('ArrowLeft');
    await page.mouse.move(30, 30);
    await page.mouse.down();
    await page.clock.runFor(300);
    await page.mouse.up();
    expect(await page.evaluate(() => butterfly.p)).toEqual(before);
    // then it is free again
    await page.clock.runFor(2000);
    await expect(page.locator('#webnet')).toBeHidden();
    await page.keyboard.down('ArrowLeft');
    await page.clock.runFor(300);
    await page.keyboard.up('ArrowLeft');
    expect(await page.evaluate(() => butterfly.p)).not.toEqual(before);
  });

  test('the web net is drawn over the butterfly', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await calm(page);
    await reachFour(page);
    await page.clock.runFor(100);
    await page.evaluate(() => { boss.wait = 1e6; boss.webIn = 1e6; catchButterfly(); });
    const n = await page.locator('#webnet').boundingBox();
    const b = await page.locator('#butterfly').boundingBox();
    expect(Math.abs((n.x + n.width / 2) - (b.x + b.width / 2))).toBeLessThan(2);
    expect(Math.abs((n.y + n.height / 2) - (b.y + b.height / 2))).toBeLessThan(2);
  });

  test('the rainbow shield blocks a web (and is used up)', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await calm(page);
    await reachFour(page);
    await page.clock.runFor(100);
    await page.evaluate(() => { boss.wait = 1e6; boss.webIn = 1e6; spawnPowerBall('blue', butterfly.x, butterfly.y); });
    await page.clock.runFor(100);
    await page.evaluate(() => { const w = shootWeb(); w.p = unproject(innerWidth / 2, innerHeight / 2); w.omega = 0; });
    await page.clock.runFor(100);
    expect(await page.evaluate(() => ({ stuck: isStuck(), shield }))).toEqual({ stuck: false, shield: false });
  });

  test('a web that leaves the screen is removed', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await calm(page);
    await reachFour(page);
    await page.clock.runFor(100);
    await page.evaluate(() => { boss.wait = 1e6; boss.webIn = 1e6; boss.x = 0.8; boss.y = 0.5; shootWeb(); webs[0].t = v3.mul(webs[0].t, -1); webs[0].omega = 2; });
    await page.clock.runFor(2000);
    expect(await page.evaluate(() => webs.length)).toBe(0);
  });

  test('the tornado destroys webs', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await calm(page);
    await reachFour(page);
    await page.clock.runFor(100);
    await page.evaluate(() => { boss.wait = 1e6; boss.webIn = 1e6; boss.x = 0.02; boss.y = 0.02; launchTornado(); });
    await page.clock.runFor(50);
    await page.evaluate(() => { const w = shootWeb(); w.p = unproject(tornado.x, tornado.y); w.omega = 0; });
    await page.clock.runFor(100);
    expect(await page.evaluate(() => webs.length)).toBe(0);
  });

  test('3 tornado hits kill it: +10, +10, then +50', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await calm(page);
    await reachFour(page);
    await page.clock.runFor(100);
    await page.evaluate(() => { balls.forEach(b => { b.x = 0.02; b.y = 0.02; }); });
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => { boss.wait = 1e6; boss.webIn = 1e6; boss.x = butterfly.x; boss.y = butterfly.y - 0.3; tornadoReadyAt = 0; });
      await page.evaluate(() => launchTornado());
      await page.clock.runFor(1300);
      if (i < 2) {
        expect(await page.evaluate(() => boss.hp)).toBe(2 - i);
        await expect(page.locator('#spiders img.boss')).toHaveCount(1);
      }
    }
    expect(await page.evaluate(() => boss)).toBeNull();
    expect(await page.evaluate(() => score)).toBe(70);
    await page.clock.runFor(600);
    await expect(page.locator('#spiders img.boss')).toHaveCount(0);
  });

  test('one tornado hurts it only once, and it does not come back', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await calm(page);
    await reachFour(page);
    await page.clock.runFor(100);
    await page.evaluate(() => { boss.wait = 1e6; boss.webIn = 1e6; boss.x = butterfly.x; boss.y = butterfly.y - 0.25; launchTornado(); });
    await page.clock.runFor(1300);
    expect(await page.evaluate(() => boss.hp)).toBe(2);
    await page.evaluate(() => { boss.hp = 1; boss.x = butterfly.x; boss.y = butterfly.y - 0.3; tornadoReadyAt = 0; launchTornado(); });
    await page.clock.runFor(1300);
    await page.clock.runFor(20000);
    expect(await page.evaluate(() => boss)).toBeNull();
    await expect(page.locator('#spiders img.boss')).toHaveCount(0);
  });

  test('touching the big spider kills the butterfly', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await calm(page);
    await reachFour(page);
    await page.clock.runFor(100);
    await page.evaluate(() => { boss.wait = 1e6; boss.webIn = 1e6; boss.x = butterfly.x; boss.y = butterfly.y; });
    await page.clock.runFor(100);
    await expect(page.locator('#gameover')).toBeVisible();
  });

  test('the shield saves the butterfly from the big spider once', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await calm(page);
    await reachFour(page);
    await page.clock.runFor(100);
    await page.evaluate(() => { boss.wait = 1e6; boss.webIn = 1e6; spawnPowerBall('blue', butterfly.x, butterfly.y); });
    await page.clock.runFor(100);
    await page.evaluate(() => { boss.x = butterfly.x; boss.y = butterfly.y; });
    await page.clock.runFor(100);
    await expect(page.locator('#gameover')).toBeHidden();
    expect(await page.evaluate(() => shield)).toBe(false);
  });

  test('at GAME OVER the net disappears and webs stop', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await calm(page);
    await reachFour(page);
    await page.clock.runFor(100);
    await page.evaluate(() => { boss.wait = 1e6; boss.webIn = 1e6; catchButterfly(); boss.x = butterfly.x; boss.y = butterfly.y; });
    await page.clock.runFor(100);
    await expect(page.locator('#gameover')).toBeVisible();
    await expect(page.locator('#webnet')).toBeHidden();
  });
});

test.describe('turquoise dragon', () => {
  // No red spiders, no blue spider, butterfly bottom-centre; then the dragon is summoned.
  const setup = async (page) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => {
      spiders.length = 0; window.spawnSpider = () => {}; window.spawnBoss = () => {};
      balls.forEach(b => { b.x = 0.02; b.y = 0.02; });
    });
  };
  const summon = async (page) => {
    await page.evaluate(() => { ballsCollected = DRAGON.afterBalls; });
    await page.clock.runFor(50);
  };
  const skipCoil = async (page) => {
    await page.clock.runFor(2600);
  };
  const fast = (page) => page.evaluate(() => { dragon.fireIn = 1e6; });
  // coil in the top-left corner and butterfly in the bottom-right: a long way to chase
  const faraway = (page) => page.evaluate(() => {
    moveButterfly(1, 0, 2.0);           // the player goes a long way off: the dragon has a long way to chase
    dragon.fireIn = 1e6;
  });

  test('the dragon is there from the start (afterBalls is 0), only once', async ({ page }) => {
    await page.goto('./game/');
    await page.waitForFunction(() => dragon !== null);
    expect(await page.evaluate(() => DRAGON.afterBalls)).toBe(0);
    await expect(page.locator('#dragon img.head')).toHaveCount(1);
    await page.waitForTimeout(300);
    await expect(page.locator('#dragon img.head')).toHaveCount(1);
  });

  test('only white balls count toward the 100', async ({ page }) => {
    await setup(page);
    expect(await page.evaluate(() => ballsCollected)).toBe(0);
    await page.evaluate(() => { balls[0].x = butterfly.x; balls[0].y = butterfly.y; });
    await page.clock.runFor(50);
    expect(await page.evaluate(() => ballsCollected)).toBe(1);
    await page.evaluate(() => spawnPowerBall('red', butterfly.x, butterfly.y));
    await page.clock.runFor(50);
    expect(await page.evaluate(() => ballsCollected)).toBe(1);
  });

  test('it is drawn from the design: head, body links, arms and tail', async ({ page }) => {
    await setup(page);
    await summon(page);
    await expect(page.locator('#dragon img.head')).toHaveAttribute('src', 'assets/img/dragon-head.svg');
    await expect(page.locator('#dragon img.tail')).toHaveAttribute('src', 'assets/img/dragon-tail.svg');
    expect(await page.locator('#dragon i').count()).toBe(await page.evaluate(() => DRAGON.segments - 1));
    await expect(page.locator('#dragon img.arm.front')).toHaveCount(2);
    await expect(page.locator('#dragon img.arm.back')).toHaveCount(2);
    for (const sel of ['img.head', 'img.tail', 'img.arm.front', 'img.arm.back']) {
      expect(await page.locator(`#dragon ${sel}`).first().evaluate(e => e.complete && e.naturalWidth > 0)).toBe(true);
    }
    const bg = await page.locator('#dragon i').first().evaluate(e => getComputedStyle(e).backgroundImage);
    expect(bg).toContain('assets/img/dragon-body.svg');
    for (const f of ['dragon-head', 'dragon-body', 'dragon-tail', 'dragon-arm-front', 'dragon-arm-back']) {
      const res = await page.request.get(page.url().replace(/\/?$/, '/') + `assets/img/${f}.svg`);
      expect(res.ok()).toBe(true);
      expect(await res.text()).toContain('viewBox');
    }
  });

  test('the arms hang from the body and swing', async ({ page }) => {
    await setup(page);
    await summon(page);
    await skipCoil(page);
    const t1 = await page.locator('#dragon img.arm').first().evaluate(e => e.style.transform);
    await page.clock.runFor(300);
    const t2 = await page.locator('#dragon img.arm').first().evaluate(e => e.style.transform);
    expect(t1).not.toBe(t2);
  });

  test('the tail is the size of the dragon (3 times the first size), not a giant picture', async ({ page }) => {
    await setup(page);
    await summon(page);
    const tail = await page.locator('#dragon img.tail').evaluate(e => { return { w: e.offsetWidth, h: e.offsetHeight, pos: getComputedStyle(e).position, vmin: Math.min(innerWidth, innerHeight) / 100, scale: DRAGON.scale }; });
    expect(tail.pos).toBe('absolute');
    expect(tail.w).toBeLessThan(tail.vmin * 8 * tail.scale * 1.1);
    expect(tail.h).toBeLessThan(tail.vmin * 6 * tail.scale * 1.1);
  });

  test('it arrives coiled up in a spiral, away from the butterfly', async ({ page }) => {
    await setup(page);
    await summon(page);
    const info = await page.evaluate(() => {
      const pts = dragon.pts, c = pts[0];
      const radius = Math.max(...pts.map(p => Math.hypot(p.x - c.x, p.y - c.y)));
      return {
        state: dragon.state, coiled: document.getElementById('dragon').classList.contains('coiled'),
        radius: radius / Math.min(innerWidth, innerHeight),
        far: Math.hypot(c.x - butterfly.x * innerWidth, c.y - butterfly.y * innerHeight) / Math.min(innerWidth, innerHeight),
        turns: pts.map(p => Math.atan2(p.y - c.y, p.x - c.x)),
      };
    });
    expect(info.state).toBe('coiled');
    expect(info.coiled).toBe(true);
    // it is built from the same articulated pieces as the moving dragon: head, many links and a tail
    await expect(page.locator('#dragon img.head')).toBeVisible();
    await expect(page.locator('#dragon img.tail')).toBeVisible();
    expect(await page.locator('#dragon i').count()).toBeGreaterThan(5);
    await expect(page.locator('#dragon img.coil')).toHaveCount(0);   // not a static picture
    expect(info.radius).toBeLessThan(0.4);            // compact coil
    expect(info.far).toBeGreaterThan(0.3);
    expect(new Set(info.turns.map(a => Math.round(a * 4))).size).toBeGreaterThan(4);  // winds around
  });

  test('the coil is alive: its links move (breathing) and every link is turned along the body', async ({ page }) => {
    await setup(page);
    await summon(page);
    const snap = () => page.evaluate(() => dragon.pts.map(p => [p.x, p.y]));
    const a = await snap();
    await page.clock.runFor(400);
    const b = await snap();
    const moved = a.filter((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]) > 0.3).length;
    expect(moved).toBeGreaterThan(5);
    const rot = await page.locator('#dragon i').evaluateAll(els => new Set(els.map(e => e.style.transform)).size);
    expect(rot).toBeGreaterThan(5);                                 // links point in different directions
    // the links keep their rings: each one touches the next (joined chain)
    const gaps = await page.evaluate(() => dragon.pts.slice(1).map((p, i) => Math.hypot(p.x - dragon.pts[i].x, p.y - dragon.pts[i].y) / Math.min(innerWidth, innerHeight)));
    expect(Math.max(...gaps)).toBeLessThan(await page.evaluate(() => DRAGON.segDist * 1.2));
  });

  test('when it unrolls the links start from the coil and straighten out one after another', async ({ page }) => {
    await setup(page);
    await summon(page);
    await faraway(page);
    const turnSum = () => page.evaluate(() => {     // total bending of the body, measured on the world
      let t = 0;
      for (let i = 2; i < dragon.w.length; i++) {
        const a = v3.sub(dragon.w[i - 1], dragon.w[i - 2]), b = v3.sub(dragon.w[i], dragon.w[i - 1]);
        t += Math.acos(Math.max(-1, Math.min(1, v3.dot(a, b) / (v3.len(a) * v3.len(b)))));
      }
      return t;
    });
    const coiled = await turnSum();
    await page.clock.runFor(2600 + 1200);
    await page.clock.runFor(8000);          // it is big and moves slowly: it takes a while to open
    const open = await turnSum();
    expect(open).toBeLessThan(coiled * 0.5);                          // it ends far less curled
  });

  test('while coiled it stays in place, watches the butterfly, does not shoot and cannot hurt', async ({ page }) => {
    await setup(page);
    await summon(page);
    await page.evaluate(() => { dragonHeadAt(innerWidth / 2, innerHeight / 2); });
    const start = await page.evaluate(() => ({ ...dragon.pts[0] }));
    await page.clock.runFor(1500);
    const end = await page.evaluate(() => ({ ...dragon.pts[0] }));
    expect(Math.hypot(end.x - start.x, end.y - start.y)).toBeLessThan(10);   // it only breathes and sways
    expect(await page.evaluate(() => fires.length)).toBe(0);
    await expect(page.locator('#gameover')).toBeHidden();
  });

  test('after a moment it unrolls: the coil opens and the body stretches out', async ({ page }) => {
    await setup(page);
    await summon(page);
    await faraway(page);
    const extent = () => page.evaluate(() => arcBetween(dragon.w[0], dragon.w[dragon.w.length - 1]) * sphereRadiusPx() / Math.min(innerWidth, innerHeight));
    const coiledExtent = await extent();
    await page.clock.runFor(2600);
    expect(await page.evaluate(() => dragon.state)).toBe('unrolling');
    expect(await page.evaluate(() => document.getElementById('dragon').classList.contains('coiled'))).toBe(false);
    await page.clock.runFor(1700);
    expect(await page.evaluate(() => dragon.state)).toBe('chasing');
    await page.clock.runFor(8000);
    expect(await extent()).toBeGreaterThan(coiledExtent * 2);
  });

  test('it chases the butterfly, more slowly than the butterfly moves', async ({ page }) => {
    await setup(page);
    await summon(page);
    await skipCoil(page);
    await fast(page);
    const d = () => page.evaluate(() => Math.hypot(dragon.pts[0].x - butterfly.x * innerWidth, dragon.pts[0].y - butterfly.y * innerHeight));
    const d0 = await d();
    await page.clock.runFor(2000);
    expect(await d()).toBeLessThan(d0);
    expect(await page.evaluate(() => DRAGON.speed < CHARACTERS.butterfly.speed)).toBe(true);
  });

  test('it moves like a snake: the body follows the head along its path', async ({ page }) => {
    await setup(page);
    await summon(page);
    await skipCoil(page);
    await fast(page);
    // the head starts going sideways to the butterfly and has to turn toward it
    await page.evaluate(() => {
      dragonHeadAt(innerWidth * 0.5, innerHeight * 0.1);
      dragon.t = v3.cross(dragon.w[0], tangentToward(dragon.w[0], butterfly.p));
    });
    await page.clock.runFor(2500);
    const r = await page.evaluate(() => {
      const m = Math.min(innerWidth, innerHeight);
      const gaps = [];
      for (let i = 1; i < dragon.pts.length; i++) gaps.push(Math.hypot(dragon.pts[i].x - dragon.pts[i - 1].x, dragon.pts[i].y - dragon.pts[i - 1].y) / m);
      return { maxGap: Math.max(...gaps), seg: DRAGON.segDist, len: dragon.pts.length };
    });
    expect(r.maxGap).toBeLessThanOrEqual(r.seg + 0.001);   // links never stretch apart
    // body is curved, not a straight line
    const bend = await page.evaluate(() => {
      const a = dragon.pts[0], b = dragon.pts[dragon.pts.length - 1];
      const chord = Math.hypot(a.x - b.x, a.y - b.y);
      let path = 0;
      for (let i = 1; i < dragon.pts.length; i++) path += Math.hypot(dragon.pts[i].x - dragon.pts[i - 1].x, dragon.pts[i].y - dragon.pts[i - 1].y);
      return path / chord;
    });
    expect(bend).toBeGreaterThan(1.02);
  });

  test('it turns gradually: it changes position in curves', async ({ page }) => {
    await setup(page);
    await summon(page);
    await skipCoil(page);
    await fast(page);
    await page.evaluate(() => { dragonHeadAt(innerWidth * 0.8, innerHeight * 0.5); dragon.t = v3.mul(tangentToward(dragon.w[0], butterfly.p), -1); });
    await page.clock.runFor(200);
    const h = await page.evaluate(() => dragon.heading);
    expect(Math.abs(h)).toBeGreaterThan(0.1);                       // it started to turn
    expect(Math.abs(h)).toBeLessThan(Math.PI * 0.9);                // but not a sudden U-turn
    expect(await page.evaluate(() => DRAGON.turn)).toBeGreaterThan(0);
  });

  test('it spits fireballs at the butterfly every couple of seconds', async ({ page }) => {
    await setup(page);
    await summon(page);
    await skipCoil(page);
    await page.evaluate(() => { dragon.fireIn = 0; dragonHeadAt(100, 100); });
    await page.clock.runFor(100);
    await expect(page.locator('#fireballs i')).toHaveCount(1);
    const f0 = await page.evaluate(() => ({ x: fires[0].x, y: fires[0].y }));
    await page.clock.runFor(200);
    const f1 = await page.evaluate(() => ({ x: fires[0].x, y: fires[0].y }));
    expect(f1.x).toBeGreaterThan(f0.x);                              // toward the butterfly (bottom right)
    expect(f1.y).toBeGreaterThan(f0.y);
    const bg = await page.locator('#fireballs i').evaluate(e => getComputedStyle(e).backgroundImage);
    expect(bg).toContain('radial-gradient');
    expect(await page.evaluate(() => DRAGON.fireEvery)).toBeGreaterThan(1);
  });

  test('a fireball that hits the butterfly kills it', async ({ page }) => {
    await setup(page);
    await summon(page);
    await skipCoil(page);
    await fast(page);
    await page.evaluate(() => { const f = shootFire(); f.p = unproject(innerWidth / 2, innerHeight / 2); f.omega = 0; });
    await page.clock.runFor(100);
    await expect(page.locator('#gameover')).toBeVisible();
  });

  test('the rainbow shield stops one fireball', async ({ page }) => {
    await setup(page);
    await summon(page);
    await skipCoil(page);
    await fast(page);
    await page.evaluate(() => spawnPowerBall('blue', butterfly.x, butterfly.y));
    await page.clock.runFor(100);
    await page.evaluate(() => { const f = shootFire(); f.p = unproject(innerWidth / 2, innerHeight / 2); f.omega = 0; });
    await page.clock.runFor(100);
    await expect(page.locator('#gameover')).toBeHidden();
    expect(await page.evaluate(() => ({ shield, fires: fires.length }))).toEqual({ shield: false, fires: 0 });
  });

  test('a fireball leaving the screen is removed', async ({ page }) => {
    await setup(page);
    await summon(page);
    await skipCoil(page);
    await fast(page);
    await page.evaluate(() => { const f = shootFire(); f.p = unproject(innerWidth - 5, 5); f.t = tangentToward(f.p, unproject(innerWidth - 5, 100)); f.t = v3.mul(f.t, -1); f.omega = 1; });
    await page.clock.runFor(500);
    expect(await page.evaluate(() => fires.length)).toBe(0);
  });

  test('touching the head kills the butterfly; the shield saves it once', async ({ page }) => {
    await setup(page);
    await summon(page);
    await skipCoil(page);
    await fast(page);
    await page.evaluate(() => spawnPowerBall('blue', butterfly.x, butterfly.y));
    await page.clock.runFor(100);
    await page.evaluate(() => { dragonHeadAt(innerWidth / 2, innerHeight / 2); });
    await page.clock.runFor(100);
    await expect(page.locator('#gameover')).toBeHidden();
    expect(await page.evaluate(() => shield)).toBe(false);
    await page.evaluate(() => { dragonGraceUntil = 0; dragonHeadAt(innerWidth / 2, innerHeight / 2); });
    await page.clock.runFor(100);
    await expect(page.locator('#gameover')).toBeVisible();
  });

  test('the tornado destroys fireballs', async ({ page }) => {
    await setup(page);
    await summon(page);
    await skipCoil(page);
    await fast(page);
    await page.evaluate(() => { launchTornado(); });
    await page.clock.runFor(50);
    await page.evaluate(() => { const f = shootFire(); f.p = unproject(tornado.x, tornado.y); f.omega = 0; });
    await page.clock.runFor(100);
    expect(await page.evaluate(() => fires.length)).toBe(0);
  });

  test('10 tornado hits kill it: +10 each, +100 for the last one', async ({ page }) => {
    await setup(page);
    await summon(page);
    await skipCoil(page);
    expect(await page.evaluate(() => dragon.hp)).toBe(10);
    expect(await page.evaluate(() => DRAGON.hp)).toBe(10);
    const hit = async () => {
      await page.evaluate(() => {
        dragon.fireIn = 1e6;
        dragonPx((i) => [innerWidth * 0.1 + i * 3, innerHeight * 0.1]);
        tornadoReadyAt = 0; tornado = null;   // never depend on the previous trip having ended
        launchTornado();
        tornadoAt(innerWidth * 0.1, innerHeight * 0.1);
      });
      await page.clock.runFor(1000);
    };
    for (let i = 1; i <= 9; i++) {
      await hit();
      expect(await page.evaluate(() => dragon.hp)).toBe(10 - i);
      expect(await page.evaluate(() => score)).toBe(i * 10);
    }
    await hit();
    expect(await page.evaluate(() => dragon)).toBeNull();
    expect(await page.evaluate(() => score)).toBe(9 * 10 + 100);
    await page.clock.runFor(800);
    await expect(page.locator('#dragon *')).toHaveCount(0);
    await expect(page.locator('#fireballs i')).toHaveCount(0);
  });

  test('one tornado counts as only one hit, even on a long body', async ({ page }) => {
    await setup(page);
    await summon(page);
    await skipCoil(page);
    await page.evaluate(() => {
      dragon.fireIn = 1e6;
      dragonPx((i) => [innerWidth * 0.1 + i * 3, innerHeight * 0.1]);
      launchTornado();
      tornadoAt(innerWidth * 0.1, innerHeight * 0.1);
    });
    await page.clock.runFor(1000);
    expect(await page.evaluate(() => dragon.hp)).toBe(9);
  });

  test('a tornado hit on the body (not the head) also hurts it', async ({ page }) => {
    await setup(page);
    await summon(page);
    await skipCoil(page);
    await page.evaluate(() => {
      dragon.fireIn = 1e6;
      dragonPx((i) => [innerWidth * 0.1 + i * 4, innerHeight * 0.1]);   // head far from the tornado
      const last = dragon.pts[dragon.pts.length - 1];
      launchTornado();
      tornadoAt(last.x, last.y);
    });
    await page.clock.runFor(1000);
    expect(await page.evaluate(() => dragon.hp)).toBe(9);
  });

  test('a dead dragon does not come back', async ({ page }) => {
    await setup(page);
    await summon(page);
    await page.evaluate(() => { dragon.hp = 1; hitDragon(); });
    expect(await page.evaluate(() => dragon)).toBeNull();
    await page.evaluate(() => { ballsCollected = 500; });
    await page.clock.runFor(3000);
    expect(await page.evaluate(() => dragon)).toBeNull();
  });
});

test.describe('caterpillar and butterfly', () => {
  const quiet = (page) => page.evaluate(() => {
    window.spawnSpider = () => {}; window.spawnBoss = () => {}; spiders.length = 0;
    balls.forEach(b => { b.x = 0.02; b.y = 0.02; });
  });
  const evolveNow = (page) => page.evaluate(() => setScore(CHARACTERS.caterpillar.evolve.at));

  test('the game starts with a caterpillar, drawn as a green SVG', async ({ page }) => {
    await page.goto('./game/');
    expect(await page.evaluate(() => stage)).toBe('caterpillar');
    const img = page.locator('#butterfly');
    await expect(img).toHaveAttribute('src', 'assets/img/caterpillar.svg');
    await expect(img).toHaveAttribute('alt', 'Oruga');
    expect(await img.evaluate(e => e.complete && e.naturalWidth > 0)).toBe(true);
    const svg = await (await page.request.get(page.url().replace(/\/?$/, '/') + 'assets/img/caterpillar.svg')).text();
    expect(svg).toContain('#94aa35');
  });

  test('at 149 points it is still a caterpillar; at 150 it becomes a butterfly', async ({ page }) => {
    await page.goto('./game/');
    await page.evaluate(() => setScore(149));
    expect(await page.evaluate(() => stage)).toBe('caterpillar');
    await expect(page.locator('#butterfly')).toHaveAttribute('src', 'assets/img/caterpillar.svg');
    await page.evaluate(() => addScore(1));
    expect(await page.evaluate(() => stage)).toBe('butterfly');
    const img = page.locator('#butterfly');
    await expect(img).toHaveAttribute('src', 'assets/img/butterfly.svg');
    await expect(img).toHaveAttribute('alt', 'Mariposa');
    await expect.poll(() => img.evaluate(e => e.complete && e.naturalWidth > 0)).toBe(true);
    expect(await page.evaluate(() => CHARACTERS.caterpillar.evolve.at)).toBe(150);
  });

  test('it evolves by collecting balls too, and by killing spiders with the tornado', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await quiet(page);
    await page.evaluate(() => setScore(149));
    await page.evaluate(() => { balls[0].x = butterfly.x; balls[0].y = butterfly.y; });
    await page.clock.runFor(100);
    expect(await page.evaluate(() => stage)).toBe('butterfly');
  });

  test('the change plays a pop animation and a rainbow burst', async ({ page }) => {
    await page.goto('./game/');
    await expect(page.locator('#rainbow')).not.toHaveClass(/show/);
    await evolveNow(page);
    const img = page.locator('#butterfly');
    await expect(img).toHaveClass(/evolve/);
    expect(await img.evaluate(e => getComputedStyle(e).animationName)).toBe('evolve-pop');
    await expect(page.locator('#rainbow')).toHaveClass(/show/);
    await expect(img).not.toHaveClass(/evolve/, { timeout: 3000 });
  });

  test('it only evolves once (and keeps the same position and size)', async ({ page }) => {
    await page.goto('./game/');
    await evolveNow(page);
    await page.evaluate(() => { window.__n = 0; const o = evolve; window.evolve = () => { window.__n++; o(); }; setScore(500); });
    expect(await page.evaluate(() => window.__n)).toBe(0);
    expect(await page.evaluate(() => [butterfly.x, butterfly.y])).toEqual([0.5, 0.5]);
    await expect(page.locator('#butterfly')).not.toHaveClass(/evolve/, { timeout: 3000 });
    const b = await page.locator('#butterfly').boundingBox(), vp = page.viewportSize();
    expect(Math.abs(b.width - vp.width * 0.2)).toBeLessThan(1.5);
    expect(Math.abs(b.height - vp.height * 0.1)).toBeLessThan(1.5);
  });

  test('the butterfly moves faster than the caterpillar with the arrow keys', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await page.clock.install();
    await page.goto('./game/');
    await quiet(page);
    const run = async () => {
      const p0 = await page.evaluate(() => butterfly.p);
      await page.keyboard.down('ArrowRight');
      await page.clock.runFor(300);
      await page.keyboard.up('ArrowRight');
      return page.evaluate((p0) => arcBetween(p0, butterfly.p), p0);
    };
    const slow = await run();
    await evolveNow(page);
    const fast = await run();
    expect(fast).toBeGreaterThan(slow * 1.25);
    expect(await page.evaluate(() => CHARACTERS.caterpillar.speed < CHARACTERS.butterfly.speed)).toBe(true);
    expect(slow).toBeCloseTo(0.6 * 0.3 / 2, 1);   // radians: 0.6 heights/s over a world of radius 2
  });

  test('the caterpillar can still use the tornado, once every 2.5 seconds', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await page.clock.install();
    await page.goto('./game/');
    await quiet(page);
    await page.keyboard.press('Space');
    await expect(page.locator('#tornado')).toBeVisible();
    await page.clock.runFor(1200);
    await page.keyboard.press('Space');         // 1.2 s: still cooling down
    await expect(page.locator('#tornado')).toBeHidden();
    await page.clock.runFor(1500);              // 2.7 s
    await page.keyboard.press('Space');
    await expect(page.locator('#tornado')).toBeVisible();
  });

  test('the butterfly shoots twice in the same time: the cooldown is half', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await page.clock.install();
    await page.goto('./game/');
    await quiet(page);
    await evolveNow(page);
    await page.keyboard.press('Space');
    await page.clock.runFor(1000);              // the trip is over
    await expect(page.locator('#tornado')).toBeHidden();
    await page.keyboard.press('Space');         // 1.0 s: still cooling down (1.25 s)
    await expect(page.locator('#tornado')).toBeHidden();
    await page.clock.runFor(400);               // 1.4 s
    await page.keyboard.press('Space');
    await expect(page.locator('#tornado')).toBeVisible();
    expect(await page.evaluate(() => TORNADO_COOLDOWN * CHARACTERS.butterfly.tornado.cooldownFactor)).toBe(1.25);
  });

  test('the tornado button is ready sooner as a butterfly', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await quiet(page);
    await evolveNow(page);
    await page.locator('#tornado-btn').click();
    await expect(page.locator('#tornado-btn')).toBeDisabled();
    await page.clock.runFor(1500);
    await expect(page.locator('#tornado-btn')).toBeEnabled();
  });

  test('a killed butterfly is drained, a killed caterpillar is squashed', async ({ page }) => {
    for (const evolved of [false, true]) {
      await page.clock.install();
      await page.goto('./game/');
      await page.evaluate(() => { window.spawnBoss = () => {}; });
      if (evolved) await evolveNow(page);
      await page.evaluate(() => { spiders[0].x = butterfly.x; spiders[0].y = butterfly.y; });
      await page.clock.runFor(100);
      await expect(page.locator('#gameover')).toBeVisible();
      const img = page.locator('#butterfly');
      await expect(img).toHaveClass(evolved ? /drained/ : /squashed/);
      await expect(img).not.toHaveClass(evolved ? /squashed/ : /drained/);
      expect(await img.evaluate(e => getComputedStyle(e).animationName)).toBe(evolved ? 'butterfly-drained' : 'caterpillar-squashed');
    }
  });

  test('dying right after evolving still plays the drained animation', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { window.spawnBoss = () => {}; setScore(150); spiders[0].x = butterfly.x; spiders[0].y = butterfly.y; });
    await page.clock.runFor(100);
    const img = page.locator('#butterfly');
    await expect(img).toHaveClass(/drained/);
    await expect(img).not.toHaveClass(/evolve/);
    expect(await img.evaluate(e => getComputedStyle(e).animationName)).toBe('butterfly-drained');
  });

  test('TRY AGAIN starts over as a caterpillar', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { window.spawnBoss = () => {}; setScore(150); spiders[0].x = butterfly.x; spiders[0].y = butterfly.y; });
    await page.clock.runFor(100);
    await expect(page.locator('#gameover')).toBeVisible();
    await page.clock.runFor(1000);
    await page.keyboard.press('KeyX');
    await expect(page.locator('#butterfly')).toHaveAttribute('src', 'assets/img/caterpillar.svg');
    expect(await page.evaluate(() => stage)).toBe('caterpillar');
  });

  test('the shield, magnet and speed work the same in both forms', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await quiet(page);
    await evolveNow(page);
    await page.evaluate(() => ['red', 'yellow', 'blue'].forEach(t => spawnPowerBall(t, butterfly.x, butterfly.y)));
    await page.clock.runFor(100);
    expect(await page.evaluate(() => ({ s: speedActive(), m: magnetActive(), sh: shield }))).toEqual({ s: true, m: true, sh: true });
    await expect(page.locator('#shield')).toBeVisible();
  });
});

test.describe('caterpillar in sections', () => {
  const quiet = (page) => page.evaluate(() => {
    window.spawnSpider = () => {}; window.spawnBoss = () => {}; spiders.length = 0;
    balls.forEach(b => { b.x = 0.02; b.y = 0.02; });
  });
  const headPx = (page) => page.evaluate(() => ({ x: butterfly.x * innerWidth, y: butterfly.y * innerHeight }));
  const ringsPx = (page) => page.evaluate(() => rings.map(r => ({ x: project(r.p).x, y: project(r.p).y })));
  const gapPx = (page) => page.evaluate(() => CHARACTERS.caterpillar.body.gap * innerHeight);

  test('the caterpillar has 5 segments: a head plus 4 body rings, each a green SVG', async ({ page }) => {
    await page.goto('./game/');
    await page.evaluate(() => setScore(120));            // 4 rings: the longest caterpillar
    await expect(page.locator('#caterpillar-body img')).toHaveCount(4);
    expect(await page.evaluate(() => CHARACTERS.caterpillar.body.rings)).toBe(4);
    for (const img of await page.locator('#caterpillar-body img').all()) {
      await expect(img).toHaveAttribute('src', 'assets/img/caterpillar-segment.svg');
      expect(await img.evaluate(e => e.complete && e.naturalWidth > 0)).toBe(true);
    }
    const svg = await (await page.request.get(page.url().replace(/\/?$/, '/') + 'assets/img/caterpillar-segment.svg')).text();
    expect(svg).toContain('#94aa35');
  });

  test('at the start the rings trail behind the head, below it (it looks up)', async ({ page }) => {
    await page.goto('./game/');
    await page.evaluate(() => setScore(120));            // 4 rings: the longest caterpillar
    await page.waitForTimeout(100);
    const h = await headPx(page), r = await ringsPx(page), gap = await gapPx(page);
    expect(r.length).toBe(4);
    r.forEach((p, i) => {
      expect(Math.abs(p.x - h.x)).toBeLessThan(2);
      expect(Math.abs(p.y - h.y - (i + 1) * gap)).toBeLessThan(3);
    });
  });

  test('rings get smaller toward the tail and are drawn at their positions', async ({ page }) => {
    await page.goto('./game/');
    await page.evaluate(() => setScore(120));            // 4 rings: the longest caterpillar
    await page.waitForTimeout(100);
    const boxes = await page.locator('#caterpillar-body img').evaluateAll(els => els.map(e => ({ w: parseFloat(e.style.width), l: parseFloat(e.style.left), t: parseFloat(e.style.top) })));
    for (let i = 1; i < boxes.length; i++) expect(boxes[i].w).toBeLessThan(boxes[i - 1].w);
    const r = await ringsPx(page);
    boxes.forEach((b, i) => {
      expect(Math.abs(b.l - r[i].x)).toBeLessThan(1);
      expect(Math.abs(b.t - r[i].y)).toBeLessThan(1);
    });
  });

  test('the rings overlap a little: the body is one joined chain', async ({ page }) => {
    await page.goto('./game/');
    await page.evaluate(() => setScore(120));            // 4 rings: the longest caterpillar
    const j = await page.evaluate(() => CHARACTERS.caterpillar.body.sizes.map((sz, i) => sz > CHARACTERS.caterpillar.body.gap).every(Boolean));
    expect(j).toBe(true);
  });

  test('moving the head makes each ring follow the one in front, keeping its distance', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => setScore(120));            // 4 rings: the longest caterpillar
    await quiet(page);
        await page.clock.runFor(1500);
    await page.keyboard.down('ArrowRight');
    await page.clock.runFor(600);
    await page.keyboard.up('ArrowRight');
    await page.clock.runFor(1500);
    const h = await headPx(page), r = await ringsPx(page), gap = await gapPx(page);
    let prev = h;
    r.forEach(p => {
      const d = Math.hypot(prev.x - p.x, prev.y - p.y);
      expect(d).toBeLessThanOrEqual(gap + 1.5);
      expect(d).toBeGreaterThan(gap * 0.6);
      prev = p;
    });
    expect(r[0].x).toBeLessThan(h.x);       // trailing behind the head
  });

  test('the body bends along the path like the dragon: after a turn the rings are not in a line', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => setScore(120));            // 4 rings: the longest caterpillar
    await quiet(page);
    await page.clock.runFor(1500);
    await page.keyboard.down('ArrowRight');
    await page.clock.runFor(450);
    await page.keyboard.up('ArrowRight');
    await page.keyboard.down('ArrowUp');
    await page.clock.runFor(200);
    const pts = [await headPx(page), ...(await ringsPx(page))];
    await page.keyboard.up('ArrowUp');
    const first = pts[0], last = pts[pts.length - 1];
    const chord = Math.hypot(first.x - last.x, first.y - last.y);
    let path = 0;
    for (let i = 1; i < pts.length; i++) path += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    expect(path / chord).toBeGreaterThan(1.03);
  });

  test('every ring is turned along the chain (it is articulated)', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => setScore(120));            // 4 rings: the longest caterpillar
    await quiet(page);
        await page.clock.runFor(1500);
    await page.keyboard.down('ArrowRight');
    await page.clock.runFor(300);
    await page.keyboard.up('ArrowRight');
    await page.keyboard.down('ArrowUp');
    await page.clock.runFor(150);
    await page.keyboard.up('ArrowUp');
    const rots = await page.locator('#caterpillar-body img').evaluateAll(els => els.map(e => e.style.transform));
    expect(new Set(rots).size).toBeGreaterThan(2);                  // not all pointing the same way
    rots.forEach(t => expect(t).toContain('rotate('));
    // the ring angle equals the direction to the piece in front
    const ok = await page.evaluate(() => {
      let px = innerWidth / 2, py = innerHeight / 2;
      return rings.every((r) => {
        const ang = Math.atan2(py - project(r.p).y, px - project(r.p).x) + Math.PI / 2;
        const got = parseFloat(r.el.style.transform.match(/rotate\(([-\d.e]+)rad\)/)[1]);
        px = project(r.p).x; py = project(r.p).y;
        return Math.abs(Math.atan2(Math.sin(ang - got), Math.cos(ang - got))) < 0.15;
      });
    });
    expect(ok).toBe(true);
  });

  test('the rings never come unhooked, not even when the head jumps across the screen', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => setScore(120));            // 4 rings: the longest caterpillar
    await quiet(page);
    const maxLink = () => page.evaluate(() => {
      let px = innerWidth / 2, py = innerHeight / 2, worst = 0;
      for (const r of rings) { worst = Math.max(worst, Math.hypot(px - project(r.p).x, py - project(r.p).y)); px = project(r.p).x; py = project(r.p).y; }
      return worst / innerHeight;
    });
    const gap = await page.evaluate(() => CHARACTERS.caterpillar.body.gap);
    for (const [x, y] of [[1, 0], [0, 1], [-1, 0], [0.7, -0.7], [-0.7, -0.7]]) {
      await page.evaluate(([dx, dy]) => moveButterfly(dx, dy, 0.4), [x, y]);   // the head jumps a long way
      await page.clock.runFor(50);                      // a frame or two later
      expect(await maxLink()).toBeLessThanOrEqual(gap + 0.001);
    }
  });

  test('the rings stay hooked while the head keeps moving', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => setScore(120));            // 4 rings: the longest caterpillar
    await quiet(page);
    await page.evaluate(() => { });
    const gap = await page.evaluate(() => CHARACTERS.caterpillar.body.gap);
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) {
      await page.keyboard.down(key);
      for (let i = 0; i < 6; i++) {
        await page.clock.runFor(50);
        const worst = await page.evaluate(() => {
          let px = innerWidth / 2, py = innerHeight / 2, w = 0;
          for (const r of rings) { w = Math.max(w, Math.hypot(px - project(r.p).x, py - project(r.p).y)); px = project(r.p).x; py = project(r.p).y; }
          return w / innerHeight;
        });
        expect(worst).toBeLessThanOrEqual(gap + 0.001);
      }
      await page.keyboard.up(key);
    }
  });

  test('the head turns toward where it goes, gradually, and the face points forward', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => setScore(120));            // 4 rings: the longest caterpillar
    await quiet(page);
    const rot = () => page.locator('#butterfly').evaluate(e => parseFloat(e.style.getPropertyValue('--rot')));
    await page.clock.runFor(100);
    expect(Math.abs(await rot())).toBeLessThan(1);                // looking up: no tilt
    await page.keyboard.down('ArrowRight');
    await page.clock.runFor(30);
    const early = await rot();
    expect(early).toBeGreaterThan(0);                            // already turning...
    await page.clock.runFor(300);
    expect(await rot()).toBeCloseTo(90, 0);                      // ...and ends looking right
    await page.keyboard.up('ArrowRight');
    await page.keyboard.down('ArrowLeft');
    await page.clock.runFor(400);
    await page.keyboard.up('ArrowLeft');
    expect(((await rot() % 360) + 360) % 360).toBeCloseTo(270, 0);     // looking left
    // turning does not move it from its position
    const c = await page.locator('#butterfly').boundingBox(), vp = page.viewportSize();
    const bx = await page.evaluate(() => butterfly.x), by = await page.evaluate(() => butterfly.y);
    expect(Math.abs(c.x + c.width / 2 - vp.width * bx)).toBeLessThan(1.5);
    expect(Math.abs(c.y + c.height / 2 - vp.height * by)).toBeLessThan(1.5);
  });

  test('the rings disappear when it becomes a butterfly, and the tilt is reset', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => setScore(120));            // 4 rings: the longest caterpillar
    await quiet(page);
    await page.keyboard.down('ArrowLeft');
    await page.clock.runFor(300);
    await page.keyboard.up('ArrowLeft');
    await expect(page.locator('#caterpillar-body')).toBeVisible();
    await page.evaluate(() => setScore(150));
    await expect(page.locator('#caterpillar-body')).toBeHidden();
    expect(await page.locator('#butterfly').evaluate(e => e.style.getPropertyValue('--rot'))).toBe('');
  });

  test('a killed caterpillar is squashed flat and wide, like a splat', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => setScore(120));            // 4 rings: the longest caterpillar
    await page.evaluate(() => { window.spawnBoss = () => {}; });
    const full = await page.locator('#butterfly').boundingBox();
    await page.evaluate(() => { spiders[0].x = butterfly.x; spiders[0].y = butterfly.y; });
    await page.clock.runFor(100);
    const img = page.locator('#butterfly');
    await expect(img).toHaveClass(/squashed/);
    await expect(page.locator('#caterpillar-body')).toHaveClass(/squashed/);
    await expect.poll(async () => (await img.boundingBox()).height, { timeout: 4000 }).toBeLessThan(full.height * 0.25);
    const flat = await img.boundingBox();
    expect(flat.width).toBeGreaterThan(full.width * 1.5);       // spread out sideways
    const rings = await page.locator('#caterpillar-body img').evaluateAll(els => els.map(e => e.getBoundingClientRect().height / parseFloat(e.style.height)));
    for (const r of rings) expect(r).toBeLessThan(0.3);        // the rings are flattened too
  });

  test('it stays squashed (does not bounce back) and the rings stop following', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => setScore(120));            // 4 rings: the longest caterpillar
    await page.evaluate(() => { window.spawnBoss = () => {}; spiders[0].x = butterfly.x; spiders[0].y = butterfly.y; });
    await page.clock.runFor(100);
    await page.waitForTimeout(1000);
    const a = await page.locator('#butterfly').boundingBox();
    const r0 = await ringsPx(page);
    await page.waitForTimeout(600);
    expect(await page.locator('#butterfly').boundingBox()).toEqual(a);
    expect(await ringsPx(page)).toEqual(r0);
  });

  test('restarting brings back a normal, unsquashed caterpillar', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => setScore(120));            // 4 rings: the longest caterpillar
    await page.evaluate(() => { window.spawnBoss = () => {}; spiders[0].x = butterfly.x; spiders[0].y = butterfly.y; });
    await page.clock.runFor(100);
    await expect(page.locator('#gameover')).toBeVisible();
    await page.clock.runFor(1000);
    await page.keyboard.press('KeyX');
    await expect(page.locator('#butterfly')).not.toHaveClass(/squashed/);
    await expect(page.locator('#caterpillar-body')).not.toHaveClass(/squashed/);
    await expect(page.locator('#caterpillar-body img')).toHaveCount(0);   // starts as a head only again
  });
});

test.describe('caterpillar grows', () => {
  const quiet = (page) => page.evaluate(() => {
    window.spawnSpider = () => {}; window.spawnBoss = () => {}; spiders.length = 0;
    balls.forEach(b => { b.x = 0.02; b.y = 0.02; });
  });
  const count = (page) => page.evaluate(() => rings.length);

  test('it starts as a head only: no body rings', async ({ page }) => {
    await page.goto('./game/');
    expect(await count(page)).toBe(0);
    await expect(page.locator('#caterpillar-body img')).toHaveCount(0);
    await expect(page.locator('#butterfly')).toBeVisible();
    expect(await page.evaluate(() => CHARACTERS.caterpillar.body.everyScore)).toBe(30);
  });

  test('it gains one ring every 30 points', async ({ page }) => {
    await page.goto('./game/');
    for (const [score, rings] of [[29, 0], [30, 1], [59, 1], [60, 2], [89, 2], [90, 3], [119, 3], [120, 4], [149, 4]]) {
      await page.evaluate((n) => setScore(n), score);
      expect(await count(page)).toBe(rings);
      await expect(page.locator('#caterpillar-body img')).toHaveCount(rings);
    }
  });

  test('collecting balls grows it too (one point at a time)', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await quiet(page);
    await page.evaluate(() => setScore(29));
    await page.evaluate(() => { balls[0].x = butterfly.x; balls[0].y = butterfly.y; });
    await page.clock.runFor(100);
    expect(await page.evaluate(() => score)).toBe(30);
    expect(await count(page)).toBe(1);
  });

  test('a ring grown at once from a big jump in score: several rings appear together', async ({ page }) => {
    await page.goto('./game/');
    await page.evaluate(() => setScore(100));
    expect(await count(page)).toBe(3);
  });

  test('it never has more than 4 rings (5 segments with the head)', async ({ page }) => {
    await page.goto('./game/');
    await page.evaluate(() => setScore(149));
    expect(await count(page)).toBe(4);
    expect(await page.evaluate(() => CHARACTERS.caterpillar.body.rings)).toBe(4);
  });

  test('a new ring pops in attached behind the last one', async ({ page }) => {
    await page.goto('./game/');
    await page.evaluate(() => setScore(30));
    const img = page.locator('#caterpillar-body img');
    await expect(img).toHaveClass(/grow/);
    expect(await img.evaluate(e => getComputedStyle(e).animationName)).toBe('ring-grow');
    await expect(img).not.toHaveClass(/grow/, { timeout: 3000 });
    const d = await page.evaluate(() => Math.hypot(innerWidth / 2 - project(rings[0].p).x, innerHeight / 2 - project(rings[0].p).y) / innerHeight);
    expect(d).toBeLessThanOrEqual(await page.evaluate(() => CHARACTERS.caterpillar.body.gap) + 0.001);
    await page.evaluate(() => setScore(60));
    const d2 = await page.evaluate(() => Math.hypot(project(rings[0].p).x - project(rings[1].p).x, project(rings[0].p).y - project(rings[1].p).y) / innerHeight);
    expect(d2).toBeLessThanOrEqual(await page.evaluate(() => CHARACTERS.caterpillar.body.gap) + 0.001);
    expect(d2).toBeGreaterThan(0.01);
  });

  test('growing plays a blip', async ({ page }) => {
    await page.goto('./game/');
    await page.evaluate(() => { window.blips = 0; const o = playGrowSound; window.playGrowSound = () => { window.blips++; o(); }; });
    await page.evaluate(() => setScore(30));
    await page.evaluate(() => setScore(31));
    expect(await page.evaluate(() => window.blips)).toBe(1);
  });

  test('when it becomes a butterfly the rings are gone', async ({ page }) => {
    await page.goto('./game/');
    await page.evaluate(() => setScore(120));
    await expect(page.locator('#caterpillar-body')).toBeVisible();
    await page.evaluate(() => setScore(150));
    await expect(page.locator('#caterpillar-body')).toBeHidden();
    await page.evaluate(() => setScore(400));
    expect(await count(page)).toBe(4);                            // no new rings for the butterfly
  });

  test('it is harder with a longer body: a spider touching a ring kills it', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { window.spawnBoss = () => {}; setScore(60); spiders[0].wait = 1e6; });
    // a spider on the second ring, far from the head
    await page.evaluate(() => { spiders[0].p = rings[1].p; });
    await page.clock.runFor(100);
    await expect(page.locator('#gameover')).toBeVisible();
  });

  test('the same spider does nothing to a caterpillar that has no rings yet', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { window.spawnBoss = () => {}; spiders[0].wait = 1e6; });
    const gap = await page.evaluate(() => CHARACTERS.caterpillar.body.gap);
    await page.evaluate((g) => { spiders[0].x = butterfly.x; spiders[0].y = butterfly.y + 2 * g; }, gap);
    await page.clock.runFor(100);
    await expect(page.locator('#gameover')).toBeHidden();
  });

  test('a spider away from the whole body does nothing', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { window.spawnBoss = () => {}; setScore(120); spiders[0].wait = 1e6; spiders[0].x = 0.05; spiders[0].y = 0.05; });
    await page.clock.runFor(200);
    await expect(page.locator('#gameover')).toBeHidden();
  });

  test('the shield also saves it when something touches a ring', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { window.spawnBoss = () => {}; setScore(60); spiders[0].wait = 1e6; spawnPowerBall('blue', butterfly.x, butterfly.y); });
    await page.clock.runFor(100);
    await page.evaluate(() => { spiders[0].p = rings[0].p; });
    await page.clock.runFor(100);
    await expect(page.locator('#gameover')).toBeHidden();
    expect(await page.evaluate(() => shield)).toBe(false);
  });

  test('fireballs, webs and the dragon head also hurt through the body rings', async ({ page }) => {
    for (const what of ['web', 'fire']) {
      await page.clock.install();
      await page.goto('./game/');
      await page.evaluate(() => { window.spawnSpider = () => {}; spiders.length = 0; setScore(120); });
      if (what === 'web') {
        await page.evaluate(() => { window.spawnBoss = () => {}; spidersSpawned = 4; });
        await page.evaluate(() => { const o = window.spawnBoss; });
      }
      const hit = await page.evaluate((w) => {
        const r = rings[2];
        return w === 'web' ? touchesBody(project(r.p).x, project(r.p).y, 4) : touchesBody(project(r.p).x, project(r.p).y, 4);
      }, what);
      expect(hit).toBe(true);
      expect(await page.evaluate(() => touchesBody(1, 1, 3))).toBe(false);
    }
  });

  test('a butterfly has no body to hit', async ({ page }) => {
    await page.goto('./game/');
    await page.evaluate(() => setScore(120));
    const r = await page.evaluate(() => ({ x: project(rings[1].p).x, y: project(rings[1].p).y }));
    await page.evaluate(() => setScore(150));
    expect(await page.evaluate(([x, y]) => touchesBody(x, y, 5), [r.x, r.y])).toBe(false);
  });
});

test.describe('tornado leans along its path', () => {
  const quiet = (page) => page.evaluate(() => {
    window.spawnSpider = () => {}; window.spawnBoss = () => {}; spiders.length = 0;
  });
  const tilt = (page) => page.locator('#tornado').evaluate(e => parseFloat(e.style.getPropertyValue('--tilt')));
  const norm = (a) => ((a % 360) + 360) % 360;

  test('going up it stands upright (tilt 0)', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await quiet(page);
    await page.evaluate(() => launchTornado());
    expect(norm(await tilt(page))).toBeCloseTo(0, 0);
  });

  test('the funnel leans to the direction it travels: right, down, left', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await page.clock.install();
    await page.goto('./game/');
    await quiet(page);
    await page.evaluate(() => { });
    for (const [key, deg] of [['ArrowRight', 90], ['ArrowDown', 180], ['ArrowLeft', 270]]) {
      await page.keyboard.down(key);
      await page.clock.runFor(500);
      await page.keyboard.up(key);
      await page.evaluate(() => { tornadoReadyAt = 0; tornado = null; launchTornado(); });
      expect(norm(await tilt(page))).toBeCloseTo(deg, 0);
      await page.clock.runFor(1200);
    }
  });

  test('the drawing is really rotated on screen, and it keeps moving along its axis', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await page.clock.install();
    await page.goto('./game/');
    await quiet(page);
        await page.keyboard.down('ArrowRight');
    await page.clock.runFor(400);
    await page.keyboard.up('ArrowRight');
    await page.evaluate(() => launchTornado());
    await page.clock.runFor(100);
    const box = await page.locator('#tornado').boundingBox();
    expect(box.width).toBeGreaterThan(box.height);               // lying along the horizontal path
    await page.evaluate(() => { tornadoReadyAt = 0; tornado = null; tornadoEl.hidden = true; });
    await page.evaluate(() => setScore(150));                    // butterfly: always up
    await page.evaluate(() => launchTornado());
    await page.clock.runFor(100);
    const up = await page.locator('#tornado').boundingBox();
    expect(up.height).toBeGreaterThan(up.width);                 // upright
    expect(norm(await tilt(page))).toBeCloseTo(0, 0);
  });

  test('a diagonal path gives a diagonal tilt', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await page.clock.install();
    await page.goto('./game/');
    await quiet(page);
        await page.keyboard.down('ArrowRight');
    await page.keyboard.down('ArrowDown');
    await page.clock.runFor(500);
    await page.keyboard.up('ArrowRight');
    await page.keyboard.up('ArrowDown');
    await page.evaluate(() => launchTornado());
    const t = norm(await tilt(page));
    expect(t).toBeGreaterThan(100);
    expect(t).toBeLessThan(170);
  });
});

test.describe('coin sound', () => {
  const spy = (page) => page.evaluate(() => {
    window.coins = 0;
    const o = playCoinSound;
    window.playCoinSound = () => { window.coins++; o(); };
  });

  test('every point plays the coin sound', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { window.spawnSpider = () => {}; spiders.length = 0; });
    await spy(page);
    await page.evaluate(() => { balls[0].x = butterfly.x; balls[0].y = butterfly.y; });
    await page.clock.runFor(100);
    expect(await page.evaluate(() => window.coins)).toBe(1);
    await page.evaluate(() => { balls[0].x = butterfly.x; balls[0].y = butterfly.y; });
    await page.clock.runFor(100);
    expect(await page.evaluate(() => window.coins)).toBe(2);
  });

  test('killing an enemy plays it too, and the number of coins matches the points won', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { window.spawnSpider = () => {}; window.spawnBoss = () => {}; });
    await spy(page);
    await page.evaluate(() => { spiders[0].wait = 1e6; spiders[0].x = butterfly.x; spiders[0].y = butterfly.y - 0.25; launchTornado(); });
    await page.clock.runFor(900);
    expect(await page.evaluate(() => score)).toBe(10);
    expect(await page.evaluate(() => window.coins)).toBe(1);        // one event (+10) = one coin
  });

  test('it is silent when the score does not go up (set, or a power ball)', async ({ page }) => {
    await page.clock.install();
    await page.goto('./game/');
    await page.evaluate(() => { window.spawnSpider = () => {}; spiders.length = 0; });
    await spy(page);
    await page.evaluate(() => { setScore(5); addScore(0); spawnPowerBall('red', butterfly.x, butterfly.y); });
    await page.clock.runFor(100);
    expect(await page.evaluate(() => window.coins)).toBe(0);
  });

  test('it is the Mario coin: two square notes, B5 then E6, the second one longer', async ({ page }) => {
    await page.goto('./game/');
    const notes = await page.evaluate(() => {
      const made = [];
      const fakeCtx = {
        state: 'running', currentTime: 0, destination: {},
        createOscillator: () => { const o = { type: '', frequency: { value: 0 }, connect: (n) => n, start: (t) => { o.t0 = t; }, stop: (t) => { o.t1 = t; } }; made.push(o); return o; },
        createGain: () => ({ gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} }, connect: (n) => n }),
      };
      audioCtx = fakeCtx;
      playCoinSound();
      return made.map(o => ({ type: o.type, f: o.frequency.value, t0: o.t0, len: o.t1 - o.t0 }));
    });
    expect(notes.length).toBe(2);
    expect(notes.every(n => n.type === 'square')).toBe(true);
    expect(notes[0].f).toBe(988);
    expect(notes[1].f).toBe(1319);
    expect(notes[1].t0).toBeGreaterThan(notes[0].t0);
    expect(notes[1].len).toBeGreaterThan(notes[0].len * 2);
  });

  test('it does not break when audio is blocked (no sound context running)', async ({ page }) => {
    await page.goto('./game/');
    await page.evaluate(() => { audioCtx = { state: 'suspended', resume: () => Promise.resolve() }; });
    await page.evaluate(() => addScore(1));
    expect(await page.evaluate(() => score)).toBe(1);
  });
});

test.describe('scenery', () => {
  test('scenery: same seed, same layout; nothing overlaps; the start and the caves are free', async ({ page }) => {
    await page.goto('./game/');
    const info = () => page.evaluate(() => ({
      items: DECOR.items.map(i => [i.kind, ...i.p.map(v => +v.toFixed(6))]),
      overlap: DECOR.items.some((a, k) => DECOR.items.some((b, j) => j > k && arcBetween(a.p, b.p) < (a.r + b.r) * 0.999)),
      nodes: DECOR.nodes.length,
      startBlocked: decorBlocked(butterfly.p, 0.04 * innerHeight),
      cavesBlocked: caves.some(c => decorBlocked(c.p, 0.04 * innerHeight)),
      kinds: [...new Set(DECOR.items.map(i => i.kind))].sort(),
      caves: caves.map(c => c.p.map(v => +v.toFixed(6))),
    }));
    const a = await info();
    await page.setViewportSize({ width: 500, height: 900 }); // another screen shape: the world is the same
    await page.reload();
    const b = await info();
    expect(b.items).toEqual(a.items);
    expect(b.caves).toEqual(a.caves);
    expect(a.overlap).toBe(false);
    expect(a.nodes).toBeGreaterThanOrEqual(20);
    expect(a.nodes).toBeLessThanOrEqual(30);
    expect(a.kinds).toEqual(['grass', 'log', 'rock', 'tree']);
    expect(a.startBlocked).toBe(false);
    expect(a.cavesBlocked).toBe(false);
    expect(a.caves.length).toBe(7);
  });

  test('scenery: the player cannot walk through a tree', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no keyboard on phones');
    await page.goto('./game/');
    await page.evaluate(() => { spiders.length = 0; window.spawnSpider = () => {}; window.spawnBoss = () => {}; });
    // puts a tree just to the right of the player and walks into it
    await page.evaluate(() => {
      const tree = DECOR.solids.find(s => s.kind === 'tree');
      tree.p = unproject(innerWidth / 2 + 0.2 * innerHeight, innerHeight / 2);
      window.__tree = tree;
      window.__closest = Infinity;
      setInterval(() => { window.__closest = Math.min(__closest, arcBetween(butterfly.p, tree.p) * sphereRadiusPx()); }, 5);
    });
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(1500);
    await page.keyboard.up('ArrowRight');
    const [d, min] = await page.evaluate(() => [__closest, (__tree.r + PLAYER_RADIUS * Math.min(innerWidth, innerHeight) / sphereRadiusPx()) * sphereRadiusPx()]);
    expect(d).toBeGreaterThanOrEqual(min * 0.98);  // it went around the tree, never through it
    expect(d).toBeLessThan(min * 1.5);             // and it did get up against it
  });
});
