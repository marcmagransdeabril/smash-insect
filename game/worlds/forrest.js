// World "forrest": the configuration of one world.
// Add another file like this one (worlds/<name>.js) and open the game with ?world=<name>.
window.WORLDS = window.WORLDS || {};
WORLDS.forrest = {
  name: 'Forrest',
  size: 2,                // radius of the world, in screen heights (the world is a sphere)
  seed: 20240607,         // seed of the random generator: the same seed builds the same world
  balls: 300,             // white balls scattered over the whole world
  start: { lat: 20, lon: 0 }, // where the player starts, in degrees
  character: 'caterpillar',   // the character the player starts as (a file in characters/)
  // The enemies of this world. `type` is the file in enemies/ that defines its looks and behaviour;
  // the other values replace that enemy's default settings.
  enemies: [
    { type: 'cave', count: 7 }, // spiders come out of these; they can't be killed. Placed with the world's seed
    { type: 'spider', startDelay: 3, every: 8, max: 12 },
    { type: 'spider-blue', afterSpiders: 4 },
    { type: 'dragon', afterBalls: 0 },
  ],
};
