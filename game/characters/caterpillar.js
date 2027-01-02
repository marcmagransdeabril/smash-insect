// The caterpillar: the character the player starts with. Slow, shoots the tornado the way it
// faces, and has a body of rings behind its head (every ring is one more target for the enemies).
// At `evolve.at` points it becomes another character.
CHARACTERS['caterpillar'] = {
  image: 'assets/img/caterpillar.svg',
  alt: 'Oruga',
  speed: 0.6,                       // screen heights per second
  tornado: { aim: 'heading', cooldownFactor: 1, shot: 'rocket', range: 1.4 }, // shot: a foot turned into a rocket; range: smaller screen sides it flies (faster than the caterpillar) // aim: the way it faces ('heading') or straight up ('up')
  dies: 'squashed',                 // CSS class of its death
  feet: {                          // boots at the sides of every segment; each rocket shot uses one up
    image: 'assets/img/caterpillar-foot.svg',
    perSegment: 4,
    width: 0.22,                   // of the segment's size
    ratio: 93 / 96,                // height / width of the picture
    pivot: 0.76,                   // where the cuff is, from the top of the picture: the foot swings from there
    // place of each foot, in a 200 x 200 picture centred on the segment: front left, front right, rear left, rear right
    head: [[-52, 27], [52, 27], [-41, 47], [41, 47]],
    ring: [[-76, -26], [76, -26], [-76, 26], [76, 26]],
  },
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
