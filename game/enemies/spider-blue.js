// Big blue spider: it arrives together with the 4th spider, creeps toward the player and
// shoots webs. A web that hits the player holds it still for WEB_STUCK_SECONDS (the rainbow
// shield blocks it). The tornado destroys webs and hurts the spider: `hp` hits kill it.
// The settings below are the defaults; the world's configuration (worlds/*.js) can replace them.
const BOSS = {
  afterSpiders: 4,    // it comes when this many spiders have been created
  hp: 3,
  hopSeconds: 0.5,
  radius: 0.07,       // footprint, for the scenery (fraction of the smaller screen side)
  hopDist: 0.1,       // screen heights per hop (slower than the red ones)
  wait: 1.2,
  webEvery: 3.5,      // seconds between webs
  firstWeb: 2,
  pointsHit: 10,
  pointsKill: 50,
  webSpeed: 0.55,     // smaller screen sides per second
  webRadius: 0.07,
  webs: 'assets/img/web.svg',
};
const websEl = document.getElementById('webs');
const webs = [];
let boss = null;
let bossSpawned = false;

function spawnBoss() {
  bossSpawned = true;
  const el = document.createElement('img');
  el.src = 'assets/img/spider-blue.svg';
  el.alt = '';
  el.className = 'boss';
  spidersEl.appendChild(el);
  boss = placeable({ p: null, wait: BOSS.wait, hop: 0, hopSeconds: BOSS.hopSeconds, t: null, omega: 0, hp: BOSS.hp, webIn: BOSS.firstWeb, el });
  placeCrawlerAtEdge(boss, BOSS.wait);
  renderCrawler(boss);
  return boss;
}

function shootWeb() {
  const m = Math.min(window.innerWidth, window.innerHeight);
  const el = document.createElement('img');
  el.src = BOSS.webs;
  el.alt = '';
  websEl.appendChild(el);
  const web = { p: boss.p, t: tangentToward(boss.p, butterfly.p), omega: BOSS.webSpeed * m / sphereRadiusPx(), el, x: 0, y: 0 };
  const q = placeEl(web);
  web.x = q.x;
  web.y = q.y;
  webs.push(web);
  return web;
}

function removeWeb(web) {
  webs.splice(webs.indexOf(web), 1);
  web.el.remove();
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
    showPoints(BOSS.pointsKill, b.x, b.y);
    addScore(BOSS.pointsKill);
  } else {
    showPoints(BOSS.pointsHit, b.x, b.y);
    addScore(BOSS.pointsHit);
  }
}

let lastBossT = performance.now();
function stepBoss(now) {
  const dt = Math.min(0.05, (now - lastBossT) / 1000);
  lastBossT = now;
  if (gameIsOver) return;
  if (!bossSpawned && typeof spidersSpawned !== "undefined" && spidersSpawned >= BOSS.afterSpiders) spawnBoss();
  const w = window.innerWidth, h = window.innerHeight, m = Math.min(w, h);
  if (boss) {
    crawlerStep(boss, dt, BOSS);
    renderCrawler(boss);
    boss.webIn -= dt;
    if (boss.webIn <= 0) {
      boss.webIn = BOSS.webEvery;
      shootWeb();
    }
    // touching the big spider is deadly too (the shield takes one hit and pushes it back)
    if ((Math.abs(boss.x - butterfly.x) <= 0.12 && Math.abs(boss.y - butterfly.y) <= 0.07)
        || touchesBody(...pxOf(boss), 0.09 * m)) {
      if (shield) {
        breakShield();
        placeCrawlerAtEdge(boss, BOSS.wait);
        renderCrawler(boss);
      } else {
        butterflyKilled = true;
        return;
      }
    }
  }
  for (const web of webs.slice()) {
    const a = advance(web.p, web.t, web.omega * dt);
    web.p = a.p;
    web.t = a.t;
    const q = placeEl(web);
    web.x = q.x;
    web.y = q.y;
    if (q.c <= 0 || q.x < -50 || q.y < -50 || q.x > w + 50 || q.y > h + 50) { removeWeb(web); continue; }
    if (Math.hypot(q.x - w / 2, q.y - h / 2) <= BOSS.webRadius * m || touchesBody(q.x, q.y, BOSS.webRadius * m * 0.6)) {
      removeWeb(web);
      if (shield) breakShield();
      else { catchButterfly(); playWebSound(); }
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

ENEMIES['spider-blue'] = {
  init(cfg) { Object.assign(BOSS, cfg); },
  step: stepBoss,
  tornado(t, r) {
    for (const web of webs.slice()) if (Math.hypot(web.x - t.x, web.y - t.y) <= r) removeWeb(web);
    if (boss && !t.hitBoss && distPx(boss, t) <= r + 0.12 * Math.min(window.innerWidth, window.innerHeight)) {
      t.hitBoss = true; // one hit per tornado
      hitBoss();
    }
  },
};
