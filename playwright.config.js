const { defineConfig, devices } = require('@playwright/test');

// Local:  npm run test:e2e
// Remote: BASE_URL=https://marcmagransdeabril.github.io/smash-insect/ npm run test:e2e
const remote = process.env.BASE_URL;
const baseURL = remote ? remote.replace(/\/?$/, '/') : 'http://localhost:4173/';

module.exports = defineConfig({
  testDir: './e2e',
  // Only start the local server when not testing a remote URL
  webServer: remote
    ? undefined
    : {
        command: 'npx serve -l 4173 .',
        url: baseURL,
        reuseExistingServer: !process.env.CI,
      },
  use: { baseURL },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
    { name: 'tablet', use: { ...devices['iPad (gen 7)'], browserName: 'chromium' } },
  ],
});
