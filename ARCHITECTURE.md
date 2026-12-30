# Architecture

A map of the codebase for anyone who wants to read it or send a pull request. For
what the app does, see the [README](README.md). For the methods behind each stage,
see [docs/METHODS.md](docs/METHODS.md) and the in-app glossary (**Other ▸ Glossary**),
whose source is in [`src/glossary/`](src/glossary/). How to run and test the code is
in [docs/development.md](docs/development.md).

## The big picture

WebSfM is a static web app with no server. A Vue 3 front end drives a pool of web
workers. The workers run the innermost kernels in Rust compiled to WebAssembly (SIFT,
matching and verification, pose, bundle adjustment, PatchMatch, Poisson meshing, the
TIFF and LAZ codecs) or in WGSL on WebGPU, and the rest of the computation in plain
JavaScript from `src/core/` (track building, the depth-map filter and fusion, DEMs,
orthophotos, georeferencing, exporters).
Projects are stored in the browser's Origin Private File System (OPFS) or, in
Chromium, in a folder on disk that the user picks. The assistant is optional, off until
the user turns it on, and nothing else depends on it; it is the one part that talks to a
server: the browser sends the user's questions straight to the AI provider whose key the
user gave, with no server of ours in between.

```
components/*.vue ──► stores/*.js ──► workers/computeClient.js ──► compute.worker.js
                         │                                              │
                         ▼                                              ▼
                    utils/opfs.js                              core/*.js (pure)  ──► wasm/*
```

- **`src/components/`**: the UI (Vue 3 `<script setup>`). OpenLayers draws the 2D
  map and Three.js the 3D view.
- **`src/stores/`**: Pinia stores. They own the reactive state and its persistence,
  and they turn reactive data into plain arrays before posting it to a worker.
- **`src/workers/`**: `computeClient.js` is a typed async client over a worker pool.
  The op handlers live in `workers/ops/<domain>.js`, one module per domain (`detect.js`,
  `match.js`, `sfm.js`, `dem.js` …; the folder is the list). WebGPU kernels are in
  `workers/gpu/`. A call carries no run identity: a run's Cancel resets the workers
  holding a job that is not background work (`computeClient.js` `cancelRun`) and aborts
  the run's cancel token, which a store run checks between stretches of its own work
  (`throwIfCancelled`, `runSignal`) until it commits its result (`commitRun`).
- **`src/core/`**: pure computation with no Vue, Pinia, OPFS, DOM, OpenLayers or three.js
  (the lint enforces it, `.ts` included; `utils/olProjections.js` mirrors `core/crs.js`'s
  definitions into the map). It takes plain
  data in and returns plain data, and reports through injected `onLog`/`onProgress`
  hooks. That is what lets the same code run in a worker and in Node tests. It is
  grouped by pipeline stage:

  | Folder | Contents |
  | --- | --- |
  | `core/features/` | detectors (SIFT, learned ONNX detectors), matchers, geometric verification, pair selection |
  | `core/sfm/` | incremental SfM, registration, tracks, self-calibration, film-scan fiducials, GCP triangulation |
  | `core/dense/` | PatchMatch depth-map orchestration, cross-view filtering, fusion, memory budgeting |
  | `core/products/` | DEM, orthophoto, mesh, georeferencing, scale, exporters (GeoTIFF/COG, PLY, LAS, 3D Tiles, …) |
  | `core/io/` | importers and format readers (COLMAP, Metashape, LAS/LAZ, PLY, GeoTIFF, GCP/pose CSV, GeoJSON, KML, GeoPackage, Shapefile, `.websfm` archives) and some writers (E57, the COLMAP database) |
  | `core/lod/` | level-of-detail octrees of big clouds: the build, and the cloud sources the viewer and tools read nodes from (our octree, or a COPC file read in place) |
  | `core/sensors/`, `core/radiometry/` | camera rigs, multispectral band calibration and reflectance |
  | `core/stepEffects/` | the effect lines of the processing dialogs' steps, from the same rules the run applies |
  | `core/settingRanges.js` | the range of each number setting of a processing step, which its dialog, `run` and the operation registry share |
  | `core/models/`, `core/segment/` | the learned-model registry and cache, Smart Select (SAM2) |
  | `core/ocr/` | finding and reading text on photos (PP-OCR), and the text regions Masks ▸ Text masks |
  | `core/eval/` | the statistics behind the Quality Report |
  | `core/help/` | glossary, user guide, ribbon command tables, shortcuts, references, Experimental features |
  | `core/i18n/` | the UI's words by language: `<lang>/<area>.js` catalogues (ICU MessageFormat; English is built in, another language loads when chosen), `msg()` and `render()` |
  | `core/assistant/` | the opt-in assistant: one conversation turn, the provider adapters (`providers/`), the tools it reads the project through, and its proposed console commands and suggested settings |

  Modules several stages share sit at the top of `core/`: CRS, defaults and tuning, the
  project format and its migrations (a step that needs old code keeps a frozen copy in
  `core/migrations/`), and the operation registry (`core/operations.js`).

- **`src/pinnedNotice/`**: the notice an old version at `/v/<version>/` shows when there is
  a newer one. The build emits it as a script of its own and the Worker adds it to those
  pages ([docs/deployment.md](docs/deployment.md#pinned-versions)), so it shares no code
  with the app it runs in.
- **`src/shareViewer/`**: the page Export ▸ Web Page writes (map, 3D view, measuring), a small
  program of its own without Vue. `scripts/share-viewer/` bundles it into `share-viewer.json`,
  which the export unpacks beside the data, so a page keeps the viewer it was made with. It
  may import pure helpers from `src/core/`, nothing else of the app.
- **`crates/`**: six Rust crates compiled to WASM: `sift`, `matching`,
  `reconstruction` (PnP, bundle adjustment, PatchMatch), `mesh` (screened Poisson),
  `imagecodec` (TIFF decode) and `lazcodec` (LAZ). See [`crates/README.md`](crates/README.md).
  The generated bindings in `src/wasm/` are committed, so the front end runs without
  a Rust toolchain.
- **`packages/websfm-core/`**: the processing, from detection to orthophoto and textured
  mesh, as a library for other projects, on npm as
  [`websfm-core`](https://www.npmjs.com/package/websfm-core). It holds only an interface of plain data over
  `src/core/` and the worker operations (`src/workers/ops/`), and a build (`npm run
  build:core`) that bundles those modules with their WebAssembly; the algorithms stay where
  they are. So `src/core/` is the source, which the app imports directly, and `websfm-core`
  its published form, which the app does not use: a change in `src/core/` is in the package
  from its next build, and on npm from the next version published. A new step or setting
  reaches the package's users only once its interface offers it. What it takes in must stay
  free of npm packages (map projections, EXIF reading, ONNX Runtime) but the few its build
  allows, or that build stops.

## The pipeline

1. **Detect**: SIFT in Rust, or a learned detector (ALIKED, DISK, SuperPoint) through ONNX
   Runtime Web. Large images can be detected in tiles.
2. **Match**: brute-force nearest neighbour with a ratio test (WASM, or WebGPU), or
   LightGlue, or FlexGlue (whole-photo features from a DINOv3 network, WebGPU only), then
   RANSAC fundamental-matrix verification. Pairs can be preselected
   from camera positions or a capture-order window.
3. **Sparse SfM**: initial pair selection, incremental registration (P3P + robust
   PnP), Levenberg–Marquardt bundle adjustment with optional self-calibration, track
   completion and filtering. Lens distortion and film-scan geometry are removed once
   at the start, so everything after works in a pinhole camera model.
4. **Dense MVS**: per-image PatchMatch depth maps (WASM or WebGPU), a cross-view
   consistency filter, then fusion into a point cloud with a voxel-based dedupe.
   Depth maps are stored with the project, so a later run can reuse them.
5. **Products**: DEM, true orthophoto (onto a DEM, mesh or plane), screened-Poisson
   mesh, and point-cloud editing tools.
6. **Georeferencing**: ground control points, camera position priors and reference
   rasters, in any proj4 coordinate reference system. Control points can also
   constrain the bundle adjustment directly.

## Storage

The per-project directory (`project.json`, `images/`, `matches/`, reconstruction
files, …) *is* the project format. A `.websfm` file is a streamed zip of that
directory, and a folder-backed project is the same layout written to a folder the
user picked. Anything that can be recomputed cheaply is recomputed on open rather
than stored. [docs/project-format.md](docs/project-format.md) lists every file, and how
a change to one keeps older projects opening (format migrations).

## Following one operation through the code

Every pipeline step takes the same path. Here is **Reconstruct ▸ DEM**, from the button
to the algorithm; the other steps differ only in file names.

| Layer | File | What it does there |
| --- | --- | --- |
| Ribbon button | `core/help/ribbonTabs.js` (`gen-dem`) | label, icon, and the prerequisites that grey it out |
| Command | `composables/useCommandDispatch.js` | the button's id opens the dialog |
| Dialog | `components/modals/products/DemModal.vue` | the settings, starting from `DEM_DEFAULTS` in `core/defaults.user.js` |
| Run | `composables/useDialogRuns.js` → `composables/usePipeline.js` | closes the dialog, opens the progress bar, wires up Cancel |
| Store | `stores/reconstruction/productRuns.js` (`generateDem`) | gathers the inputs as plain arrays, saves the result to the project |
| Worker call | `workers/computeClient.js` | a typed async call into the worker pool |
| Worker op | `workers/ops/dem.js` | unpacks the message, reports progress |
| Algorithm | `core/products/dem.js` (+ `dem.test.js`) | the computation: plain data in, plain data out |
| Help | `src/guide/dem.md`, `src/glossary/` | the guide article and the concepts it links |

## Where to change what

| To … | Start in | Also touch |
| --- | --- | --- |
| change an algorithm | `core/<stage>/` or `crates/<crate>/` | its `*.test.js`; `npm run build:wasm` for Rust; [docs/METHODS.md](docs/METHODS.md) if the method changes |
| add or change a setting | the `*_DEFAULTS` in `core/defaults.user.js`, a number's range in `core/settingRanges.js`, and the dialog in `components/modals/` | the guide section in `src/guide/` (see [conventions](docs/conventions.md#keep-the-in-app-help-in-step)) |
| tune an internal threshold | `core/tuning.js` | the test that pins it |
| add a ribbon command | `core/help/ribbonTabs.js`: its `tip` (what it does) and `guide` (its article); its German in `core/i18n/de/ribbon.js` | `composables/useCommandDispatch.js`; it becomes a console command automatically (`core/help/commands.js`); `npm run docs:features` adds it to [docs/features.md](docs/features.md) |
| add or change text a user reads | its message in `core/i18n/en/<area>.js` | `t('area.key')` in the template, `msg('area.key', …)` from core ([conventions](docs/conventions.md#text-in-the-ui)) |
| add a processing step, tool or import | its run in a store or composable | its log lines and closing line ([conventions](docs/conventions.md#what-an-operation-logs)); an automated block in `core/workflow.js` makes it a console `run` stage |
| add an edit made by hand (sidebar, table, right-click) | the store call | its Activity line names a console command: an entry in `core/help/consoleEdits.js`, carried out in `composables/useConsoleEnv.js`; a choice or number argument gets a name (`names`), which the operation registry uses |
| let a script, a browser agent or the assistant do something new | nothing by hand: an operation in `core/operations.js` comes from its automated workflow block or its `EDITS` entry | `core/operations.test.js` holds every operation to the console line it writes |
| add or change a keyboard shortcut | its entry in `core/help/shortcuts.js` | the handler asks `matches(e, id)`, a tooltip shows `keyLabel(id)` (`utils/shortcutLabels.js`); the Shortcuts dialog lists it by itself |
| add an import format | a reader in `core/io/` | `composables/useImportRouting.js` (and `core/io/importKind.js` for dropped files) |
| add an export format | a writer in `core/products/exporters.js` or `core/io/` | `components/modals/products/ExportModal.vue`, `workers/ops/export.js` |
| change the page Export ▸ Web Page writes | `src/shareViewer/` for what a visitor sees, `core/products/sharePage.js` for what `share.json` says | `composables/exports/webPage.js` (puts the parts together), `workers/ops/webTiles.js`, `workers/ops/tiles3d.js`; `tests/browser/web-page.spec.js` opens an exported page |
| add per-project state | a store in `stores/` | register it with `registerProjectStore` (`stores/projectStores.js`) so it saves and reopens with the project |
| change a WebGPU kernel | `workers/gpu/` | PatchMatch exists twice (WGSL, Rust `mvs.rs`) and changes in both; `tests/bench/patchmatchCases.js` holds both to the same accuracy (`npm test` for Rust, the nightly browser suite and `scripts/bench/checks/gpu-depth-check.mjs` for WGSL) ([`workers/gpu/README.md`](src/workers/gpu/README.md)) |
| add or change a processing dialog | its `SettingsStep`s in `components/modals/` | the effect lines in `core/stepEffects/<dialog>.js` and their test ([conventions](docs/conventions.md#dialogs-of-a-processing-step)) |
| mark a feature experimental | an entry in `core/help/experimental.js` | an `ExperimentalBadge` where the feature shows; remove both once it is checked on real data |
| explain a concept | a new entry in `src/glossary/<category>/` | aliases auto-link it in all help text |
| take in third-party code, a model or data | an entry in `core/help/licenses.js` | its license text under `licenses/`, a line in [THIRD_PARTY.md](THIRD_PARTY.md) ([conventions](docs/conventions.md#third-party-code-and-data)) |
| publish a benchmark result | its table in [docs/BENCHMARKS.md](docs/BENCHMARKS.md) | `npm run docs:readme` rewrites the README's results table from those tables (`core/help/readmeResults.js` picks the cells); never type a number into the README |
| let the assistant read something new | a tool in `core/assistant/tools.js`, reaching the project only through `sources` | the source in `composables/readSources.js` (a script's reads take the same); its test in `core/assistant/readTools.test.js`; the guide article `src/guide/assistant.md` lists what it reads |
| add an example dataset | `core/examples.js` | `scripts/examples/make-example.py`, `scripts/fetch-examples.mjs`, a walkthrough in `src/guide/` |

## Conventions worth knowing

- **Coordinates and cameras** follow OpenCV: world-to-camera `R, t`, the camera looks
  down +z, image +y points down. Conversions to other tools' conventions (COLMAP,
  nerfstudio/3DGS `transforms.json`) each live in one place with a round-trip test.
- **Large data lives in typed arrays**, never in one JavaScript object per point,
  keypoint or match. The V8 heap has a limit of about 4 GB per page or worker;
  typed-array storage and WASM memory don't count against it. Chrome caps one
  ArrayBuffer at 2 GiB and a tab's ArrayBuffers at 16 GiB together; an array that may
  pass either comes from `core/bigArray.js` (`localArray` for one that stays in its
  worker, `shareableArray` for one that crosses), which puts it in WebAssembly memory,
  where neither limit applies. Its `.buffer` is longer than the array, and a shared one
  must not be in a transfer list (the compute client and worker filter them out).
- **Default settings have one home.** User-facing defaults are in
  `src/core/defaults.user.js` and internal tuning values in `src/core/tuning.js`.
  The dialogs and the core code read the same objects. Fixed facts that several
  modules share (the WGS84 ellipsoid, Web Mercator's latitude limit, the NMAD factor)
  are in `src/core/constants.js`; the pixel convention (whole-number pixel centres, the
  image centre at `(W − 1)/2`) is in `src/core/imageFrame.js`.
- **The Ribbon chooses; a floating toolbox runs.** Ribbon commands open a dialog or
  start a tool. The controls for a running tool live in its toolbox over the view.
- **Keyboard shortcuts have one home.** `core/help/shortcuts.js` names every key and
  modifier gesture. Handlers test `matches(e, id)` rather than `e.key`, tooltips show
  `keyLabel(id)`, and the Shortcuts dialog (`?`) lists the table, so the three agree.
- **Heavy CPU work uses every core.** `workers/computeClient.js` runs a pool of up to
  eight workers. A stage made of independent items spreads them over the pool (matching
  by pair, detection by image, depth maps and the ortho by chunks, each worker with its
  share of the memory budget), and bundle adjustment runs on WASM threads. Where a stage
  stays on one worker (a GPU path, or fusion, which is bound by reads), a comment says
  why.
- **Log derived values with their inputs.** Every automatically chosen value gets a
  log line, so a run can be reproduced from its log. Sources, levels and channels are
  in `core/logRules.js`, the rules in [conventions](docs/conventions.md#the-console).
- **Everything can be typed.** The console reaches every ribbon command
  (`core/help/commands.js`), every automated workflow block with its settings
  (`core/help/consoleRun.js`) and every hand edit (`core/help/consoleEdits.js`). The
  operation registry (`core/operations.js`) lists the blocks and edits again for callers
  that send data rather than text (a script, a browser agent, the assistant): an id, a
  JSON Schema of the input, whether it removes something, and the console line that
  does the same. It is derived, never written per operation. `core/operationRun.js`
  checks and runs one through the console's own path and answers with a result (ok,
  the reason, the time, the run's log lines); `composables/useOperations.js` binds it
  to the app and sets up `window.websfm`, the same for a script in the tab
  (`tests/browser/script-api.spec.js`). What it runs through is
  `composables/usePipelineHost.js`: the runs, the state they read, the workflow runner
  and the console's environment, which App.vue builds with its window and the bench page
  (`tests/bench/bench.js`) without one, so the bench's processing stages (detect, match,
  sparse, depth, dense, DEM, orthophoto, mesh, texture, decimate) go through `websfm.run`
  as a script's do.
- **User-visible changes update the user guide** in `src/guide/` and get a CHANGELOG
  entry, in the same change, and fix any sentence of the README, this file or
  `docs/` they make untrue.

## Tests

```bash
npm test             # Vitest: src/core, utils, stores, composables, components, workers; packages; scripts/licenses
npm run typecheck    # tsc on the few .ts files and the io parsers in tsconfig.io.json, vue-tsc
                     # on .vue templates (checkJs off), the template-binding check, ESLint
                     # on .js and .vue
npm run test:browser # Playwright, Chromium (test:browser:firefox, test:browser:webkit for the others)
cargo test --manifest-path crates/Cargo.toml --workspace --release
```

[docs/development.md](docs/development.md#tests--type-checking) lists every check.

Tests run in Node without a DOM, so Vue components and browser APIs are covered by
the Playwright suite and by manual checks. End-to-end pipeline quality is measured
with a headless browser bench (`scripts/bench/`, see its README) that runs the real
app on real datasets.
