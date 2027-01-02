# WebSfM

**Structure-from-Motion and photogrammetry, entirely in your browser.**

[![Try it](https://img.shields.io/badge/try_it-websfm.app-2b7de9)](https://websfm.app)
[![Verify](https://github.com/fdahle/websfm/actions/workflows/verify.yml/badge.svg)](https://github.com/fdahle/websfm/actions/workflows/verify.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![npm](https://img.shields.io/npm/v/websfm-core?label=npm%20websfm-core)](https://www.npmjs.com/package/websfm-core)
[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.24905980.svg)](https://doi.org/10.5281/zenodo.24905980)

[Why WebSfM](#why-websfm) · [A tour](#a-tour) · [First project](#your-first-project) ·
[What works](#what-works-today) · [In your own project](#use-it-in-your-own-project) ·
[Browsers](#browser-requirements) ·
[How it's tested](#how-its-tested) · [Roadmap](#roadmap) · [How it works](#how-it-works) ·
[From source](#running-from-source) · [Reporting a problem](#reporting-a-problem) ·
[License](#license)

<!-- An animated image plays by itself and loops; a video would need a click. -->
![The example project's dense point cloud and cameras, turning in the 3D view](docs/images/turntable.webp)

WebSfM turns overlapping photographs into 3D reconstructions (sparse and dense point
clouds, meshes, digital elevation models and orthophotos) without installing anything
and **without uploading your images anywhere**.

**Try it at [websfm.app](https://websfm.app).**

> [!NOTE]
> **Version 1.** The pipeline is complete and measured against established tools, but
> not every path has been checked on real data yet ([what has been](#how-its-tested));
> those features carry an **Experimental** badge in the app. Please report
> anything that breaks or looks wrong with the **🐞 button** in the app, or as an
> [issue](https://github.com/fdahle/websfm/issues). What changed in each release is
> under **Other ▸ What's New** in the app and in [CHANGELOG.md](CHANGELOG.md).

## Why WebSfM

- **Private.** All the computing runs on your machine, in background workers. Your
  photos never leave it. The assistant is optional and off until you turn it on; then
  it sends your questions, never photos or files, to the provider whose key you give it.
- **Nothing to install.** Open the page and start; projects are kept in your browser,
  or in a folder you choose (Chromium).
- **Measured.** Results are scored against RTK positions, surveyed checkpoints, ETH3D
  ground truth and airborne LiDAR, next to COLMAP, Metashape and OpenDroneMap on the
  same images ([How it's tested](#how-its-tested)).
- **Familiar.** The stages, settings and words of Metashape, COLMAP and ODM. Every
  setting says on hover what it does and when to change it.
- **Built for georeferencing.** Any coordinate reference system, polar and non-WGS84
  ones included (historical aerial imagery of Antarctica, for one), with ground
  control, RTK priors and reference DEMs throughout.
- **Open.** MIT licensed, and every method is explained in the app and in
  [docs/METHODS.md](docs/METHODS.md), with the papers it comes from. The processing is also a
  [library on npm](#use-it-in-your-own-project) for your own programs.

## A tour

<table>
  <tr>
    <td colspan="2"><img src="docs/images/orthophoto.webp" alt="The example project's orthophoto on the satellite map, with the camera positions as triangles"></td>
  </tr>
  <tr>
    <td colspan="2"><b>The orthophoto on the map</b>, with the camera positions. Background imagery: Esri World Imagery (Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community).</td>
  </tr>
  <tr>
    <td width="60%"><img src="docs/images/matches.webp" alt="The match graph laid out by camera position, with one image pair's verified matches beside it"></td>
    <td width="40%"><img src="docs/images/glossary.webp" alt="The in-app glossary explaining focal length, with a linked term's hover box"></td>
  </tr>
  <tr>
    <td><b>Matches</b>: every image pair, as a graph and side by side.</td>
    <td><b>Glossary</b>: each method explained, with linked terms.</td>
  </tr>
  <tr>
    <td width="60%"><img src="docs/images/quality-report.webp" alt="The Quality Report's overview: registered images, reprojection error, track length, depth-map coverage"></td>
    <td width="40%"><img src="docs/images/depth-maps.webp" alt="The Build Depth Maps dialog: quality cards, then its settings as numbered steps"></td>
  </tr>
  <tr>
    <td><b>Quality Report</b>: how each stage went, and what to fix first.</td>
    <td><b>Every processing dialog</b>: a quality choice, then its settings in run order.</td>
  </tr>
</table>

<sub>All of them, and the turning model at the top, are the example project in the app,
taken by `npm run screenshots`.</sub>

## Your first project

No photos at hand? In the first dialog (or the project picker), choose **Open the
example project**. It downloads 42 drone photos of a park in Ohio (about 50 MB) and
opens a step-by-step walkthrough in the guide, from feature detection to a 3D point
cloud, an elevation model and an orthophoto. With a graphics card (WebGPU) the
computing takes about two minutes; without one, about four at lower quality.

The photos are [OpenDroneMap's Aukerman dataset](https://github.com/OpenDroneMap/odm_data_aukerman),
which they share as public domain (CC0 1.0). Many thanks to OpenDroneMap and its
contributors for making real survey data free to use.

With your own photos: create a project, drop the images onto the sidebar, and
follow **Other ▸ Guide ▸ Getting Started**. Hover a setting's label with a **?** for what
it does, or a dotted-underlined term for what it means; the glossary explains the
methods behind each stage.

## What works today

| Area | Highlights |
| --- | --- |
| **Import** | Photos, video (frames picked by camera motion and sharpness), masks, camera poses and calibration, GCPs (CSV, or an OpenDroneMap `gcp_list.txt`), polygon and line layers (CSV, GeoJSON, GeoPackage, Shapefile), reference DEMs and orthophotos, point clouds and meshes; projects from COLMAP, Metashape, OpenSfM, OpenMVG, NVM and Bundler |
| **Alignment** | SIFT or learned detectors (ALIKED, DISK, SuperPoint); brute-force, LightGlue or FlexGlue matching with RANSAC verification; incremental reconstruction with bundle adjustment and self-calibration, fisheye lenses included; the Workflow Builder runs the stages in one go, with quality gates between them |
| **Masks** | By rule (the photo's edges, printed text, a colour, flat areas such as sky or water, everything but the object), from mask files, or painted by hand with Smart Select's help |
| **Georeferencing** | GCPs marked in the photos or on the map, or found automatically against a reference orthophoto or a free Sentinel-2 image; RTK and EXIF camera positions; scale bars; any CRS (proj4), with datum grids you load for centimetre-level shifts; camera positions that disagree with the rest found and left out; a model held to a reference DEM of yours or a free one (Copernicus, GEM-15); DEM co-registration |
| **Dense** | PatchMatch depth maps on the graphics card (WebGPU) or the CPU, fused into a dense point cloud |
| **Products** | DSM and bare-earth DTM, true orthophoto, screened-Poisson mesh with texture, reflectance maps from multispectral cameras, contours, slope, aspect and hillshade |
| **Clouds and meshes** | Filter, remove outliers, subsample, crop, merge, transform, align by point pairs or ICP, classify ground, estimate normals; clean, smooth, decimate and texture meshes |
| **Measure** | Distances, areas, profiles and volumes on the map and in 3D, DEM of difference, cloud-to-reference distances, sections, 3D lines and polygons drawn in two photos side by side |
| **Historical imagery** | Film scans: fiducial detection and calibration, reseau grids, half-frame scans, panoramic satellite strips |
| **Quality** | The Quality Report: matching, sparse model, calibration, checkpoint accuracy, the precision of cameras and tie points, coverage, depth coverage, DEM against a reference; Field Check, a quick alignment on site that shows gaps while more photos can still be taken |
| **Export** | Point clouds as PLY, LAS, LAZ, COPC, E57 or XYZ, leaving out classes or what lies outside the Region; meshes as PLY, glTF, OBJ or STL; Cesium 3D Tiles; DEMs as GeoTIFF, Cloud-Optimized GeoTIFF or ESRI ASCII; orthophotos as GeoTIFF, Cloud-Optimized GeoTIFF, PNG or JPEG with a world file, MBTiles or XYZ tiles; both in another CRS or at another cell size; a web page with a map and a 3D view of the results, to put on any web host, with a before-and-after comparison if you like; an orthophoto's seamlines, and STAC Items beside a DEM or orthophoto; vector layers and footprints as GeoJSON, KML, GeoPackage, Shapefile or DXF; camera poses and calibration; projects for COLMAP, OpenMVG, VisualSFM, Metashape and NeRF tools (transforms.json); undistorted images with their cameras for Gaussian splatting |
| **Automation** | The Workflow Builder; a console that types every command, processing step and edit; the same operations from a script in the browser (`window.websfm`), or from the [command line](docs/command-line.md) (first version); the processing as a JavaScript library, [`websfm-core`](#use-it-in-your-own-project) |
| **Languages** | The interface in English or German (Settings ▸ General ▸ Language); the guide, the glossary, logs and bug reports in English |
| **Help** | A guide article for every operation, a glossary of the methods with their references, What's New, and an optional assistant that explains a run and suggests settings: off until you turn it on in Settings ▸ Assistant with your own API key, never changing the project by itself, and needed by nothing else in the app |

Every command, with its place in the ribbon and the guide article that explains it, is
listed in [docs/features.md](docs/features.md).

## Use it in your own project

The processing is on npm as [`websfm-core`](https://www.npmjs.com/package/websfm-core): photos
in; camera poses, point clouds, elevation models, orthophotos and textured meshes out. It is
the code the app runs, without the interface, for the browser and for Node, and it has no
dependencies.

```bash
npm install websfm-core
```

```js
import { detect, match, reconstruct, selectPairs } from 'websfm-core'

// photos: [{ name, data, width, height }], RGBA pixels as ImageData holds them
const images = []
for (const photo of photos) images.push({ id: photo.name, name: photo.name, features: await detect(photo) })

const features = new Map(images.map((image) => [image.id, image.features]))
const pairs = []
for (const { a, b } of selectPairs(images))
  pairs.push({ a, b, ...(await match(features.get(a), features.get(b), { quickReject: true })) })

const model = await reconstruct({ images, pairs })
model.cameras[0].center // [x, y, z]
model.points.positions // x, y, z of every point
```

[Its documentation](packages/websfm-core/README.md) goes on from there to depth maps, products,
file formats and control points. It is a preview: the interface may still change, so pin the
version you test with.

| You want to | Use |
| --- | --- |
| process your photos | the app, at [websfm.app](https://websfm.app) |
| process many folders the same way, without opening the app | the [command line](docs/command-line.md) (first version; from source) |
| steer the open app from a script | `window.websfm` (in the app: Guide ▸ Command console ▸ Scripting) |
| build photogrammetry into your own program | [`websfm-core`](packages/websfm-core/README.md) |

**Giving credit.** The license asks you to keep the copyright notice, which
WebSfM's own source files have at their top. Beyond that, please say
where your users can see it that your project is built with WebSfM, with a link. If you copy
code instead of installing the package, say that it comes from WebSfM and from which version.
In a paper, cite it with **Cite this repository** on GitHub ([CITATION.cff](CITATION.cff)).
Improvements are welcome back as pull requests.

## Browser requirements

- A **Chromium-based browser** (Chrome, Edge, Brave, …) is recommended. The app
  uses [OPFS](https://developer.mozilla.org/docs/Web/API/File_System_API/Origin_private_file_system)
  for local project storage; folder-backed projects and the learned backends on the
  GPU are Chromium-only. **Firefox** runs the whole pipeline, with matching, depth maps
  and texturing on the graphics card where it offers WebGPU, and the browser test
  suite runs in it as well as in Chromium. The suite also runs in WebKit, Safari's
  engine; **Safari** itself has not been tried on real data. The app lists what a
  browser lacks, and what it costs, when it starts.
- The learned models (ALIKED, DISK, SuperPoint, LightGlue, FlexGlue, Smart Select,
  reading text) download their weights on first use — you'll be asked to confirm, and each file is cached
  locally afterwards (see [Model files](docs/deployment.md#model-files)).

## How it's tested

The compute code has a large suite of unit and regression tests, and any change to
how the sparse solver stores its data must reproduce recorded results bit for bit.
A headless bench runs the real pipeline (ingest, detection, matching, SfM, depth
maps, fusion) in headless Chrome, using the same workers, WASM and WebGPU code as
the app, with fresh browser storage for every run. Wherever a dataset has
independent reference data, results are scored against it: RTK camera positions,
surveyed GCPs held out as checkpoints, ETH3D ground truth and airborne LiDAR. COLMAP,
Metashape and OpenDroneMap (ODM) run on the same images on the same machine for
comparison.

Results, measured with WebSfM 1.0.0, each from the run dated in
[docs/BENCHMARKS.md](docs/BENCHMARKS.md):

<!-- results:start: made by `npm run docs:readme` from docs/BENCHMARKS.md -->
| Dataset | Images registered | Result | Compared against |
| --- | --- | --- | --- |
| Aerial survey block with RTK and 15 GCPs (GeoScan PUTI): RTK positions in the solve, every GCP a checkpoint | 444 / 444 | Checkpoints 3.18 / 7.95 cm (H / V); cameras vs RTK 0.56 / 0.91 cm | Metashape, same positions and marks: checkpoints 2.43 / 6.44 cm, cameras 0.52 / 0.96 cm |
| Drone block with RTK in the photos (EuroSDR Wards Hill, 500 photos): RTK positions in the solve, 58 checkpoints | 500 / 500 | Checkpoints 0.95 / 1.09 cm (H / V) | Metashape: 0.98 / 1.63 cm |
| GeoScan PUTI, pure SfM (no GCPs, no RTK) | 444 / 444 | Cameras vs RTK 25.9 / 22.4 cm (H / V) | Metashape: 9.54 / 29.1 cm; COLMAP: 24.4 / 61.8 cm; ODM: 33.0 / 85.3 cm |
| Quarry, Pix4D example (RTK in EXIF), pure SfM | 346 / 347 | Cameras vs RTK 19.0 / 11.6 cm (H / V) | Metashape: 13.3 / 11.8 cm; COLMAP: 49.5 / 85.3 cm; ODM: 441 / 76.4 cm |
| Three drone blocks (224–444 photos), whole pipeline at defaults: dense cloud, DSM, ortho, textured mesh | all | 39–57 min, 14–15 GiB (a smaller mesh and a coarser orthophoto than Metashape makes by default) | Metashape: 47–64 min, 10–14 GiB; ODM: 50–82 min, 35–49 GiB |
| ETH3D high-res (6 training scenes) and COLMAP South Building, sparse, repeated runs per tool | 311 / 311 | Every camera in every run; median error 1.4–5.2 mm, lower than Metashape's on office and South Building | Metashape: 0.12–0.76 mm lower on 5 of 6 ETH3D scenes, but a wrong camera arrangement in 4 of its 30 runs there; COLMAP: median errors 2.0–13× WebSfM's |
| ETH3D high-res, dense from the ground-truth cameras | – | Mean F1 74.0 at 2 cm (ETH3D's evaluator) in 802 s | Metashape Medium: 69.6 in 456 s; High: 69.3 in 1,681 s; COLMAP: 58.4 |
| Bundle Adjustment in the Large: 98 problems, 16–13,682 cameras (bundle adjustment alone) | – | Final cost a median +0.00004 % from Ceres' on 95 of 98 problems, at 1.40× its time | Ceres 2.2 |
| Casa Grande 1978 aerial film (37 scans, GCPs in the solve, every fourth a checkpoint) | 37 / 37 | Checkpoints 1.08 / 1.02 m (H / V); DEM vs 1 m reference RMSE / NMAD 5.03 / 0.73 m, covering 62 % | Metashape defaults: 37/37, checkpoints 1.08 / 0.88 m, DEM 11.3 / 0.78 m, covering 65 % |
| Iceland 1980 aerial film (125 scans, GCPs in the solve) | 124 / 125 | Checkpoints 1.74 / 1.03 m; DEM RMSE / NMAD 20.7 / 1.41 m, covering 64 % | Metashape defaults: 125/125, checkpoints 1.55 / 0.98 m, DEM 40.7 / 1.38 m, covering 66 % |
| Strecha's six multi-view sets, held out (never used to tune WebSfM) | 103 / 103 | Lowest median camera error of the three tools on 3 of 6 | Metashape: 3 of 6; COLMAP: 103 / 103, median errors 1.0–4.8× WebSfM's |
<!-- results:end -->

Every table, with its date, method and the weak results, is in
[docs/BENCHMARKS.md](docs/BENCHMARKS.md).

Known gaps: Metashape is the more accurate in the drone blocks without control and in the
sparse ETH3D scenes (where some of its runs fail), and its checkpoint heights are closer on
PUTI with RTK. Its dense clouds are more accurate at 2 cm and more complete on open outdoor
scenes, in about 60 % of WebSfM's time at the same quality setting. WebSfM's DEMs leave
cells without texture empty instead of interpolating them, so they cover less ground, and
on Iceland Metashape aligns every scan, and where both DEMs have heights its are the closer.

Not yet verified:

- Safari on real data, and Firefox on large datasets. Both Firefox and WebKit (Safari's
  engine) run the browser test suite, and Firefox has taken the example project as far as
  its depth maps; every result above was made in Chromium.
- WebGPU on other GPUs. Every GPU number above comes from one NVIDIA GPU.
- Exported meshes and 3D Tiles opened in viewers (Blender, MeshLab, Cesium). (In CI,
  GDAL, PDAL and COLMAP read back the DEMs and orthophotos as COG, LAS, LAZ, COPC, E57,
  the vector layers as GeoPackage, Shapefile and DXF, the COLMAP model and the COLMAP
  database, MeshLab's readers load the PLY, OBJ and STL meshes vertex for vertex, and
  Khronos's and Cesium's validators pass the GLB meshes and the 3D Tiles.)
- Interactive workflows end to end in a browser: GCP marking and georeferencing,
  scale bars, film fiducial calibration, meshing, and the learned detectors.
- Folder-backed projects. (A saved `.websfm` reopened in a fresh browser profile has
  been checked.)
- Volume measurements against an independent tool.

## Roadmap

Recently shipped: the processing as a library on npm, a first command line, results as a web
page, 3D lines and polygons drawn in the photos, FlexGlue and LightGlue for SIFT features, masks by rule, a precision
and control check of every camera position and GCP, automatic backups of what you enter
by hand, datum grids, Field Check, a scripting interface, the whole interface in German,
an opt-in assistant that explains a run and suggests settings, GeoPackage and Shapefile
import and export, E57 and DXF export, search areas for automatic ground control marked
on a map, atmospheric refraction corrected for high-altitude and oblique photos, depth
maps of very large scans in tiles, an image-overlap map, dense clouds fused from the
saved depth maps when they don't fit in memory, meshes built in tiles, bundle adjustment
held to a reference DEM, automatic ground control from a reference orthophoto,
bare-earth DTMs, fisheye lenses, and satellite film cameras (reseau grids, half-frame
scans).

**Now**
- Checking recent features in real browsers on real datasets, so "shipped" also
  means "verified"
- Parity with established SfM tools (COLMAP, Metashape) on standard benchmarks,
  measured for accuracy, robustness and speed

**Next**
- Sparse models past the 4 GB WebAssembly memory limit (roughly 10,000 photos):
  reconstructed in overlapping parts and merged, or in 64-bit WebAssembly once the
  toolchain has it
- Denser depth maps on weakly textured surfaces (snow, ice, water edges)

**Later**
- The motion of panoramic satellite cameras during the scan

Priorities follow real use: the [roadmap board](https://github.com/users/fdahle/projects/1)
has an issue for each item, so comment on the one that matters to you, or open an
issue for something missing.

## How it works

The app is Vue 3 and Pinia; everything heavy runs in a pool of web workers, so the
page stays responsive during a run.

| Layer | Where | Job |
| --- | --- | --- |
| Interface | [`src/components/`](src/components/), [`src/stores/`](src/stores/) | The ribbon, dialogs and 2D/3D viewers; each project's state, saved in browser storage (OPFS) |
| Workers | [`src/workers/`](src/workers/) | Run every processing step off the page, spread over all CPU cores; WebGPU kernels for matching and depth maps |
| Core | [`src/core/`](src/core/) | The pipeline's computation in plain JavaScript: tracks, depth-map filtering and fusion, DEMs, orthophotos, georeferencing, readers and writers. It touches no interface or storage (a lint rule checks), so it runs in the workers and in the Node tests alike |
| Rust | [`crates/`](crates/), compiled to [`src/wasm/`](src/wasm/) | The numerical kernels: SIFT, matching and geometric verification, camera pose, multi-threaded bundle adjustment, PatchMatch, Poisson meshing, LAZ and image codecs |
| Models | ONNX Runtime Web | The learned detectors and matchers (ALIKED, DISK, SuperPoint, LightGlue, FlexGlue), Smart Select's masks and reading text on photos |

[ARCHITECTURE.md](ARCHITECTURE.md) follows one operation through these layers and
says which files a change touches.

## Running from source

With [Node.js](https://nodejs.org/) 22 (20.19 or later works; CI uses 22). No Rust is
needed: the compiled WASM is committed.

```bash
npm install
npm run fetch:examples   # optional: the example dataset
npm run dev
npm run check            # formatting, types, lint and unit tests, as CI runs them
```

| For | Read |
| --- | --- |
| Using the app | the in-app guide and glossary (source: [`src/guide/`](src/guide/), [`src/glossary/`](src/glossary/)) |
| Using the processing in your own program | [`websfm-core`](packages/websfm-core/README.md) |
| Processing folders from the command line | [docs/command-line.md](docs/command-line.md) |
| What Metashape, COLMAP and ODM call the same things | [docs/terms.md](docs/terms.md) |
| Running and testing from source | [docs/development.md](docs/development.md) |
| How the code is organised | [ARCHITECTURE.md](ARCHITECTURE.md) |
| The algorithms and why they were chosen | [docs/METHODS.md](docs/METHODS.md) |
| How it compares with COLMAP, Metashape and ODM | [docs/BENCHMARKS.md](docs/BENCHMARKS.md) |
| Hosting your own copy | [docs/deployment.md](docs/deployment.md) |
| Contributing | [CONTRIBUTING.md](CONTRIBUTING.md) |
| What changed | [CHANGELOG.md](CHANGELOG.md), or **Other ▸ What's New** in the app |

### What's in this repository

| Folder | Holds |
| --- | --- |
| [`src/`](src/) | the app: Vue components, Pinia stores, the web workers, and [`src/core/`](src/core/), the pure computation that also runs in the tests |
| [`src/guide/`](src/guide/), [`src/glossary/`](src/glossary/) | the in-app help, as Markdown |
| [`crates/`](crates/) | the Rust code (SIFT, matching, reconstruction, dense, mesh, codecs), compiled to WebAssembly in [`src/wasm/`](src/wasm/) |
| [`packages/`](packages/) | [`websfm-core`](packages/websfm-core/), the processing as a library for other projects, [on npm](https://www.npmjs.com/package/websfm-core) (a preview) |
| [`tests/`](tests/) | browser tests (Playwright) and the headless pipeline bench; unit tests sit beside their code as `*.test.js` |
| [`scripts/`](scripts/) | the [command line](docs/command-line.md) (`cli/`) and developer tools: the bench, model and example downloads, WASM builds, releases, deploys |
| [`public/`](public/) | static files served as they are: icons, geoid grids, hosting headers |
| [`deploy/`](deploy/) | hosting configs: the Cloudflare Worker of websfm.app, an nginx config for your own server |
| [`docs/`](docs/) | the documentation above, and the README's images |

At the top level, `Dockerfile` builds an image for hosting your own copy, `AGENTS.md`
and `CLAUDE.md` are notes for AI coding tools, and the other files configure the build,
tests and formatting.

## How it is developed

WebSfM is developed with substantial help from AI coding tools, mainly
[Claude Code](https://claude.com/claude-code); commits written with AI assistance
are marked as such in the git history. The direction and the choice of photogrammetric
methods rest with the maintainer. Changes are gated by the test suite and the regression
gate; numerical changes to `crates/` and `src/core/sfm/` are reviewed by hand. The tools
speed up implementation, they do not decide what the software does or vouch for its
correctness.

In practice:

- **Verify before relying on results.** As with any research tool, check
  reconstructions and measurements, and compare georeferenced results against known
  control.
- **Every method is documented.** The in-app glossary (**Other ▸ Glossary**, source
  in [`src/glossary/`](src/glossary/)) and [docs/METHODS.md](docs/METHODS.md)
  explain what each stage does, so the algorithms can be judged on their merits.
- **Testing is stated openly.** [How it's tested](#how-its-tested) lists what has
  been checked against independent reference data, and what has not yet.

## Reporting a problem

Bug reports are especially valuable while not every code path has met real data.

1. Click the **🐞 button** in the app's corner (or **Other ▸ Report a problem**) and say
   what you did, what happened, and what kind of photos they were: how many, which
   camera, aerial or close-range. The dialog lists the open
   [issues](https://github.com/fdahle/websfm/issues) that share your words, so you can
   add to one that is already there or open a new one.
2. Tick what to include: system info (browser, GPU, memory), the log (every step that
   ran, with its settings, timings and warnings) and the project summary. You read the
   whole report before it is copied or saved as a file; it holds no photos, and nothing
   leaves WebSfM until you paste it. The console's **Save TXT** (**Other ▸ Console**,
   or Ctrl+\`, ⌘+\` on a Mac) saves the whole log on its own.

Results on your own data, good or bad, are just as welcome in
[Discussions](https://github.com/fdahle/websfm/discussions). To contribute code, see
[CONTRIBUTING.md](CONTRIBUTING.md). Security issues go through
[SECURITY.md](SECURITY.md), not public issues.

## License

WebSfM is released under the [MIT License](LICENSE). The third-party code, models and
data it includes keep their own licenses: [THIRD_PARTY.md](THIRD_PARTY.md) lists them,
and every build ships their texts as `THIRD_PARTY_NOTICES.txt`, shown in the app under
**About ▸ Licenses**. The SuperPoint weights are licensed for non-commercial research
only and are not distributed with WebSfM.
