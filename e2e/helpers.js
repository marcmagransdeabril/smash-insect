// Replaces Math.random with a seeded generator (mulberry32) before any page script runs.
const SEED = 20240607;

async function seedRandom(page, seed = SEED) {
  await page.addInitScript((s) => {
    let a = s >>> 0;
    Math.random = () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }, seed);
}

module.exports = { seedRandom, SEED };
