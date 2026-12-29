// Game state. Kept as top-level variables so other scripts on this page can read and write them.
const GAME_SECONDS = 60;

let timeLeft = GAME_SECONDS; // seconds remaining (fractional)
let score = 0;               // points

// Butterfly position: its center, as a fraction of the screen (0..1).
// Starts bottom-center. Other scripts can change it and call renderButterfly().
let butterfly = { x: 0.5, y: 0.9 };

const butterflyEl = document.getElementById('butterfly');

const rainbowEl = document.getElementById('rainbow');

function renderButterfly() {
  rainbowEl.style.left = `${butterfly.x * 100}%`;
  rainbowEl.style.top = `${butterfly.y * 100}%`;
  butterflyEl.style.left = `${butterfly.x * 100}%`;
  butterflyEl.style.top = `${butterfly.y * 100}%`;
}

// Movement: arrow keys (continuous) and finger/mouse drag (butterfly follows the pointer).
const BUTTERFLY_SPEED = 0.8; // screen fractions per second
const heldKeys = new Set();
const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
const clamp01 = (v) => Math.max(0, Math.min(1, v));
let gameIsOver = false;
let lastMoveT = performance.now();

window.addEventListener('keydown', (e) => {
  if (!ARROWS.includes(e.key)) return;
  e.preventDefault();
  heldKeys.add(e.key);
});
window.addEventListener('keyup', (e) => heldKeys.delete(e.key));
window.addEventListener('blur', () => heldKeys.clear());

function moveTo(e) {
  if (gameIsOver) return;
  butterfly.x = clamp01(e.clientX / window.innerWidth);
  butterfly.y = clamp01(e.clientY / window.innerHeight);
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
  if (gameIsOver || heldKeys.size === 0) return;
  const dx = (heldKeys.has('ArrowRight') ? 1 : 0) - (heldKeys.has('ArrowLeft') ? 1 : 0);
  const dy = (heldKeys.has('ArrowDown') ? 1 : 0) - (heldKeys.has('ArrowUp') ? 1 : 0);
  if (!dx && !dy) return;
  butterfly.x = clamp01(butterfly.x + dx * BUTTERFLY_SPEED * dt);
  butterfly.y = clamp01(butterfly.y + dy * BUTTERFLY_SPEED * dt);
  renderButterfly();
}

// White balls at random positions (fractions of the screen), created once at start.
const BALL_COUNT = 15;
const RAINBOW_CHANCE = 0.2; // 1 in 5 balls is a rainbow ball
const RAINBOW_BONUS_SECONDS = 5;
let bonusSeconds = 0; // total time won from rainbow balls
const balls = [];
const ballsEl = document.getElementById('balls');
const underButterfly = (b) =>
  Math.abs(b.x - butterfly.x) <= 0.1 && Math.abs(b.y - butterfly.y) <= 0.05;

function spawnBall() {
  let b;
  do { // never spawn under the butterfly (it would be collected at once)
    b = { x: Math.random(), y: Math.random(), rainbow: Math.random() < RAINBOW_CHANCE, el: null };
  } while (underButterfly(b));
  const el = document.createElement('i');
  if (b.rainbow) el.className = 'rainbow';
  el.style.left = `${b.x * 100}%`;
  el.style.top = `${b.y * 100}%`;
  ballsEl.appendChild(el);
  b.el = el;
  balls.push(b);
}
for (let i = 0; i < BALL_COUNT; i++) spawnBall();

// A ball is collected (+1 point, and a new ball appears) when it is under the butterfly's 20% x 10% box.
function collectBalls() {
  for (let i = balls.length - 1; i >= 0; i--) {
    const b = balls[i];
    if (underButterfly(b)) {
      b.el.remove();
      balls.splice(i, 1);
      spawnBall(); // a new ball replaces the collected one
      if (b.rainbow) {
        bonusSeconds += RAINBOW_BONUS_SECONDS;
        showRainbow();
        playRainbowSound();
      }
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

let lastSpiderT = performance.now();
function stepSpiders(now) {
  const dt = Math.min(0.05, (now - lastSpiderT) / 1000);
  lastSpiderT = now;
  if (gameIsOver) return;
  const elapsed = (now - startedAt) / 1000;
  if (spiders.length < SPIDER_MAX && elapsed >= spiders.length * SPIDER_SPAWN_EVERY) spawnSpider();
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
    if (Math.abs(sp.x - butterfly.x) <= 0.07 && Math.abs(sp.y - butterfly.y) <= 0.035) {
      butterflyKilled = true;
      return;
    }
  }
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
}

function addScore(n) {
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

// Happy rising 8-bit arpeggio (C5 E5 G5 C6 E6) for rainbow balls.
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
  timeLeft = Math.max(0, GAME_SECONDS + bonusSeconds - (now - startedAt) / 1000);
  stepMovement(now);
  collectBalls();
  stepSpiders(now);
  renderTime();
  if (timeLeft === 0 || butterflyKilled) {
    gameIsOver = true;
    butterflyEl.classList.add('drained');
    rainbowEl.classList.remove('show');
    gameOverEl.hidden = false;
    playGameOverSound();
    showTryAgain();
    return;
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
