// Game state. Kept as top-level variables so other scripts on this page can read and write them.
// The world (a sphere), the player's place in it (`butterfly`) and the projection are in world.js.
let score = 0;               // points

const butterflyEl = document.getElementById('butterfly');

const rainbowEl = document.getElementById('rainbow');
const shieldEl = document.getElementById('shield');
const magnetEl = document.getElementById('magnet');
const webnetEl = document.getElementById('webnet');

// The player never leaves the centre of the screen: the world turns under it.
function renderButterfly() {
  for (const el of [rainbowEl, butterflyEl, shieldEl, magnetEl, webnetEl]) {
    el.style.left = '50%';
    el.style.top = '50%';
  }
}

// Movement: arrow keys (continuous) and finger/mouse drag (the player goes toward the pointer).
// The player is one of the characters of characters/*.js (speed, tornado, body...). It starts as the
// world's character (the caterpillar) and evolves when its score is reached.
let stage = WORLD.character || 'caterpillar'; // which character the player is now (characters/*.js)
const character = () => CHARACTERS[stage];
let catHeading = -Math.PI / 2;     // the way a character with a body faces on the screen (starts looking up)
const bodyEl = document.getElementById('caterpillar-body');
const rings = [];
for (const c of Object.values(CHARACTERS)) new Image().src = c.image; // preload, so the change is instant
const heldKeys = new Set();
const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
let gameIsOver = false;
let facing = { x: 0, y: -1 }; // last movement direction on the screen (unit vector); starts facing up
let steering = null;          // the direction the player is being moved this frame, or null

function setFacing(dx, dy) {
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return;
  facing = { x: dx / len, y: dy / len };
}
let lastMoveT = performance.now();

window.addEventListener('keydown', (e) => {
  if (!ARROWS.includes(e.key)) return;
  e.preventDefault();
  heldKeys.add(e.key);
});
window.addEventListener('keyup', (e) => heldKeys.delete(e.key));
window.addEventListener('blur', () => heldKeys.clear());

// While a finger or the mouse button is down, the player goes toward that point of the screen.
let pointerTarget = null;
window.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  pointerTarget = { x: e.clientX, y: e.clientY };
});
window.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse' && e.buttons === 0) return;
  pointerTarget = { x: e.clientX, y: e.clientY };
});
for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { pointerTarget = null; });

// the web that holds the player still (shot by the big blue spider)
let stuckUntil = 0;
const isStuck = () => performance.now() < stuckUntil;
function catchButterfly() {
  stuckUntil = performance.now() + WEB_STUCK_SECONDS * 1000;
  webnetEl.hidden = false;
}
const WEB_STUCK_SECONDS = 2;

function stepMovement(now) {
  const dt = Math.min(0.05, (now - lastMoveT) / 1000);
  lastMoveT = now;
  steering = null;
  if (stuckUntil && now >= stuckUntil) { stuckUntil = 0; webnetEl.hidden = true; }
  if (gameIsOver || isStuck()) return;
  const w = window.innerWidth, h = window.innerHeight;
  let dx = (heldKeys.has('ArrowRight') ? 1 : 0) - (heldKeys.has('ArrowLeft') ? 1 : 0);
  let dy = (heldKeys.has('ArrowDown') ? 1 : 0) - (heldKeys.has('ArrowUp') ? 1 : 0);
  let k = 1;
  if (!dx && !dy && pointerTarget) {
    const ox = pointerTarget.x - w / 2, oy = pointerTarget.y - h / 2, d = Math.hypot(ox, oy);
    if (d > 0.02 * h) { dx = ox / d; dy = oy / d; k = Math.min(1, d / (0.15 * h)); } // slows down near the pointer
  }
  if (!dx && !dy) return;
  const len = Math.hypot(dx, dy);
  dx /= len; dy /= len;
  setFacing(dx, dy);
  steering = { x: dx, y: dy };
  const speed = character().speed * (speedActive() ? SPEED_BOOST : 1) * k;
  moveButterflyAround(dx, dy, speed * dt / WORLD.size); // screen heights -> radians
}

// Where a thing of the world is on the screen, in px, for the collisions.
const pxOf = (o) => { const q = project(o.p); return [q.x, q.y]; };
const distPx = (o, pt) => { const q = project(o.p); return q.c > 0 ? Math.hypot(q.x - pt.x, q.y - pt.y) : Infinity; };

// White balls scattered over the whole world (their positions come from the world's seed).
const balls = [];
let ballsCollected = 0; // white balls picked up (power balls don't count)
const ballsEl = document.getElementById('balls');
const underButterfly = (b) =>
  Math.abs(b.x - butterfly.x) <= 0.1 && Math.abs(b.y - butterfly.y) <= 0.05;

function spawnBall() {
  let b;
  do { // never spawn under the player (it would be collected at once), nor inside a tree or a rock
    b = placeable({ p: randomWorldPoint(), el: null, off: true });
  } while (underButterfly(b) || decorBlocked(b.p, 0.02 * window.innerHeight));
  b.el = document.createElement('i');
  b.el.style.display = 'none';
  ballsEl.appendChild(b.el);
  placeEl(b);
  balls.push(b);
}
for (let i = 0; i < WORLD.balls; i++) spawnBall();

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

// A ball is collected (+1 point, and a new ball appears) when it is under the player's 20% x 10% box.
function collectBalls() {
  for (let i = balls.length - 1; i >= 0; i--) {
    const b = balls[i];
    if (underButterfly(b)) {
      const bx = b.x, by = b.y;
      b.el.remove();
      balls.splice(i, 1);
      spawnBall(); // a new ball replaces the collected one
      ballsCollected++;
      showPoints(1, bx, by);
      addScore(1);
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
let tornado = null;               // { p0, t0 (start and direction on the world), x, y (px), t (seconds) } while active
let tornadoReadyAt = 0;

// What is shot: the butterfly's tornado, or the caterpillar's foot turned into a rocket (characters/*.js: tornado.shot).
// The rocket has a flame that flickers through ROCKET_FRAMES pictures. A character with feet can only shoot as many
// times as it has feet: each shot uses up one, the last one first.
const ROCKET_FRAMES = 6, ROCKET_FLICKER_MS = 60;
for (let i = 1; i <= ROCKET_FRAMES; i++) new Image().src = `assets/img/rocket-foot${i}.svg`;
// the flame: CSS swaps the picture through the flameN classes (changing src would reload it every time)
let rocketFrame = 0;
function setRocketFrame() {
  const f = 1 + (Math.floor(performance.now() / ROCKET_FLICKER_MS) % ROCKET_FRAMES);
  if (f === rocketFrame) return;
  if (rocketFrame) tornadoEl.classList.remove(`flame${rocketFrame}`);
  tornadoEl.classList.add(`flame${f}`);
  rocketFrame = f;
}
const shotIsRocket = () => character().tornado.shot === 'rocket';
function showShot() {
  tornadoEl.classList.toggle('rocket', shotIsRocket());
  tornadoEl.src = shotIsRocket() ? 'assets/img/rocket-foot1.svg' : 'assets/img/tornado.svg';
  tornadoBtn.querySelector('img').src = shotIsRocket() ? 'assets/img/rocket-foot1.svg' : 'assets/img/tornado.svg';
}
showShot();
const canShoot = () => !character().feet || feetLeft() > 0;
function loseFoot() {
  if (!character().feet) return;
  for (let i = feet.length - 1; i >= 0; i--) {
    if (!feet[i].on) continue;
    feet[i].on = false;
    feet[i].el.hidden = true;
    return;
  }
}

function launchTornado() {
  const now = performance.now();
  if (gameIsOver || tornado || now < tornadoReadyAt || !canShoot()) return;
  loseFoot();
  const w = window.innerWidth, h = window.innerHeight, m = Math.min(w, h);
  // the caterpillar shoots the way it faces; the butterfly shoots straight up
  const dir = character().tornado.aim === 'heading' ? { x: Math.cos(catHeading), y: Math.sin(catHeading) } : { x: 0, y: -1 };
  const start = advance(butterfly.p, screenTangent(dir.x, dir.y), m * 0.1 / sphereRadiusPx());
  tornado = { p0: start.p, t0: start.t, dx: dir.x, dy: dir.y, t: 0, x: 0, y: 0 };
  tornadoReadyAt = now + TORNADO_COOLDOWN * character().tornado.cooldownFactor * 1000;
  tornadoBtn.disabled = true;
  // the funnel leans along the way it travels (drawn upright = travelling up)
  tornadoEl.style.setProperty('--tilt', `${Math.atan2(dir.y, dir.x) * 180 / Math.PI + 90}deg`);
  tornadoEl.hidden = false;
  renderTornado();
  if (shotIsRocket()) playRocketSound(); else playTornadoSound();
}

function renderTornado() {
  const m = Math.min(window.innerWidth, window.innerHeight);
  const k = tornado.t / TORNADO_SECONDS;
  if (shotIsRocket()) setRocketFrame();
  const range = character().tornado.range || TORNADO_RANGE;   // the rocket flies further than the tornado
  const q = project(advance(tornado.p0, tornado.t0, range * m * k / sphereRadiusPx()).p);
  tornado.x = q.x;
  tornado.y = q.y;
  tornadoEl.style.left = `${tornado.x}px`;
  tornadoEl.style.top = `${tornado.y}px`;
}

let lastTornadoT = performance.now();
function stepTornado(now) {
  const dt = Math.min(0.05, (now - lastTornadoT) / 1000);
  lastTornadoT = now;
  if (!gameIsOver && !tornado && now >= tornadoReadyAt && canShoot()) tornadoBtn.disabled = false;
  if (!tornado) return;
  tornado.t = Math.min(TORNADO_SECONDS, tornado.t + dt);
  renderTornado();
  const r = TORNADO_RADIUS * Math.min(window.innerWidth, window.innerHeight);
  for (const e of activeEnemies) if (e.mod.tornado) e.mod.tornado(tornado, r);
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

// Sci-fi rocket: a "pew" that dives in pitch, a rising wobbling engine whine and a hissing thrust that brightens.
function playRocketSound() {
  const ctx = getAudio();
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + 0.01, dur = TORNADO_SECONDS;
  const out = ctx.createGain();
  out.gain.value = 0.3;
  out.connect(ctx.destination);
  // launch "pew"
  const pew = ctx.createOscillator(), pewG = ctx.createGain();
  pew.type = 'square';
  pew.frequency.setValueAtTime(1600, t);
  pew.frequency.exponentialRampToValueAtTime(140, t + 0.25);
  pewG.gain.setValueAtTime(0.35, t);
  pewG.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
  pew.connect(pewG).connect(out);
  pew.start(t); pew.stop(t + 0.3);
  // engine whine: a sawtooth that climbs, wobbling, through a filter that opens
  const whine = ctx.createOscillator(), lfo = ctx.createOscillator(), lfoG = ctx.createGain();
  const lp = ctx.createBiquadFilter(), whineG = ctx.createGain();
  whine.type = 'sawtooth';
  whine.frequency.setValueAtTime(90, t);
  whine.frequency.exponentialRampToValueAtTime(700, t + dur);
  lfo.frequency.value = 24;
  lfoG.gain.value = 30;
  lfo.connect(lfoG).connect(whine.frequency);
  lp.type = 'lowpass';
  lp.Q.value = 6;
  lp.frequency.setValueAtTime(300, t);
  lp.frequency.exponentialRampToValueAtTime(2500, t + dur);
  whineG.gain.setValueAtTime(0.0001, t);
  whineG.gain.exponentialRampToValueAtTime(0.4, t + 0.12);
  whineG.gain.exponentialRampToValueAtTime(0.001, t + dur);
  whine.connect(lp).connect(whineG).connect(out);
  whine.start(t); lfo.start(t); whine.stop(t + dur); lfo.stop(t + dur);
  // thrust: hissing noise
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), nG = ctx.createGain();
  noise.buffer = buf;
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(400, t);
  hp.frequency.exponentialRampToValueAtTime(3000, t + dur);
  nG.gain.setValueAtTime(0.0001, t);
  nG.gain.exponentialRampToValueAtTime(0.35, t + 0.08);
  nG.gain.exponentialRampToValueAtTime(0.001, t + dur);
  noise.connect(hp).connect(nG).connect(out);
  noise.start(t); noise.stop(t + dur);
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
const bolts = [];
let powersSpawned = 0;
let speedUntil = 0;
let magnetUntil = 0;
let shield = false;               // stays until a spider touches the butterfly
let lastBoltAt = 0;
const boltsEl = document.getElementById('bolts');
const speedActive = () => performance.now() < speedUntil;
const magnetActive = () => performance.now() < magnetUntil;

// A power ball appears near the player (0.4 to 1.2 screen heights away), or at the screen position x, y.
function spawnPowerBall(type = POWER_TYPES[Math.floor(worldRandom() * POWER_TYPES.length)], x, y) {
  const b = placeable({ p: null, type, el: document.createElement('i') });
  if (x === undefined) {
    do { b.p = randomPointNear(0.4, 1.2); } while (underButterfly(b) || decorBlocked(b.p, 0.03 * window.innerHeight));
  } else {
    b.p = unproject(x * window.innerWidth, y * window.innerHeight);
  }
  b.el.className = `power ${type}`;
  ballsEl.appendChild(b.el);
  placeEl(b);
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
  // a lightning bolt left behind the player, on the world, pointing along its trail
  const w = window.innerWidth, h = window.innerHeight, m = Math.min(w, h);
  const el = document.createElement('i');
  const rot = Math.atan2(facing.x, -facing.y) * 180 / Math.PI + (worldRandom() * 20 - 10);
  el.style.setProperty('--rot', `${rot}deg`);
  const bolt = { p: unproject(w / 2 - facing.x * m * 0.1, h / 2 - facing.y * m * 0.1), el };
  boltsEl.appendChild(el);
  placeEl(bolt);
  bolts.push(bolt);
  setTimeout(() => { el.remove(); bolts.splice(bolts.indexOf(bolt), 1); }, 500);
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
  const m = Math.min(window.innerWidth, window.innerHeight), R = sphereRadiusPx();
  // speed: lightning behind the player while it moves
  if (speedActive() && steering && now - lastBoltAt >= BOLT_EVERY_MS) {
    emitBolt();
    lastBoltAt = now;
  }
  // magnet: balls close enough drift to the player
  if (magnetActive()) {
    for (const b of [...balls, ...powerBalls]) {
      const d = arcBetween(b.p, butterfly.p) * R;
      if (d > 0 && d <= MAGNET_RADIUS * m) b.p = stepToward(b.p, butterfly.p, Math.min(d, MAGNET_PULL * m * dt) / R);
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

let butterflyKilled = false;

const scoreEl = document.getElementById('score');

function renderScore() {
  scoreEl.textContent = String(score).padStart(5, '0');
}

function setScore(n) {
  score = Math.max(0, Math.min(99999, n));
  renderScore();
  const c = character();
  if (c.evolve && score >= c.evolve.at && !gameIsOver && !butterflyKilled) evolve();
  else if (c.body) growCaterpillar();
}


// The caterpillar moves in sections: each ring follows the one in front of it, keeping its distance,
// so the body bends along the path the head took (on the world).
// A new ring appears behind the last one. Every ring is a bigger target for the enemies: it is
// harder to dodge them the longer the caterpillar is.
function addRing() {
  const h = window.innerHeight;
  const el = document.createElement('img');
  el.src = character().body.image;
  el.alt = '';
  el.className = 'grow';
  setTimeout(() => el.classList.remove('grow'), 500);
  bodyEl.appendChild(el);
  addFeet();
  const prev = rings.length ? rings[rings.length - 1].p : butterfly.p;
  const behind = screenTangent(-Math.cos(catHeading), -Math.sin(catHeading));
  rings.push({ p: advance(prev, behind, character().body.gap * h / sphereRadiusPx()).p, el });
  playGrowSound();
}

function growCaterpillar() {
  const wanted = Math.min(character().body.rings, Math.floor(score / character().body.everyScore));
  while (rings.length < wanted) addRing();
}

// true if a circle (centre and radius in pixels) touches any body ring of the caterpillar
function touchesBody(x, y, radius) {
  const body = character().body;
  if (!body) return false;
  const h = window.innerHeight;
  return rings.some((r, i) => {
    const q = project(r.p);
    return q.c > 0 && Math.hypot(q.x - x, q.y - y) <= body.sizes[i] * h * 0.45 + radius;
  });
}

// The feet: every segment (the head, then each ring) has 4 boots at its sides (characters/caterpillar.js: `feet`).
// They walk with the caterpillar: the further it travels, the further they swing (a step is LEG_CYCLE long),
// front and rear feet and left and right ones in opposite phase, and each ring a little behind the one in front.
// Standing still, they stop. Each rocket shot uses up one foot (the last one first): see launchTornado.
const LEG_CYCLE = 0.25;          // screen heights travelled in one full step of the feet
const LEG_WAVE = 1.2;            // radians of delay between one segment and the next
const feetEl = document.getElementById('caterpillar-feet');
const feet = [];                 // slot = segment * feet.perSegment + place; { el, on }
let legTravel = 0, legLast = null;

function addFeet() {
  const spec = character().feet;
  if (!spec) return;
  for (let k = 0; k < spec.perSegment; k++) {
    const el = document.createElement('img');
    el.src = spec.image;
    el.alt = '';
    feetEl.appendChild(el);
    feet.push({ el, on: true });
  }
}
addFeet();                       // the head's

const feetLeft = () => feet.reduce((n, f) => n + f.on, 0);

// one boot of a segment: (cx, cy) its centre in px, ang its turn (radians, 0 = looking up), size its width in px
function placeFeet(seg, cx, cy, ang, size, layout) {
  const spec = character().feet, n = spec.perSegment;
  layout.forEach(([lx, ly], k) => {
    const f = feet[seg * n + k];
    if (!f || !f.on) return;
    const side = lx < 0 ? -1 : 1;
    const th = legTravel / (LEG_CYCLE * window.innerHeight) * 2 * Math.PI - seg * LEG_WAVE + (k >= 2 ? Math.PI : 0) + (side > 0 ? Math.PI : 0);
    const swing = 28 * Math.sin(th), stretch = 0.95 + 0.1 * Math.cos(th);
    const u = size / 200, w = spec.width * size, h = w * spec.ratio;
    f.el.style.width = `${w}px`;
    f.el.style.height = `${h}px`;
    // turned with the segment, then placed at its side; the mirrored one for the left; it swings from its cuff
    f.el.style.transform = `translate(${cx}px, ${cy}px) rotate(${ang}rad) translate(${lx * u}px, ${ly * u - h * spec.pivot}px) ` +
      `scaleX(${side}) rotate(${-swing}deg) scaleX(${stretch})`;
  });
}

let lastRingT = performance.now();
function stepCaterpillar(now) {
  const dt = Math.min(0.05, (now - lastRingT) / 1000);
  lastRingT = now;
  const body = character().body;
  if (!body || gameIsOver) return;
  const h = window.innerHeight, R = sphereRadiusPx();
  // the head turns toward where it is going, like the dragon's, and the tornado is shot that way
  if (steering) {
    let diff = Math.atan2(steering.y, steering.x) - catHeading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    const maxTurn = body.turn * dt;
    catHeading += Math.max(-maxTurn, Math.min(maxTurn, diff));
  }
  butterflyEl.style.setProperty('--rot', `${catHeading * 180 / Math.PI + 90}deg`); // the face points forward
  if (legLast) legTravel += arcBetween(legLast, butterfly.p) * R;
  legLast = butterfly.p.slice();
  const feetSpec = character().feet;
  let prev = butterfly.p, px = project(prev);
  if (feetSpec) placeFeet(0, px.x, px.y, catHeading + Math.PI / 2, Math.min(0.2 * window.innerWidth, 0.1 * h), feetSpec.head);
  rings.forEach((r, i) => {
    const d = arcBetween(prev, r.p) * R, want = body.gap * h;
    if (d > want) r.p = stepToward(r.p, prev, (d - want) / R); // the ring is pulled along: it never comes unhooked
    const q = project(r.p);
    // each ring is turned along the chain, so the body bends at every joint
    const ang = Math.atan2(px.y - q.y, px.x - q.x);
    const size = body.sizes[i] * h;
    r.el.style.width = r.el.style.height = `${size}px`;
    r.el.style.left = `${q.x}px`;
    r.el.style.top = `${q.y}px`;
    r.el.style.transform = `translate(-50%, -50%) rotate(${ang + Math.PI / 2}rad)`;
    if (feetSpec) placeFeet(i + 1, q.x, q.y, ang + Math.PI / 2, size, feetSpec.ring);
    prev = r.p; px = q;
  });
}

// The character turns into the next one (characters/*.js: `evolve.to`).
function evolve() {
  stage = character().evolve.to;
  butterflyEl.src = character().image;
  butterflyEl.alt = character().alt;
  butterflyEl.style.removeProperty('--rot');
  bodyEl.hidden = !character().body;
  feetEl.hidden = !character().body;
  showShot();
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

butterflyEl.src = character().image;
butterflyEl.alt = character().alt;
bodyEl.hidden = !character().body;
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

// the enemies of the world (its configuration lists them; each one's file is in enemies/)
const activeEnemies = [];  // filled by main.js, when every enemy's file has been loaded

function renderWorld() {
  drawGrid();
  renderDecor();
  for (const b of balls) placeEl(b);
  for (const b of powerBalls) placeEl(b);
  for (const b of bolts) placeEl(b);
}

function tick() {
  const now = performance.now();
  stepMovement(now);
  stepCaterpillar(now);
  stepPowers(now);
  collectBalls();
  for (const e of activeEnemies) e.mod.step(now);
  stepTornado(now);
  renderWorld();
  if (butterflyKilled) {
    gameIsOver = true;
    tornado = null;
    tornadoEl.hidden = true;
    tornadoBtn.hidden = true;
    webnetEl.hidden = true;
    magnetEl.hidden = true;
    shieldEl.hidden = true;
    butterflyEl.classList.remove('evolve');
    // each character dies in its own way (its `dies` class)
    butterflyEl.classList.add(character().dies);
    bodyEl.classList.add('squashed');
    feetEl.classList.add('squashed');
    rainbowEl.classList.remove('show');
    gameOverEl.hidden = false;
    playGameOverSound();
    showTryAgain();
    return;
  }
  requestAnimationFrame(tick);
}
