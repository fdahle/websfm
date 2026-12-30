// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { defineConfig } from '@playwright/test'
import { availableParallelism } from 'node:os'
// PW_PORT gives each checkout its own dev server: with the default reuse, two worktrees
// on one port would test whichever server started first.
const port = Number(process.env.PW_PORT || 4179)
// Files run side by side on a machine with the cores for it: one worker per three cores,
// at most six (a 20-core machine: six, about 9 min instead of 24 one by one). CI runs one
// per shard (verify.yml splits the suite over runners). PW_WORKERS sets it; --workers too.
// Each page then gets its share of the cores as compute workers (fixtures.js), and the
// waits are longer: under load a cloud takes past 5 s to load into the 3D view.
const workers = Number(
  process.env.PW_WORKERS || (process.env.CI ? 1 : Math.max(1, Math.min(6, Math.floor(availableParallelism() / 3)))),
)
const parallel = workers > 1
export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: false,
  workers,
  timeout: parallel ? 60_000 : 30_000,
  expect: { timeout: parallel ? 15_000 : 5_000 },
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: 'retain-on-failure',
    // The tests read the English UI; a browser set to German would open WebSfM in German.
    locale: 'en-US',
    // The 3D view glides to a new view (cameraMove.js, unit-tested); with reduced motion
    // it jumps, so a test that sets a view can click at fixed points in it at once.
    reducedMotion: 'reduce',
  },
  // Chromium is where everything runs; Firefox and WebKit (Safari's engine) run the
  // same suite (`npm run test:browser:firefox`, `test:browser:webkit`), with the
  // Chromium-only tests skipped. WebKit on Linux needs a few system libraries:
  // `npx playwright install-deps webkit` with root, or `scripts/webkit-libs.sh` without.
  // Both are slower, so their tests and expect polls get longer: a worker's first start
  // from the dev server's unbundled modules alone takes about 5 s in Firefox.
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    // On a runner without a GPU, Firefox refuses WebGL with its software renderer
    // ("AllowWebgl2:false restricts context creation"), and headless it finds no GL
    // driver at all, so CI runs it headed in Xvfb (PW_HEADED, verify.yml).
    {
      name: 'firefox',
      use: {
        browserName: 'firefox',
        headless: !process.env.PW_HEADED,
        launchOptions: { firefoxUserPrefs: { 'webgl.force-enabled': true } },
      },
      timeout: 120_000,
      expect: { timeout: 15_000 },
    },
    // No trace: the persistent context each WebKit test runs in (tests/browser/fixtures.js)
    // is not one Playwright's tracing can save on close.
    {
      name: 'webkit',
      use: { browserName: 'webkit', trace: 'off' },
      timeout: 120_000,
      expect: { timeout: 15_000 },
    },
  ],
  webServer: {
    command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}/tests/browser/harness.html`,
    reuseExistingServer: !process.env.CI,
  },
})
