// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { defineConfig } from 'vitest/config'

// Tests live alongside the pure compute layer in src/core/ (plus a few pure
// dependency-free helpers in src/utils/ and main-thread composables whose browser
// globals can be injected). No Vue plugin and a plain node environment: these
// import no SFCs, and the wasm modules run on Node's WebAssembly (loaded from bytes
// in the test setup). Keep test files under these globs free of direct DOM use.
//
// `src/stores/**` is included for store-layer modules that are plain functions —
// e.g. `stores/reconstruction/cloudSerde.js`, which is pure data transformation
// but applies `markRaw` and so cannot live under core/. There is still NO Vue
// plugin and no DOM here, so this covers plain `.js` only: a `.vue` SFC won't
// compile, and anything reaching for `document`/`window` or an active Pinia
// instance will not run. Importing Vue's reactivity (`markRaw`, `ref`) is fine —
// it is dependency-free JS.
//
// `src/components/**` likewise covers plain `.js` scene helpers that sit beside their
// component (viewers/lodLayer.js: three.js objects, no DOM), never the SFCs.
export default defineConfig({
  test: {
    environment: 'node',
    // The real-kernel tests (WASM PatchMatch, ICP, BA covariance, COG assembly) take
    // 2–6 s alone; with every file running at once they starve each other past the
    // 5 s default, which made a loaded full run fail ~10 tests at random.
    testTimeout: 30_000,
    // Every language's catalogue, which the app loads on demand (core/i18n/index.js).
    setupFiles: ['src/core/i18n/testSetup.js'],
    include: [
      'src/core/**/*.test.{js,ts}',
      'src/utils/**/*.test.{js,ts}',
      'src/stores/**/*.test.{js,ts}',
      'src/composables/**/*.test.{js,ts}',
      'src/components/**/*.test.{js,ts}',
      // Worker ops whose browser globals are Node's too (fetch, Blob, CompressionStream).
      'src/workers/**/*.test.{js,ts}',
      // The shared page's viewer: its pure parts.
      'src/shareViewer/**/*.test.{js,ts}',
      // The build's third-party notices (scripts/licenses/): plain Node helpers.
      'scripts/licenses/**/*.test.{js,mjs}',
      // The scoreboard's tabulation (scripts/bench/suites/scoreboard.mjs): plain functions.
      'scripts/bench/suites/scoreboard.test.mjs',
      // The bench's folders, run records and slimming: plain Node helpers.
      'scripts/bench/lib/housekeeping.test.mjs',
      // docs/BENCHMARKS.md's tables against docs/benchmarks.json.
      'scripts/bench/lib/bench-tables.test.mjs',
      // The command line's arguments.
      'scripts/cli/**/*.test.mjs',
      // The plain-Node scripts reach no import only Vite resolves (`?url`, import.meta.glob).
      'scripts/nodeImports.test.mjs',
      // The websfm-core package's interface over src/core.
      'packages/**/*.test.js',
    ],
  },
})
