// The caterpillar: the character the player starts with. Slow, shoots the tornado the way it
// faces, and has a body of rings behind its head (every ring is one more target for the enemies).
// At `evolve.at` points it becomes another character.
CHARACTERS['caterpillar'] = {
  image: 'assets/img/caterpillar.svg',
  alt: 'Oruga',
  speed: 0.6,                       // screen heights per second
  tornado: { aim: 'heading', cooldownFactor: 1 }, // aim: the way it faces ('heading') or straight up ('up')
  dies: 'squashed',                 // CSS class of its death
  evolve: { at: 150, to: 'butterfly' },
  body: {
    image: 'assets/img/caterpillar-segment.svg',
    rings: 4,                       // at most 4 body rings behind the head: head + 4 rings = 5 segments
    everyScore: 30,                 // it starts as a head only and gains a ring every 30 points
    gap: 0.062,                     // distance between rings, as a fraction of the screen height
    sizes: [0.08, 0.076, 0.072, 0.068], // ring diameters, as a fraction of the screen height
    turn: 9,                        // radians per second the head can turn
  },
};
