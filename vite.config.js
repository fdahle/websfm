// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { ortVersion } from './scripts/ort-version.mjs'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { viteStaticCopy } from 'vite-plugin-static-copy'
import { VitePWA } from 'vite-plugin-pwa'
import { GIBS_CAPABILITIES, ORT_RUNTIME, TILE_CACHES, appPagePattern } from './src/core/offlineCache.js'
import { MODELS, isRedistributable } from './src/core/models/registry.js'
import { shareViewer } from './scripts/share-viewer/vite-plugin.mjs'
import { NOTICES_JSON, thirdPartyNotices } from './scripts/licenses/vite-plugin.mjs'
import packageJson from './package.json' with { type: 'json' }

// Vite copies public/ into the build wholesale, including a developer's local
// copy of weights whose license forbids hosting them (SuperPoint; registry.js
// decides). Remove those from the output so dev keeps using the local file while
// a build can never ship it. scripts/check-release.mjs still verifies the absence.
function excludeRestrictedModels() {
  let outDir, logger
  return {
    name: 'websfm:exclude-restricted-models',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
      logger = config.logger
    },
    async writeBundle() {
      // A headless bench build (scripts/bench/websfm/vite.bench.config.mjs) is a local snapshot,
      // never published, and needs the developer's own copy (scripts/bench/README.md).
      if (process.env.BENCH_OUT_DIR) return
      for (const [id, model] of Object.entries(MODELS)) {
        if (isRedistributable(id)) continue
        try {
          await rm(join(outDir, 'models', model.file))
          logger.info(`Left out models/${model.file} (${model.license})`)
        } catch {
          /* not in public/models/: nothing to remove */
        }
      }
    },
  }
}

// ORT's bundle names its asyncify wasm with `new URL(…, import.meta.url)` as a fallback
// for when `wasmPaths` is unset, so Vite emits a hashed copy into assets/. getOrt()
// always sets `wasmPaths` to ort/<version>/ (core/features/ort.js), so that copy is
// never fetched, and at 28 MiB (ORT 1.31) it is over Cloudflare's 25 MiB asset limit.
function dropUnusedOrtWasm() {
  return {
    name: 'websfm:drop-unused-ort-wasm',
    apply: 'build',
    generateBundle(_, bundle) {
      for (const name of Object.keys(bundle)) {
        if (/^assets\/ort-wasm-[^/]*\.wasm$/.test(name)) delete bundle[name]
      }
    },
  }
}

// version.json: the version and, on the dev and experimental sites, the build id
// (VITE_BUILD_ID, .github/workflows/verify.yml) this build is. The app reads it to see
// whether a newer one is deployed, without the service worker (composables/
// useAppUpdate.js), so it is neither precached nor kept by any cache (public/_headers).
function writeVersionJson() {
  return {
    name: 'websfm:version-json',
    apply: 'build',
    generateBundle() {
      const info = { version: packageJson.version, build: process.env.VITE_BUILD_ID || null }
      this.emitFile({ type: 'asset', fileName: 'version.json', source: `${JSON.stringify(info)}\n` })
    },
  }
}

// pinned-notice.js: the "a newer version exists" notice of the pinned versions
// (src/pinnedNotice/main.js). The Worker adds it to every pinned page from the site's
// root, so it is one small script of its own under a fixed name, bundled apart from the
// app (a second Rollup entry would split the catalogues it shares out of the app's
// chunk). Only the root build needs it; a pinned build skips it.
function pinnedNoticeScript(base) {
  return {
    name: 'websfm:pinned-notice',
    apply: 'build',
    async generateBundle() {
      if (base !== '/' || process.env.BENCH_OUT_DIR) return
      const { build } = await import('esbuild')
      const out = await build({
        entryPoints: ['src/pinnedNotice/main.js'],
        bundle: true,
        format: 'iife',
        minify: true,
        target: 'es2020',
        write: false,
      })
      this.emitFile({ type: 'asset', fileName: 'pinned-notice.js', source: out.outputFiles[0].text })
    },
  }
}

// A Workbox runtime-caching rule: `CacheFirst` keeps an entry until its cache
// evicts it; CORS-only (status 200), because an opaque response cannot be checked
// and Chrome counts each one as ~7 MB of quota.
function cacheRule({ name, pattern, maxEntries, maxAgeSeconds }, handler = 'CacheFirst') {
  return {
    urlPattern: pattern,
    handler,
    options: {
      cacheName: name,
      expiration: { maxEntries, maxAgeSeconds, purgeOnQuotaError: true },
      cacheableResponse: { statuses: [200] },
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const base = env.VITE_BASE_PATH || '/'
  // The third-party notices: the app's plugin, and a collector for each worker build.
  const root = process.cwd()
  const [notices, noticesCollector, addPackages] = thirdPartyNotices({ root, version: packageJson.version })

  if (!base.startsWith('/') || !base.endsWith('/')) {
    throw new Error('VITE_BASE_PATH must start and end with "/" (for example, "/websfm/")')
  }

  return {
    base,
    plugins: [
      vue(),
      excludeRestrictedModels(),
      dropUnusedOrtWasm(),
      writeVersionJson(),
      pinnedNoticeScript(base),
      shareViewer({ root, version: packageJson.version, addPackages }),
      notices,
      // Serve ORT's wasm runtime at /ort/ (dev middleware + build copy). ORT
      // dynamically imports its wasm-loader .mjs at runtime and feature-detects
      // which variant (asyncify/jsep/jspi) to use — so we ship them all under one
      // prefix. This can't live in /public: Vite's dev server refuses to serve
      // /public files as importable ES modules (the dynamic .mjs import fails).
      viteStaticCopy({
        targets: [
          {
            src: 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded*.{wasm,mjs}',
            dest: `ort/${ortVersion}`,
            // Flatten: emit files at /ort/<name>, not /ort/node_modules/onnxruntime-web/dist/<name>.
            rename: { stripBase: true },
          },
          // Ship the application's own license with every static build. The About
          // dialog links here rather than assuming the GitHub repository is reachable.
          { src: 'LICENSE', dest: '.' },
        ],
      }),
      // Installable, offline-capable app: a manifest plus a generated service worker
      // that precaches the built app. Updates wait for the user (registerType
      // 'prompt', composables/useAppUpdate.js), because reloading mid-reconstruction
      // would lose the run. Models are not precached: Cache Storage already holds
      // them after the consent download (core/models/modelCache.js).
      VitePWA({
        registerType: 'prompt',
        injectRegister: false,
        // The glob below already precaches the icons (the plugin adds the manifest).
        includeManifestIcons: false,
        manifest: {
          name: 'WebSfM — photogrammetry in your browser',
          short_name: 'WebSfM',
          description: 'Structure-from-Motion and photogrammetry, entirely in the browser.',
          theme_color: '#171a21',
          background_color: '#1e1e1e',
          display: 'standalone',
          icons: [
            { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          // The app shell, workers, our own wasm, the EPSG catalog and KaTeX's woff2
          // (browsers that read the PWA cache all take woff2). ORT's runtime is
          // cached on first use instead (ORT_RUNTIME); models and example datasets
          // never go through here.
          // The geoid grids (core/verticalDatum.js: EGM96 1.6 MB, EGM2008 5.8 MB) convert
          // heights offline.
          // The town names (core/places.js, 0.7 MB) say where a project is, offline too.
          // LICENSE, so About's license link opens offline too.
          globPatterns: ['**/*.{html,js,css,wasm,json,svg,png,woff2}', 'geoid/*.z', 'places/*.z', 'LICENSE'],
          // The third-party notices (~3 MB, mostly license texts) load when About ▸
          // Licenses opens.
          // version.json must always come from the site (writeVersionJson).
          globIgnores: ['models/**', 'examples/**', 'ort/**', '**/ort-wasm-*', NOTICES_JSON, 'version.json'],
          // The entry chunk (~2 MB) and the EPSG catalog (~8 MB) exceed the 2 MB default.
          maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          // Only the app's own page comes from the cache. A file a link opens in a new
          // tab (LICENSE, the third-party notices) must reach the network, or the tab
          // gets index.html and starts a second app that finds the project locked; the
          // pinned versions under /v/ (docs/deployment.md) are other apps.
          navigateFallbackAllowlist: [appPagePattern(base)],
          runtimeCaching: [
            cacheRule(ORT_RUNTIME),
            ...TILE_CACHES.map((cache) => cacheRule(cache)),
            cacheRule(GIBS_CAPABILITIES, 'StaleWhileRevalidate'),
          ],
        },
      }),
    ],
    // The compute worker dynamic-imports onnxruntime-web (SuperPoint/LightGlue),
    // which code-splits — unsupported by the default `iife` worker format. The
    // worker is already instantiated as `{ type: 'module' }` (computeClient.js), so
    // emit ES-module worker chunks.
    // Workers are separate Rollup builds: the notices collector records their packages.
    worker: { format: 'es', plugins: () => [noticesCollector()] },
    // This is an offline-capable compute application rather than a document-sized
    // site. Keep an explicit entry-chunk budget just above the measured shell after
    // the map, 3D viewer, help/report dialogs, help markdown renderer (marked +
    // KaTeX), TIFF decoder and CRS catalog have been split out (1,816 kB in
    // October 2026). Future growth past this baseline should warn again; the next
    // candidates to split are the statically imported dialogs in
    // components/modals/{Pipeline,Data,Project}Modals.vue.
    build: { chunkSizeWarningLimit: 1850 },
    // Keep esbuild's dep pre-bundler away from onnxruntime-web: bundling it rewrites
    // ORT's internal wasm-glue references and breaks the wasm↔JS binding at runtime
    // ("ke.$b is not a function"). Excluding it serves ORT's own ESM untouched.
    // The dev server pre-bundles what it finds from these pages; a dependency met only
    // later (from a worker or a lazy import) is bundled then and the page reloads, which
    // killed the first Playwright test of a cold run. So the test and bench pages are
    // scanned too, and the late finds are listed.
    optimizeDeps: {
      exclude: ['onnxruntime-web', '@sqlite.org/sqlite-wasm'],
      entries: ['index.html', 'tests/browser/*.html', 'tests/bench/*.html'],
      include: ['fflate'],
    },
    // Cross-origin isolation → SharedArrayBuffer → multi-threaded ORT wasm (core/ort.js
    // auto-picks threads when `crossOriginIsolated`; ~3× on LightGlue/SuperPoint CPU).
    // COEP `require-corp`, which every browser (Safari too) isolates on: every
    // cross-origin resource the app loads is fetched in CORS mode (the basemap tiles
    // with crossOrigin 'anonymous', fetch() for epsg.io, STAC, COGs and models), and
    // their servers allow it, so none needs `credentialless`'s no-cors pass, which
    // Safari does not have. A page that is not isolated still works, single-threaded.
    // A production host must send these same two headers to get threads there.
    server: {
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      },
      // Bench output, the Rust build and the private notes change nothing the app
      // serves; watching their ~20,000 entries ran a second dev server (Playwright
      // beside `npm run dev`) out of the system's file watchers (ENOSPC).
      watch: { ignored: ['**/bench-out/**', '**/crates/target/**', '**/dev/**', '**/test-results/**'] },
    },
    preview: {
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      },
    },
  }
})
