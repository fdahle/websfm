# Notes for AI coding agents

WebSfM is a browser photogrammetry app: Vue 3 + Pinia UI, a web-worker pool, and
Rust compiled to WebAssembly. Read these before changing code:

- [ARCHITECTURE.md](ARCHITECTURE.md): the layers, and which files a change touches.
- [CONTRIBUTING.md](CONTRIBUTING.md): what a pull request needs.
- [docs/conventions.md](docs/conventions.md): the rules a change follows, including
  **Keep the in-app help in step**, which applies to every change to a setting,
  operation or user-visible feature.
- [docs/METHODS.md](docs/METHODS.md): the algorithms, when a change touches the maths.

Rules that are easy to miss:

- `src/core/` is pure: no Vue, Pinia, OPFS or DOM. Plain data in, plain data out.
- User-facing defaults live in `src/core/defaults.user.js`, internal tuning in
  `src/core/tuning.js`; nothing else hard-codes them. Fixed facts several modules
  share (the WGS84 ellipsoid, the NMAD factor) are defined once in
  `src/core/constants.js`.
- After a change under `crates/`, run `npm run build:wasm` and commit `src/wasm/`
  with it (it also rewrites the crate list of the third-party notices).
- A new source file starts with the notice `npm run notices` puts there; a file of someone
  else's goes on that script's `NOT_OURS` list instead.
- Third-party code, tables, models or data taken in by hand get an entry in
  `src/core/help/licenses.js`, their license text under `licenses/` and a line in
  [THIRD_PARTY.md](THIRD_PARTY.md). npm packages and crates are listed by the build
  ([docs/conventions.md](docs/conventions.md) ▸ *Third-party code and data*).
- Use every core for heavy CPU work. Spread independent items (images, pairs, maps,
  blocks) over the worker pool (`POOL_SIZE`, `worker:` pins a call; split as in
  `core/dense/depthSplit.js`, each worker with its share of the memory budget), or run
  inner loops on the threaded WASM build (rayon, `src/wasm/reconstruction-mt`). One
  worker is right only where it is measured to be faster (a GPU path; fusion, which is
  bound by reads): say so in a comment. Log how many workers a run used.
- A dialog that runs a processing step (Reconstruct, and every Tools dialog with
  settings and a Run button) shows its settings as numbered `SettingsStep`s in run
  order, each listed once as a group (its header with a short fact opens it; its
  advanced fields in `#tuning` show with Show advanced settings), effects from
  `src/core/stepEffects/` in two lengths
  ([docs/conventions.md](docs/conventions.md) ▸ *Dialogs of a processing step*).
- A disabled control has a `title` saying why, in the user's terms
  ([docs/conventions.md](docs/conventions.md) ▸ *Disabled controls say why*; a unit test checks).
- UI text goes through the catalogues in `src/core/i18n/<lang>/`: `t('area.key')` in a
  template, `msg('area.key', params)` returned from core and workers, never an English
  sentence built in code. Every component is checked
  ([docs/conventions.md](docs/conventions.md) ▸ *Text in the UI*).
- Keyboard shortcuts live in `src/core/help/shortcuts.js`: a handler tests
  `matches(e, id)` and a tooltip shows `keyLabel(id)`; never compare `e.key` or type
  "(Ctrl+Z)" by hand ([docs/conventions.md](docs/conventions.md) ▸ *Keep the in-app help in
  step*, item 4).
- Console log lines follow [docs/conventions.md](docs/conventions.md) ▸ *The console*: a source
  from `src/core/logRules.js` (never a new word at the call), a level by what the user
  should do (`debug` per item, `info` the record with every auto-chosen value and its
  inputs, one `success` closing line written by the store that started the run, never
  by core or a worker, `warn` went on, `error` failed), numbers with
  `toLocaleString('en')`. A hand edit logs on the `activity` channel with the
  `command` that makes it. `src/core/logRules.test.js` checks all of it.
- Everything the mouse does can be typed: a new ribbon command is a console command by
  itself; a new processing step gets an automated workflow block (then it is a `run`
  stage with `key=value` settings); a new hand edit gets an entry in
  `core/help/consoleEdits.js` and its store call in `composables/useConsoleEnv.js`. Both
  become operations in the registry (`src/core/operations.js`, what scripts, browser
  agents and the assistant call) by themselves; never write one there by hand.
- A change that makes README.md, ARCHITECTURE.md or a hand-written `docs/*.md` untrue
  (a feature area, a browser's support, a folder, a script, a check passed) updates it
  in the same commit; before a release, read the documents `npm run release -- --dry-run`
  lists ([docs/conventions.md](docs/conventions.md) ▸ *Keep the documents in step*).
- A user-visible change gets a CHANGELOG.md entry under `[Unreleased]`: a bold
  headline, then one sentence in user terms, then any detail in general terms (Other ▸
  What's New shows the first two alone). It is public text (below): the measurements go
  in the commit message, docs/BENCHMARKS.md and, for the maintainer, under the same headline
  in `dev/changelog-evidence.md` (private, not in the repo). Never edit a released section or the version
  by hand; `npm run release` cuts a release.
- A saved project opens in every later version ([docs/project-format.md](docs/project-format.md)).
  A field added with a safe default changes nothing. Any other change to a saved
  document raises `PROJECT_FORMAT_VERSION` (`src/core/projectFormat.js`), adds its step
  to `FORMAT_MIGRATIONS` (`src/core/formatMigrations.js`) with a unit test, and commits
  a new fixture (`node scripts/fixtures/make-project-fixture.mjs <dir>`), all in one
  commit. `PROJECT_FORMAT_MIN` rises only at a release.
- A change to detection, matching, verification or SfM (`crates/sift`, `crates/matching`,
  `crates/reconstruction`, `src/core/features/`, `src/core/sfm/`, `src/stores/matching/`,
  or their sections of `tuning.js` and `defaults.user.js`) runs the regression gate before
  it is called done: `npm run gate:sfm` (CPU, ~10 min) for SfM alone, `npm run gate`
  (GPU, ~15 min, one block of each kind: close range, indoor, drone, film) for anything
  that changes what matching produces. Give the gate's table in the commit message. A
  synthetic test or a run on one kind of block is not evidence that nothing else broke
  ([docs/conventions.md](docs/conventions.md) ▸ *An option or not*).
- Bench runs (WebSfM, COLMAP, Metashape, ODM) start with `npm run bench`: it puts each
  run in `exp/<date>-<topic>/` or `results/` with a `record.json` of what it ran on
  ([scripts/bench/README.md](scripts/bench/README.md) ▸ *Where runs go*).
- Pushing deploys: `main` goes to dev.websfm.app, the `experimental` branch to
  experimental.websfm.app, a `v*` tag to websfm.app and its pinned copy at
  websfm.app/v/<version>/ (CI ▸ `deploy`). Don't push, and never push a tag, unless asked.
- Write UI text and help for the users: people who know photogrammetry from Metashape,
  COLMAP or ODM, not the maintainers. Say what a setting does and when to change it,
  briefly, in their terms. Use the names in [docs/terms.md](docs/terms.md)
  ([docs/conventions.md](docs/conventions.md) ▸ *Names*).
- Text the public reads stays generic: the app (guide, glossary, catalogues, tuning help),
  CHANGELOG.md (What's New shows it), README.md outside its results, docs/METHODS.md,
  docs/features.md. It never names a test
  dataset or a camera block we ran ("on PUTI", "Casa Grande 1978"), a run or baseline ID, a
  date, a version's history ("before 0.9 …", "until 2026-11-27 the ticks were never sent")
  or a before-and-after number. Say the reason in general terms ("over a flat nadir block
  the focal trades with the flying height"); a synthetic unit test may be named, except in
  the CHANGELOG. The app and the CHANGELOG name no file or function; METHODS.md may, as
  pointers. The evidence goes in the commit message and docs/BENCHMARKS.md, which, with
  README's results table and `scripts/bench/`, are the exceptions ([docs/conventions.md](docs/conventions.md) ▸ *Keep
  the in-app help in step*).
- The name is **WebSfM** in anything people read (UI text, messages, docs, help).
  Lowercase `websfm` stays only in identifiers: URLs, the repo and npm package, the
  `.websfm` extension, storage, cache and lock keys, file names.
- Run `npm run check` (format check, typecheck with ESLint, unit tests) before calling a
  change done.
- In the final summary, say which help files (`src/guide/`, `src/glossary/`) were
  updated, or that none needed it.
