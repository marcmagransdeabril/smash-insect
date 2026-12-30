// Starts the game once every script is loaded: the enemies of the world and the game loop.
for (const c of WORLD.enemies) if (ENEMIES[c.type]) activeEnemies.push({ cfg: c, mod: ENEMIES[c.type] });
for (const e of activeEnemies) if (e.mod.init) e.mod.init(e.cfg);
renderButterfly();
renderWorld();
requestAnimationFrame(tick);
