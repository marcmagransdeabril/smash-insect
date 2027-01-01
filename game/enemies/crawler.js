// Shared by the enemies that walk by hopping (spiders): the moving legs and the hop itself.
// An enemy of this kind has: p (place on the world), el (its <img>), wait, hop, t, omega.
const CRAWLER_STEP_MS = 70;
const CRAWLER_POSES = 6;
// Legs: the picture always cycles through CRAWLER_POSES poses with the legs swinging back and forth.
// The src stays the same; CSS swaps the picture through the walkN classes.
for (let i = 1; i <= CRAWLER_POSES; i++) for (const f of ['spider', 'spider-blue']) new Image().src = `assets/img/${f}-walk${i}.svg`;

function renderCrawler(sp) {
  const pose = 1 + (Math.floor(performance.now() / CRAWLER_STEP_MS) % CRAWLER_POSES);
  if (sp.pose !== pose) {
    if (sp.pose) sp.el.classList.remove(`walk${sp.pose}`);
    sp.el.classList.add(`walk${pose}`);
    sp.pose = pose;
  }
  const q = placeEl(sp);
  if (!sp.off && sp.hop > 0) { // it rises a little in the middle of the hop
    sp.el.style.top = `${q.y - Math.sin((1 - sp.hop / sp.hopSeconds) * Math.PI) * 0.04 * window.innerHeight}px`;
  }
}

// The way of the next hop: toward the player, or the nearest way around what is solid (trees,
// rocks, logs). cfg.radius: its footprint, as a fraction of the smaller screen side.
function hopDirection(sp, len, cfg) {
  const toward = tangentToward(sp.p, butterfly.p);
  const r = (cfg.radius || 0.03) * Math.min(window.innerWidth, window.innerHeight);
  if (decorBlocked(sp.p, r)) return toward; // already inside something: it may leave
  for (const deg of [0, 35, -35, 70, -70, 110, -110, 150, -150]) {
    const t = rotateTangent(sp.p, toward, deg * DEG);
    if (!decorBlocked(advance(sp.p, t, len / 2).p, r) && !decorBlocked(advance(sp.p, t, len).p, r)) return t;
  }
  return null;
}

// one step of its life: it rests, then hops toward the player in a straight line over the sphere.
// cfg: wait (s resting), hopSeconds, hopDist (screen heights)
function crawlerStep(sp, dt, cfg) {
  if (sp.hop > 0) {
    const step = Math.min(dt, sp.hop);
    const a = advance(sp.p, sp.t, sp.omega * step);
    sp.p = a.p;
    sp.t = a.t;
    sp.hop -= step;
  } else {
    sp.wait -= dt;
    if (sp.wait <= 0) {
      const len = Math.min(arcBetween(sp.p, butterfly.p), cfg.hopDist / WORLD.size);
      const t = hopDirection(sp, len, cfg);
      if (t) { // (no free way: it stays and tries again)
        sp.t = t;
        sp.omega = len / cfg.hopSeconds;
        sp.hopSeconds = cfg.hopSeconds;
        sp.hop = cfg.hopSeconds;
      }
      sp.wait = cfg.wait;
    }
  }
}

// Spiders come out of the entrance of the cave nearest to the player (enemies/cave.js). Without
// caves in the world they come in at a random edge of the screen.
function placeCrawlerAtEdge(sp, wait) {
  sp.p = (typeof nearestCave === 'function' && nearestCave()) || edgePoint();
  sp.wait = wait;
  sp.hop = 0;
}
