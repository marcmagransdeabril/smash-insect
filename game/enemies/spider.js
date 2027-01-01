// Red hairy spiders chase the player by hopping, always slower than it:
// ~0.5 screen heights/s while hopping, ~0.17 on average, against 0.6-0.8 for the player.
// More spiders appear as time passes. Touching one kills the player: GAME OVER.
// The settings below are the defaults; the world's configuration (worlds/*.js) can replace them.
const SPIDER = {
  startDelay: 3,      // seconds before the first spider starts hopping
  wait: 0.7,          // seconds resting between hops
  hopSeconds: 0.35,
  radius: 0.03,       // footprint, for the scenery (fraction of the smaller screen side)
  hopDist: 0.18,      // hop length, in screen heights
  every: 8,           // a new spider every 8 seconds
  max: 12,
  recycle: 3,         // a spider left more than this many screen heights behind comes in again at an edge
  points: 10,         // points for killing one with the tornado
};
const spiders = [];
let spidersSpawned = 0;
const spidersEl = document.getElementById('spiders');

function spawnSpider(delay = 0) {
  const el = document.createElement('img');
  el.src = 'assets/img/spider.svg';
  el.alt = '';
  spidersEl.appendChild(el);
  const sp = placeable({ p: null, wait: 0, hop: 0, hopSeconds: SPIDER.hopSeconds, t: null, omega: 0, el });
  placeCrawlerAtEdge(sp, SPIDER.wait + delay);
  renderCrawler(sp);
  spiders.push(sp);
}

function killSpider(sp) {
  spiders.splice(spiders.indexOf(sp), 1);
  sp.el.classList.add('dying');
  setTimeout(() => sp.el.remove(), 400);
  showPoints(SPIDER.points, sp.x, sp.y);
  addScore(SPIDER.points);
}

let lastSpiderT = performance.now();
function stepSpiders(now) {
  const dt = Math.min(0.05, (now - lastSpiderT) / 1000);
  lastSpiderT = now;
  if (gameIsOver) return;
  const elapsed = (now - startedAt) / 1000;
  // one more spider every SPIDER.every seconds, whether or not earlier ones were killed
  if (spiders.length < SPIDER.max && elapsed >= spidersSpawned * SPIDER.every) {
    spidersSpawned++;
    spawnSpider();
  }
  for (const sp of spiders.slice()) {
    crawlerStep(sp, dt, SPIDER);
    if (arcScreens(sp.p, butterfly.p) > SPIDER.recycle) placeCrawlerAtEdge(sp, SPIDER.wait);
    renderCrawler(sp);
    if ((Math.abs(sp.x - butterfly.x) <= 0.07 && Math.abs(sp.y - butterfly.y) <= 0.035)
        || touchesBody(...pxOf(sp), 0.03 * window.innerHeight)) {
      if (shield) { // the shield takes the hit and is gone; the spider is sent back to an edge
        breakShield();
        placeCrawlerAtEdge(sp, SPIDER.wait);
        renderCrawler(sp);
        continue;
      }
      butterflyKilled = true;
      return;
    }
  }
}

ENEMIES['spider'] = {
  init(cfg) {
    Object.assign(SPIDER, cfg);
    spawnSpider(SPIDER.startDelay);
    spidersSpawned = 1; // the first one is created at the start
  },
  step: stepSpiders,
  tornado(t, r) { // the spiders the tornado touches vanish
    for (const sp of spiders.slice()) if (distPx(sp, t) <= r) killSpider(sp);
  },
};
