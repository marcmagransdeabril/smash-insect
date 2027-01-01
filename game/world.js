// The world is a sphere. Everything in it has a position p: a unit vector (x, y, z) from the
// centre of the sphere. The player (`butterfly`) is the camera: it always stays in the centre of
// the screen and what the screen shows is an orthographic projection of the part of the world
// around it, like looking at a planet from above. Moving the player turns the world under it.
const WORLD = (window.WORLDS || {})[new URLSearchParams(location.search).get('world')] || WORLDS.forrest;
const ENEMIES = {};                       // enemies/*.js register themselves here
const CHARACTERS = {};                    // characters/*.js register themselves here: the player is one of them
const DEG = Math.PI / 180;

function makeRandom(seed) {               // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const worldRandom = makeRandom(WORLD.seed); // all the randomness of the world comes from here

// --- vectors ---
const v3 = {
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
};

const fromLatLon = (lat, lon) => {
  const la = lat * DEG, lo = lon * DEG;
  return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
};
const toLatLon = (p) => ({ lat: Math.asin(Math.max(-1, Math.min(1, p[2]))) / DEG, lon: Math.atan2(p[1], p[0]) / DEG });

// --- the player / camera ---
// p: where it is. right, up: the directions of the screen's right and up, in the world.
// x, y: always the centre of the screen (as fractions), so `x`/`y` of other things can be compared with them.
const butterfly = (() => {
  const la = WORLD.start.lat * DEG, lo = WORLD.start.lon * DEG;
  return {
    x: 0.5, y: 0.5,
    p: fromLatLon(WORLD.start.lat, WORLD.start.lon),
    right: [-Math.sin(lo), Math.cos(lo), 0],
    up: [-Math.sin(la) * Math.cos(lo), -Math.sin(la) * Math.sin(lo), Math.cos(la)],
  };
})();
const playerLatLon = () => toLatLon(butterfly.p);

// Turns the world so that the player advances `angle` radians toward the screen direction (dx, dy)
// (dy points down, like on the screen).
function moveButterfly(dx, dy, angle) {
  const b = butterfly;
  const t = v3.norm(v3.add(v3.mul(b.right, dx), v3.mul(b.up, -dy)));
  const n = v3.norm(v3.cross(b.p, t));
  const c = Math.cos(angle), s = Math.sin(angle);
  const rot = (v) => v3.add(v3.add(v3.mul(v, c), v3.mul(v3.cross(n, v), s)), v3.mul(n, v3.dot(n, v) * (1 - c)));
  b.p = v3.norm(rot(b.p));
  b.right = rot(b.right);
  b.right = v3.norm(v3.sub(b.right, v3.mul(b.p, v3.dot(b.right, b.p))));
  b.up = v3.cross(b.p, b.right);
}

// --- projection ---
const sphereRadiusPx = () => WORLD.size * window.innerHeight;

// px position on the screen of a point of the world. c > 0 when it is on the side we are looking at.
function project(p) {
  const R = sphereRadiusPx();
  return {
    x: window.innerWidth / 2 + v3.dot(p, butterfly.right) * R,
    y: window.innerHeight / 2 - v3.dot(p, butterfly.up) * R,
    c: v3.dot(p, butterfly.p),
  };
}

// the point of the world that is under a screen position (null outside the world's disc)
function unproject(x, y) {
  const R = sphereRadiusPx();
  const a = (x - window.innerWidth / 2) / R, b = -(y - window.innerHeight / 2) / R;
  const q = a * a + b * b;
  if (q >= 1) return null;
  return v3.norm(v3.add(v3.add(v3.mul(butterfly.right, a), v3.mul(butterfly.up, b)), v3.mul(butterfly.p, Math.sqrt(1 - q))));
}

// Gives an object that has a position `p` the properties x and y: its place on the screen as
// fractions (0..1). Reading them projects p; writing them moves p. 9 means "not in sight".
function placeable(o) {
  Object.defineProperties(o, {
    x: {
      get() { const q = project(this.p); return q.c > 0 ? q.x / window.innerWidth : 9; },
      set(v) { const q = project(this.p); const u = unproject(v * window.innerWidth, q.y) || unproject(v * window.innerWidth, window.innerHeight / 2); if (u) this.p = u; },
    },
    y: {
      get() { const q = project(this.p); return q.c > 0 ? q.y / window.innerHeight : 9; },
      set(v) { const q = project(this.p); const u = unproject(q.x, v * window.innerHeight) || unproject(window.innerWidth / 2, v * window.innerHeight); if (u) this.p = u; },
    },
  });
  return o;
}

// --- moving over the sphere ---
const arcBetween = (a, b) => Math.atan2(v3.len(v3.cross(a, b)), v3.dot(a, b)); // angle, radians
const arcScreens = (a, b) => arcBetween(a, b) * WORLD.size;                     // distance, in screen heights

// unit tangent at p that points toward `target`
function tangentToward(p, target) {
  const t = v3.sub(target, v3.mul(p, v3.dot(p, target)));
  if (v3.len(t) > 1e-9) return v3.norm(t);
  const o = Math.abs(p[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  return v3.norm(v3.cross(p, o));
}

// moves p `angle` radians along the great circle that goes toward `target` (never past it)
function stepToward(p, target, angle) {
  const d = arcBetween(p, target);
  if (d < 1e-9) return p;
  const s = Math.min(angle, d), t = tangentToward(p, target);
  return v3.norm(v3.add(v3.mul(p, Math.cos(s)), v3.mul(t, Math.sin(s))));
}

// moves p `angle` radians along the direction t (a tangent); returns the new p and the new t
function advance(p, t, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return { p: v3.norm(v3.add(v3.mul(p, c), v3.mul(t, s))), t: v3.norm(v3.add(v3.mul(p, -s), v3.mul(t, c))) };
}

// tangent at the player's position for a screen direction (dx, dy; dy points down)
const screenTangent = (dx, dy) => v3.norm(v3.add(v3.mul(butterfly.right, dx), v3.mul(butterfly.up, -dy)));

function randomWorldPoint() {
  const z = 2 * worldRandom() - 1, a = 2 * Math.PI * worldRandom(), r = Math.sqrt(1 - z * z);
  return [r * Math.cos(a), r * Math.sin(a), z];
}

// a random point at the given distance range (screen heights) from the player, in any direction
function randomPointNear(minScreens, maxScreens) {
  const d = (minScreens + worldRandom() * (maxScreens - minScreens)) / WORLD.size, a = worldRandom() * 2 * Math.PI;
  return advance(butterfly.p, screenTangent(Math.cos(a), Math.sin(a)), d).p;
}

// a random point just outside the screen, where enemies come in
function edgePoint(marginPx = 0.06 * window.innerHeight) {
  const w = window.innerWidth, h = window.innerHeight;
  const a = worldRandom() * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a);
  const r = Math.min(Math.abs(c) < 1e-6 ? Infinity : w / 2 / Math.abs(c), Math.abs(s) < 1e-6 ? Infinity : h / 2 / Math.abs(s)) + marginPx;
  return unproject(w / 2 + c * r, h / 2 + s * r) || randomPointNear(0.8, 1);
}

// puts the element of a thing in its place on the screen; hides it while it is out of sight
function placeEl(o, el = o.el, margin = 80) {
  const q = project(o.p), w = window.innerWidth, h = window.innerHeight;
  const seen = q.c > 0 && q.x > -margin && q.x < w + margin && q.y > -margin && q.y < h + margin;
  // o.off: true while the element is hidden, false while it is shown, undefined before the first call
  if (seen) {
    if (o.off !== false) { el.style.display = ''; o.off = false; }
    el.style.left = `${q.x}px`;
    el.style.top = `${q.y}px`;
  } else if (o.off !== true) {
    el.style.display = 'none';
    o.off = true;
  }
  return q;
}

// --- the grid of meridians (longitude) and parallels (latitude) ---
const GRID_STEP = 15;                      // degrees between lines
const gridCanvas = document.getElementById('grid');
const gridCtx = gridCanvas.getContext('2d');

let gridKey = '';
function drawGrid() {
  const w = window.innerWidth, h = window.innerHeight;
  const key = [w, h, ...butterfly.p, ...butterfly.right].join();   // nothing to redraw if nothing moved
  if (key === gridKey) return;
  gridKey = key;
  if (gridCanvas.width !== w || gridCanvas.height !== h) { gridCanvas.width = w; gridCanvas.height = h; }
  gridCtx.clearRect(0, 0, w, h);
  gridCtx.lineWidth = Math.max(1, h / 400);
  const R = sphereRadiusPx(), cx = w / 2, cy = h / 2, [px, py, pz] = butterfly.p, [rx, ry, rz] = butterfly.right, [ux, uy, uz] = butterfly.up;
  for (const { points, strong } of gridLines()) {
    gridCtx.strokeStyle = strong ? 'rgba(57,255,20,0.55)' : 'rgba(57,255,20,0.22)';
    gridCtx.beginPath();
    let open = false;
    for (const p of points) {
      if (p[0] * px + p[1] * py + p[2] * pz <= 0) { open = false; continue; } // far side of the world
      const x = cx + (p[0] * rx + p[1] * ry + p[2] * rz) * R, y = cy - (p[0] * ux + p[1] * uy + p[2] * uz) * R;
      if (open) gridCtx.lineTo(x, y); else gridCtx.moveTo(x, y);
      open = true;
    }
    gridCtx.stroke();
  }
}

// the grid's points never change: computed once
let gridCache = null;
function gridLines() {
  if (gridCache) return gridCache;
  gridCache = [];
  for (let lon = -180; lon < 180; lon += GRID_STEP) {
    const points = [];
    for (let lat = -90; lat <= 90; lat += 3) points.push(fromLatLon(lat, lon));
    gridCache.push({ points, strong: lon === 0 });
  }
  for (let lat = -90 + GRID_STEP; lat < 90; lat += GRID_STEP) {
    const points = [];
    for (let lon = -180; lon <= 180; lon += 3) points.push(fromLatLon(lat, lon));
    gridCache.push({ points, strong: lat === 0 });
  }
  return gridCache;
}
