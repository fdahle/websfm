# The project format

A WebSfM project is a folder: in the browser's Origin Private File System, in a folder
on disk the user picked, or zipped as a `.websfm` file (the same layout with a
`manifest.json` in front). This page lists what the folder holds, and the rule for
changing any of it.

## Changing the format

A project saved by WebSfM opens in every later version. `project.json` records the
format it was saved in (`formatVersion`, [`src/core/projectFormat.js`](../src/core/projectFormat.js)).

- **An added field** whose absence has a safe meaning (an older project simply lacks
  it) changes no version: the code that reads it supplies the default
  (`data.scaleFit ?? null`).
- **Any other change** that older projects cannot satisfy (a field renamed or moved, a
  new structure, a value whose meaning changed, a file moved) raises
  `PROJECT_FORMAT_VERSION` and adds, in the same commit, a step to
  `FORMAT_MIGRATIONS` in [`src/core/formatMigrations.js`](../src/core/formatMigrations.js)
  that turns the old documents into the new ones. The step is pure (JSON in, JSON
  out) and has a unit test. When the app opens an older project, it migrates the
  project in its own storage before anything reads it, keeps a copy of each document
  it rewrites (`<name>.v<n>.bak`), and logs one line per step.
- **A binary file** (keypoints, depth planes, cloud sidecars, octrees, rasters) is
  never rewritten by a migration. A change to one either reads both layouts, or its
  migration step drops the product's record, so the product is computed again.
- **Then make the new fixture:** `node scripts/fixtures/make-project-fixture.mjs <work
  dir>` saves a small project in the new format under
  `tests/fixtures/projects/v<n>/`. Commit it, and keep the older ones:
  [`tests/browser/project-format.spec.js`](../tests/browser/project-format.spec.js)
  opens every one of them and checks that it holds what it held when it was saved.
- `PROJECT_FORMAT_MIN` rises only at a release, which says so in the CHANGELOG; a
  project older than that is refused with a message, and its fixture is deleted.

A unit test fails when `FORMAT_MIGRATIONS` has no step for a version between
`PROJECT_FORMAT_MIN` and `PROJECT_FORMAT_VERSION`, and the browser test fails when no
fixture of the current version exists.

**Newer versions, the other way round.** An older version never opens a project that
a newer one has opened, whatever its format: it writes its documents from what it
knows, so saving would drop what the newer one added. Opening a project stamps
`newestAppVersion` in `project.json` (only ever raised), and `projectFormatProblem`
refuses a project whose stamp is newer than the running version. This matters for the
pinned copies of old releases at `/v/<version>/`, which share the projects of the
newest one ([deployment.md ▸ Pinned versions](deployment.md#pinned-versions)).

## What a project folder holds

From format version 3 the folder's top holds only `project.json` and folders
([`projectLayout.js`](../src/core/projectLayout.js)): `data/` for the small documents of
user data, `reconstruction/` for the model, `internal/` for what WebSfM keeps for itself,
beside the folders of images, features, matches and products. Version 2 and earlier had
the documents, the reconstruction's binary files, `dialogs.json`, `log.ndjson`, `runs/`
and the migration's files at the top; the migration of version 2 moves the documents,
and the binary files are read from either place and moved by the next save.

"Recompute" says what is lost when the file is missing: *cheap* files are rebuilt on
open or on demand, *a run* means the user has to run that step again, and *user data*
cannot be recomputed at all.

| Path | Written by | Contents | Recompute |
| --- | --- | --- | --- |
| `project.json` | `useImagesStore`, `useProjectsStore` | name, scene type, CRS (and fetched CRS definitions), the image list with each image's metadata and status (with the fiducial marks Detect Fiducials left to review, `fiducialDrafts`; absent: none; and its `note`, absent: none), image groups, `formatVersion`, `newestAppVersion` | user data |
| `data/sensors.json` | `useSensorsStore` | cameras: size, pixel size, focal length, principal point, distortion, fiducial or reseau calibration | user data |
| `images/<uuid>` | `useImagesStore` (ingest) | the original photos, as imported | user data |
| `images/index.csv` | `useImagesStore` (with `project.json`, and on open) | which file under `images/` is which photo: `file,name,original_name` ([`imageIndex.js`](../src/core/io/imageIndex.js)); for people browsing the folder, never read back | cheap |
| `masks/<uuid>.png` | `useImagesStore` (masks) | image masks: the mask every run reads | user data, or a run (Masks) |
| `masks/<uuid>.base.png`, `<uuid>.paint.png` | `useImagesStore` (masks) | a photo painted by hand: the base its rules and files made, and the painting on top (red masked, green kept by hand; [`mask.js`](../src/core/mask.js) ▸ Layers). Only for a photo whose image record has `maskPaint` (and `maskBase` for a base); absent: the mask is all base, as in projects from before | user data |
| `images-derived/` | `useImagesStore` (thumbnails) | thumbnails and transcoded previews | cheap |
| `keypoints/<uuid>.bin`, `keypoint_colors/`, `descriptors/` | `useImagesStore` (detection) | features per image; descriptors as `<uuid>.u8` (SIFT: RootSIFT × 512 in one byte a value, COLMAP's encoding, written since the release after 0.8.0) or `<uuid>.bin` (Float32: the learned detectors', and SIFT detected before then); the file name says which, both are read ([`opfs/features.js`](../src/utils/opfs/features.js)) | a run (Detect) |
| `matches/matches.json` + `.bin` sidecars | `useMatchesStore` | every pair's matches, fundamental matrix, counts, flags, H/F ratio and what the subset gate stopped (the last two optional: older documents lack them), as one packed document ([`matchStorage.js`](../src/core/features/matchStorage.js)); a version-1 project may hold one `<idA>--<idB>.json` per pair instead, which is no longer read: the project opens without matches and the log says to match again | a run (Match) |
| `reconstruction/reconstruction.json` + `.bin` sidecars | `useReconstructionStore` (persistence) | the clouds and meshes (sparse, dense, imported, edited) with cameras, tracks, colours, normals, texture; each sparse cloud's own `calibration` (the lens and film frame its cameras were solved in, from format 4; [`displayFrame.js`](../src/core/sfm/displayFrame.js) calibrationSnapshot; with each photo's atmospheric refraction warp in `refraction`, absent: none) and, after a Hold to a reference DEM placed by camera positions, its `heldFrame` (absent: the georeference is fitted as before); its `pairCheck`, the pairs scored against it by the Sparse Model run (a header in the document, the columns in a `pairCheck` sidecar; [`pairAgreement.js`](../src/core/sfm/pairAgreement.js); absent: not checked); each cloud's `note` (absent: none); georeference, run summaries ([`opfs/reconstruction.js`](../src/utils/opfs/reconstruction.js) lists the sidecars) | a run (Sparse, Dense, Mesh) or user data (imports, edits) |
| `lod/<name>.lod`, `.hier`, `.copc.laz` | `useReconstructionStore` (cloudLod) | level-of-detail octrees of big clouds; an imported COPC file | a run, or user data (a streamed import's only copy) |
| `depthmaps/index.json`, `<uuid>.{depth,cost,nrm,rgb}.bin`, `<uuid>.png` | `useReconstructionStore` (dense) | depth maps and their previews ([`opfs/depth.js`](../src/utils/opfs/depth.js); `nrm` octahedral Int16, or Float32 in maps saved before 2026-12, both read); the index's `mapsKey` and `cameraKeys` say which maps a later run may keep, and each map's `sources` the photos it was matched against (absent: kept only when no camera changed) ([`depthReuse.js`](../src/core/dense/depthReuse.js); an index without them keeps none) | a run (Depth Maps) |
| `products/<stem>.json` + `.bin` sidecars | `useReconstructionStore` (products) | DEMs and orthophotos: grid, geotransform, CRS, rasters, COGs, previews, `note` (absent: none), an orthophoto's `sourceIndex` with its `sourceLabels` sidecar, the photo of each coarse cell (absent: none, an Average blend or an older ortho) ([`opfs/products.js`](../src/utils/opfs/products.js)) | a run (DEM, Orthophoto) |
| `external/index.json`, `<id>.{bin,cog,src}` | `useExternalStore` | imported reference rasters (DEMs, orthophotos), reflectance maps (`origin: 'reflectance'`, with `bandNames`), and their display planes | user data (the import) |
| `preview.jpg` | `useProjectPreview` | a small picture of the 3D view, for the project list; absent: none shown | cheap |
| `internal/dialogs.json` | `useDialogSettings` | each Reconstruct dialog's last-run settings, as differences from its defaults | cheap (the defaults) |
| `data/gcps.json` | `useGcpsStore` | ground control points, check points and markers with their image marks, `note` and `pendingMarks`, the marks that wait for the choice of their photo (each absent: none) | user data |
| `data/poses.json` | `usePosesStore` | imported or EXIF camera positions and orientations | user data |
| `data/scalebars.json` | `useScaleBarsStore` | scale bars between two markers | user data |
| `data/measurements.json` | `useMeasurementsStore` | saved measurements | user data |
| `data/footprints.json` | `useFootprintsStore` | vector sets: image footprints, contours, imported polygons and lines, boxes marked on a map | a run, or user data (imports) |
| `data/vectors3d.json` | `useVectors3dStore` | 3D lines and polygons digitized in the photos: each vertex's image marks, no positions (they are triangulated when needed); absent: none | user data |
| `data/workflows.json` | `useWorkflowsStore` | Workflow Builder graphs and their run records | user data |
| `internal/runs/<stage>.json` | the stage's run (detect, match, depth) | a run journal while the run is under way ([`runJournal.js`](../src/core/runJournal.js)); left behind by a tab that died, it lets the run continue; never archived | — |
| `internal/log.ndjson`, `internal/log-<nnnn>.ndjson` | `useLogStore` | the console, one line per entry: `log.ndjson` is appended to, and past 4 MiB it moves aside as the next numbered segment, the oldest beyond 15 removed ([`log.js`](../src/utils/opfs/log.js)); a version that knows only `log.ndjson` reads the newest segment; never archived, copied with a move between storages | — |
| `internal/history/<stem>.<time>.json` | the `data/` documents' saves ([`documents.js`](../src/utils/opfs/documents.js)) | earlier versions of the `data/` documents, the one on disk copied before a save writes over it when the newest copy is old enough, the last 20 of each, and before a purge or a restore whatever its age; `<time>` is when that version was saved, in ms ([`documentHistory.js`](../src/core/documentHistory.js)); Project Settings ▸ Automatic backups puts one back; never archived | — |
| `internal/backups/<path>.v<n>.bak`, `internal/format-migration.json` | format migration | the copies a migration kept, and its progress while it runs; never archived | — |
| `data/<name>.unreadable.json`, `external/index.unreadable.json`, `<path>.unreadable.json` | opening or migrating a project | a document that was there but could not be read or parsed, set aside before the project went on without it ([`base.js`](../src/utils/opfs/base.js) `readJsonDocument`); one whose bytes could not even be copied is not written over in that session, and a migration stops before it; while `external/index.unreadable.json` is there, no reference raster's files are cleaned up | user data |

Two things a project uses are kept outside its folder, in the browser: the datum grids the
user loaded (`websfm/datum-grids/`, one set for every project; on another computer the
CRS picker offers the grid again), and how long each step took last time.

Some documents carry their own `version` field as well (`reconstruction/reconstruction.json`,
`depthmaps/index.json`, `external/index.json`, `measurements.json`, fiducial
calibrations). A reader may check it, but `formatVersion` is what decides whether and
how a project is migrated.
