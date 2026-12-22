---
name: run-e2e
description: Run the Playwright e2e tests for Machaca Insectos, locally by default or against the published GitHub Pages site when the user asks for remote. Use when asked to run, execute or verify the e2e tests.
---

# Run e2e tests

Run all commands from the repository root.

## Local (default)

Use this unless the user explicitly asks for remote, production or the published site.

```
npm run test:e2e
```

Playwright starts its own static server on port 4173, so nothing else needs to be running.

## Remote

Tests the published site:

```
BASE_URL=https://marcmagransdeabril.github.io/smash-insect/ npm run test:e2e
```

If the user gives another URL, use it as `BASE_URL`. No local server is started in this mode.

## Setup (only if needed)

If `node_modules` is missing or Playwright reports a missing browser:

```
npm install
npx playwright install chromium
```

## Reporting

- Report passed and failed counts per project (desktop, phone, tablet).
- On failure, show the failing test names and error messages.
- If every remote test fails with a 404, GitHub Pages is probably not enabled. Settings → Pages → Deploy from a branch → `main` / root.
- Do not edit tests or app code to make a run pass unless the user asks.
