# Headless pipeline bench

Runs the real app pipeline: ingest, then SIFT detection, then matching, then sparse
SfM. It runs on a folder of images in headless Chrome, with no clicking. It drives the
same Pinia stores, worker pool, WebGPU matcher and OPFS persistence as the UI. Each run
gets a fresh on-disk browser profile, deleted afterwards, so it starts from an empty OPFS.
The profile is on disk because an incognito context keeps OPFS and blobs in memory, and
a multi-GB dataset exhausts that.
A Firefox run's profile goes on a fast disk, `WEBSFM_BENCH_PROFILE_DIR` (default
`~/.cache/websfm-bench`), not beside its output: Firefox syncs every OPFS file to disk as it
closes it, about half a second a file on a spinning disk, which made a Firefox run on
`/data1` several times slower in import and detection than the same run on an SSD. A
config's own `profile` stays where it says: keep a Firefox one on an SSD too, or its times
are the disk's.

## What is where

| folder | holds |
|---|---|
| `cli.mjs` | `npm run bench`: the way to start any run ([Where runs go](#where-runs-go-npm-run-bench)) |
| `lib/` | what the runners share: the folders (`paths.mjs`), run records (`record.mjs`), how each tool runs a job (`jobs.mjs`), reference data (`reference.mjs`), slimming, the worker heap sampler |
| `websfm/` | the headless WebSfM run (`run-bench.mjs`) and its build config |
| `ref/` | the reference tools on a bench config: COLMAP, Metashape (and its Python), ODM |
| `score/` | scorers: cameras against a reference, ETH3D dense (ours and ETH3D's own evaluator), LiDAR, point classes |
| `prep/` | turning a downloaded dataset into bench reference data (EuroSDR, quarry, Mill19, Strecha) |
| `suites/` | sets of runs with their manifests: the scoreboard, the regression gate, BAL against Ceres |
| `checks/` | single checks the tests and docs call: the GPU depth and matching kernels, the texture lab |
| `hist/`, `synth/` | film blocks and synthetic satellite blocks: their setup, reference runs and scoring |
| `configs/` | bench configs (local, gitignored: they name local paths) |

Names: kebab-case for `.mjs`, snake_case for `.py`. A script made for one investigation
belongs with that investigation's notes, not here.

To try it without a dataset of your own, fetch the example (`npm run fetch:examples`)
and run the one committed config, which takes it from detection to the orthophoto:

```sh
node scripts/bench/websfm/run-bench.mjs --config scripts/bench/example-aukerman.json
```

```sh
node scripts/bench/websfm/run-bench.mjs --config scripts/bench/configs/sb-default.json
node scripts/bench/websfm/run-bench.mjs --images C:/data/set --limit 20 --detect '{"maxDim":3200}'
```

A run started this way writes to today's scratch folder, `exp/<date>-scratch/` under the
eval root (below; `bench-out/` on a machine without one):

| file | contents |
|---|---|
| `<name>-<time>.log` | every log line, debug included, in the dev console's export format |
| `<name>-<time>.json` | resolved settings and per-stage numbers: keypoints, pairs, accepted, inliers, cameras, points ≥3 views, seconds, and `positionCheck` (below) |
| `<name>-<time>.build/` | the frozen app build the run used (deleted when it ends, unless `keepBuild`) |

## Where runs go: `npm run bench`

On a machine with a bench disk, every run goes through one command, so it lands where it can
be found again with a record of what it ran on:

```sh
npm run bench -- exp puti-focal "Does the RTK-held focal move with the tie weights?"
npm run bench -- run websfm main-rtk-puti444 --exp puti-focal --label tie-w2 -- --recon '{"tieWeight":2}'
npm run bench -- run metashape main-rtk-puti444 --exp puti-focal      # same config, other tool
npm run bench -- run --job eth3d-office-colmap --exp kp-tiling        # a scoreboard job as it runs there
npm run bench -- scoreboard --only film                               # into results/<date>-<commit>
npm run bench -- gate                                                 # into exp/<date>-gate/<commit>
npm run bench -- ls puti                                              # runs, newest first
npm run bench -- clean                                                # what nothing cites
```

The eval root is `$WEBSFM_EVAL`, else `"eval"` in `scripts/bench/paths.local.json`
(gitignored: `{ "eval": "/data1/websfm_eval", "data": "/data1/websfm_testdata" }`), else
`bench-out/`. Under it (`paths.mjs`):

| folder | holds |
|---|---|
| `results/<name>/` | scoreboard runs, the only runs docs/BENCHMARKS.md and the paper cite (a release: `--name <version>`) |
| `ref/<tool>-<version>/` | reference-tool runs kept for reuse |
| `exp/<date>-<topic>/` | everything else: one folder per question, a `NOTE.md` (question, answer), one folder per run |
| `shared/` | inputs, masks, tools and caches several runs read |
| `archive/` | runs from before this layout, slimmed to their evidence |

- **`run`** starts a tool on a config exactly as the scoreboard does (`lib/jobs.mjs`: the same
  command lines, the same scorers), into `exp/<date>-<topic>/<label>/`. A rerun never
  overwrites (`<label>~2`). A config is a name in `configs/` or a path to a `.json`. Arguments
  after `--` go to the tool; for WebSfM they override the config's keys.
- **`record.json`** beside each run's results: the commit and whether `src/`, `crates/` or
  `scripts/` had changes, the tool's version, the config's hash, the photo set's fingerprint
  (names and sizes), the CPU and GPU, the WebGPU backend the run used (SwiftShader shows),
  start, time and exit code. Two numbers compare when their records agree.
- **Runs write only into `results/`, `ref/` and `exp/`.** An old config's `out` pointing
  anywhere else in the eval root is refused: drop the `out` key, or run it with `run … --exp`.
- **`clean`** lists `exp/` and `archive/` with their size and whether anything cites them
  (the repo, `dev/`, `publication/`, the configs). `clean --slim <folder> --yes` deletes a
  finished run's workspace (profiles, builds, photos, rasters, clouds, tool projects) and
  keeps its summaries, logs and notes.

## Config

A JSON file (`--config`), and/or flags with the same names. Flags win.
Configs live in `scripts/bench/configs/`, which is gitignored: they name datasets by
local path. An example, with RTK camera positions and GCP checkpoints from a Metashape
project:

```json
{
  "name": "puti-gcps",
  "images": "C:/data/aerial_images_with_gcps/Images",
  "sceneType": "aerial",
  "reference": {
    "cameras": "C:/data/aerial_images_with_gcps/Metadata/Cameras_WGS84.txt",
    "sigmaColumns": [8, 9, 10],
    "gcps": "C:/data/aerial_images_with_gcps/Metadata/GCPs_WGS84.txt",
    "leverArm": "C:/data/aerial_images_with_gcps/Metadata/GNSS_offset.txt",
    "metashape": "C:/data/aerial_images_with_gcps/Metashape/Project_aerial_GCPs.files",
    "importPoses": true
  },
  "match": { "strategy": "preselect", "preselectMethod": "position", "maxNeighbors": 20 },
  "variants": [
    { "label": "noPriors", "recon": { "posePriors": false } },
    { "label": "priors" }
  ]
}
```

`"browser": "firefox"` runs the same pipeline in Playwright's Firefox (headless, none of
Chrome's memory probes): the way to compare a stage's time between the two. Its WebGPU
reaches the real GPU headless too; `"gpu": false` turns it off.
Booleans go in a config file: on the command line `--gpu false` is the string "false".

`reference` fields: see `reference.mjs`. `importPoses` imports the camera file as poses
(with its standard deviations), which preselection needs. The run then reports
`checkpointCheck` per GCP as well as `positionCheck`.


- `images`: the dataset folder. `include` is a filename regex. `limit` keeps the first
  N files after sorting.
- `video`: one video file instead of `images`. Its frames are planned and extracted as
  **Import ▸ Video** does, with `videoImport` (the dialog's settings, over
  `VIDEO_IMPORT_DEFAULTS`: `mode`, `every`/`unit`, `overlap`, `maxFrames`,
  `minSharpness`, `format`, `jpegQuality`, `maxDim`). The `ingest` stage then reports
  the video's size, length and frame rate, the scan (samples, travel, blurry samples,
  gaps) and the frames extracted. Use H.264, VP9 or AV1: the bench runs Chrome.
  Pair it with `"match": { "strategy": "sequential" }`, the dialog's start for frames.
- `sceneType`: `object` or `aerial`.
- `detect`, `match`, `recon`: settings layered over the app's defaults, exactly as the
  modals do it. `preset` selects a preset delta (`low` / `high`). `detect`, `match`,
  `recon`, `depth`, `dense`, `dem`, `ortho`, `mesh`, `texture` and `decimate` run through
  the app's operation registry, as
  `websfm.run('run_detect', …)` does in the app: their keys are the settings `run detect`,
  `run match`, `run sparse`, `run depth`, `run dense`, `run dem`, `run ortho`, `run mesh`,
  `run texture` and `run decimate` take (**help run depth** in the console lists
  them; a blank field of the dialog is `"auto"` or `null`), and the run's log starts with
  the console line it ran. A key that is no setting but an internal tuning value
  (`match`: `bridgeVerifier` …; `recon`: `secondaryMinImages`, `baSolver: { "direct": true }`;
  `depth`: `coarseLong` …; `dense`: `consistencyPx` …; `mesh`: `holeAreaRatio` …) is set as
  Debug ▸ Flags sets `match.…`, `sfm.…`, `depth.…`, `fuse.…` or `mesh.…` for that stage only (`dem`, `ortho`, `texture` and
  `decimate` have no flags), and logged as a
  changed flag; a key that is neither fails the stage. `memBudgetBytes` and `useGpu` in
  these stages are Settings ▸ Compute for that stage (the memory limit, the GPU), as the app
  has them: in `dense` the limit is also what fusion's arrays in wasm memory may use, and
  `mesh`'s Texture step and `texture` texture with them. `texture` textures the main mesh
  (else the newest untextured one) and decimates it first with `decimateTo` (triangles), as
  the workflow block does; a `decimate` stage before it does not chain into it. `decimate`
  works on the main mesh; `targetTriangles` alone means `targetMode: "count"`. Both report the
  mesh digest. `dem` and `ortho` take the dialog's Frame: `crs`
  `auto` (the default) is the project CRS on a georeferenced project, as the dialog opens, so
  a config that compares frames names `crs`. `recon`'s experiment keys (`posePriors`, `leverArm`, `sensor`, `priorShift`
  … `gcpMarkSigma`, `demCheck`, `sensorKind`, `demHold`) change what the project holds for
  the run and are the bench's own. `match` without a `strategy` pairs as the app's
  Auto does (Preselect with camera positions, Sequential for video frames, Similar images
  above 200 photos, else Exhaustive): a config that compares runs names its `strategy`.
- `stages`: default `detect,match,recon`. Also `depth`, `dense`, `dem`, `ortho` and `mesh`
  (above; config keys of the same names; `mesh` reports a `digest` of its vertices and
  triangles, `depth` one of its maps). The ortho
  stage reports the ortho's quality figures (`stats`: sharpness in grey levels per cell,
  and the seam step between source images vs the step inside one image) and writes the
  ortho as `<out>.ortho.png` for side-by-sides. And `reopen`:
  reload the page (OPFS survives in the on-disk profile) and restore the project through
  the app's own open sequence, timed per store. After every stage an `== inventory` line
  prints what the page holds per item (keypoints, match tuples, clouds, depth maps) and
  its memory: the **V8 heap** and the ArrayBuffers apart (DevTools `Runtime.getHeapUsage`),
  plus `performance.memory`, which counts both together.
- `automask`: Masks ▸ Rules on every photo, as the dialog's Run does. Config `automask` =
  the keys of `AUTO_MASK_DEFAULTS` (`{ "object": "model" }` keeps only the object the sparse
  model's cameras look at; `existing` defaults to `replace`); the segmentation model is
  cached as the consent would. `exportMasks: true` writes each photo's mask to
  `<out>.masks/<photo>.png`. Depth maps use the masks, so `…,dense,automask,depth:masked,
  dense:masked` compares one sparse model's clouds without and with them.
- `gcpz`: GCP ▸ Fill Z (overwrite) and Check Z against the imported reference DEM
  (after an `importraster:<tag>` stage); the summary gives the fill counts and Check Z's
  mean / RMS / median / max |Δ|.
- `findgcps`: Reconstruct ▸ Find GCPs without the dialog. Config `findgcps` =
  `{ reference, band (a number, or "rgb" for the mean of bands 1–3), matcher (auto, disk,
  superpoint, sift), stable, dem, datum, demSigma, refSigma, holdout }` (rasters and the
  stable layer by name; `layers` and `importraster:<tag>` stages bring them in). It first
  removes the FG… points an earlier run added, and when the project has imported camera
  poses it fits a georeference from them as truth: `vsPoses` gives each candidate's
  distance from where that puts its own sparse point (median, p90, max, the mean
  offset, and the scatter about it).
- `gcpreport`: the GCPs' control and checkpoint residuals against the current georeference
  (the rows a `recon` stage reports as `gcpResiduals`), for a georeference that moved after
  the reconstruction (`coreg` with `applyTo: "georeference"`) or a reopened project.
- `tietracks`: every tie point of the computed sparse model in the project CRS with the
  photos that see it, to `<prefix>.tietracks.csv` (`E,N,H,views,photos`, the photos joined
  by `;`): for splitting tie points by which photos triangulated them. Needs a georeference.
- `coreg`: Tools ▸ Products ▸ Co-register DEM… on the main DEM. Config `coreg` =
  `{ reference, stable?, horizontal?, vertical?, tilt?, applyTo? }` (a reference DEM
  and a polygon layer by name; the steps default to COREG_DEFAULTS). With `applyTo:
  "dem"` the co-registered DEM becomes the main one, which `exportDem` writes; with
  `"georeference"`, put a `dem:…` stage after it.
- `ui:findgcps`: the same through the dialog itself. It opens Find GCPs, records the
  band and matcher it shows, picks `ui:findgcps.reference` (and `.matcher`), clicks
  Find candidates and waits for the result line; `<out>.ui-findgcps-{open,result}.png`.
- `procTrace: <seconds>` (Linux): the resident memory (VmRSS) of the bench's Chrome
  renderer processes every so often, and its peak (`procPeakGB` in the summary). Unlike
  `memTrace` it counts WebAssembly memory, where fusion keeps its accumulators.
- `profilePage: <stage>`: a CPU profile of the page's main thread during that stage, saved
  as `<out>.<stage>.page.cpuprofile` (the store's own work around the workers).
- `profileReopen: true`: a CPU profile of the `reopen` restore, saved as
  `<out>.reopen.cpuprofile` (load it in DevTools) with its top self-time functions on the
  console.
- Learned detectors: `detect: { "detector": "superpoint" }` (or `disk`) starts from that
  detector's defaults, as the modal does; `match: { "matcher": "lightglue" }` picks the
  LightGlue for it. The page puts the weights into Cache Storage itself (the consent
  dialog cannot be clicked headless), so the `.onnx` files must be in `public/models/`.
  SuperPoint's are not redistributable: copy your own `superpoint.onnx` there, and
  remove it before a release build (`check-release` refuses a build that contains it).
- `recon: { "sensorKind": "film" }` sets every sensor's kind before the run, as Sensors'
  *Treat as film* answer does, and prints `== filmGuess:` with what the guess saw.
- `variants`: `[{ label, match?, recon? }]`. Detection runs once; each variant then
  re-matches only when its match settings change, from no pairs (a variant never keeps the
  pairs of the one before), and always reconstructs. Use this for SfM-only experiments on
  identical inputs.
- `dev`: use the Vite dev server instead of a frozen build (faster to start). Any
  source edit then reloads the page mid-run.
- `build <dir>`: reuse an earlier snapshot. A run deletes the snapshot it built (`<out>.build`,
  about 0.5 GB) when it ends; `keepBuild: true` keeps it for a later `build`. `headed`: show the
  browser window.
- `recon.baSolver`: the bundle-adjustment linear-solver policy (`SFM_TUNING.baSolver`,
  merged key by key, so a variant names only what it changes), e.g. `{ "pcgMinN": 1e9 }`
  (Cholesky only), `{}` (the default: inexact PCG, 200 iterations, partial accepted),
  `{ "pcgRelTol": 1e-10, "pcgMaxIter": 2000, "pcgAcceptPartial": false }` (the exact solve)
  and `{ "pcgPreconditioner": "ic0" }` (block incomplete Cholesky).
  The result JSON carries `baSolver` (solves, CG iterations, fallbacks, BA seconds)
  and `timings`, and after a solve held to positions, GCPs or a DEM `precision`: the
  a posteriori precision and control check (`core/sfm/controlTest.js` precisionSummary,
  without the per-camera list), whose `groups.<kind>.sigma0` says whether a kind of
  observation (tie points, marks, GCPs, positions) is as accurate as declared.
- `recon.posePriors: false`: disable every camera pose for that run. That includes the
  EXIF GNSS positions the app imports automatically, which otherwise constrain bundle
  adjustment as camera priors. The recon result's `positionsInSolve` says which positions
  the solve held to: `EXIF`, `reference file` (`reference.importPoses`), both with their
  counts, or `none`. Metashape's and ODM's summaries carry the same field, and the
  scoreboard's full-pipeline table shows it as *positions in the solve*.
- `recon.priorShift: [dx, dy, dz]` (project units), `recon.priorNoise: [σx, σy, σz]`
  (project units, seeded per photo name), `recon.priorSigma` (m, or `[x, y, z]`) and
  `recon.priorDatum` (a vertical datum id): every camera position shifted and given its own
  noise, that accuracy and height datum for the run, then restored: drone GPS made from RTK
  positions. `positionCheck` still scores against the true positions.
- `recon.gcpSigma` (m) and `recon.gcpMarkSigma` (px): every GCP's accuracy and every GCP
  mark's, for the run, then restored: how hard the GCPs pull in the anchored adjustment
  (in `variants`, several weightings on one detect + match).
- `recon.demHold: { referenceId: 'last', sigma, stable }`: Georeference ▸ Hold to a reference
  DEM, `stable` a polygon layer by name (from a `layers` stage). `recon.demCheck: { raster,
  layer }` scores the ≥ 3-view sparse points, through the app's georeference, against that
  reference DEM inside the layer (median, NMAD, RMS of point − DEM): rock left out of the hold. The result's `appCameraCheck` scores the camera centres through the app's
  own georeference (pose fit, GCP fit or a DEM-held frame) against the true positions.

## Accuracy: `positionCheck`

When the images carry EXIF GNSS, each reconstruction is compared with it
(`core/eval/positionCheck.js`). The check fits the best 7-parameter similarity from the
SfM camera centres to the positions and reports the residuals in metres: RMS 3D, plus
horizontal and vertical median, p95 and max, and the five worst images. With RTK/PPK
positions this measures the model's **shape** error (doming, bending, scale drift), so a
change can be judged as more correct rather than merely larger. Run it with
`posePriors: false`. Otherwise bundle adjustment has already been pulled towards the same
positions, and the check is no longer independent.

## Accuracy: reference cameras (`camera-check.mjs`)

Without GNSS, a run's camera centres can be scored against a reference model in COLMAP's
`images.txt`: ETH3D's `dslr_calibration_undistorted` (ground truth) or a COLMAP model of
the same images. `node scripts/bench/score/camera-check.mjs <out>.json <images.txt | ETH3D scene>`
fits a similarity, drops cameras beyond 5× the median and prints the registered count,
the median / p90 / max centre error in reference units and the cameras that are off.

## Accuracy: LiDAR surface (`lidarCheck`)

With `reference.lidar` (`dir`, `crs`, `cell`, `flatRangeM`; see `lidar.mjs`), the strips
are decoded once and binned into a height grid, cached in the eval root's shared/cache folder. Each
reconstruction then exports its ≥3-view points in the `positionCheck` ENU frame, and the
runner maps them to the LiDAR CRS. Only cells whose LiDAR heights span ≤ `flatRangeM`
count, because on slopes, edges and vegetation the two sensors legitimately differ.

The camera GPS that defines the frame may be metres off, and ellipsoidal where the
LiDAR uses a national height datum. The check therefore fits a horizontal shift and a
vertical offset first, and reports only the shape that remains: `rmsM`, `medianAbsM`,
`p90AbsM`, `within10cm`, the block tilt (`tiltPer100m`) and the dome (`domeAtEdgeM`,
the quadratic term at the 95 % radius; positive means a bowl). The `dome*` fields
(`domeRmsM`, `domeWithin10cm`, …) are the same after the dome is removed as well.

After a `dense` stage the fused cloud is scored the same way (a ≤1 M-point stride
sample), under `stages.dense.lidarCheck`. Two fusions of one model share its dome, so
compare them on the `dome*` fields. A stage may carry a tag to repeat it with other
settings on the same inputs: `"stages": "…,depth,dense,dense:loose"` runs the dense
stage again with config key `dense:loose`.

## Accuracy: point classes (`classify-score.mjs`)

Classify Points against a labelled cloud, in Node with the app's own code: per-class
IoU, precision, recall and F1 (ground, building, vegetation as one class and per band,
other). The PLY needs x, y, z (z up), optional colour and an integer label property.

```bash
node scripts/bench/score/classify-score.mjs --ply OCCC_points.ply --preset stpls3d --out occc.json
node scripts/bench/score/classify-score.mjs --ply site.ply --label label --map '{"2":2,"6":6,"5":5}'
```

`--preset stpls3d` maps STPLS3D's labels onto LAS classes; other datasets take `--map`
(their label → LAS class; unnamed labels count as other above ground).

## More config keys

- `recursive: true`: walk sub-folders (a MicaSense SET splits captures into 000/001/…).
  The image name is the basename.
- `minGpsAlt`: drop images whose EXIF GPS altitude is below this, for example ground
  captures before takeoff.
- A variant's `recon.leverArm: true` sets `reference.leverArm` on every sensor
  (`gnssLeverArm`), so camera priors are treated as antenna positions. Without it the
  arm is used only to evaluate camera positions.
- `sensor: { focal, focalUnit, cx, cy, k1 … k6, p1, p2, distortionModel }` (top level)
  merges every sensor into one with that calibration right after ingest, before
  detection, so matching already sees it (a fisheye block needs this: its matches are
  verified in the pinhole frame).
- A variant's `recon.sensor: { focal, focalUnit, cx, cy, k1 … k6, p1, p2,
  distortionModel }` pins every sensor's calibration for that run, in sensor-table
  conventions: absolute pixel-centre `cx`/`cy` (Metashape's are offsets from the centre
  in pixel-edge coordinates: `W/2 + cx − ½`) and OpenCV `p1`/`p2` (Metashape's are
  swapped). A calibrated Brown model turns `'auto'` self-calibration off. A variant
  without it gets the EXIF-grouped sensor back.
- Worker heap: every recon stage prints `== worker heap <stage> ▸ <segment>` with the
  SfM worker's peak V8 heap (the ~4 GB per-isolate ceiling) and heap + ArrayBuffers
  (typed arrays and wasm memory, outside that ceiling), per segment of the solve. The
  segments close on the solver's `stage "…" took` and `memory mark "…"` debug lines;
  the numbers land in the result JSON as `workerHeap` (`lib/worker-heap.mjs`, Chrome DevTools
  Protocol, sampled every 250 ms, so a shorter spike can be missed).
- `maxOldSpaceMb`: raise V8's heap ceiling for the page and its workers
  (`--max-old-space-size`), so a run that would die at ~4 GB finishes and reports its
  real peak. Users cannot do this; use it only to measure.
- `dumpSfmInput: true`: save each recon's exact SfM worker payload as
  `<out>.<stage>.sfminput` (`tests/bench/sfmInputDump.js`). Node replays it bit for bit
  as a real-data golden scene (`WEBSFM_SFM_GOLDEN_INPUTS`, `src/core/sfm/sfmGolden.test.js`).
  The page writes it straight into a Blob, part by part, so it needs no second copy in
  the page heap (whose usage the sparse watchdog reads) and may pass 2 GB (PUTI at
  5,000 px: 2.3 GB). Node's `readFileSync` stops at 2 GiB: read a larger dump in chunks.
- `export:<tag>` stages run one export through the app's dialog dispatch, with config
  key `export:<tag>` = `{ kind, settings, cloud? }`. Each download is saved as
  `<out>.<tag>.<file>`. Besides the dialog kinds (`cloud`, `mesh`, `colmap`, `dem`,
  `ortho`, …), `keypoints` and `matches` produce the sidebar's JSON downloads, so two
  tags around a `reopen` can be compared with `cmp`.
- `togglepair`: exclude one accepted pair, then include it again, as the match list
  does. Reports the project's `matches/` files after each save; a toggle should only
  replace the `flags.bin`.
- An export spec may name the cloud: `{ kind, cloud, cloudName }` exports the cloud of
  that kind with that exact name (a derived or edited copy) instead of the computed one.
  For `kind: "tiles3d"` it selects that cloud or mesh first (3D Tiles writes the selection).
  `kind: "webPage"` puts the main orthophoto, DEM, mesh and dense cloud on the page; its
  `settings` may name others (`orthoId` …, `""` for none).
- `reseau[:tag]`: Tools ▸ Images ▾ ▸ Detect reseau on the block's sensor (settings from
  `cfg.reseau`, film size from the scans) and applies the 'reseau' calibration; with
  `reseauTruth: <truth.json>` (a `synth_sat.py --reseau-mm … --film-warp-um …` block) each
  image's fit is scored against the film truth in scan pixels (SAT-5: < 0.5 px).
- `reseauhalves`: Detect reseau ▸ Half frames: every `<frame>_a` / `_b` pair stitched
  into one frame through its reseau, GCP marks carried over, the halves removed; with
  `reseauTruth` each half's fit is scored as for `reseau`. Run `detect` etc. after it.
- `sensor`: applies the config's calibration again (`hist.intrinsics`, else `sensor`),
  e.g. after `reopen` on a project saved before the bench persisted it (2026-10-19).
- `georef`: Georeferencing ▸ Georeference, from GCPs or the camera positions, into the
  project CRS (top-level `crs`). Then `dem: { "crs": "project" }` builds in that CRS.
- `cloudtools`: Remove outliers and Estimate normals on the computed dense cloud, as
  their dialogs send them, split over the worker pool and on one worker; reports each
  run's seconds and point count, and the share of points whose two normals differ.
- `streamedtools`: on the last streamed cloud (an `importfile:` LAS too large to hold):
  Remove outliers and Classify ground with the dialogs' defaults, their tiles over the
  worker pool and on one worker (`{ "splits": [true, false] }`), reporting seconds,
  points and ground points; then Align to Reference of it (`"modes"` may leave out
  `icp`): moved by a known offset and aligned back onto a crop of itself, reporting
  the aligned cloud's leftover offset (`residual`).
- `meshtools`: TOOL-03 on the computed mesh: Clean → Decimate 25 % → Smooth 10 → Clean
  with every hole closed → Area & volume. Each step is a named copy (`TOOL03 cleaned`,
  `… decimated`, `… smoothed`, `… closed`) for `cloudName` exports. With
  `{ "decimateOnly": true }` it runs Decimate alone, split into blocks over the pool and
  on one worker (`"splits"`), on the computed mesh or else the last imported one.
- `importraster:<tag>`: Import ▸ Reference raster of `cfg[tag].path`, then the
  background display conversion. `verticalDatum` (`ellipsoidal`, `geoid:EGM96`,
  `geoid:EGM2008` …) and `verticalAccuracy` (m) declare what the GeoTIFF doesn't say,
  as the raster's Accuracy menu does (Copernicus: `geoid:EGM2008`).
  `reference.verticalDatum` declares the camera file's heights the same way. `rastersample:<tag>` samples the last reference DEM at
  `points` given in the project CRS (reports the raster-CRS point, z, and whether its
  plane was resident); `rasterstyle[:tag]` restyles the last raster with a new stretch.
- `aligncheck`: moves the computed dense cloud by a known transform, puts it back by
  3 point pairs (with pick offsets) and ICP onto the imported dense reference, then
  Distance to reference; reports the residual left per point.
- `mergeproject`: Import ▸ WebSfM Project from another project in the same kept `profile`
  (made by an earlier run, found by name) into the open one, with `mergeproject: { source,
  model: "merge" | "leave", align: "auto" | "photos" | "gcps" | "georef" }`; the merged
  model is then scored as a reconstruction (`positionCheck`, `checkpointCheck`, the app's
  GCP residuals). Two runs solve the halves (`name` each, the same `profile`), a third
  starts with `reopen` (`project`: the half to merge into) and runs `mergeproject`.
- `pool:<n>`: set the compute worker pool to n workers (Settings ▸ worker count; 0 =
  the default). It applies at once only while the pool is idle (`ok`); it is also
  stored, so `pool:1,reopen,depth:one,dense:one` repeats a run on one worker.
- `stallMinutes` (default 30): abort the run when no log line arrives for this long,
  or at once if the page crashes. A worker that dies of memory otherwise leaves the
  bench waiting forever. Each stage also logs the renderer heap before/after a GC.
- `reference.markOffsetsPx: [-0.5, 0.5]` re-scores the checkpoints at shifted mark
  conventions on the same model; `reference.excludeGcps` keeps known-bad GCPs out of
  the RMS (they are still listed). `reference.gcpOverrides: { "19": [lat, lon, h] }`
  replaces one GCP file line (GeoScan's 19 was never converted out of its source datum).
- `metashape-datum.py` (WSL Python + numpy, not part of a run) checks a reference set
  against Metashape's own adjusted block: the camera-vs-GCP datum, the antenna convention
  and a bench run's checkpoints per GCP. Usage is in its header.
- Swapping tie points and solvers with Metashape (dev/baselines.md ▸ B-decomp; usage in
  each header): `metashape_decomp.py` aligns with the bench's control (RTK σ, antenna, no
  GCP control), exports a project's calibration, cameras and valid tie points, and loads a
  replay's WebSfM tracks into a chunk for Optimize Cameras; `metashape-tiepoints.mjs`
  turns exported tie points into a `.sfminput` (optionally noisier or thinned);
  `metashape-decomp-score.mjs` scores either tool's cameras with the bench's own
  camera-position and checkpoint check; `metashape-decomp-ties.py` compares the tie points,
  the keypoint agreement by Metashape's key point size, and the two self-calibrated lenses
  as an image displacement (`lens`).

## Notes

- Images are fed in sorted filename order. The UI uses whatever order the file picker
  hands over, so pair order, and with it tie-breaks, can differ slightly from a manual
  run.
- Headless Chrome on this machine exposes the same WebGPU adapter as the desktop
  browser (NVIDIA Turing). The first GPU pair of each run is still validated against
  WASM, as in the app.
- One run at a time: runs share the GPU, and timings are only comparable when nothing
  else is loading the machine.

## Linux: reaching the GPU

Headless Chrome on Linux offers no WebGPU adapter, or only SwiftShader (software)
with `--enable-features=Vulkan`. Matching and depth maps then fall back to WASM with
one `GPU requested but … no adapter` warning, and a dense stage takes hours. So
`run-bench.mjs` runs headed with Vulkan on whenever there is a display (a desktop or
remote-desktop session), and stops if Chrome still comes up without the GPU. It is the
same as writing:

```json
{ "headed": true, "chromeArgs": ["--enable-unsafe-webgpu", "--enable-features=Vulkan", "--ignore-gpu-blocklist"] }
```

`"gpu": false` runs headless on the CPU (a CPU timing, or no display). Without a
display the run says so at the start and matches on the CPU.

Measured 2026-10-14 on the NVIDIA Turing box (driver on Chrome's GPU blocklist):
headless → SwiftShader whatever the flags; headed without `--ignore-gpu-blocklist` →
SwiftShader in workers; headed with all three flags → `nvidia / turing`. Check the
`backend = WebGPU (…)` log line: SwiftShader is slower than the WASM path.

`node scripts/bench/checks/gpu-match-check.mjs` checks that the WebGPU matcher agrees with
WASM on this machine (planted pairs, 64² to 9000²). It found the 2026-10 miscompile on
Vulkan/NVIDIA: the kernel's accumulator was zeroed only once, so every pair wider than
one 64-column tile came back with 0 matches and each run fell back to WASM after its
first validation (match.wgsl now zeroes it explicitly).
`--firefox` runs it in Firefox.

`node scripts/bench/checks/gpu-match-speed.mjs [--firefox] ['{"concurrency":32}' …]` times
the matcher under the app's load shape (subset-gate and full 10,000² calls from a worker,
a number in flight): calls a second and the mean time per call. Time a change to
`match.wgsl` in both browsers: Firefox's compiler ran the old 4×4 local-array tile ~6×
slower than Chrome, and Firefox answers each GPU read on a 100 ms tick, so there the
number of calls in flight (`MATCH_TUNING.gpuPairsInFlight`) sets the pace.

`node scripts/bench/checks/gpu-depth-check.mjs` runs the PatchMatch kernel on this machine's GPU
against the synthetic cases both kernels are held to (`tests/bench/patchmatchCases.js`):
depth against the truth, and its cost against the Rust cost (`--swiftshader` for the
software adapter the nightly suite uses).

## Texture lab

`checks/texture-lab.mjs` reruns the mesh texture in Node on a real project, about 30 s per run
instead of a browser pipeline run per change. The `texturedump` stage writes its inputs
(the newest untextured mesh and every registered camera with its frame model) next to
the run:

```sh
node scripts/bench/websfm/run-bench.mjs --config … # stages …,mesh,decimate,texturedump
node scripts/bench/checks/texture-lab.mjs --dump <out> --out /tmp/lab [--opts '{"smoothness":1}'] [--pages] [--glb lab.glb]
```

Photos are read from the dataset folder and decoded with ffmpeg (cached under `--out`);
lens, self-cal and film maps are built as the worker builds them, and masks are not
applied. It prints the run summary, including `seams` (the mean colour step across seams,
in levels, the figure the T4 work was measured with); `--pages` writes the atlas pages
and `--glb` the textured mesh. The `meshexport` stage exports the browser's own textured
mesh as GLB and OBJ.

## The scoreboard (`scoreboard.mjs`)

The comparison tables of [docs/BENCHMARKS.md](../../docs/BENCHMARKS.md) come from one
manifest, `scoreboard.json`. It lists each table's jobs: a tool (`websfm`, `metashape`,
`metashape-hist`, `metashape-dense`, `colmap`, `colmap-hist`, `odm`), the bench config by
name, and any extra arguments.
`scoreboard.mjs` runs every job, one after another, into `results/<date>-<commit>/` (or
`--name <name>`; `npm run bench -- scoreboard …` is the same), each job with its `record.json`. It scores each
tool's summary in the same terms and writes the tables to `scoreboard.md`, with the config
named in each row:

```sh
node scripts/bench/suites/scoreboard.mjs --only film --dry-run       # the commands it would run
node scripts/bench/suites/scoreboard.mjs --name 1.0 --repeat 3 --heldout --pack   # a release run
node scripts/bench/suites/scoreboard.mjs --out <dir> --tabulate      # tables again, no runs
```

A job whose summary is already in its folder is skipped, so a run that stopped resumes
where it left off. The configs used are copied to `<out>/configs/`. `--pack` bundles them
with the logs and summaries into `<out>.tar.gz`, without the photos, models or rasters.
That archive is the release asset for that benchmark date. A job with `truth` is scored by
`camera-check.mjs` (an ETH3D scene folder or a COLMAP `images.txt`), one with `eth3d` by
`eth3d_score.py` (our reimplementation, `f1`) and by ETH3D's own evaluator through
`eth3d_official.py` (`f1Official`; the C++ program is built outside the repo, as its header
says, at `/data1/websfm_eval/shared/tools/` on the bench machine). A scoring step whose result file
is missing runs even when the job's summary is there, so a new scorer reaches an old run
without rerunning the tools.

**Publishing a run.** `scripts/bench/published.json` names the run docs/BENCHMARKS.md is made
from (and any earlier folders that count as more runs of some tools' jobs). `npm run bench --
publish` scores every job with `scoreOf` and `aggregateRuns` (the median of the sound runs; a
run more than ten times off the others counts as failed and is reported), writes the scores to
`docs/benchmarks.json` and the tables between BENCHMARKS.md's `<!-- table:<id> -->` markers;
`npm run docs:readme` then writes the README's results table from those tables, and the
paper's `make-tables.mjs --published` reads the same pin. `lib/bench-tables.test.mjs` fails
when BENCHMARKS.md's tables differ from the data, so a number is changed by publishing a run,
never by hand.

**Reference runs are reused.** COLMAP, Metashape and ODM do not change when WebSfM does,
so a scoreboard run takes a reference job's result from `ref/<tool>-<version>/` when nothing
that decides it changed: the tool's version (ODM: its image digest), the config without
`out`, `port` and other keys that only say where a run writes, the photo set, the job's
arguments and scorers, and our runner's revision (`RUNNER_REV` in `lib/refstore.mjs`: bump
it when a runner change alters what it does for a config it already ran). The job's folder
then holds hard links to the stored evidence and a `record.json` with `reusedFrom`; a fresh
reference run is stored for the next time. `--no-reuse` runs every job again.

**Fair terms.** Every tool starts from what the photos lack in the same way: a config's
`sensor` (a dataset's own calibration) is every tool's initial calibration, each refining it
as it does by default; positions in the solve carry the same per-photo accuracies (the
reference file's, or the RTK accuracies in the photos' XMP, which WebSfM reads too); pairing
by position is mirrored in COLMAP and Metashape; WebSfM's time includes copying the photos
into the browser.

**Held-out tables** (`"heldout": true`: Strecha's six multi-view sets, and since 2026-11-22
the KH-9 mapping camera block of Iceland 1980, `film-heldout`) run only with
`--heldout`, in the scoreboard run of a release. Their sets are never used to choose a
default or tune a method, so their numbers show how WebSfM does on data nobody fitted it
to. Don't run them while developing. If a change is ever made because of one, say so in
the CHANGELOG: the set is then no longer held out. Their reference cameras come from
`strecha-prep.mjs` (Strecha's `.camera` files as COLMAP `images.txt`). The KH-9 block runs
from `/data1/websfm_eval/shared/inputs/il_kh9mc_q` (HistoriX's scans at a quarter of their size).

**Repeats.** `--repeat 3` runs each WebSfM job three times (`<job id>~2`, `~3`), and the
table gives the median of each number with every run's cell beside it in brackets: a run
varies with thread timing and the GPU's summation order, most on a knife-edge block. The
release run uses it; the other tools run once (their versions are pinned).

## The regression gate (`gate.mjs`, `npm run gate`)

One block of each kind (`gate.json`: the six ETH3D scenes, South Building, the example
drone set, Casa Grande film scans) through detection, matching and the sparse model, held
to `gate-baseline.json`. Run it for every change to detection, matching, verification or
SfM, and quote its table in the commit; about 15 minutes on the GPU.

```sh
npm run gate                                  # every set; exit 1 on a failure
node scripts/bench/suites/gate.mjs --only eth3d-office,south-building
node scripts/bench/suites/gate.mjs --write-baseline --dump   # new baseline + fresh SfM inputs
npm run gate:sfm                              # SfM only, on the CPU, from the saved inputs
```

- **Fails** on a camera lost, more cameras off the reference, a median camera error over
  1.25× the baseline, or a different photo count. **Warns** on points seen in three or more
  photos under 0.9× the baseline, a run over 1.5× as long, or more photos registered near
  the correspondence floor.
- A full run records `<sha> clean|dirty pass|FAIL` in `.git/websfm-gate.log`; the
  pre-push hook (`npm run hooks` enables `.githooks/`) warns when a push carries changes to
  the gated folders that no clean passing run covers. It never blocks.
- `gate:sfm` replays each set's saved SfM input (`--dump` writes them to `dumpDir`) in Node:
  a change under `src/core/sfm` is judged in minutes without the GPU. It replays each input
  a second time with the pairs in reverse order and warns (KNIFE EDGE) when the camera
  count changes: a set where any small change can cost cameras.
- A new baseline (`--write-baseline`) needs a clean tree and every set, and goes with
  `--dump` so the CPU gate's inputs match it. Say in the commit why the numbers moved.
- The held-out sets (the scoreboard's `heldout` tables) are never in the gate.

## Historical blocks (`hist`)

`hist/` scores film and satellite frame blocks (the HistoriX benchmark layout:
`preprocessed_images/`, `image_mask.tif`, `gcp.csv`, `camera_model_intrinsics.csv`,
reference DEMs) the same way for WebSfM, COLMAP and Metashape:

- config key `hist` (`hist/hist-setup.mjs`): the certificate focal + scan pitch on one
  sensor, the static mask on every image (or `hist.masks`, a folder of per-image masks
  imported through Masks ▸ Import folder), GCPs as control with every Nth as a
  checkpoint, and after the `dem` stage the DEM as `<out>.dem.tif`, scored against
  `hist.refDem`. The recon result carries `gcpResiduals` (control / checkpoint RMS in
  the CRS). Set `crs` to the GCPs' projected CRS and `dem: { "crs": "project" }`.
- `hist/colmap_hist.py`: COLMAP defaults (one camera, certificate focal as the prior),
  GCP similarity with leave-one-out checkpoints, PatchMatch, fusion, DEM.
- `hist/metashape_hist.py`: Metashape defaults (High), the same GCP split, depth maps,
  DEM.
- `hist/score_dem.py`: DEM − reference over their overlap on the reference grid
  (bilinear), mean / median / std / RMSE / NMAD — the protocol of the earlier
  Metashape evaluation (`historic_sfm` ▸ dem_diff.json), reproduced to the cell count.

Python scripts need an interpreter with rasterio (+ Metashape for the last); the
`hist_env3` conda env has both.

## Fiducial detection against reference marks (`fiducials/`)

`node scripts/bench/fiducials/eval.mjs <sets.json> [out.json] [--cache <dir>]` runs Detect
Fiducials' Generic detection (core/sfm/fiducialAuto.js, then fiducialFlight.js, the same
steps the store runs) on raw scans in Node and scores every mark against a reference
CSV: good (≤ 5 px), near (≤ 20 px), wrong (accepted, further off) or missing, for the
first pass alone and after the flight stage. `sets.json` is a list of `{ name, csv:
[reference CSVs], images: [scans], positions }`, one set per flight (one camera); a
reference CSV is the HistoriX / hist_sfm2 layout (`image_id`, `corner_top_left_x` …
`midside_left_y`, pixel-edge positions). `--cache` keeps each scan's first pass for
quicker reruns of the flight stage (delete it after a change to fiducialAuto.js). Single-
threaded: ~30 s a 10,000 px scan for the first pass, plus reading it. Reference sets with
printed marks: Casa Grande raw 1978 (corners + sides), 1971 and 1990 (corners), Iceland
raw 1980 (corners); the TMA marks of `tma/*/fiducials.csv` are constructed from the frame
edges (hist_sfm2), so Generic marks don't apply there.

## Synthetic satellite blocks (`synth/`)

`synth/synth_sat.py` renders a strip of frame-camera scans of a fractal terrain on the
WGS84 ellipsoid (default: the KH-9 mapping camera, 304.8 mm over 46 × 23 cm film from
170 km, 70 % forward overlap) and writes them in the `hist` layout with the truth beside
them: `images/`, `camera_model_intrinsics.csv`, `gcp.csv`, `truth_dem.tif` (ellipsoidal
heights in the projected CRS), `truth.json` (poses, GSD) and a ready `bench.json`.
Rays are intersected with the terrain in ECEF, so Earth curvature is in the images.

    python synth/synth_sat.py <out> --pitch-mm 0.112    # 6 × 4107×2054, ~2 min
    python synth/synth_sat.py <out> --pitch-mm 0.028    # 6 × 16k×8k (¼ of KH-9 native)
    python synth/synth_sat.py <out> --pitch-mm 0.028 --frames 4 --reseau-mm 10 \
        --film-warp-um 100 --scan-rot-deg 0.3 --scan-shift-px 40   # SAT-5: reseau + deformed film

`exportCloudsProject: true` in a config writes the sparse (with view counts) and dense
clouds in the project CRS after recon / dense (`<out>.sparse.project.bin`, Float64), and
`synth/score_points.py <truth_dem.tif> <bins…>` scores their heights against the truth.
`hist/residual_trend.py <run.json> <truth.json | gcp.csv>` fits each recon stage's GCP
residuals against distance from the block centre (a bowl shows as dU ~ r², SAT-6).
Run both with the hist_env3 interpreter.

**Rerunning products on a kept project.** `profile: <dir>` keeps the browser profile (and
so its OPFS) in that folder instead of deleting it after the run. A later config with the
same `profile` whose `stages` start with `reopen` skips the image import and restores the
newest project (or the one named by `project`), so ortho or DEM variants rerun without
detection, matching or dense. Product stages take a settings suffix: `ortho:gm` reads the
settings object under the `"ortho:gm"` key. `exportOrthoCog: true` also writes each
ortho's full-resolution COG next to the summary (`<out>.<label>.ortho.tif`), for crops.

## Bundle adjustment against Ceres (`bal/`)

`node scripts/bench/suites/bal/run.mjs` solves the BAL problems (Bundle Adjustment in the Large,
grail.cs.washington.edu/projects/bal: 98 real photo collections with their tie points and
starting cameras, 16–13,682 cameras, 11 GB unpacked) with the crate's bundle adjustment
(`crates/reconstruction/examples/bal.rs`, the app's solver policy) and with Ceres 2.2
(`bal/ceres_bal.cc`, SPARSE_SCHUR), on the same objective and start, and compares the final
costs. It builds both, appends one JSON line per run to `<out>/results.jsonl` and resumes
from it; `--summary` prints the table. The whole set takes a night (the largest "final"
problems hours each); `--max-obs N` or `--only venice` take a part. Ceres comes from a
conda env with Ceres, glog, gflags and Eigen (`CERES_PREFIX`, default the colmap_env).

`final_cost` of a websfm run is the solver's own f64 cost; `mapping_ok` says BAL's formula,
applied to the start as passed, gives the solver's initial cost (the frame mapping holds).
The crate takes and returns the state in f64; `BAL_F32_START=1 bal …` rounds the start to
f32 first, as the crate took it before (rows before 2026-11-20). `cholesky`,
`implicit` and `pcg_iters` say which linear solve ran: past the memory budget (3 GiB of
predicted peak, bundle/solve.rs `direct_bytes`) it is PCG on the implicit reduced system.
`peak_alloc_mb` is the most the solve allocated (a counting allocator). By hand:
`bal <problem.txt> implicit` forces the implicit solve, `BAL_MEMORY_MB=<n>` sets the
budget, and `ceres_bal <problem.txt> 100 20 iterative_schur` is Ceres' counterpart.

`BAL_F32_START=1` gives Ceres the f32-rounded start the crate used to see (on Ladybug that
alone moves Ceres' result by several percent), and `BAL_TRACE=1` prints its per-iteration
progress: `BAL_F32_START=1 BAL_TRACE=1 <out>/ceres_bal <problem.txt> 100 20`.
