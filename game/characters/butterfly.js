// The butterfly: what the caterpillar becomes. Faster, always shoots the tornado straight up, and
// the tornado recharges twice as fast (two shots in the same time). It has no body.
CHARACTERS['butterfly'] = {
  image: 'assets/img/butterfly.svg',
  alt: 'Mariposa',
  speed: 0.8,                       // screen heights per second
  tornado: { aim: 'up', cooldownFactor: 0.5 },
  dies: 'drained',
  evolve: null,
  body: null,
};
