// Turquoise dragon: it arrives when the player has collected `afterBalls` balls. Its head
// steers toward the player with a limited turning speed and the body follows it like a snake,
// so it changes position in curves. It spits fireballs. The tornado hurts it: `hp` hits kill it.
// The settings below are the defaults; the world's configuration (worlds/*.js) can replace them.
const DRAGON = {
  afterBalls: 100,
  hp: 10,
  segments: 18,       // body links between head and tail
  speed: 0.28,        // smaller screen sides per second (the player does 0.6-0.8)
  turn: 1.8,          // radians per second
  scale: 3,           // how big it is: its picture, its body links and where it hurts (1 = the first size)
  segDist: 0.135,     // distance between body segments, in smaller screen sides
  fireEvery: 2.2,     // seconds between fireballs
  firstFire: 1.5,
  graceMs: 1500,      // after the shield absorbs a touch, the head can't hurt for a moment
  coilSeconds: 2.5,   // it arrives coiled up and rests for a moment
  unrollSeconds: 1.5, // then it unrolls
  pointsHit: 10,
  pointsKill: 100,
  fireSpeed: 0.6,
  fireRadius: 0.06,
};
const dragonEl = document.getElementById('dragon');
const fireEl = document.getElementById('fireballs');
const fires = [];
let dragon = null;
let dragonSpawned = false;
let dragonGraceUntil = 0;

const segSize = (i) => (6.4 - i * 0.2) * DRAGON.scale; // vmin; the body narrows toward the tail

// Coiled pose, built from the same articulated links as the moving dragon: the head sits in the
// middle and the body winds around it in a ring that spirals outward, ending in the tail.
// Returns px positions; spawnDragon puts them on the world.
function coilPoints(cx, cy, m) {
  const pts = [{ x: cx, y: cy }];                 // the head, in the middle of the coil
  const link = 0.9 * DRAGON.segDist * m;          // links a little closer than when stretched out
  const k = 0.06 * m * DRAGON.scale / (2 * Math.PI);             // the spiral opens by one body width per turn
  let theta = -1.2, r = link;
  const theta0 = theta;
  for (let i = 1; i <= DRAGON.segments; i++) {
    pts.push({ x: cx + Math.cos(theta) * r, y: cy + Math.sin(theta) * r });
    theta += link / Math.hypot(r, k);
    r = link + k * (theta - theta0);
  }
  return pts;
}

function spawnDragon() {
  dragonSpawned = true;
  const w = window.innerWidth, h = window.innerHeight, m = Math.min(w, h);
  // coils up at a random spot of the screen, away from the player
  const a = worldRandom() * 2 * Math.PI, r = (0.5 + worldRandom() * 0.1) * m;
  const cx = Math.max(0.12 * w, Math.min(0.88 * w, w / 2 + Math.cos(a) * r));
  const cy = Math.max(0.12 * h, Math.min(0.88 * h, h / 2 + Math.sin(a) * r));
  const head = document.createElement('img');
  head.src = 'assets/img/dragon-head.svg';
  head.alt = '';
  head.className = 'head';
  const tail = document.createElement('img');
  tail.src = 'assets/img/dragon-tail.svg';
  tail.alt = '';
  tail.className = 'tail';
  dragonEl.style.setProperty('--scale', DRAGON.scale);
  dragonEl.appendChild(tail);
  const coil = coilPoints(cx, cy, m).map(q => unproject(q.x, q.y));
  dragon = {
    hp: DRAGON.hp,
    w: coil.map(p => p.slice()),                  // the points of the body, on the world
    coil, t: tangentToward(coil[0], butterfly.p), // t: the way the head goes
    heading: 0, pts: [], segEls: [], headEl: head, tailEl: tail,
    fireIn: DRAGON.firstFire, state: 'coiled', stateT: 0,
  };
  for (let i = 1; i < DRAGON.segments; i++) {
    const el = document.createElement('i');
    el.style.width = el.style.height = `${segSize(i)}vmin`;
    dragonEl.appendChild(el);
    dragon.segEls.push(el);
  }
  dragonEl.appendChild(head);                     // the head is drawn over its own body
  dragonEl.classList.add('coiled');
  syncDragon();
  renderDragon();
  return dragon;
}

// px positions (and whether they are in sight) of the points of the body, and the angle of the head
function syncDragon() {
  dragon.pts = dragon.w.map(p => project(p));
  const h = dragon.w[0];
  const ahead = project(advance(h, dragon.t, 0.01).p), q = dragon.pts[0];
  dragon.heading = Math.atan2(ahead.y - q.y, ahead.x - q.x);
}

function renderDragon() {
  const show = (el, q) => { el.style.display = q.c > 0 ? '' : 'none'; };
  const head = dragon.pts[0];
  const a = dragon.heading * 180 / Math.PI;
  const flip = Math.cos(dragon.heading) < 0 ? -1 : 1; // keep the head upright when it goes left
  show(dragon.headEl, head);
  dragon.headEl.style.left = `${head.x}px`;
  dragon.headEl.style.top = `${head.y}px`;
  dragon.headEl.style.transform = `translate(-50%, -50%) rotate(${a}deg) scaleY(${flip})`;
  dragon.segEls.forEach((el, i) => {
    const p = dragon.pts[i + 1], q = dragon.pts[i];
    show(el, p);
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
    el.style.transform = `translate(-50%, -50%) rotate(${Math.atan2(q.y - p.y, q.x - p.x)}rad)`;
  });
  const last = dragon.pts[dragon.pts.length - 1], prev = dragon.pts[dragon.pts.length - 2];
  const ta = Math.atan2(last.y - prev.y, last.x - prev.x) * 180 / Math.PI;
  show(dragon.tailEl, last);
  dragon.tailEl.style.left = `${last.x}px`;
  dragon.tailEl.style.top = `${last.y}px`;
  dragon.tailEl.style.transform = `translate(-50%, -50%) rotate(${ta}deg)`;
}

function shootFire() {
  const m = Math.min(window.innerWidth, window.innerHeight);
  const el = document.createElement('i');
  fireEl.appendChild(el);
  const f = { p: dragon.w[0], t: tangentToward(dragon.w[0], butterfly.p), omega: DRAGON.fireSpeed * m / sphereRadiusPx(), el, x: 0, y: 0 };
  const q = placeEl(f);
  f.x = q.x;
  f.y = q.y;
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
    showPoints(DRAGON.pointsKill, head.x / w, head.y / h);
    addScore(DRAGON.pointsKill);
  } else {
    showPoints(DRAGON.pointsHit, head.x / w, head.y / h);
    addScore(DRAGON.pointsHit);
  }
}

let lastDragonT = performance.now();
function stepDragon(now) {
  const dt = Math.min(0.05, (now - lastDragonT) / 1000);
  lastDragonT = now;
  if (gameIsOver) return;
  if (!dragonSpawned && ballsCollected >= DRAGON.afterBalls) spawnDragon();
  const w = window.innerWidth, h = window.innerHeight, m = Math.min(w, h), R = sphereRadiusPx();
  const bx = w / 2, by = h / 2;
  if (dragon && dragon.state === 'coiled') {
    // resting in its coil, only breathing and watching the player
    dragon.t = tangentToward(dragon.w[0], butterfly.p);
    dragon.stateT += dt;
    syncDragon();
    // breathing: a ripple runs along the coil and the head sways
    const c = dragon.pts[0];
    dragon.pts = dragon.coil.map((cp, i) => {
      const q = project(cp);
      const wob = Math.sin(dragon.stateT * 4 - i * 0.5) * 0.006 * m * (i === 0 ? 1.5 : 1);
      const ang = Math.atan2(q.y - c.y, q.x - c.x);
      return {
        x: q.x + Math.cos(ang) * wob * (i === 0 ? 0 : 1) + (i === 0 ? Math.sin(dragon.stateT * 3) * 0.004 * m : 0),
        y: q.y + Math.sin(ang) * wob * (i === 0 ? 0 : 1),
        c: q.c,
      };
    });
    renderDragon();
    if (dragon.stateT >= DRAGON.coilSeconds) {
      dragon.state = 'unrolling';
      dragon.stateT = 0;
      dragonEl.classList.remove('coiled');
      dragon.w = dragon.coil.map(p => p.slice());
    }
  } else if (dragon) {
    const head = dragon.w;
    if (dragon.state === 'unrolling') {
      // the coil opens: the body stretches out from the coil toward the player, then it moves
      dragon.stateT += dt;
      if (dragon.stateT >= DRAGON.unrollSeconds) dragon.state = 'chasing';
    }
    // steer toward the player, turning only so fast: the path bends like a snake's
    const d = tangentToward(head[0], butterfly.p);
    const diff = Math.atan2(v3.dot(v3.cross(dragon.t, d), head[0]), v3.dot(dragon.t, d));
    const turn = Math.max(-DRAGON.turn * dt, Math.min(DRAGON.turn * dt, diff));
    dragon.t = v3.norm(v3.add(v3.mul(dragon.t, Math.cos(turn)), v3.mul(v3.cross(head[0], dragon.t), Math.sin(turn))));
    const k = dragon.state === 'unrolling' ? 0.5 + 0.5 * dragon.stateT / DRAGON.unrollSeconds : 1;
    const a = advance(head[0], dragon.t, DRAGON.speed * m * dt * k / R);
    head[0] = a.p;
    dragon.t = a.t;
    // every segment keeps its distance from the one in front
    for (let i = 1; i < head.length; i++) {
      const dd = arcBetween(head[i], head[i - 1]), want = DRAGON.segDist * m / R;
      if (dd > want) head[i] = stepToward(head[i], head[i - 1], dd - want);
    }
    syncDragon();
    renderDragon();
    dragon.fireIn -= dt;
    if (dragon.fireIn <= 0) {
      dragon.fireIn = DRAGON.fireEvery;
      shootFire();
    }
    // the head is deadly (the shield absorbs one touch)
    const hd = dragon.pts[0];
    if (now >= dragonGraceUntil && hd.c > 0
        && ((Math.abs(hd.x - bx) <= 0.07 * w + 0.04 * m * DRAGON.scale && Math.abs(hd.y - by) <= 0.035 * h + 0.04 * m * DRAGON.scale)
            || touchesBody(hd.x, hd.y, 0.06 * m * DRAGON.scale))) {
      if (shield) {
        breakShield();
        dragonGraceUntil = now + DRAGON.graceMs;
      } else {
        butterflyKilled = true;
        return;
      }
    }
  }
  for (const f of fires.slice()) {
    const a = advance(f.p, f.t, f.omega * dt);
    f.p = a.p;
    f.t = a.t;
    const q = placeEl(f);
    f.x = q.x;
    f.y = q.y;
    if (q.c <= 0 || q.x < -50 || q.y < -50 || q.x > w + 50 || q.y > h + 50) { removeFire(f); continue; }
    if (Math.hypot(q.x - bx, q.y - by) <= DRAGON.fireRadius * m + 0.03 * m || touchesBody(q.x, q.y, DRAGON.fireRadius * m * 0.6)) {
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

ENEMIES['dragon'] = {
  init(cfg) { Object.assign(DRAGON, cfg); },
  step: stepDragon,
  tornado(t, r) {
    for (const f of fires.slice()) if (Math.hypot(f.x - t.x, f.y - t.y) <= r) removeFire(f);
    if (dragon && !t.hitDragon) { // one hit per tornado, on the head or any part of the body
      const m = Math.min(window.innerWidth, window.innerHeight);
      const near = dragon.pts.some((p, i) => p.c > 0 && Math.hypot(p.x - t.x, p.y - t.y) <= r + (i === 0 ? 0.07 * DRAGON.scale : segSize(i) / 200) * m);
      if (near) {
        t.hitDragon = true;
        hitDragon();
      }
    }
  },
};
