# Development

How to run, test and build WebSfM from source. [ARCHITECTURE.md](../ARCHITECTURE.md)
explains how the code is organised, [METHODS.md](METHODS.md) the algorithms, and
[CONTRIBUTING.md](../CONTRIBUTING.md) what a pull request needs.

## Running it locally

You need [Node.js](https://nodejs.org/) 22, the version CI uses. 20.19 or later and
24 work too (`engines` in `package.json`; `.nvmrc` selects 22 for nvm users). The
generated WASM bindings in `src/wasm/**` are committed, so you do **not** need a Rust
toolchain just to run or develop the front end:

```bash
npm install
npm run dev
```

Two kinds of large files are not in the repository and are optional for development:

```bash
npm run fetch:examples   # the example datasets of "Try an example" (~50 MB)
npm run fetch:models     # learned-model weights (ALIKED, DISK, LightGlue, FlexGlue, SAM2, PP-OCR; ~650 MB)
```

Without the examples, **Try an example** reports that they are not on the server.
Without the models, the learned detectors and matchers, Smart Select and reading text ask for a
download that fails. SIFT, matching and everything after it work without either. See
[Model files](deployment.md#model-files) for what each model is for.

## Tests & type-checking

```bash
npm run check           # all three below in one go: format:check, typecheck, test
npm test                # unit and store regression tests (Vitest, Node)
npm run typecheck       # TypeScript, Vue template bindings, ESLint
npm run test:wasm       # real LAZ WASM round-trip across compressor chunks
npm run check:wasm      # Rust source / committed WASM freshness
npm run test:core       # the websfm-core package packed, installed elsewhere and run in Node and Chromium (~20 s; `-- --all`: Firefox and WebKit too)
npm run cli -- <folder>  # photos to products without a window ([command-line.md](command-line.md))
npm run check:interop   # exports read by GDAL, PDAL, COLMAP, MeshLab and the glTF / 3D Tiles validators (Docker, or set GDAL_PYTHON / PDAL_BIN / COLMAP_BIN; MESHLAB_PYTHON and METASHAPE_PYTHON add MeshLab and Metashape; the validators install with npm)
npx playwright install chromium firefox webkit
npm run test:browser    # browser storage, keyboard, import/export and multi-tab tests (Chromium;
                        # files side by side, one worker per 3 cores up to 6: ~10 min on 20 cores;
                        # PW_WORKERS=1 runs them one by one)
npm run test:browser:firefox  # the same suite in Firefox (~20 min); Chromium-only tests skip
npm run test:browser:webkit   # and in WebKit, Safari's engine (~15 min)
cargo test --manifest-path crates/Cargo.toml --workspace --release
npm run test:mutation   # how many deliberate bugs the tests catch (Stryker, by hand)
npm run gate:sfm        # regression gate, sparse model only, recorded matches (CPU, ~10 min)
npm run gate            # regression gate from the photos on, one block of each kind (GPU, ~15 min);
                        # both need the bench datasets (scripts/bench/README.md)
```

`npm test` also keeps the documentation in step with the code: every file a doc links
or names in backticks exists (`src/core/help/docLinks.test.js`), every guide `default:`
marker names the app's default (`guideDefaults.test.js`), `docs/features.md` matches the
ribbon (`features.test.js`), and every help link, reference and license resolves. When
one of them fails after a rename, fix the doc, not the test. Prefer writing "the folder
is the list" to listing a folder's modules by hand: a list in prose is the part no test
can keep current.

### Writing tests that catch bugs

A test written by running the code and pasting its output only proves the code still
does what it did. Test against what the result must be instead:

- **Known truth**: render a synthetic scene from known cameras and depths and check the
  result against them (`tests/bench/patchmatchCases.js`, the BA tests in `crates/`).
- **Properties** (fast-check, `*.property.test.js`): what follows from the maths for
  any input, drawn at random and shrunk to the smallest failing case: a rotation is
  orthonormal, an inverse undoes its forward model, a fit moves with the data under a
  similarity, a CRS transform round-trips. State the function's own preconditions in
  the test (`fc.pre`), or a documented refusal shows up as a failure.
- **An outside reference with one right answer**: COLMAP's camera projections
  (`tests/fixtures/colmap/`, made with pycolmap by `scripts/fixtures/make-colmap-cameras.py`),
  Metashape's exports (`tests/fixtures/metashape/`), PROJ for CRS values. A whole
  reconstruction is not one: COLMAP may land in another local minimum, so compare it with
  ground truth (ETH3D, RTK) in the bench instead.
- **Then break the code on purpose** and check the test fails. `npm run test:mutation`
  does that systematically: Stryker makes small edits to the modules in
  `stryker.config.json` (`--mutate <file>` for others) and lists every edit no test
  noticed (`reports/mutation/index.html`). A surviving mutant is a bug the tests would let
  through; it is not run in CI.

`npm run typecheck` checks every Vue template's bindings, the shared data types, the
few modules written in TypeScript and the file parsers listed in `tsconfig.io.json`
(loose JS inference; add a parser once it passes), and lints the JavaScript and the Vue
components; not every store is statically typed yet. GitHub Actions runs all of the above plus a production build. To use an
installed Chrome locally, set `PLAYWRIGHT_CHANNEL=chrome`.

WebKit on Linux needs a few system libraries: `npx playwright install-deps webkit` installs
them with root, and `scripts/webkit-libs.sh` puts them beside the browser without it (run it
again after a Playwright update). Playwright's Linux WebKit stands in for Safari's code
paths, not its features: it has no WebGPU and no MediaRecorder. It is cross-origin
isolated like the others (COEP `require-corp`), so shared memory and threads are tested
there too. Each WebKit test runs in a persistent context (`tests/browser/fixtures.js`), since its usual private
context has no browser storage. It also runs without WebKit's concurrent garbage collector
(`JSC_useConcurrentGC=0`): with it, a depth map on the processor now and then never ended, the
engine's own threads waiting for each other. Whether Safari can do the same is not known.

## Running the whole pipeline headless

The unit tests run in Node without a browser, so they cannot cover WebGPU, OPFS or
the workers end to end. The headless bench does: it runs the real app on a folder
of images in headless Chrome and reports per-stage numbers. With the example data
fetched, this runs every stage from detection to the orthophoto:

```bash
node scripts/bench/websfm/run-bench.mjs --config scripts/bench/example-aukerman.json
```

Results land in `bench-out/` (gitignored). [`scripts/bench/README.md`](../scripts/bench/README.md)
lists every option, including accuracy checks against reference data. Your own
bench configs go in `scripts/bench/configs/`, which is gitignored because configs
name datasets by local path.

## The README's screenshots

```bash
npm run fetch:examples
npm run screenshots              # all of them, into docs/images/
npm run screenshots -- matches   # only one, by its id in scripts/screenshots/shots.mjs
```

The first run builds the example project with the bench (a few minutes, kept in
`bench-out/screenshots/`; `-- --rebuild` builds it again), then opens it in a production
build of the app and takes each shot through the ribbon, as a user would. Run it after
a change to the interface that the images show. It needs a display (Chrome runs headed
with the GPU, as the bench does on Linux) and ffmpeg for the WebP files.

## Rebuilding the WASM crates

You only need this when you change Rust code under `crates/`. It requires the Rust
toolchain plus [`wasm-pack`](https://rustwasm.github.io/wasm-pack/). The threaded
bundle-adjustment build (`src/wasm/reconstruction-mt`) also needs nightly Rust with
`rust-src` and the wasm32 target.

```bash
# one-time, per machine:
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh   # macOS/Linux
cargo install wasm-pack
rustup toolchain install nightly
rustup component add rust-src --toolchain nightly
rustup target add wasm32-unknown-unknown --toolchain nightly

# build all crates into src/wasm/<crate>/, list their crates for the third-party
# notices (src/wasm/third-party.json) and update the build stamp:
npm run build:wasm
```

On Windows, install Rust via [`rustup-init.exe`](https://rustup.rs), then
`cargo install wasm-pack`. Commit the regenerated `src/wasm/*` bindings alongside
the Rust change so fresh clones keep working without a toolchain; CI checks that
they match. [`crates/README.md`](../crates/README.md) describes the crates.

## The websfm-core package

`packages/websfm-core/` offers the app's processing to other projects, on npm as
[`websfm-core`](https://www.npmjs.com/package/websfm-core)
([its README](../packages/websfm-core/README.md)). It is not a copy: `npm run build:core`
bundles the modules of `src/core/` and `src/workers/ops/` it needs into
`packages/websfm-core/dist/` (not committed), with the WebAssembly, the types and the
third-party notices.

- Its interface is `src/<entry>.js` there with `src/<entry>.d.ts`, written by hand: a changed
  option or result changes both. A new entry is also a line in `ENTRIES` (`build.mjs`) and in
  `package.json` ▸ `exports`.
- The later stages run the app's own worker operations on the calling thread, with a
  `rasterize` over the caller's pixels (`src/photos.js`), so a change to an operation reaches
  the package too: `packages/websfm-core/test/` is part of the unit tests.
- The build stops when a module it bundles needs an npm package other than those in `BUNDLED`.
  Move what needs the package out of reach, as `sfm/priorRules.js` is kept apart from
  `sfm/cameraPriors.js`, or let the caller pass it, as ONNX Runtime (`features/ort.js` ▸
  `useOrt`).
- The app's stores and the package put the steps together separately, so a step, setting or
  unit added to one can be missing in the other. `tests/browser/core-parity.spec.js` runs the
  same photos through both and compares every stage: keypoints, matches, the sparse model and
  its georeference, then depth maps, dense cloud, DEM, orthophoto, mesh and texture, which
  must be equal to the last bit. A change to a run's steps in `src/stores/` usually needs its
  twin in `packages/websfm-core/src/`. It runs without a graphics card, on photos small enough
  that neither side makes them smaller: the app does that with the browser's canvas, the
  package with its own mean, and their pixels differ.
- `npm run test:core` uses it as another project would and checks that Node and the browser,
  with and without threads, give the same model and make every product from it.
- It has its own version, in its `package.json`. Nothing publishes it by itself. To publish one:
  1. Raise the version. One that was published can never be used again, even after it is removed.
  2. On a clean tree with the gate passed, run `npm run test:core -- --all`.
  3. In `packages/websfm-core/`, run `npx npm@11 login`, then `npx npm@11 publish` (it builds
     first; `--dry-run` shows what would go up). npm asks for a passkey in the browser.
  4. npm checks the upload for some minutes before the version is listed. A new package shows as
     `0.0.0-stage` until then.

## Storage and limits

Persistence uses immutable buffer generations with a final metadata commit for
reconstructions and raster products. Failed saves remain visible and block project
switching/export until retried. Tabs coordinate index edits and, where Web Locks
are available, allow one editing session per project. These locks do not coordinate
separate browsers or devices writing a shared folder.

SfM ZIP extraction runs in a worker with limits of 1 GiB compressed, 512 MiB
selected output, 256 MiB per entry, 20,000 entries and a 200:1 expansion ratio.
LAS/LAZ imports have a 1 GiB estimated working-memory budget; the WASM decompressor
also caps raw records at 512 MiB. DEM point staging (24 B per in-region point) and
the DEM grid share the memory budget set in Settings ▸ Compute. Split or subsample
larger inputs. CSV exports prefix potentially executable **text** with an
apostrophe; numerical coordinates remain numbers. That protective apostrophe is part
of the exported value when reimported.

## Tech stack

- **UI:** Vue 3 (`<script setup>`), Pinia, OpenLayers (map), Three.js (3D).
- **Compute:** six Rust crates (`sift`, `matching`, `reconstruction`, `mesh`,
  `imagecodec`, `lazcodec`) compiled to WASM and run off the main thread.
- **Learned models:** ONNX Runtime Web (WebGPU + WASM backends).
- **Storage:** OPFS; projects are self-contained on-disk directories, also
  exportable as `.websfm` archives.
- **Build/test:** Vite, Vitest, Playwright.

## Releases

What changed between versions is in [CHANGELOG.md](../CHANGELOG.md), which the app
shows as Other ▸ What's New. Every push to `main` goes to dev.websfm.app; a release goes
to websfm.app, when its tag is pushed ([deployment.md](deployment.md#cloudflare-websfmapp)):

```bash
npm run release -- --dry-run   # what would happen
npm run release                # 0.6.1 → 0.7.0; or `-- patch`, `-- major`, `-- 1.0.0`
git push && git push origin v0.7.0   # the tag deploys websfm.app
```

A push to `main` runs the lint, unit, WASM, build, Rust and export checks (in parallel; the unit
tests on four runners, `vitest --shard`) and deploys dev.websfm.app, about 3–4 min after the push. Beside the deploy, not before it, the same push runs the browser
tests in Chromium (`browser-main`, about 8 min on three runners): a regression only they catch
marks that run red minutes after the push, while dev.websfm.app is already up. So before a
small push, run only the browser specs that touch the change
(`npx playwright test tests/browser/<spec> --project=chromium`), and the whole suite only for
a risky one (stores, project format, workers). The browser tests in all three browsers
(Chromium, Firefox and WebKit, about 20 min) run for a version tag, a pull request, by hand,
and every night at 02:00 UTC on a `main` with new commits (GitHub mails the owner when a run
fails). Run them before a release, so a failure shows before the tag exists:
**Actions ▸ Verify ▸ Run workflow** on `main` (or `gh workflow run verify.yml --ref
main`), or `npm run test:browser` locally. A tag whose browser tests fail does not
deploy.

A release with a new model or ONNX Runtime version needs its files in the R2 bucket first;
the deploy does not upload them, and stops when one is missing ([deployment.md](deployment.md#once-cloudflare-and-github),
step 4).

`npm run release` lists the `feat` / `fix` / `perf` commits since the last tag (add an entry for any
user-visible one it is missing first), then the hand-written documents (README.md,
ARCHITECTURE.md, docs/METHODS.md …) with how often each changed since that tag: read
them against the new `[Unreleased]` section in the dry run and fix what it made untrue
before you cut the release ([conventions](conventions.md#keep-the-documents-in-step)).
Then it moves `[Unreleased]` under the new version with
today's date, sets the version in `package.json` and `CITATION.cff`, commits and tags
`v<version>`.
Once websfm.app is live, the same CI run publishes the tag's GitHub release, with the
version's CHANGELOG section as its notes (`scripts/release-notes.mjs`). Users who return
after a deploy see a count of the new entries on **What's New**. A
test checks that `package.json`, `package-lock.json` and `CITATION.cff` name the newest
release in the changelog, and the tag's deploy refuses a tag that is not `v` + the version
in `package.json`.

Releases up to 0.4.0 were split after the fact, by the date each entry entered the
changelog; 0.2.0 holds everything from 0.1.0-beta.1 until the changelog began on
2026-10-12.
