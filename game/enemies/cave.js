// Caves: the spiders come out of them. A cave cannot be killed (the tornado does nothing to it)
// and touching it is harmless. They stand in clearings of the scenery's graph (decor.js), chosen
// with the world's seed: the same seed always puts them in the same places.
// The settings below are the defaults; the world's configuration (worlds/*.js) can replace them.
const CAVE = {
  count: 4,
  minApart: 2,        // least distance between two caves, in screen heights (relaxed if the world has no room)
  minFromStart: 1.5,  // least distance from where the player starts
};
const cavesEl = document.getElementById('caves');
const caves = [];
const caveMargin = () => 0.2 * window.innerHeight;

function spawnCave(p) {
  const el = document.createElement('img');
  el.src = 'assets/img/cave.svg';
  el.alt = '';
  cavesEl.appendChild(el);
  const cave = { p, el };
  caves.push(cave);
  placeEl(cave, el, caveMargin());
  return cave;
}

// the entrance of the cave nearest to the player: where a spider comes out
function nearestCave() {
  let best = null, bestD = Infinity;
  for (const c of caves) {
    const d = arcBetween(c.p, butterfly.p);
    if (d < bestD) { bestD = d; best = c; }
  }
  return best && best.p;
}

ENEMIES['cave'] = {
  init(cfg) {
    Object.assign(CAVE, cfg);
    const random = makeRandom((WORLD.seed ^ 0xCA7E) >>> 0);
    const spots = DECOR.nodes.slice(1).filter(p => arcScreens(p, butterfly.p) >= CAVE.minFromStart);
    for (let i = spots.length - 1; i > 0; i--) { // shuffled with the seed
      const j = Math.floor(random() * (i + 1));
      [spots[i], spots[j]] = [spots[j], spots[i]];
    }
    for (const apart of [CAVE.minApart, CAVE.minApart * 0.75, CAVE.minApart * 0.5, 0]) {
      for (const p of spots) {
        if (caves.length >= CAVE.count) break;
        if (!caves.includes(p) && caves.every(c => arcScreens(p, c.p) >= apart)) spawnCave(p);
      }
    }
  },
  step() {
    for (const c of caves) placeEl(c, c.el, caveMargin());
  },
};
