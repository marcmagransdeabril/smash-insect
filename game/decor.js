// Scenery of the world: grass, trees, rocks and logs, laid out from the world's seed (the same
// seed always gives the same world, whatever the screen). Trees, rocks and logs are solid: the
// player, the spiders and the dragon walk around them. Grass is only decoration.
//
// How the layout is made (all of it in units of the world, not of the screen):
//  1. A random graph: `nodes` points on the sphere (the first one is where the player starts),
//     joined by a spanning tree plus a few extra edges, so that every node can be reached.
//  2. The nodes (clearings) and the edges (paths) are kept free of scenery: there is always room to play.
//  3. Everything else is filled with clusters: forests, rocky places and meadows. Each cluster
//     drops its elements around a centre, and an element that would touch another one or
//     a free place is dropped.
// The caves (enemies/cave.js) stand in some of the clearings.
// Settings can be replaced by `decor` in the world's configuration (worlds/*.js). Distances: screen heights.
const DECOR_CFG = Object.assign({
  nodes: 25,          // points of the graph
  nodeApart: 1,       // least distance between two nodes
  extraEdges: 5,      // edges added to the spanning tree (they make loops)
  corridor: 0.3,      // free half-width along an edge
  clearing: 0.5,      // free radius around a node
  clusters: 45,       // forests, rocky places and meadows
}, WORLD.decor);

// kind: picture(s), width (screen heights), r: radius of the footprint (screen heights), solid
const DECOR_KINDS = {
  tree:  { imgs: ['tree-pine', 'tree-round'], width: 0.24, r: 0.1, solid: true },
  rock:  { imgs: ['rock1', 'rock2'], width: 0.15, r: 0.06, solid: true },
  log:   { imgs: ['log'], width: 0.19, r: 0.075, solid: true, tilt: 30 },
  grass: { imgs: ['grass1', 'grass2'], width: 0.08, r: 0.03, solid: false },
};
// what each kind of cluster is made of: radius range, attempts, and the weights of the elements
const DECOR_CLUSTERS = {
  forest: { chance: 0.45, radius: [0.7, 1.3], tries: 45, mix: { tree: 0.6, log: 0.1, grass: 0.2, rock: 0.1 } },
  rocks:  { chance: 0.25, radius: [0.4, 0.8], tries: 25, mix: { rock: 0.6, grass: 0.3, log: 0.1 } },
  meadow: { chance: 0.30, radius: [0.6, 1.2], tries: 70, mix: { grass: 0.9, rock: 0.1 } },
};

const DECOR = { nodes: [], edges: [], items: [], solids: [] };
DECOR.random = makeRandom((WORLD.seed ^ 0x5bd1e995) >>> 0); // its own generator: the balls and enemies don't change it

(function buildDecor() {
  const rnd = DECOR.random, S = WORLD.size;
  const rad = (sh) => sh / S;                      // screen heights -> radians
  const chord2 = (a, b) => { const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2]; return x * x + y * y + z * z; };
  const pick = (w) => { let u = rnd(), last; for (const k in w) { last = k; if ((u -= w[k]) < 0) return k; } return last; };

  // 1. the graph
  const nodes = DECOR.nodes = [butterfly.p.slice()];
  for (let tries = 0; nodes.length < DECOR_CFG.nodes && tries < 5000; tries++) {
    const p = [0, 0, 0].map(() => 0);
    const z = 2 * rnd() - 1, a = 2 * Math.PI * rnd(), r = Math.sqrt(1 - z * z);
    p[0] = r * Math.cos(a); p[1] = r * Math.sin(a); p[2] = z;
    if (nodes.every(q => arcBetween(p, q) >= rad(DECOR_CFG.nodeApart))) nodes.push(p);
  }
  const key = (i, j) => (i < j ? `${i}-${j}` : `${j}-${i}`);
  const have = new Set(), pairs = [];
  const inTree = [true, ...nodes.slice(1).map(() => false)];
  for (let n = 1; n < nodes.length; n++) { // Prim: always join the closest node that is not in the tree yet
    let best = null;
    for (let i = 0; i < nodes.length; i++) if (inTree[i]) for (let j = 0; j < nodes.length; j++) if (!inTree[j]) {
      const d = arcBetween(nodes[i], nodes[j]);
      if (!best || d < best.d) best = { i, j, d };
    }
    inTree[best.j] = true;
    have.add(key(best.i, best.j));
    pairs.push([best.i, best.j]);
  }
  const extra = [];
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    if (!have.has(key(i, j)) && arcScreens(nodes[i], nodes[j]) < 2.2) extra.push([i, j]);
  }
  for (let n = 0; n < DECOR_CFG.extraEdges && extra.length; n++) pairs.push(extra.splice(Math.floor(rnd() * extra.length), 1)[0]);
  DECOR.edges = pairs.map(([i, j]) => ({ i, j, a: nodes[i], b: nodes[j], n: v3.norm(v3.cross(nodes[i], nodes[j])) }));

  // distance (radians) from a point to an edge, which is an arc of great circle
  const distToEdge = (p, e) => {
    const s = v3.dot(p, e.n), q = v3.sub(p, v3.mul(e.n, s));
    if (v3.dot(v3.cross(e.a, q), e.n) >= 0 && v3.dot(v3.cross(q, e.b), e.n) >= 0) return Math.asin(Math.min(1, Math.abs(s)));
    return Math.min(arcBetween(p, e.a), arcBetween(p, e.b));
  };

  // 2 and 3. the clusters
  const free = (p, r) =>
    nodes.every(q => arcBetween(p, q) >= rad(DECOR_CFG.clearing) + r) &&
    DECOR.edges.every(e => distToEdge(p, e) >= rad(DECOR_CFG.corridor) + r);
  for (let c = 0; c < DECOR_CFG.clusters; c++) {
    const type = DECOR_CLUSTERS[pick(Object.fromEntries(Object.entries(DECOR_CLUSTERS).map(([k, v]) => [k, v.chance])))];
    const z = 2 * rnd() - 1, a0 = 2 * Math.PI * rnd(), r0 = Math.sqrt(1 - z * z);
    const centre = [r0 * Math.cos(a0), r0 * Math.sin(a0), z];
    const t1 = tangentToward(centre, [0, 0, 1]), t2 = v3.cross(centre, t1);
    const radius = rad(type.radius[0] + rnd() * (type.radius[1] - type.radius[0]));
    for (let k = 0; k < type.tries; k++) {
      const kindName = pick(type.mix), kind = DECOR_KINDS[kindName], r = rad(kind.r);
      const ang = rnd() * 2 * Math.PI, dist = radius * Math.pow(rnd(), 0.75);
      const p = advance(centre, v3.add(v3.mul(t1, Math.cos(ang)), v3.mul(t2, Math.sin(ang))), dist).p;
      const img = kind.imgs[Math.floor(rnd() * kind.imgs.length)];
      const tilt = kind.tilt ? (rnd() * 2 - 1) * kind.tilt : 0, flip = rnd() < 0.5;
      if (!free(p, r)) continue;
      if (DECOR.items.some(o => chord2(p, o.p) < (r + o.r) * (r + o.r))) continue;
      const item = { kind: kindName, p, r, solid: kind.solid, img, width: kind.width, tilt, flip };
      DECOR.items.push(item);
      if (item.solid) DECOR.solids.push(item);
    }
  }
})();

// true when a circle of radius rPx (px) at p touches something solid
function decorBlocked(p, rPx) {
  const rq = rPx / sphereRadiusPx();
  for (const s of DECOR.solids) {
    const x = p[0] - s.p[0], y = p[1] - s.p[1], z = p[2] - s.p[2], lim = s.r + rq;
    if (x * x + y * y + z * z < lim * lim) return true;
  }
  return false;
}

// a tangent turned `angle` radians around p
const rotateTangent = (p, t, angle) => v3.norm(v3.add(v3.mul(t, Math.cos(angle)), v3.mul(v3.cross(p, t), Math.sin(angle))));

// The player's footprint. Moves the player like moveButterfly, but walks around what is solid:
// if the way is blocked, it slides along at 45 or 90 degrees; if it is already inside something, it may leave.
const PLAYER_RADIUS = 0.04; // fraction of the smaller screen side
function moveButterflyAround(dx, dy, angle) {
  const b = butterfly, r = PLAYER_RADIUS * Math.min(window.innerWidth, window.innerHeight);
  const saved = { p: b.p, right: b.right, up: b.up };
  const stuck = decorBlocked(b.p, r);
  for (const deg of [0, 45, -45, 90, -90]) {
    const a = deg * DEG, c = Math.cos(a), s = Math.sin(a);
    moveButterfly(dx * c - dy * s, dx * s + dy * c, angle);
    if (stuck || !decorBlocked(b.p, r)) return;
    b.p = saved.p; b.right = saved.right; b.up = saved.up;
  }
}

// --- drawing ---
const decorEl = document.getElementById('decor');
const setDecorUnit = () => document.documentElement.style.setProperty('--u', `${window.innerHeight}px`);
setDecorUnit();
for (const it of DECOR.items) {
  const el = document.createElement('img');
  el.src = `assets/img/${it.img}.svg`;
  el.alt = '';
  el.style.width = `calc(var(--u) * ${it.width})`;
  if (it.tilt || it.flip) el.style.transform = `translate(-50%, -50%) rotate(${it.tilt}deg) scaleX(${it.flip ? -1 : 1})`;
  el.style.display = 'none';
  it.el = el;
  it.off = true;
  decorEl.appendChild(el);
}
let decorKey = '';
function renderDecor() {
  const w = window.innerWidth, h = window.innerHeight;
  const key = [w, h, ...butterfly.p, ...butterfly.right].join(); // nothing to move if the player did not
  if (key === decorKey) return;
  decorKey = key;
  setDecorUnit();
  for (const it of DECOR.items) placeEl(it, it.el, 0.15 * h);
}
