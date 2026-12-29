// Game state. Kept as top-level variables so other scripts on this page can read and write them.
const GAME_SECONDS = 60;

let timeLeft = GAME_SECONDS; // seconds remaining (fractional)
let score = 0;               // points

// Butterfly position: its center, as a fraction of the screen (0..1).
// Starts bottom-center. Other scripts can change it and call renderButterfly().
let butterfly = { x: 0.5, y: 0.9 };

const butterflyEl = document.getElementById('butterfly');

const rainbowEl = document.getElementById('rainbow');
const shieldEl = document.getElementById('shield');
const magnetEl = document.getElementById('magnet');
const webnetEl = document.getElementById('webnet');

function renderButterfly() {
  rainbowEl.style.left = `${butterfly.x * 100}%`;
  rainbowEl.style.top = `${butterfly.y * 100}%`;
  butterflyEl.style.left = `${butterfly.x * 100}%`;
  butterflyEl.style.top = `${butterfly.y * 100}%`;
  for (const el of [shieldEl, magnetEl, webnetEl]) {
    el.style.left = `${butterfly.x * 100}%`;
    el.style.top = `${butterfly.y * 100}%`;
  }
}

// Movement: arrow keys (continuous) and finger/mouse drag (butterfly follows the pointer).
// The player starts as a caterpillar (slow). At EVOLVE_AT_SCORE points it becomes a butterfly: faster
// arrow-key speed and a tornado that recharges twice as fast (two shots in the same time).
const CATERPILLAR_SPEED = 0.6; // screen fractions per second
const BUTTERFLY_SPEED = 0.8;
const EVOLVE_AT_SCORE = 150;
const BUTTERFLY_COOLDOWN_FACTOR = 0.5;
let stage = 'caterpillar';
const CATERPILLAR_RINGS = 4;       // at most 4 body rings behind the head: head + 4 rings = 5 segments
const RING_EVERY_SCORE = 30;       // it starts as a head only and gains a ring every 30 points
const RING_GAP = 0.062;            // distance between rings, as a fraction of the screen height
const RING_SIZES = [0.08, 0.076, 0.072, 0.068]; // ring diameters, as a fraction of the screen height
const CATERPILLAR_TURN = 9;        // radians per second the head can turn
let catHeading = -Math.PI / 2;     // the way the caterpillar faces (starts looking up)
const bodyEl = document.getElementById('caterpillar-body');
const rings = [];
new Image().src = 'assets/img/butterfly.svg'; // preload, so the change is instant
const heldKeys = new Set();
const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
const clamp01 = (v) => Math.max(0, Math.min(1, v));
let gameIsOver = false;
let facing = { x: 0, y: -1 }; // last movement direction (unit vector in pixels); starts facing up

function setFacing(dxPx, dyPx) {
  const len = Math.hypot(dxPx, dyPx);
  if (len < 2) return;
  facing = { x: dxPx / len, y: dyPx / len };
}
let lastMoveT = performance.now();

window.addEventListener('keydown', (e) => {
  if (!ARROWS.includes(e.key)) return;
  e.preventDefault();
  heldKeys.add(e.key);
});
window.addEventListener('keyup', (e) => heldKeys.delete(e.key));
window.addEventListener('blur', () => heldKeys.clear());

function moveTo(e) {
  if (gameIsOver || isStuck()) return;
  const nx = clamp01(e.clientX / window.innerWidth);
  const ny = clamp01(e.clientY / window.innerHeight);
  setFacing((nx - butterfly.x) * window.innerWidth, (ny - butterfly.y) * window.innerHeight);
  butterfly.x = nx;
  butterfly.y = ny;
  renderButterfly();
}
window.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  moveTo(e);
});
window.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse' && e.buttons === 0) return;
  moveTo(e);
});

function stepMovement(now) {
  const dt = Math.min(0.05, (now - lastMoveT) / 1000);
  lastMoveT = now;
  if (gameIsOver || isStuck() || heldKeys.size === 0) return;
  const dx = (heldKeys.has('ArrowRight') ? 1 : 0) - (heldKeys.has('ArrowLeft') ? 1 : 0);
  const dy = (heldKeys.has('ArrowDown') ? 1 : 0) - (heldKeys.has('ArrowUp') ? 1 : 0);
  if (!dx && !dy) return;
  setFacing(dx * window.innerWidth, dy * window.innerHeight);
  const speed = (stage === 'butterfly' ? BUTTERFLY_SPEED : CATERPILLAR_SPEED) * (speedActive() ? SPEED_BOOST : 1);
  butterfly.x = clamp01(butterfly.x + dx * speed * dt);
  butterfly.y = clamp01(butterfly.y + dy * speed * dt);
  renderButterfly();
}

// White balls at random positions (fractions of the screen), created once at start.
const BALL_COUNT = 15;
const balls = [];
let ballsCollected = 0; // white balls picked up (power balls don't count)
const ballsEl = document.getElementById('balls');
const underButterfly = (b) =>
  Math.abs(b.x - butterfly.x) <= 0.1 && Math.abs(b.y - butterfly.y) <= 0.05;

function spawnBall() {
  let b;
  do { // never spawn under the butterfly (it would be collected at once)
    b = { x: Math.random(), y: Math.random(), el: null };
  } while (underButterfly(b));
  const el = document.createElement('i');
  el.style.left = `${b.x * 100}%`;
  el.style.top = `${b.y * 100}%`;
  ballsEl.appendChild(el);
  b.el = el;
  balls.push(b);
}
for (let i = 0; i < BALL_COUNT; i++) spawnBall();

// The points won appear in green where the ball or spider was, then float up and fade.
const popupsEl = document.getElementById('popups');
function showPoints(n, x, y) {
  const el = document.createElement('b');
  el.textContent = `+${n}`;
  el.style.left = `${Math.max(0.05, Math.min(0.95, x)) * 100}%`;
  el.style.top = `${Math.max(0.08, Math.min(0.95, y)) * 100}%`;
  popupsEl.appendChild(el);
  setTimeout(() => el.remove(), 1000);
}

// A ball is collected (+1 point, and a new ball appears) when it is under the butterfly's 20% x 10% box.
function collectBalls() {
  for (let i = balls.length - 1; i >= 0; i--) {
    const b = balls[i];
    if (underButterfly(b)) {
      b.el.remove();
      balls.splice(i, 1);
      spawnBall(); // a new ball replaces the collected one
      ballsCollected++;
      showPoints(1, b.x, b.y);
      addScore(1);
    }
  }
}

// Red hairy spiders chase the butterfly by hopping, always slower than it:
// ~0.5 screen heights/s while hopping, ~0.17 on average, against 0.8 for the butterfly's arrow keys.
// More spiders appear as time passes. Touching one kills the butterfly: GAME OVER.
const SPIDER_START_DELAY = 3;     // seconds before the first spider starts hopping
const SPIDER_WAIT = 0.7;          // seconds resting between hops
const SPIDER_HOP_SECONDS = 0.35;
const SPIDER_HOP_DIST = 0.18;     // hop length, as a fraction of the screen height
let butterflyKilled = false;
const SPIDER_SPAWN_EVERY = 8;     // a new spider every 8 seconds
const SPIDER_MAX = 12;
const spiders = [];
const spidersEl = document.getElementById('spiders');

function placeSpiderAtEdge(sp) {
  do { // random point on a screen edge, never close to the butterfly
    const side = Math.floor(Math.random() * 4);
    const r = Math.random();
    sp.x = side === 0 ? 0 : side === 1 ? 1 : r;
    sp.y = side === 2 ? 0 : side === 3 ? 1 : r;
  } while (Math.hypot(sp.x - butterfly.x, sp.y - butterfly.y) < 0.4);
  sp.wait = SPIDER_WAIT;
  sp.hop = 0;
}

function renderSpider(sp) {
  const arc = sp.hop > 0 ? Math.sin((1 - sp.hop / SPIDER_HOP_SECONDS) * Math.PI) * 0.04 : 0;
  sp.el.style.left = `${sp.x * 100}%`;
  sp.el.style.top = `${(sp.y - arc) * 100}%`;
}

function spawnSpider(delay = 0) {
  const el = document.createElement('img');
  el.src = 'assets/img/spider.svg';
  el.alt = '';
  spidersEl.appendChild(el);
  const sp = { x: 0, y: 0, wait: 0, hop: 0, vx: 0, vy: 0, el };
  placeSpiderAtEdge(sp);
  sp.wait += delay;
  renderSpider(sp);
  spiders.push(sp);
}
spawnSpider(SPIDER_START_DELAY);

let spidersSpawned = 1; // the first one is created at load
let lastSpiderT = performance.now();
function stepSpiders(now) {
  const dt = Math.min(0.05, (now - lastSpiderT) / 1000);
  lastSpiderT = now;
  if (gameIsOver) return;
  const elapsed = (now - startedAt) / 1000;
  // one more spider every SPIDER_SPAWN_EVERY seconds, whether or not earlier ones were killed
  if (spiders.length < SPIDER_MAX && elapsed >= spidersSpawned * SPIDER_SPAWN_EVERY) {
    spidersSpawned++;
    spawnSpider();
  }
  const w = window.innerWidth, h = window.innerHeight;
  for (const sp of spiders.slice()) {
    if (sp.hop > 0) {
      const step = Math.min(dt, sp.hop);
      sp.x = clamp01(sp.x + sp.vx * step);
      sp.y = clamp01(sp.y + sp.vy * step);
      sp.hop -= step;
    } else {
      sp.wait -= dt;
      if (sp.wait <= 0) { // jump toward the butterfly (distances measured in pixels)
        const dx = (butterfly.x - sp.x) * w, dy = (butterfly.y - sp.y) * h;
        const dist = Math.hypot(dx, dy) || 1;
        const len = Math.min(dist, SPIDER_HOP_DIST * h);
        sp.vx = (dx / dist) * len / w / SPIDER_HOP_SECONDS;
        sp.vy = (dy / dist) * len / h / SPIDER_HOP_SECONDS;
        sp.hop = SPIDER_HOP_SECONDS;
        sp.wait = SPIDER_WAIT;
      }
    }
    renderSpider(sp);
    if ((Math.abs(sp.x - butterfly.x) <= 0.07 && Math.abs(sp.y - butterfly.y) <= 0.035)
        || touchesBody(sp.x * window.innerWidth, sp.y * window.innerHeight, 0.03 * window.innerHeight)) {
      if (shield) { // the shield takes the hit and is gone; the spider is sent back to an edge
        breakShield();
        placeSpiderAtEdge(sp);
        renderSpider(sp);
        continue;
      }
      butterflyKilled = true;
      return;
    }
  }
}

// Tornado: Space (or the round button) launches a tornado. The caterpillar shoots it the way it
// faces; the butterfly always shoots straight up. Spiders it touches vanish and give 10 points.
const TORNADO_SECONDS = 0.9;
const TORNADO_RANGE = 0.5;        // distance travelled, as a fraction of the smaller screen side
const TORNADO_COOLDOWN = 2.5;     // seconds before it can be used again
const TORNADO_RADIUS = 0.12;      // kill radius, as a fraction of the smaller screen side
const TORNADO_POINTS = 10;
const tornadoEl = document.getElementById('tornado');
const tornadoBtn = document.getElementById('tornado-btn');
let tornado = null;               // { x0, y0 (px), dx, dy (unit), t (seconds) } while active
let tornadoReadyAt = 0;

function launchTornado() {
  const now = performance.now();
  if (gameIsOver || tornado || now < tornadoReadyAt) return;
  const w = window.innerWidth, h = window.innerHeight, m = Math.min(w, h);
  // the caterpillar shoots the way it faces; the butterfly shoots straight up
  const dir = stage === 'caterpillar' ? { x: Math.cos(catHeading), y: Math.sin(catHeading) } : { x: 0, y: -1 };
  tornado = {
    x0: butterfly.x * w + dir.x * m * 0.1,
    y0: butterfly.y * h + dir.y * m * 0.1,
    dx: dir.x, dy: dir.y, t: 0,
  };
  tornadoReadyAt = now + TORNADO_COOLDOWN * (stage === 'butterfly' ? BUTTERFLY_COOLDOWN_FACTOR : 1) * 1000;
  tornadoBtn.disabled = true;
  // the funnel leans along the way it travels (drawn upright = travelling up)
  tornadoEl.style.setProperty('--tilt', `${Math.atan2(dir.y, dir.x) * 180 / Math.PI + 90}deg`);
  tornadoEl.hidden = false;
  renderTornado();
  playTornadoSound();
}

function renderTornado() {
  const m = Math.min(window.innerWidth, window.innerHeight);
  const k = tornado.t / TORNADO_SECONDS;
  tornado.x = tornado.x0 + tornado.dx * TORNADO_RANGE * m * k;
  tornado.y = tornado.y0 + tornado.dy * TORNADO_RANGE * m * k;
  tornadoEl.style.left = `${tornado.x}px`;
  tornadoEl.style.top = `${tornado.y}px`;
}

function killSpider(sp) {
  spiders.splice(spiders.indexOf(sp), 1);
  sp.el.classList.add('dying');
  setTimeout(() => sp.el.remove(), 400);
  showPoints(TORNADO_POINTS, sp.x, sp.y);
  addScore(TORNADO_POINTS);
}

let lastTornadoT = performance.now();
function stepTornado(now) {
  const dt = Math.min(0.05, (now - lastTornadoT) / 1000);
  lastTornadoT = now;
  if (!gameIsOver && !tornado && now >= tornadoReadyAt) tornadoBtn.disabled = false;
  if (!tornado) return;
  tornado.t = Math.min(TORNADO_SECONDS, tornado.t + dt);
  renderTornado();
  const w = window.innerWidth, h = window.innerHeight, r = TORNADO_RADIUS * Math.min(w, h);
  for (const sp of spiders.slice()) {
    if (Math.hypot(sp.x * w - tornado.x, sp.y * h - tornado.y) <= r) killSpider(sp);
  }
  for (const web of webs.slice()) {
    if (Math.hypot(web.x - tornado.x, web.y - tornado.y) <= r) removeWeb(web);
  }
  if (boss && !tornado.hitBoss && Math.hypot(boss.x * w - tornado.x, boss.y * h - tornado.y) <= r + 0.12 * Math.min(w, h)) {
    tornado.hitBoss = true; // one hit per tornado
    hitBoss();
  }
  for (const f of fires.slice()) {
    if (Math.hypot(f.x - tornado.x, f.y - tornado.y) <= r) removeFire(f);
  }
  if (dragon && !tornado.hitDragon) { // one hit per tornado, on the head or any part of the body
    const near = dragon.pts.some((p, i) => Math.hypot(p.x - tornado.x, p.y - tornado.y) <= r + (i === 0 ? 0.07 : segSize(i) / 200) * Math.min(w, h));
    if (near) {
      tornado.hitDragon = true;
      hitDragon();
    }
  }
  if (tornado.t >= TORNADO_SECONDS) {
    tornado = null;
    tornadoEl.hidden = true;
  }
}

window.addEventListener('keydown', (e) => {
  if (e.key !== ' ' && e.code !== 'Space') return;
  e.preventDefault();
  if (!e.repeat) launchTornado();
});
tornadoBtn.addEventListener('pointerdown', (e) => {
  e.stopPropagation(); // don't let the butterfly jump to the button
  launchTornado();
});

// Whoosh: a rising, wobbling noise sweep.
function playTornadoSound() {
  const ctx = getAudio();
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + 0.01, dur = TORNADO_SECONDS;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 3;
  bp.frequency.setValueAtTime(300, t);
  bp.frequency.exponentialRampToValueAtTime(1500, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.35, t + 0.15);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(bp).connect(g).connect(ctx.destination);
  src.start(t);
  src.stop(t + dur);
}

// Power balls appear from time to time. Red: speed. Yellow: magnet. Blue: rainbow shield.
const POWER_FIRST_AT = 5;         // seconds until the first power ball
const POWER_EVERY = 8;            // then one more every 8 seconds
const POWER_MAX_ON_SCREEN = 3;
const POWER_TYPES = ['red', 'yellow', 'blue'];
const SPEED_SECONDS = 8;
const SPEED_BOOST = 2;            // arrow-key speed multiplier
const MAGNET_SECONDS = 8;
const MAGNET_RADIUS = 0.4;        // fraction of the smaller screen side
const MAGNET_PULL = 0.7;          // smaller sides per second
const BOLT_EVERY_MS = 45;
const powerBalls = [];
let powersSpawned = 0;
let speedUntil = 0;
let magnetUntil = 0;
let shield = false;               // stays until a spider touches the butterfly
let lastBoltAt = 0;
let lastBolt = { x: butterfly.x, y: butterfly.y };
const boltsEl = document.getElementById('bolts');
const speedActive = () => performance.now() < speedUntil;
const magnetActive = () => performance.now() < magnetUntil;

function spawnPowerBall(type = POWER_TYPES[Math.floor(Math.random() * POWER_TYPES.length)], x, y) {
  const b = { x, y, type, el: document.createElement('i') };
  if (x === undefined) {
    do { b.x = Math.random(); b.y = Math.random(); } while (underButterfly(b));
  }
  b.el.className = `power ${type}`;
  b.el.style.left = `${b.x * 100}%`;
  b.el.style.top = `${b.y * 100}%`;
  ballsEl.appendChild(b.el);
  powerBalls.push(b);
  return b;
}

function applyPower(type) {
  const now = performance.now();
  if (type === 'red') speedUntil = now + SPEED_SECONDS * 1000;
  if (type === 'yellow') { magnetUntil = now + MAGNET_SECONDS * 1000; magnetEl.hidden = false; }
  if (type === 'blue') {
    shield = true;
    shieldEl.classList.remove('break');
    shieldEl.hidden = false;
    showRainbow();
    playRainbowSound();
    return;
  }
  playPowerSound(type);
}

function breakShield() {
  shield = false;
  shieldEl.classList.add('break');
  setTimeout(() => { if (!shield) shieldEl.hidden = true; }, 500);
  playShieldBreakSound();
}

function emitBolt() {
  // a lightning bolt left behind the butterfly, pointing along its trail
  const w = window.innerWidth, h = window.innerHeight, m = Math.min(w, h);
  const el = document.createElement('i');
  const rot = Math.atan2(facing.x, -facing.y) * 180 / Math.PI + (Math.random() * 20 - 10);
  el.style.setProperty('--rot', `${rot}deg`);
  el.style.left = `${butterfly.x * w - facing.x * m * 0.1}px`;
  el.style.top = `${butterfly.y * h - facing.y * m * 0.1}px`;
  boltsEl.appendChild(el);
  setTimeout(() => el.remove(), 500);
}

let lastPowerT = performance.now();
function stepPowers(now) {
  const dt = Math.min(0.05, (now - lastPowerT) / 1000);
  lastPowerT = now;
  if (gameIsOver) return;
  const elapsed = (now - startedAt) / 1000;
  if (powerBalls.length < POWER_MAX_ON_SCREEN && elapsed >= POWER_FIRST_AT + powersSpawned * POWER_EVERY) {
    powersSpawned++;
    spawnPowerBall();
  }
  const w = window.innerWidth, h = window.innerHeight, m = Math.min(w, h);
  // speed: lightning behind the butterfly while it moves
  if (speedActive() && (butterfly.x !== lastBolt.x || butterfly.y !== lastBolt.y) && now - lastBoltAt >= BOLT_EVERY_MS) {
    emitBolt();
    lastBoltAt = now;
  }
  lastBolt = { x: butterfly.x, y: butterfly.y };
  // magnet: balls close enough drift to the butterfly
  if (magnetActive()) {
    for (const b of [...balls, ...powerBalls]) {
      const dx = (butterfly.x - b.x) * w, dy = (butterfly.y - b.y) * h;
      const d = Math.hypot(dx, dy);
      if (d > 0 && d <= MAGNET_RADIUS * m) {
        const step = Math.min(d, MAGNET_PULL * m * dt);
        b.x += (dx / d) * step / w;
        b.y += (dy / d) * step / h;
        b.el.style.left = `${b.x * 100}%`;
        b.el.style.top = `${b.y * 100}%`;
      }
    }
  } else if (!magnetEl.hidden) {
    magnetEl.hidden = true;
  }
  // power balls are picked up like the others
  for (let i = powerBalls.length - 1; i >= 0; i--) {
    const b = powerBalls[i];
    if (underButterfly(b)) {
      b.el.remove();
      powerBalls.splice(i, 1);
      applyPower(b.type);
    }
  }
}

function playPowerSound(type) {
  const ctx = getAudio();
  if (!ctx || ctx.state !== 'running') return;
  const seqs = { red: [330, 440, 587, 880], yellow: [523, 392, 523, 659], blue: [392, 523, 659, 784, 1047] };
  let t = ctx.currentTime + 0.01;
  for (const f of seqs[type]) {
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.12, t);
    g.gain.linearRampToValueAtTime(0, t + 0.1);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.1);
    t += 0.06;
  }
}

function playShieldBreakSound() {
  const ctx = getAudio();
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + 0.01;
  const o = ctx.createOscillator();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(900, t);
  o.frequency.exponentialRampToValueAtTime(80, t + 0.35);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.15, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + 0.36);
}

// Big blue spider: it arrives together with the 4th spider, creeps toward the butterfly and
// shoots webs. A web that hits the butterfly holds it still for WEB_STUCK_SECONDS (the rainbow
// shield blocks it). The tornado destroys webs and hurts the spider: BOSS_HP hits kill it.
const BOSS_AT_SPIDERS = 4;
const BOSS_HP = 3;
const BOSS_HOP_SECONDS = 0.5;
const BOSS_HOP_DIST = 0.1;        // fraction of the screen height per hop (slower than the red ones)
const BOSS_WAIT = 1.2;
const BOSS_WEB_EVERY = 3.5;       // seconds between webs
const BOSS_FIRST_WEB = 2;
const BOSS_POINTS_HIT = 10;
const BOSS_POINTS_KILL = 50;
const WEB_SPEED = 0.55;           // smaller screen sides per second
const WEB_RADIUS = 0.07;
const WEB_STUCK_SECONDS = 2;
const websEl = document.getElementById('webs');
const webs = [];
let boss = null;
let bossSpawned = false;
let stuckUntil = 0;
const isStuck = () => performance.now() < stuckUntil;

function spawnBoss() {
  bossSpawned = true;
  const el = document.createElement('img');
  el.src = 'assets/img/spider-blue.svg';
  el.alt = '';
  el.className = 'boss';
  spidersEl.appendChild(el);
  boss = { x: 0, y: 0, wait: BOSS_WAIT, hop: 0, vx: 0, vy: 0, hp: BOSS_HP, webIn: BOSS_FIRST_WEB, el };
  placeSpiderAtEdge(boss);
  boss.wait = BOSS_WAIT;
  renderSpider(boss);
  return boss;
}

function shootWeb() {
  const w = window.innerWidth, h = window.innerHeight, m = Math.min(w, h);
  const x0 = boss.x * w, y0 = boss.y * h;
  const dx = butterfly.x * w - x0, dy = butterfly.y * h - y0;
  const len = Math.hypot(dx, dy) || 1;
  const el = document.createElement('img');
  el.src = 'assets/img/web.svg';
  el.alt = '';
  websEl.appendChild(el);
  const web = { x: x0, y: y0, vx: dx / len * WEB_SPEED * m, vy: dy / len * WEB_SPEED * m, el };
  el.style.left = `${x0}px`;
  el.style.top = `${y0}px`;
  webs.push(web);
  return web;
}

function removeWeb(web) {
  webs.splice(webs.indexOf(web), 1);
  web.el.remove();
}

function catchButterfly() {
  stuckUntil = performance.now() + WEB_STUCK_SECONDS * 1000;
  webnetEl.hidden = false;
  playWebSound();
}

function hitBoss() {
  boss.hp--;
  const b = boss;
  b.el.classList.remove('hit');
  void b.el.offsetWidth;
  b.el.classList.add('hit');
  if (b.hp <= 0) {
    boss = null;
    b.el.classList.add('dying');
    setTimeout(() => b.el.remove(), 400);
    webs.slice().forEach(removeWeb);
    showPoints(BOSS_POINTS_KILL, b.x, b.y);
    addScore(BOSS_POINTS_KILL);
  } else {
    showPoints(BOSS_POINTS_HIT, b.x, b.y);
    addScore(BOSS_POINTS_HIT);
  }
}

let lastBossT = performance.now();
function stepBoss(now) {
  const dt = Math.min(0.05, (now - lastBossT) / 1000);
  lastBossT = now;
  if (gameIsOver) return;
  if (stuckUntil && now >= stuckUntil) { stuckUntil = 0; webnetEl.hidden = true; }
  if (!bossSpawned && spidersSpawned >= BOSS_AT_SPIDERS) spawnBoss();
  const w = window.innerWidth, h = window.innerHeight, m = Math.min(w, h);
  if (boss) {
    if (boss.hop > 0) {
      const step = Math.min(dt, boss.hop);
      boss.x = clamp01(boss.x + boss.vx * step);
      boss.y = clamp01(boss.y + boss.vy * step);
      boss.hop -= step;
    } else {
      boss.wait -= dt;
      if (boss.wait <= 0) {
        const dx = (butterfly.x - boss.x) * w, dy = (butterfly.y - boss.y) * h;
        const dist = Math.hypot(dx, dy) || 1;
        const len = Math.min(dist, BOSS_HOP_DIST * h);
        boss.vx = (dx / dist) * len / w / BOSS_HOP_SECONDS;
        boss.vy = (dy / dist) * len / h / BOSS_HOP_SECONDS;
        boss.hop = BOSS_HOP_SECONDS;
        boss.wait = BOSS_WAIT;
      }
    }
    renderSpider(boss);
    boss.webIn -= dt;
    if (boss.webIn <= 0) {
      boss.webIn = BOSS_WEB_EVERY;
      shootWeb();
    }
    // touching the big spider is deadly too (the shield takes one hit and pushes it back)
    if ((Math.abs(boss.x - butterfly.x) <= 0.12 && Math.abs(boss.y - butterfly.y) <= 0.07)
        || touchesBody(boss.x * w, boss.y * h, 0.09 * m)) {
      if (shield) {
        breakShield();
        placeSpiderAtEdge(boss);
        boss.wait = BOSS_WAIT;
        renderSpider(boss);
      } else {
        butterflyKilled = true;
        return;
      }
    }
  }
  for (const web of webs.slice()) {
    web.x += web.vx * dt;
    web.y += web.vy * dt;
    web.el.style.left = `${web.x}px`;
    web.el.style.top = `${web.y}px`;
    if (web.x < -50 || web.y < -50 || web.x > w + 50 || web.y > h + 50) { removeWeb(web); continue; }
    if (Math.hypot(web.x - butterfly.x * w, web.y - butterfly.y * h) <= WEB_RADIUS * m || touchesBody(web.x, web.y, WEB_RADIUS * m * 0.6)) {
      removeWeb(web);
      if (shield) breakShield();
      else catchButterfly();
    }
  }
}

function playWebSound() {
  const ctx = getAudio();
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + 0.01;
  const o = ctx.createOscillator();
  o.type = 'square';
  o.frequency.setValueAtTime(220, t);
  o.frequency.linearRampToValueAtTime(110, t + 0.25);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.1, t);
  g.gain.linearRampToValueAtTime(0, t + 0.25);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + 0.26);
}

// Turquoise dragon: it arrives when the butterfly has collected DRAGON_AT_BALLS balls. Its head
// steers toward the butterfly with a limited turning speed and the body follows it like a snake,
// so it changes position in curves. It spits fireballs. The tornado hurts it: DRAGON_HP hits kill it.
const DRAGON_AT_BALLS = 100;
const DRAGON_HP = 10;
const DRAGON_SEGMENTS = 18;       // body links between head and tail
const DRAGON_SPEED = 0.28;        // smaller screen sides per second (the butterfly does 0.8)
const DRAGON_TURN = 1.8;          // radians per second
const DRAGON_SEG_DIST = 0.045;    // distance between body segments, in smaller screen sides
const DRAGON_FIRE_EVERY = 2.2;    // seconds between fireballs
const DRAGON_FIRST_FIRE = 1.5;
const DRAGON_GRACE_MS = 1500;     // after the shield absorbs a touch, the head can't hurt for a moment
const DRAGON_COIL_SECONDS = 2.5;  // it arrives coiled up and rests for a moment
const DRAGON_UNROLL_SECONDS = 1.5; // then it unrolls
const DRAGON_POINTS_HIT = 10;
const DRAGON_POINTS_KILL = 100;
const FIRE_SPEED = 0.6;
const FIRE_RADIUS = 0.06;
const dragonEl = document.getElementById('dragon');
const fireEl = document.getElementById('fireballs');
const fires = [];
let dragon = null;
let dragonSpawned = false;
let dragonGraceUntil = 0;

const segSize = (i) => 6.4 - i * 0.2; // vmin; the body narrows toward the tail

// Coiled pose, built from the same articulated links as the moving dragon: the head sits in the
// middle and the body winds around it in a ring that spirals outward, ending in the tail.
function coilPoints(cx, cy, m) {
  const pts = [{ x: cx, y: cy }];                 // the head, in the middle of the coil
  const link = 0.9 * DRAGON_SEG_DIST * m;         // links a little closer than when stretched out
  const k = 0.06 * m / (2 * Math.PI);             // the spiral opens by one body width per turn
  let theta = -1.2, r = link;
  const theta0 = theta;
  for (let i = 1; i <= DRAGON_SEGMENTS; i++) {
    pts.push({ x: cx + Math.cos(theta) * r, y: cy + Math.sin(theta) * r });
    theta += link / Math.hypot(r, k);
    r = link + k * (theta - theta0);
  }
  return pts;
}

function spawnDragon() {
  dragonSpawned = true;
  const w = window.innerWidth, h = window.innerHeight, m = Math.min(w, h);
  // coils up at a random spot, away from the butterfly
  let cx, cy;
  do {
    cx = (0.25 + Math.random() * 0.5) * w;
    cy = (0.3 + Math.random() * 0.4) * h;
  } while (Math.hypot(cx - butterfly.x * w, cy - butterfly.y * h) < 0.45 * m);
  const head = document.createElement('img');
  head.src = 'assets/img/dragon-head.svg';
  head.alt = '';
  head.className = 'head';
  const tail = document.createElement('img');
  tail.src = 'assets/img/dragon-tail.svg';
  tail.alt = '';
  tail.className = 'tail';
  dragonEl.appendChild(tail);
  dragon = {
    hp: DRAGON_HP,
    heading: Math.atan2(butterfly.y * h - cy, butterfly.x * w - cx),
    pts: coilPoints(cx, cy, m), segEls: [], headEl: head, tailEl: tail,
    fireIn: DRAGON_FIRST_FIRE, state: 'coiled', stateT: 0, coil: null,
  };
  dragon.coil = dragon.pts.map(p => ({ ...p }));
  for (let i = 1; i < DRAGON_SEGMENTS; i++) {
    const el = document.createElement('i');
    el.style.width = el.style.height = `${segSize(i)}vmin`;
    dragonEl.appendChild(el);
    dragon.segEls.push(el);
  }
  dragonEl.appendChild(head);                     // the head is drawn over its own body
  dragonEl.classList.add('coiled');
  renderDragon();
  return dragon;
}

function renderDragon() {
  const head = dragon.pts[0];
  const a = dragon.heading * 180 / Math.PI;
  const flip = Math.cos(dragon.heading) < 0 ? -1 : 1; // keep the head upright when it goes left
  dragon.headEl.style.left = `${head.x}px`;
  dragon.headEl.style.top = `${head.y}px`;
  dragon.headEl.style.transform = `translate(-50%, -50%) rotate(${a}deg) scaleY(${flip})`;
  dragon.segEls.forEach((el, i) => {
    const p = dragon.pts[i + 1], q = dragon.pts[i];
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
    el.style.transform = `translate(-50%, -50%) rotate(${Math.atan2(q.y - p.y, q.x - p.x)}rad)`;
  });
  const last = dragon.pts[dragon.pts.length - 1], prev = dragon.pts[dragon.pts.length - 2];
  const ta = Math.atan2(last.y - prev.y, last.x - prev.x) * 180 / Math.PI;
  dragon.tailEl.style.left = `${last.x}px`;
  dragon.tailEl.style.top = `${last.y}px`;
  dragon.tailEl.style.transform = `translate(-50%, -50%) rotate(${ta}deg)`;
}

function shootFire() {
  const h0 = dragon.pts[0];
  const w = window.innerWidth, h = window.innerHeight, m = Math.min(w, h);
  const dx = butterfly.x * w - h0.x, dy = butterfly.y * h - h0.y;
  const len = Math.hypot(dx, dy) || 1;
  const el = document.createElement('i');
  fireEl.appendChild(el);
  const f = { x: h0.x, y: h0.y, vx: dx / len * FIRE_SPEED * m, vy: dy / len * FIRE_SPEED * m, el };
  el.style.left = `${f.x}px`;
  el.style.top = `${f.y}px`;
  fires.push(f);
  playFireSound();
  return f;
}

function removeFire(f) {
  fires.splice(fires.indexOf(f), 1);
  f.el.remove();
}

function hitDragon() {
  dragon.hp--;
  const d = dragon, head = d.pts[0];
  d.headEl.classList.remove('hit');
  d.headEl.classList.add('hit');
  setTimeout(() => d.headEl.classList.remove('hit'), 150);
  const w = window.innerWidth, h = window.innerHeight;
  if (d.hp <= 0) {
    dragon = null;
    dragonEl.classList.remove('coiled');
    [d.headEl, d.tailEl, ...d.segEls].forEach(el => { el.classList.add('dying'); setTimeout(() => el.remove(), 600); });
    fires.slice().forEach(removeFire);
    showPoints(DRAGON_POINTS_KILL, head.x / w, head.y / h);
    addScore(DRAGON_POINTS_KILL);
  } else {
    showPoints(DRAGON_POINTS_HIT, head.x / w, head.y / h);
    addScore(DRAGON_POINTS_HIT);
  }
}

let lastDragonT = performance.now();
function stepDragon(now) {
  const dt = Math.min(0.05, (now - lastDragonT) / 1000);
  lastDragonT = now;
  if (gameIsOver) return;
  if (!dragonSpawned && ballsCollected >= DRAGON_AT_BALLS) spawnDragon();
  const w = window.innerWidth, h = window.innerHeight, m = Math.min(w, h);
  const bx = butterfly.x * w, by = butterfly.y * h;
  if (dragon && dragon.state === 'coiled') {
    // resting in its coil, only breathing and watching the butterfly
    dragon.heading = Math.atan2(by - dragon.pts[0].y, bx - dragon.pts[0].x);
    dragon.stateT += dt;
    // breathing: a ripple runs along the coil and the head sways
    const c = dragon.coil[0];
    dragon.pts.forEach((p, i) => {
      const q = dragon.coil[i];
      const wob = Math.sin(dragon.stateT * 4 - i * 0.5) * 0.006 * m * (i === 0 ? 1.5 : 1);
      const ang = Math.atan2(q.y - c.y, q.x - c.x);
      p.x = q.x + Math.cos(ang) * wob * (i === 0 ? 0 : 1) + (i === 0 ? Math.sin(dragon.stateT * 3) * 0.004 * m : 0);
      p.y = q.y + Math.sin(ang) * wob * (i === 0 ? 0 : 1);
    });
    renderDragon();
    if (dragon.stateT >= DRAGON_COIL_SECONDS) {
      dragon.state = 'unrolling';
      dragon.stateT = 0;
      dragonEl.classList.remove('coiled');
      dragon.pts.forEach((p, i) => { p.x = dragon.coil[i].x; p.y = dragon.coil[i].y; });
    }
  } else if (dragon) {
    const head = dragon.pts[0];
    if (dragon.state === 'unrolling') {
      // the coil opens: the body stretches out from the coil toward the butterfly, then it moves
      dragon.stateT += dt;
      if (dragon.stateT >= DRAGON_UNROLL_SECONDS) dragon.state = 'chasing';
    }
    // steer toward the butterfly, turning only so fast: the path bends like a snake's
    let diff = Math.atan2(by - head.y, bx - head.x) - dragon.heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    const maxTurn = DRAGON_TURN * dt;
    dragon.heading += Math.max(-maxTurn, Math.min(maxTurn, diff));
    const k = dragon.state === 'unrolling' ? 0.5 + 0.5 * dragon.stateT / DRAGON_UNROLL_SECONDS : 1;
    head.x += Math.cos(dragon.heading) * DRAGON_SPEED * m * dt * k;
    head.y += Math.sin(dragon.heading) * DRAGON_SPEED * m * dt * k;
    // every segment keeps its distance from the one in front
    for (let i = 1; i < dragon.pts.length; i++) {
      const p = dragon.pts[i], q = dragon.pts[i - 1];
      const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      const want = DRAGON_SEG_DIST * m;
      if (d > want) { p.x += dx / d * (d - want); p.y += dy / d * (d - want); }
    }
    renderDragon();
    dragon.fireIn -= dt;
    if (dragon.fireIn <= 0) {
      dragon.fireIn = DRAGON_FIRE_EVERY;
      shootFire();
    }
    // the head is deadly (the shield absorbs one touch)
    if (now >= dragonGraceUntil
        && ((Math.abs(head.x - bx) <= 0.07 * w + 0.04 * m && Math.abs(head.y - by) <= 0.035 * h + 0.04 * m)
            || touchesBody(head.x, head.y, 0.06 * m))) {
      if (shield) {
        breakShield();
        dragonGraceUntil = now + DRAGON_GRACE_MS;
      } else {
        butterflyKilled = true;
        return;
      }
    }
  }
  for (const f of fires.slice()) {
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    f.el.style.left = `${f.x}px`;
    f.el.style.top = `${f.y}px`;
    if (f.x < -50 || f.y < -50 || f.x > w + 50 || f.y > h + 50) { removeFire(f); continue; }
    if (Math.hypot(f.x - bx, f.y - by) <= FIRE_RADIUS * m + 0.03 * m || touchesBody(f.x, f.y, FIRE_RADIUS * m * 0.6)) {
      removeFire(f);
      if (shield) breakShield();
      else { butterflyKilled = true; return; }
    }
  }
}

function playFireSound() {
  const ctx = getAudio();
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + 0.01, dur = 0.4;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(2500, t);
  lp.frequency.exponentialRampToValueAtTime(300, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.25, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(lp).connect(g).connect(ctx.destination);
  src.start(t);
  src.stop(t + dur);
}

const timerEl = document.getElementById('timer');
const scoreEl = document.getElementById('score');

function renderTime() {
  const totalMs = Math.ceil(timeLeft * 1000);
  const m = Math.floor(totalMs / 60000);
  const sec = String(Math.floor(totalMs / 1000) % 60).padStart(2, '0');
  const ms = String(totalMs % 1000).padStart(3, '0');
  timerEl.textContent = `${m}:${sec}.${ms}`;
}

function renderScore() {
  scoreEl.textContent = String(score).padStart(5, '0');
}

function setScore(n) {
  score = Math.max(0, Math.min(99999, n));
  renderScore();
  if (stage === 'caterpillar') {
    if (score >= EVOLVE_AT_SCORE) evolve();
    else growCaterpillar();
  }
}


// The caterpillar moves in sections: each ring follows the one in front of it, keeping its distance,
// so the body bends along the path the head took.
// A new ring appears behind the last one. Every ring is a bigger target for the enemies: it is
// harder to dodge them the longer the caterpillar is.
function addRing() {
  const h = window.innerHeight, w = window.innerWidth;
  const el = document.createElement('img');
  el.src = 'assets/img/caterpillar-segment.svg';
  el.alt = '';
  el.className = 'grow';
  setTimeout(() => el.classList.remove('grow'), 500);
  bodyEl.appendChild(el);
  const prev = rings.length ? rings[rings.length - 1] : { x: butterfly.x * w, y: butterfly.y * h };
  const want = RING_GAP * h;
  rings.push({ x: prev.x - Math.cos(catHeading) * want, y: prev.y - Math.sin(catHeading) * want, el });
  playGrowSound();
}

function growCaterpillar() {
  const wanted = Math.min(CATERPILLAR_RINGS, Math.floor(score / RING_EVERY_SCORE));
  while (rings.length < wanted) addRing();
}

// true if a circle (centre and radius in pixels) touches any body ring of the caterpillar
function touchesBody(x, y, radius) {
  if (stage !== 'caterpillar') return false;
  const h = window.innerHeight;
  return rings.some((r, i) => Math.hypot(r.x - x, r.y - y) <= RING_SIZES[i] * h * 0.45 + radius);
}

let lastRingT = performance.now();
let lastHeadX = butterfly.x * window.innerWidth;
let lastHeadY = butterfly.y * window.innerHeight;
function stepCaterpillar(now) {
  const dt = Math.min(0.05, (now - lastRingT) / 1000);
  lastRingT = now;
  if (stage !== 'caterpillar' || gameIsOver) return;
  const w = window.innerWidth, h = window.innerHeight;
  const hx = butterfly.x * w, hy = butterfly.y * h;
  // the head turns toward where it is going, like the dragon's, and the tornado is shot that way
  const mx = hx - lastHeadX, my = hy - lastHeadY;
  if (Math.hypot(mx, my) > 1) {
    let diff = Math.atan2(my, mx) - catHeading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    const maxTurn = CATERPILLAR_TURN * dt;
    catHeading += Math.max(-maxTurn, Math.min(maxTurn, diff));
    lastHeadX = hx;
    lastHeadY = hy;
  }
  butterflyEl.style.setProperty('--rot', `${catHeading * 180 / Math.PI + 90}deg`); // the face points forward
  let px = hx, py = hy;
  rings.forEach((r, i) => {
    const dx = px - r.x, dy = py - r.y, d = Math.hypot(dx, dy);
    const want = RING_GAP * h;
    if (d > want) { // the ring is pulled along: it can never come unhooked from the one in front
      r.x = px - dx / d * want;
      r.y = py - dy / d * want;
    }
    // each ring is turned along the chain, so the body bends at every joint
    const ang = Math.atan2(py - r.y, px - r.x);
    const size = RING_SIZES[i] * h;
    r.el.style.width = r.el.style.height = `${size}px`;
    r.el.style.left = `${r.x}px`;
    r.el.style.top = `${r.y}px`;
    r.el.style.transform = `translate(-50%, -50%) rotate(${ang + Math.PI / 2}rad)`;
    px = r.x; py = r.y;
  });
}

// The caterpillar turns into a butterfly.
function evolve() {
  stage = 'butterfly';
  butterflyEl.src = 'assets/img/butterfly.svg';
  butterflyEl.alt = 'Mariposa';
  butterflyEl.style.removeProperty('--rot');
  bodyEl.hidden = true;
  butterflyEl.classList.remove('evolve');
  void butterflyEl.offsetWidth;
  butterflyEl.classList.add('evolve');
  setTimeout(() => butterflyEl.classList.remove('evolve'), 1000);
  showRainbow();
  playRainbowSound();
}

function addScore(n) {
  if (n > 0) playCoinSound();
  setScore(score + n);
}

renderTime();
renderScore();
renderButterfly();

// Retro sound effects, synthesized with Web Audio (no audio files).
let audioCtx = null;
let gameOverSoundPlayed = false;

// Browsers keep audio suspended until the user interacts with the page.
// Unlock it on the first gesture; if GAME OVER already happened, play then.
let soundPending = false;
['pointerdown', 'touchstart', 'keydown', 'click'].forEach((type) =>
  window.addEventListener(type, () => {
    const ctx = getAudio();
    if (ctx && soundPending) {
      soundPending = false;
      ctx.resume().then(() => playGameOverSound(true)).catch(() => {});
    }
  }, { passive: true })
);

function getAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    audioCtx = new AC();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}

// "Schoooof": a long, wet squash. Noise swells in, the filter sweeps down while
// a bubbling wobble and a falling thump give it a gooey body.
const SQUISH_SECONDS = 1.3;

function playSquish(ctx, t) {
  const dur = SQUISH_SECONDS;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = buf;

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 1.5;
  bp.frequency.setValueAtTime(3000, t);              // "sch"
  bp.frequency.exponentialRampToValueAtTime(900, t + 0.15);
  bp.frequency.exponentialRampToValueAtTime(250, t + dur); // "ooooof"

  const wobble = ctx.createOscillator();             // gooey bubbling
  wobble.frequency.setValueAtTime(22, t);
  wobble.frequency.linearRampToValueAtTime(6, t + dur);
  const wobbleAmt = ctx.createGain();
  wobbleAmt.gain.value = 0.25;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.0001, t);
  ng.gain.exponentialRampToValueAtTime(1.0, t + 0.04);
  ng.gain.setValueAtTime(1.0, t + 0.12);
  ng.gain.exponentialRampToValueAtTime(0.5, t + 0.5);
  ng.gain.exponentialRampToValueAtTime(0.001, t + dur);
  wobble.connect(wobbleAmt).connect(ng.gain);
  noise.connect(bp).connect(ng).connect(ctx.destination);
  noise.start(t);
  wobble.start(t);
  noise.stop(t + dur);
  wobble.stop(t + dur);

  const o = ctx.createOscillator();                  // body of the crunch
  o.type = 'square';
  o.frequency.setValueAtTime(180, t);
  o.frequency.exponentialRampToValueAtTime(35, t + 0.25);
  const og = ctx.createGain();
  og.gain.setValueAtTime(0.5, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
  o.connect(og).connect(ctx.destination);
  o.start(t);
  o.stop(t + 0.32);
}

// Coin: the classic two-note "ba-ding" (B5 then E6, square wave), played on every point.
function playCoinSound() {
  const ctx = getAudio();
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + 0.005;
  [[988, 0.07, 0.07], [1319, 0.3, 0.07]].forEach(([f, dur], i) => {
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = f;
    const g = ctx.createGain();
    const t0 = t + (i ? 0.07 : 0);
    g.gain.setValueAtTime(0.09, t0);
    g.gain.setValueAtTime(0.09, t0 + (i ? 0.06 : dur * 0.9));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  });
}

// A short rising blip when the caterpillar grows a ring.
function playGrowSound() {
  const ctx = getAudio();
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + 0.01;
  const o = ctx.createOscillator();
  o.type = 'triangle';
  o.frequency.setValueAtTime(300, t);
  o.frequency.exponentialRampToValueAtTime(700, t + 0.15);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.12, t);
  g.gain.linearRampToValueAtTime(0, t + 0.16);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + 0.17);
}

// Happy rising 8-bit arpeggio (C5 E5 G5 C6 E6) when the rainbow shield is picked up.
function playRainbowSound() {
  const ctx = getAudio();
  if (!ctx || ctx.state !== 'running') return;
  let t = ctx.currentTime + 0.01;
  for (const f of [523, 659, 784, 1047, 1319]) {
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.08, t);
    g.gain.linearRampToValueAtTime(0, t + 0.12);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.12);
    t += 0.07;
  }
}

// A rainbow ring flashes around the butterfly (CSS animation, restarted each time).
function showRainbow() {
  rainbowEl.classList.remove('show');
  void rainbowEl.offsetWidth; // reflow so the animation restarts
  rainbowEl.classList.add('show');
}

// Sad descending 8-bit jingle.
function playGameOverSound(retry = false) {
  gameOverSoundPlayed = true;
  const ctx = getAudio();
  if (!ctx) return;
  if (ctx.state !== 'running' && !retry) {
    soundPending = true; // blocked by autoplay policy: play on first interaction
    return;
  }
  const t0 = ctx.currentTime + 0.02;
  playSquish(ctx, t0);
  const notes = [[392, 0.18], [330, 0.18], [262, 0.18], [196, 0.5]]; // G4 E4 C4 G3
  let t = t0 + SQUISH_SECONDS * 0.8;
  for (const [f, dur] of notes) {
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.1, t);
    g.gain.setValueAtTime(0.1, t + dur * 0.8);
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + dur);
    t += dur;
  }
}

// After GAME OVER, a click, tap or any key starts a new game. Input is ignored for a moment
// so the key or finger that was still moving the butterfly doesn't restart it by accident.
const RESTART_DELAY_MS = 800;
let restartReadyAt = Infinity;
const tryAgainEl = document.getElementById('tryagain');

function showTryAgain() {
  tryAgainEl.hidden = false;
  restartReadyAt = performance.now() + RESTART_DELAY_MS;
}

function restartGame() {
  if (!gameIsOver || performance.now() < restartReadyAt) return;
  location.reload();
}
window.addEventListener('keydown', restartGame);
window.addEventListener('pointerdown', restartGame);

const gameOverEl = document.getElementById('gameover');
const startedAt = performance.now();

function tick() {
  const now = performance.now();
  timeLeft = Math.max(0, GAME_SECONDS - (now - startedAt) / 1000);
  stepMovement(now);
  stepCaterpillar(now);
  stepPowers(now);
  collectBalls();
  stepSpiders(now);
  stepBoss(now);
  stepDragon(now);
  stepTornado(now);
  renderTime();
  if (timeLeft === 0 || butterflyKilled) {
    gameIsOver = true;
    tornado = null;
    tornadoEl.hidden = true;
    tornadoBtn.hidden = true;
    webnetEl.hidden = true;
    magnetEl.hidden = true;
    shieldEl.hidden = true;
    butterflyEl.classList.remove('evolve');
    // a caterpillar is squashed flat, a butterfly is drained
    butterflyEl.classList.add(stage === 'caterpillar' ? 'squashed' : 'drained');
    bodyEl.classList.add('squashed');
    rainbowEl.classList.remove('show');
    gameOverEl.hidden = false;
    playGameOverSound();
    showTryAgain();
    return;
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
