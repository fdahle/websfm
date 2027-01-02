# Third-party code, models and data

WebSfM's own code is released under the [MIT License](LICENSE). This file lists what in
the repository, and in the app built from it, others made. Each part keeps its own
license.

## In every build: THIRD_PARTY_NOTICES.txt

`npm run build` writes `THIRD_PARTY_NOTICES.txt` (and `third-party-licenses.json`, which
the app shows in **About ▸ Licenses**) next to the app. It lists, with each license and
notice text:

- every npm package the build bundles, from the app's modules, its workers and the
  service worker;
- every Rust crate compiled into the WebAssembly modules, and the Rust standard library
  (`src/wasm/third-party.json`, written by `npm run build:wasm`);
- the packages in the viewer that Export ▸ Web Page puts beside its data; each exported
  page carries their texts itself, in `viewer/licenses.txt`;
- the entries below that no tool can find, kept in
  [`src/core/help/licenses.js`](src/core/help/licenses.js).

[`scripts/licenses/`](scripts/licenses/) builds both files. Where a package or crate
publishes no license text, [`licenses/packages/`](licenses/packages/) or
[`licenses/crates/`](licenses/crates/) supplies the upstream text: `onnxruntime-web` (its
`ThirdPartyNotices.txt` too), `@sqlite.org/sqlite-wasm`, `lerc` (with its NOTICE),
`standardwebhooks`, `rstar` and `wasm_sync`.

## Code taken into WebSfM's source

| Where | What | License | Text |
| --- | --- | --- | --- |
| `crates/mesh/vendor/poisson_reconstruction/` | The `poisson_reconstruction` crate 0.4.0 (Sébastien Crozet / Foresight Mining), changed: without rayon threads, with a patch to the surface level | MIT OR Apache-2.0 | `LICENSE-MIT`, `LICENSE-APACHE` in that folder |
| `src/core/sfm/tags/tag36h11.js` | The AprilTag tag36h11 codes (University of Michigan) | BSD-2-Clause | [`licenses/code/AprilTag.txt`](licenses/code/AprilTag.txt) |
| `src/core/sfm/tags/aruco.js` | OpenCV's ArUco dictionaries (`predefined_dictionaries.hpp`) | Apache-2.0 | [`licenses/code/OpenCV.txt`](licenses/code/OpenCV.txt) |
| `src/core/radiometry/micasense.js` | A port of MicaSense's `imageprocessing` radiometric model | MIT | [`licenses/code/MicaSense.txt`](licenses/code/MicaSense.txt) |
| `src/core/sfm/essential.js` (`realEigenvalues`) | A port of JAMA 1.0.3's eigenvalue routines `orthes` and `hqr2` (The MathWorks and NIST), without the eigenvectors | Public domain | [JAMA's copyright notice](https://math.nist.gov/javanumerics/jama/) |
| `src/core/products/groundFilter.js` | The simulation constants of CSF, the Cloth Simulation Filter (Beijing Normal University); the code is WebSfM's own, after the paper | Apache-2.0 | [`licenses/code/CSF.txt`](licenses/code/CSF.txt) |
| `crates/matching/src/magsac.rs` | The cut-off constant of the MAGSAC++ reference code (Daniel Barath and others); the code is WebSfM's own, after the paper | BSD-3-Clause | [`licenses/code/MAGSAC.txt`](licenses/code/MAGSAC.txt) |

The rest of `src/` and `crates/` is WebSfM's own code. Where it implements a published
method, the paper is cited in [`src/core/help/references.js`](src/core/help/references.js)
and [docs/METHODS.md](docs/METHODS.md); methods are not copyrighted, only the code is.

## Learned models

Not in the repository. A deploy downloads them (`npm run fetch:models`) and serves them
next to the app, and the app downloads each one when first used.

| Model | From | License | Text |
| --- | --- | --- | --- |
| DISK detector | cvlab-epfl/disk, ONNX export by fabio-sim/LightGlue-ONNX | Apache-2.0 | [`DISK.txt`](licenses/models/DISK.txt), [`LightGlue-ONNX.txt`](licenses/models/LightGlue-ONNX.txt) |
| LightGlue matchers (SuperPoint, DISK) | cvg/LightGlue, ONNX export by fabio-sim/LightGlue-ONNX | Apache-2.0 | [`LightGlue.txt`](licenses/models/LightGlue.txt), [`LightGlue-ONNX.txt`](licenses/models/LightGlue-ONNX.txt) |
| LightGlue matcher for SIFT | cvg/LightGlue `sift_lightglue` weights, exported by `scripts/models/export-sift-lightglue.py` | Apache-2.0 | [`LightGlue.txt`](licenses/models/LightGlue.txt) |
| ALIKED detector and its LightGlue | Shiaoming/ALIKED weights (BSD-3-Clause) through cvg/LightGlue (Apache-2.0), exported by `scripts/models/export-aliked.py` | BSD-3-Clause, Apache-2.0 | [`ALIKED.txt`](licenses/models/ALIKED.txt), [`LightGlue.txt`](licenses/models/LightGlue.txt) |
| SAM 2 (hiera-tiny) | facebookresearch/sam2, ONNX export by onnx-community on Hugging Face | Apache-2.0 | [`SAM2.txt`](licenses/models/SAM2.txt) |
| PP-OCRv5 mobile text detector and English recogniser | PaddlePaddle/PaddleOCR, exported by `scripts/models/export-ppocr.py`; their character table is `src/core/ocr/dictEn.js` | Apache-2.0 | [`PaddleOCR.txt`](licenses/models/PaddleOCR.txt) |
| SuperPoint | magicleap/SuperPointPretrainedNetwork | Non-commercial | **Not distributed**: the user supplies the file, and a build leaves it out |
| FlexGlue matchers (Full: 9 layers, Fast: 5) | cvg/FlexGlue `flexglue.pth` (its matcher weights), exported by `scripts/models/export-flexglue.py` | MIT | [`FlexGlue.txt`](licenses/models/FlexGlue.txt) |
| FlexGlue image features (DINOv3 ConvNeXt-B) | cvg/FlexGlue release `flexglue_descriptor.onnx` | DINOv3 License, MIT | **Not distributed**: the user supplies the file, and a build leaves it out; [`DINOv3.txt`](licenses/models/DINOv3.txt), [`FlexGlue.txt`](licenses/models/FlexGlue.txt) |

## Data

| Where | What | License |
| --- | --- | --- |
| `epsg-index` package (`all.json`); five Helmert transformations in `src/core/crs.js` | The EPSG Geodetic Parameter Dataset, owned by IOGP | [EPSG Terms of Use](licenses/data/EPSG-terms-of-use.txt) |
| `public/geoid/` | EGM96 and EGM2008 geoid grids of the U.S. National Geospatial-Intelligence Agency, from PROJ's copies (EGM96 at 15′, EGM2008 thinned to 5′) by `scripts/build-geoid-grids.mjs` | Public domain |
| `public/places/` | GeoNames' populated places of 5,000 people or more (`cities5000`), their names, countries and positions, by `scripts/build-places.mjs` | [CC BY 4.0](licenses/data/CC-BY-4.0.txt) |
| `scripts/figures/antarctica-110m.json` | The Antarctic part of Natural Earth's 1:110m coastline, drawn into the glossary figure `crs-polar.svg` | Public domain |
| Sentinel-2 images (fetched when asked for, not shipped; `src/core/sentinel2.js`) | Copernicus Sentinel-2 L2A scenes of the European Union and ESA, from the Earth Search catalogue on AWS Open Data | Free and open Copernicus data; a product made from them says "Contains modified Copernicus Sentinel data" and the year |
| Example project (downloaded, not committed) | The Aukerman photos of OpenDroneMap (`odm_data_aukerman`), 42 of 77, downscaled | CC0-1.0 ([credits](scripts/examples/aukerman-CREDITS.txt)) |
| Map backgrounds (loaded at run time, not shipped) | OpenStreetMap, Esri World Imagery, NASA GIBS | Each map shows its attribution |
| Reference DEMs (fetched when asked for, not shipped; `src/core/copernicusDem.js`, `src/core/gem15.js`) | Copernicus DEM GLO-30 (© DLR e.V., © Airbus Defence and Space GmbH, provided under COPERNICUS by the European Union and ESA); GEM-15 (produced by Google) | Copernicus DEM licence; [CC BY 4.0](licenses/data/CC-BY-4.0.txt). The log names each when it is fetched |

## Tests, benches and docs (not in the app)

| Where | What | Source |
| --- | --- | --- |
| `tests/browser/fixtures/aukerman-4.webm` | Four Aukerman photos as a 4 s video | OpenDroneMap, CC0-1.0 |
| `tests/fixtures/metashape/` | Metashape exports of the Aukerman photos | OpenDroneMap photos (CC0-1.0); made with Agisoft Metashape |
| `src/core/lod/fixtures/tiny.copc.laz` | A synthetic point cloud | WebSfM's own (`scripts/fixtures/make-copc.py`, written by PDAL) |
| `scripts/bench/suites/bal/ceres_bal.cc` | WebSfM's own bench program; it links Ceres Solver (BSD-3-Clause), which is not in the repository | — |
| `docs/images/` | Screenshots of WebSfM with the Aukerman project | WebSfM's own; the map background of `orthophoto.webp` is Esri World Imagery, credited under it in the README |

The icons, the favicon and the glossary's drawings were made for WebSfM.

## Adding something

A new npm package or crate needs nothing by hand: the build lists it, and warns when it
finds no license text (add it under `licenses/packages/<name>/` or
`licenses/crates/<name>/`). Code, a table, a model or data taken in by hand gets an entry
in [`src/core/help/licenses.js`](src/core/help/licenses.js) with its license text under
[`licenses/`](licenses/), and a line here.
