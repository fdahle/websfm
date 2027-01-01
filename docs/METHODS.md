# WebSfM — methods & algorithms

The *science* companion to [ARCHITECTURE.md](../ARCHITECTURE.md). ARCHITECTURE says where
the code lives; this file says **which method each step uses, and why that one**: which
bundle adjustment, which distortion model, which P3P, how georeferencing is done. It names
the files and functions to read, but its content is the algorithms, conventions,
parameters and trade-offs. It names no test dataset, run or date, and gives no before-and-after numbers: say
*why* a choice was made in general terms ("loses cameras on close-range scenes"), and put
the measurement in [BENCHMARKS.md](BENCHMARKS.md) or the CHANGELOG entry.

When a method changes (a new solver, cost function or model), update its section here in
the same pull request. Measured results are in [BENCHMARKS.md](BENCHMARKS.md), the history
of each change in [CHANGELOG.md](../CHANGELOG.md), user-facing explanations in the in-app
guide (`src/guide/`) and glossary (`src/glossary/`). Parameters are named as in
`src/core/defaults.user.js` (user settings) and `src/core/tuning.js` (internal tuning).

## Contents

- [0. Summary](#0-summary)
- [Conventions](#conventions)
- [1. Pipeline at a glance](#1-pipeline-at-a-glance)
- [2. Feature detection](#2-feature-detection)
- [3. Feature matching & geometric verification](#3-feature-matching--geometric-verification)
- [4. Sparse SfM — incremental reconstruction](#4-sparse-sfm--incremental-reconstruction)
  - [4.1 Intrinsics resolution](#41-intrinsics-resolution)
  - [4.2 Two-view initialisation](#42-two-view-initialisation)
  - [4.3 Incremental resection (PnP)](#43-incremental-resection-pnp)
  - [4.4 Track management](#44-track-management)
  - [4.5 Bundle adjustment](#45-bundle-adjustment)
  - [4.6 Self-calibration](#46-self-calibration)
  - [4.7 Rolling shutter](#47-rolling-shutter)
  - [4.8 Multispectral rigs](#48-multispectral-rigs)
  - [4.9 Retriangulation, track completion and filtering](#49-retriangulation-track-completion-and-filtering)
  - [4.10 Adding images to a saved model](#410-adding-images-to-a-saved-model)
  - [4.11 Sparse cleanup and Optimize cameras](#411-sparse-cleanup-and-optimize-cameras)
  - [4.12 Merging another project's model](#412-merging-another-projects-model)
- [5. Camera model & lens distortion](#5-camera-model--lens-distortion)
  - [5.1 Interior orientation for film scans](#51-interior-orientation-for-film-scans)
  - [5.2 Fiducial detection and calibration](#52-fiducial-detection-and-calibration)
  - [5.3 The film frame](#53-the-film-frame)
  - [5.4 Text on the photos](#54-text-on-the-photos)
  - [5.5 Colours and flat areas](#55-colours-and-flat-areas)
  - [5.6 The object](#56-the-object)
- [6. Ground control points & georeferencing](#6-ground-control-points--georeferencing)
  - [6.1 A GCP's shape](#61-a-gcps-shape)
  - [6.2 GCP triangulation](#62-gcp-triangulation)
  - [6.3 Post-hoc similarity fit](#63-post-hoc-similarity-fit)
  - [6.4 Camera positions and GCPs inside bundle adjustment](#64-camera-positions-and-gcps-inside-bundle-adjustment)
  - [6.5 Holding the block to a reference DEM](#65-holding-the-block-to-a-reference-dem)
  - [6.6 Guided marking](#66-guided-marking)
  - [6.7 Detecting GCP targets](#67-detecting-gcp-targets)
  - [6.8 Scale constraints](#68-scale-constraints)
  - [6.9 Control candidates from a reference orthophoto or DEM](#69-control-candidates-from-a-reference-orthophoto-or-dem)
  - [6.10 DEM co-registration to a reference DEM](#610-dem-co-registration-to-a-reference-dem)
  - [6.11 Atmospheric refraction](#611-atmospheric-refraction)
  - [6.12 Precision and the control check](#612-precision-and-the-control-check)
- [7. Dense multi-view stereo](#7-dense-multi-view-stereo)
  - [7.1 Depth maps](#71-depth-maps)
  - [7.2 Method: Fast and Full](#72-method-fast-and-full)
  - [7.3 Cross-view consistency filter](#73-cross-view-consistency-filter)
  - [7.4 Fusion](#74-fusion)
  - [7.5 Backends and caveats](#75-backends-and-caveats)
  - [7.6 Keeping valid depth maps](#76-keeping-valid-depth-maps)
- [8. Products](#8-products)
  - [8.1 Where "up" comes from, and what a product covers](#81-where-up-comes-from-and-what-a-product-covers)
  - [8.2 DEM](#82-dem)
  - [8.3 The orthophoto's surface](#83-the-orthophotos-surface)
  - [8.4 The mosaic: which photo colours a cell](#84-the-mosaic-which-photo-colours-a-cell)
  - [8.5 Mesh: screened Poisson surface reconstruction](#85-mesh-screened-poisson-surface-reconstruction)
  - [8.6 Point-cloud, mesh and raster tools](#86-point-cloud-mesh-and-raster-tools)
  - [8.7 Reflectance map](#87-reflectance-map)
  - [8.8 Saved measurements and reference rasters](#88-saved-measurements-and-reference-rasters)
- [9. CRS handling](#9-crs-handling)
  - [9.1 Vertical datums and the geoid](#91-vertical-datums-and-the-geoid)
- [10. How the choices map to COLMAP](#10-how-the-choices-map-to-colmap)
- [11. Quality diagnostics](#11-quality-diagnostics)
- [12. Known limitations](#12-known-limitations)
- [13. References](#13-references)

---

## 0. Summary

WebSfM is an **incremental** Structure-from-Motion pipeline followed by **PatchMatch
multi-view stereo** and raster and mesh products (DEM, orthophoto, mesh), running entirely
in the browser, with the heavy maths in Rust compiled to WebAssembly. It is a from-scratch
implementation in the COLMAP tradition: SIFT features → ratio test and RANSAC-verified
matching → two-view seed → incremental PnP resection with interleaved bundle adjustment →
dense MVS → products. It was built for **historical aerial imagery over polar regions**, so
projected (non-WGS84) CRSs and scanned-film interior orientation are first-class.

## Conventions

- **Camera model**: pinhole, `x_cam = R·X_world + t`, `u = K·[R|t]·X`,
  `K = [[fx,0,cx],[0,fy,cy],[0,0,1]]`. Rotations are row-major, **camera centre
  `C = −Rᵀt`**. Projection matrices are stored flat as the 12 elements of `[R|t]`,
  **without K**.
- **Distortion**: Brown–Conrady (with decentring), rational, or Kannala–Brandt fisheye
  (§5). Everything before and after bundle adjustment (init, PnP, triangulation, filters,
  MVS, ortho) works on a **pinhole view** of the keypoints: the recorded pixels
  undistorted by the current lens. Bundle adjustment fits the recorded pixels with the
  whole lens, so self-calibration solves the lens itself (§4.6).
- **Normalised coordinates**: `x = (u − cx)/fx`, `y = (v − cy)/fy`. Distortion and the
  essential matrix live here.
- **Pixel centres** are at integers: the top-left pixel's centre is (0, 0), as in OpenCV.
  COLMAP, OpenSfM and transforms.json (nerfstudio, instant-ngp) put it at (0.5, 0.5), so
  their principal points, observations, keypoints and two-view F and H shift by half a
  pixel on import and export (`colmapModel.js` `COLMAP_PX`); Metashape's XML does the same
  (`metashapeXml.js`). GCP marks are clicked in pixel-edge coordinates and converted
  (`markToCentrePx`).
- **Units**: reprojection error in pixels; parallax and triangulation angles in degrees;
  GCP and CRS residuals in project CRS units.

---

## 1. Pipeline at a glance

```
images ─► [1] detect ─► keypoints + descriptors
              │
              ▼
       [2] match (pairwise) ─► ratio test + F-RANSAC + spread gate ─► verified pairs
              │
              ▼
       [3] sparse SfM (incremental)
              ├ two-view init (F→E or five-point E → pose, DLT triangulate, seed pick)
              ├ incremental resection (P3P + MSAC PnP, track extension)
              ├ interleaved + final bundle adjustment (LM + Schur + Huber)
              ├ retriangulation + split-track merge + track completion + 2-pass filter
              └ optional camera-position / GCP / reference-DEM constrained BA
              ▼
       [4] dense MVS (PatchMatch depth maps → cross-view filter → fusion)
              ▼
       [5] products (local vertical frame → DEM → orthophoto, mesh)  [+ georeference]
```

Stages 1–2 are parallel per image and per pair; stage 3 is sequential; stages 4–5 work per
image and are then fused or rasterised.

---

## 2. Feature detection

**Method**: SIFT (Lowe 2004), WebSfM's own Rust implementation in `crates/sift`:
Difference-of-Gaussians scale space, orientation assignment, 128-d gradient-histogram
descriptors, sub-pixel and sub-scale extremum refinement.

**Scale space.** Each octave holds `s+3` Gaussians at σ_i = σ0·k^i (σ0 = 1.6,
k = 2^(1/3), s = 3). The octave base already carries σ0 (octave 0 from blurring the input,
later octaves from halving the previous octave's 2σ0 level), so level 0 is not blurred
again and each later level adds only the increment σ_{i−1}·√(k²−1). The
`DETECT_SIFT_DEFAULTS` presets are calibrated against this pyramid.

**Where a keypoint is described.** An extremum is refined to sub-pixel position and scale by
a quadratic fit (Lowe §4). The edge test is made at the sample the fit converged to, and the
orientation histogram and the descriptor grid are centred on the refined position
(`window_anchor` in `crates/sift`), not on the pixel the search started from, which in a coarse
octave is several input pixels away. Two candidates that converge to the same sample keep one
keypoint, not an identical pair that would fail the ratio test against itself.
`SIFT_TUNING.siftSubpixel` off restores the whole-pixel windows, for comparison only.

**Orientation assignment** (Lowe §5): the parabola-interpolated maximum of a 36-bin,
Gaussian-weighted, smoothed gradient histogram. Other peaks reaching 80 % of it can become
extra keypoints, up to `SIFT_TUNING.siftMaxOrientations` per extremum; the default is
**1** (COLMAP's is 2), since a second orientation adds few ≥3-view points for many more
descriptors. Siblings count toward `maxKeypoints` and are **folded back onto the dominant
keypoint right after matching** (`core/features/orientationSiblings.js`; a feature matched
to two different features is dropped as ambiguous), so one point never splits into two
tracks.

**RootSIFT** (Arandjelović & Zisserman 2012; COLMAP's `L1_ROOT`): the crate emits classic
SIFT; WebSfM matches `sqrt(d / ‖d‖₁)`, whose Euclidean distance is the Hellinger kernel
between the histograms and damps the few dominant bins that make plain SIFT confuse similar
texture. It is still unit-L2, so every distance gate is unchanged. Stored L2 vectors are
converted on load (`core/features/siftDescriptors.js`, `descNorm` per image).

**Stored as bytes:** RootSIFT × 512, rounded and clamped at 255 (`rootSiftToU8`, COLMAP's
encoding), 128 B a keypoint instead of 512; an older project's Float32 descriptors are read
and matched as they were (`descriptors/<uuid>.u8` or `.bin`). RootSIFT values out of the
clamped SIFT stay under ~0.29, so none is clamped and the
rounding error is 5.6e-4 RMS a value, ~0.3 % of a nearest-neighbour distance. The WASM
matcher widens the bytes (÷ 512): every dot product of two such rows is then exact in
Float32. The WebGPU kernel takes the bytes as they are, with integer dot products, where the
browser has them, and widens them otherwise. Both sums are exact, so the matchers agree bit
for bit whatever their summation order.
Measured against the floats on the same keypoints: see CHANGELOG (*SIFT descriptors in a
quarter of the space*).

**Which keypoints survive the cap: coarse first** (COLMAP's rule;
`core/features/keypointCap.js`, `DETECT_TUNING.siftCapRule`). The largest scales are kept
first, with response as the tie-break inside the octave the cap cuts through. Ranking by
response alone fills the budget with fine texture (most of a response-ranked set sits at
the finest scales), which is the first to stop matching under viewpoint change.
COLMAP keeps whole octaves, so its limit is soft; WebSfM's stays an exact budget, because
brute-force matching is O(Na·Nb). The cap runs after masking and after the tile merge.

**Detection resolution** (`core/features/detectResolution.js`). *Fixed* reduces every image
to `maxDim` on the long side. *Scale with image size* takes a fraction of each image's own
long side, clamped to a per-preset band whose floor is the fixed value (SIFT Balanced:
0.4 × native, 2,400–4,000 px), and scales SIFT's keypoint cap with the detected area (up
to 4×). An object project at Balanced uses a close-range band instead: the whole photo,
up to 8,000 px, with the keypoint cap scaled by area up to 4× (40,000 at the default), as
Metashape's High. SIFT's default, *By project type*, is that
close-range rule in an object project and the fixed size elsewhere. On high-resolution
close-range photos, low-texture interiors lose cameras at 2,400 px that a larger size
registers, and the full size with the scaled cap lowers the pose error further, at 1.4–3.8×
the time of 4,000 px with the cap as set. Aerial results are mixed (film scans gain, a high-resolution drone
block loses height accuracy, at 2.5–4× the time), so aerial projects keep the fixed size.
The reprojection and RANSAC gates are in detection
pixels (`core/scaleContext.js`), so they follow whichever resolution ran.

**Other details:**
- **Duplicate-keypoint suppression** (`suppress_duplicate_positions`, response-weighted
  NMS): one strong blob can fire across adjacent scales and octaves as several keypoints
  within ~2 px. Left in, they cause many-to-one matches (§3) and poison BA.
- **Descriptor width is per detector**: 128 for SIFT, DISK and ALIKED, 256 for SuperPoint
  (ONNX via `onnxruntime-web`, `core/features/learnedDetectors.js`), carried as `descDim`.
- **Tiled detection** for large scans (`core/features/tiling.js`): an evenly spaced,
  overlapping grid with origins on the coarsest octave's sample grid. Each tile keeps only
  the keypoints in its own core; the cores (cut at each overlap's midpoint) partition the
  image, so every keypoint comes from exactly one tile, then a 2 px NMS runs across seams.
  Deduplicating the union instead leaves near-identical twins that the ratio test rejects
  in pairs.
- **Colour** is sampled per keypoint and median-aggregated per track for the sparse cloud.

**Alternatives**: the learned SuperPoint, DISK or ALIKED (better on low-texture and
repetitive scenes; not scale- or rotation-invariant; each needs its model), matched with
LightGlue.

---

## 3. Feature matching & geometric verification

**Pairing**: exhaustive by default. Alternatives: preselection by camera position
(`preselect.js`, the k nearest by horizontal distance, in a local azimuthal-equidistant
metre frame for a geographic project) when positions exist, or a capture-order window
(optionally wrapping end-to-start for a closed orbit). Or by **image retrieval** (Similar
images, `core/features/retrieval.js`): each image's descriptors (RootSIFT, or the learned
detector's) are summarised in one **VLAD** vector (Jégou et al. 2010): a codebook of 64
words is learned by k-means++ and Lloyd on 20,000 descriptors sampled evenly from the
project's own images (no trained vocabulary), every descriptor's residual to its nearest
word is summed per word, each word's block is L2-normalised (intra-normalisation,
Arandjelović & Zisserman 2013, against bursts of repeated texture), then signed square
root and a global L2. Each image is paired with its k most similar by dot product (default
20; a pair is kept when either image chose the other), and with up to k more that spread
over the scene: down its 200 best past the first k, a candidate is taken unless it is more
similar to an extra already taken than to the image itself (the neighbour-selection rule
of graph-based nearest-neighbour search, Malkov & Yashunin 2020, applied to the extras
only, since the first k flank the image on every side). In a dense block the k most
similar are all from the image's own strip; on a large oblique block without positions a
strip can then have no pair with its parallel strips, hang off one end and come out far
from its true place, while the extras tie it to its neighbours for about a third more
pairs (a larger k ties it too, at twice the pairs). On blocks of a few hundred images the
extras add about a fifth more pairs and change neither the cameras nor their accuracy. The codebook's sample is drawn per image with a generator
seeded by the image's index, so the same project gives the same pairs whatever order the
parallel loads finish in. Images with different detectors get separate codebooks. Against exhaustive verification,
a small k chooses a small share of the pairs and keeps most of the verified inliers; a
larger codebook (256) or query expansion changes this little, and PCA whitening, learned on
so few images, destroys it. Like the other prefilters it turns the subset gate off. It is
the start for more than 200 images without positions, film scans included: the fiducials
and data strip every scan shares are a small part of its descriptors (masked, or
outnumbered by the scene), and on a film block from several cameras it finds the links
between cameras that a capture-order window misses.

**Descriptor matching** (`core/features/bruteforce.js`, or the learned `lightglue.js` and
`flexglue.js`):
mutual nearest neighbour (cross-check) and the **Lowe ratio test** `d1/d2 < ratio`, default
0.8 (COLMAP's value). Against 0.75 it gives more ≥3-view points at an unchanged error and
connects weakly overlapping blocks; verification removes the extra false matches.
LightGlue (Lindenberger et al. 2023) is an attention-based learned matcher, trained per
descriptor: ALIKED, DISK and SuperPoint images get their own weights, and SIFT images
cvg's `sift_lightglue` (`scripts/models/export-sift-lightglue.py`), whose positional
encoding also reads each keypoint's scale and orientation. It was trained on OpenCV SIFT at
1,024 px, so the scale fed is OpenCV's keypoint size there, 2σ · 1024 / long side, with σ
the stored blob scale in full-resolution pixels (`lightglue.js` ▸ `normalizeKpts`).
Keypoints keep no orientation, so it is fed as 0; on test pairs that changed the correct
matches by under 4 %. Stored uint8 RootSIFT is widened (÷ 512) before it is fed, and
matches made through a secondary orientation are merged onto the dominant keypoint as for
brute force.

A LightGlue pair has one more check after verification (`core/features/pairGate.js`): the
median confidence of its inliers must reach `lgPairMinConf` (0.5), or the pair is rejected.
On repeated structure LightGlue can match one stretch of a façade to another consistently
enough to pass F-RANSAC with a high inlier ratio, which the ratio and spread checks (made for
brute force's weak, random false pairs) let through. On the blocks measured such pairs were
unsure where true pairs were sure, so the median confidence separates them; pairs of
genuinely identical places matched with high confidence still pass.

**FlexGlue** (Lindenberger et al. 2026, `core/features/flexglue.js`) matches through dense
image features rather than descriptors, so it takes any detector's keypoints, SIFT's
included. Each photo is squashed to 512 × 512 px (bilinear, no antialiasing) and encoded
once by a frozen DINOv3 ConvNeXt-B into a stride-8 map of 256 channels (64 × 64 cells); a
transformer of 9 layers (Fast: the first 5, read out by the head trained for 5) refines
the two maps jointly. Each keypoint of photo A (one per sibling group, at most
`fgMaxKeypoints`, spread over the frame) is sampled from its refined map and correlated
with every cell of B's; a 1.5-entmax over the 3 × 3 cells around the best one gives its
predicted position in B, and it is matched to B's nearest keypoint when the two are
mutual nearest neighbours within `fgMaxDistancePx` (in the 512 px view) and the match
confidence passes `fgMinConf`. The released graph takes the entmax threshold from the top
512 cells of each row; WebSfM's export (`scripts/models/export-flexglue.py`) takes it from
the top 64, which is exact while at most 64 cells carry weight, as they do for the trained
heads, and is faster on WebGPU. Its cost is per pair and barely depends on the
keypoint count (the attention over both 4,096-cell grids is most of it), about 1 s a pair
on a mid-range GPU at 9 layers; it runs on WebGPU only, since the attention outgrows
32-bit WebAssembly memory. Photos turned for a learned detector are fed turned, with
their keypoints in the turned frame. The subset gate does not run for it.

**Geometric verification** (`core/features/verify.js`, both matcher paths) runs on the
recorded keypoints unless the image's sensor has a known lens (Brown, rational or fisheye):
then in its pinhole frame, the putatives undistorted with the K and lens SfM ingest uses
(`core/features/verifyFrame.js`), since a lens bends epipolar lines past the gate in the
outer ring of the frame. An unknown lens, the usual drone case, is verified as recorded.
1. **Fundamental-matrix RANSAC** (`verify_matches_hf`, normalised 8-point of Hartley 1997,
   in `crates/matching`) → inlier mask. Each new best sample gets a **local optimisation**:
   refit F on its inliers and recount, up to four rounds while the set changes, keeping a
   refit only if it explains at least as many points. Samples are drawn **uniformly**; the
   run stops when a clean sample is 99 % certain at the best model's inlier ratio, and is
   capped at 10,000 (COLMAP's cap). Drawing the best matches first (PROSAC, Chum & Matas
   2005) is in the crate behind `MATCH_TUNING.prosacSampling`, off: it cost close-range
   scenes cameras (a pair's model settles on a local optimum of the best-ranked matches and
   misses inliers uniform sampling finds) and gained nothing on real data. Uniform sampling
   registers those cameras at a few per cent more matching time. A homography is also fitted, for an
   **H-vs-F** degeneracy signal. It is logged and flags the pair (`entry.degenerate`), but
   no gate reads it, and the match list shows the ratio (View ▸ Inspect ▸ Matches): seed selection (§4.2) guards against planar and low-parallax pairs by
   its parallax floor and the calibrated five-point solve instead.
   **MAGSAC++** (opt-in, `verifier: 'magsac'`, `crates/matching/src/magsac.rs`; Barath et
   al. 2020): the same samples scored by the σ-marginalised loss (σ uniform on
   [0, σ_max], ν = 4, cut-off 3.64 σ_max = the user's threshold) and polished by
   σ-consensus++ (up to four refits on the points within the cut-off, then IRLS with the
   marginalised weights over the squared gradient of the algebraic residual, so the
   weighted fit minimises the geometric residual). Inliers are still the points within the
   threshold. On real data it is within noise of RANSAC, so RANSAC stays the default.
2. **Inlier-ratio gate**: rejects spurious epipolar fits on repetitive structure (a low
   inlier/putative ratio even when the count looks fine).
3. **Positional-spread gate** (`inlierSpread`): rejects a pair whose inliers (a) collapse
   to few unique locations (several A-points matching one B-location: the duplicate-blob
   signature) or (b) pile into one small region (epipole degeneracy). Measured per image
   as unique rounded positions and bounding-box diagonal.

The decision is a pure function (`core/features/pairGate.js` `evaluatePairAcceptance`).
Its floors are decoupled so one knob cannot sever the graph: `minMatches` is the accept
and H-skip floor; a separate `rawSkipFloor` (≤ `minMatches`) gates the skip on raw
putatives.

**Weak pairs** (COLMAP-style): a valid F with `weakMinInliers` inliers but below the accept
gate is kept as `weak`, a **registration bridge only**: it feeds 2D–3D correspondences to
PnP (`register.js`) but never seeds initialisation or triangulation, so a low-overlap link
survives a raised `minMatches`. Positionally degenerate pairs stay rejected. A user can
exclude a pair (`setPairDisabled`).

**Turned photos** (`core/features/turnSearch.js`, `turn.js`; learned features only).
SuperPoint, DISK and ALIKED with LightGlue hold about ±15° of rotation, so flight lines
flown in opposite directions match as separate pieces, or are tied to the block only by
chance pairs (each under 30 inliers, however many: `turnSearchPieces`). For the photos of
such pieces, each gets a 1,536-px SIFT look
(rotation-invariant), matched against main-block photos (overlap evidence first, else an
even spread, ≤ 40 each); a probe's homography, fitted loosely (1 % of the long side), gives
the rotation at its inlier centre. A probe counts with ≥ 20 inliers; a photo takes the
quarter turn holding 60 % of its probes' inliers, and photos without a convincing probe
take their piece's. Those photos are detected again with their own settings on the turned
raster: the keypoints are mapped back to the photo's pixels, so tracks and geometry never
see the turn, and LightGlue is fed their positions turned about the image centre, as the
descriptors saw them. Their pairs are then matched again; rounds repeat while photos join.

**Subset gate** (`subsetGate.js`, brute force without positions): pre-match a small,
**spatially uniform** keypoint subset (`pickSpreadIndices` grid-buckets so a repetitive
façade does not collapse the sample onto its strong blobs) and skip the full O(Na·Nb) match
when too few survive. Coverage stays exhaustive (loop closures are still found) at a
fraction of the cost. Each image's sample is `fraction × N` of its keypoints (within a
floor and a ceiling), picked once per run and reused for all its pairs, so a real pair with
M matches shows `fraction²·M` putatives. Gated pairs get a second look on a larger sample:
every pair of an image left with fewer than six accepted pairs (4× the sample), and near
misses that reached half the threshold (2× the sample against a 2× threshold; a real
pair's count grows with the square of the sample, a chance count about linearly).

---

## 4. Sparse SfM — incremental reconstruction

Orchestrated in `core/sfm/sfm.js`; the numerical kernels are in `crates/reconstruction`.
Cameras are added one at a time (incremental, not global or hierarchical; Schönberger &
Frahm 2016).

**No pre-SfM pair filter.** Verified pairs go into SfM as they are. A rotation-cycle
(loop-consistency) filter was rejected because the pairwise rotations it tests, decomposed
from the matching-time F with a nominal K, are wrong too often on true pairs (§12). False
pairs are stopped downstream by the two-gate PnP (§4.3), the track filter (§4.9) and the
robust BA (§4.5).

**Pairs checked against the finished model** (`core/sfm/pairAgreement.js`). A false pair
can still win: its matches place a photo, and the model then agrees with the false pair
and disagrees with that photo's true pairs. After each model, every pair (weak ones too)
whose two photos are in it is scored with the solved cameras: inliers on one 3D point,
inliers on two *different* points (split), and the Sampson error under the solved relative
pose (within 4 detection px; pinhole, so approximate under rolling shutter). A pair
disagrees when under half its matches are within that, or when its split matches (≥ 5)
outnumber those on one point; the split count catches a false match shifted along its
epipolar line, which the error alone passes. A photo is contested when more than half of
its scored pairs disagree (≥ 2 scored pairs): pairs, not matches, because each partner
photo is one witness while a repeated façade gives one coincidence many matches (counted
by matches, a strong planted false pair that lost outweighed the photo's few true pairs
and had them named), and at most 2 of them agree: a photo with many agreeing pairs is not
held in place by any one of them, however many false pairs it also has (where two laps
past a repeated façade cross, a photo can have about as many overruled pairs as agreeing
ones, and sit right). Suspects: an agreeing pair between a contested and an
uncontested photo *holds* the contested one in place (the likely false pair, ranked by
the contested photo's share of disagreeing pairs); a disagreeing pair
between two uncontested photos is a false pair the model overruled. "Disagrees with the
model" alone would point at the true pairs. A merged secondary model adds its pairs'
scores before the suspects are found. Nothing is excluded automatically: the log names
the suspects and the user excludes a pair (View ▸ Inspect ▸ Matches). A block of several
misplaced photos whose pairs among themselves outweigh their links out is not contested;
then only the overruled pairs at its edge show.

**Retries and multiple models** (`core/sfm/multiModel.js`). A primary model that registers
less than half the input is retried with up to four alternate initial pairs, keeping the
largest result, so one locally clean but non-growing seed does not decide every later
model. The remaining coherent components of the match graph with at least eight images are
then reconstructed with up to twelve already-registered boundary cameras, and a 7-DOF
similarity is estimated from the overlap. A merge needs at least three shared cameras, low
centre-alignment RMS, agreeing camera rotations and focal lengths, compatible radial
self-calibration and a stable leave-one-camera-out scale. A secondary that fails is kept
as a separate sparse model; the gates are never relaxed to force it in. Secondary recovery
is skipped when every retry leaves fewer than 25 % registered: a tiny primary is no
trustworthy frame.

### 4.1 Intrinsics resolution

`resolveK` derives `K` per image from the fiducial-derived canonical K of a film sensor
(path 0, §5.1), a sensor calibration, EXIF focal length with sensor or film format, or a
scanner **pixel pitch** × format. A declared film or sensor format outranks a pitch: a
format comes off a calibration certificate, while a pitch is usually inferred from the
scanner setting and is the value that goes wrong (an off-standard implied film width is
logged against the standard 230/240 mm aerial format). With nothing known, a
**default-FOV guess** (`fx = image width`) is used and loudly warned, because wrong
intrinsics both distort geometry and stop cameras from registering.

Pixel centres are whole numbers (the first pixel's centre is 0, 0), so a principal point
that nothing gives starts at `((W − 1)/2, (H − 1)/2)` (`core/imageFrame.js`), and the image
frame runs from −½ to W − ½. Metashape and COLMAP count from the first pixel's corner; their
imports and exports shift by ½.

A focal-only **pre-solve** corrects that guess right after registration. Every
self-calibration update passes a plausibility guard (`core/sfm/selfCalGuard.js`): one pass
may move the focal by at most 25 % and end at most 35 % from the nominal focal, which stops
thin-block runaways. A step back towards the nominal focal is never a runaway and is not
bounded: otherwise a focal that drifted while the model was small could not return (a
drone block's focal can drift a third below its EXIF value over the first few dozen photos,
and every later solve that moved it back would be refused). A guessed focal is no measurement (a 153 mm lens on 230 mm film sits
33 % below the guess), so it gets wide bounds instead: 60 % per pass, within [0.3, 1.7] ×
the guess. The lens may move a photo's corner by at most 25 % of its diagonal, counting the
decentring terms with the radial ones (as `distort_norm` applies them) and the frame's b1,
b2, and p1, p2 may not exceed 0.01 (real lenses: a few 10⁻⁴), nor b1, b2 2 % of the focal
(`affinity`). They free with the principal point, earlier than k3,
and trade against it; a radial-only corner check passed p1 = p2 = 0.1, 876 px at the corner
of a 4,000 × 3,000 photo.

### 4.2 Two-view initialisation

`core/sfm/initPair.js`. The seed pair is the best single predictor of how the model grows,
so it is **not** simply the pair with most inliers. Up to `initCandidates` (24) pairs with
the most inliers are probed, each:
- `F → E` (`fundamentalToEssential`), and beside it a **five-point E under RANSAC**
  (Nistér 2004, `core/sfm/essential.js`; `initFivePoint`, on by default, 1.5 px) on the
  K-normalised matches, each of its solutions a candidate. On a near-planar scene the
  uncalibrated F is undetermined and its pose wrong; the calibrated problem has no planar
  degeneracy, but it has a **planar twin**: a second solution that explains the matches
  as well, moving along the plane's normal and tilting it. Two views cannot tell them
  apart, so outside evidence settles it, strongest first (`core/sfm/planarTwin.js`): the
  photos' attitude (omega/phi/kappa or gimbal angles give the ground's up in the camera
  frame; the twin whose plane normal agrees within 20°, every rival at least 10° further);
  a third photo's camera position (each twin places it by PnP against its own points, and
  only the true motion gives the centres the positions' shape); in an aerial project the
  more uniform depth, right when the photos look down. Otherwise the depth rule stands, the
  ambiguity is logged as open, and the first seed retry seeds the same pair with the other
  twin. The depth rule alone fails for a camera moving towards where it looks, pitched less
  than about 45° below the horizon over flat ground: there the twin is the flatter one.
- **pose recovery** by essential-matrix decomposition (`recoverPose`), resolving the
  4-fold ambiguity by cheirality;
- **DLT triangulation**, keeping points in front of both cameras;
- the **median triangulation angle** and the **init reprojection** error.

**Selection.** Among candidates clearing the parallax floor (`minInitAngleDeg`, 2°) the
highest score wins. If none of a batch clears it, the search widens to the next batch by
inlier count, up to `initCandidateMax` (240) probes, as COLMAP keeps searching until a pair
meets its constraints: the highest counts come from viewpoints that barely differ (a drone
hovering or turning on the spot). A pair already ruled out is skipped: if X and Y were each
probed within half the floor of a common image Z, X–Y lies below the floor (triangle
inequality on angles). Only when the budget is spent does selection fall back to the widest
baseline; a fallback below the track filter's floor (1.5°) is reported as unable to grow.

```
score = √cheiralKept × parallaxHealth(angle) × connectivityHealth × growthHealth / (1 + initReproj_median / 4)
```

- **Points enter as a square root**: twice the points is better conditioned, not twice as
  likely to grow the model.
- **`connectivityHealth`**: the pair's match-graph degree (the lower image's) over the
  median image's, clamped to `[initConnFloor, initConnCeil]` (0.4–2). Degree separates a good
  seed from a bad one where point count does not.
- **`growthHealth = max(1, readyViews)`**: a third image is ready when verified edges from
  either seed image observe at least `minMatchesForRegistration` distinct triangulated
  seed points in it. This proves the neighbours reuse the seed's tracks enough for PnP,
  which degree alone does not.
- **Parallax is a gate, not a ranking.** `parallaxHealth` is 1 between a soft band just
  above the floor (`minInitAngleDeg × initSoftFloorFactor`, 2.5°) and a grazing knee at
  `initAngleTargetDeg × 4` (32°), beyond which shrinking overlap is discounted. A ranked
  parallax term anchored at the floor turns small angle differences near the floor into
  large factors and picked seeds that grew a fraction of the model; sufficient
  triangulation angle is a threshold (COLMAP's stance).
- **Reprojection is a tie-breaker only**: it is measured before any self-calibration.

The essential-matrix conditioning σ2/σ1 (well below 1 ⇒ wrong focal) is logged, not scored.

### 4.3 Incremental resection (PnP)

`solve_pnp` in `crates/reconstruction/src/pose.rs`:
- **P3P after Lambda-Twist** (Persson & Nordberg 2018) as the minimal solver: depths along
  the bearing rays, then a rigid **Procrustes** fit to world. It follows the paper's
  formulation but solves every real root of the cubic and skips its Gauss–Newton
  refinement of λ; it is exact on noise-free data, and the pose is refined afterwards. The
  three points are centred and scaled to unit spread before the solve (and the pose mapped
  back), since its degeneracy tests are absolute: a frame scaled small would otherwise
  find no pose. An all-negative λ is negated, not
  discarded (each conic root's depth direction is sign-ambiguous), and the 3×3 SVD treats
  singular values as zero relative to the largest. Chosen over DLT resection because it is
  far more stable on the **near-planar** geometry of aerial and terrain scenes.
- **MSAC** scoring over the P3P hypotheses (Fischler & Bolles 1981, truncated cost).
- **Gauss–Newton** pose polish on the inliers, each round kept only when it does not raise
  the MSAC cost over every correspondence (the fixed-damping steps can overshoot on a weak
  inlier set).

**Correspondence hygiene** (`collectCorrespondences`): a 2D–3D correspondence is used only
when **bijective**. Many→one (ambiguous) and one→many (split track, repetitive structure)
are dropped, since the extras depress the inlier ratio and feed RANSAC contradictions.

**Acceptance: two gates.**
- The PnP inlier threshold `pnpThresh` is **fixed** for the run. An adaptive gate loosens
  exactly when the model is worst and admits poses that damage it further.
- **Gate 1**: an absolute floor (`minPnpInliers`) **and** an inlier fraction
  (`minPnpInlierRatio`); a 6/137 coincidence fit fails.
- **Gate 2 (refine, then recheck)**: after the polish, the fraction within the *tight*
  reprojection threshold must again pass (`minPnpRefineInlierRatio`). A pose that holds
  only at the loose gate is deferred, not accepted; later passes retry it against a model
  that interleaved BA has tightened.

**Order: next-best view** (COLMAP-style): by the count of correspondences to ≥2-view
points, weighted by their spread (4×4 grid occupancy: a tight cluster is ill-conditioned);
raw connectivity breaks ties. Correspondences are cached per pass for score and PnP. The
order is set once per pass, so a photo ranked low could register later in the same pass from
the few points its new neighbours just added, and the photos after it build on that weak
pose (on repetitive facades, onto the wrong one). So, once a pass has registered a camera, a
photo with fewer than `registerWeakCorrFactor` × `minMatchesForRegistration` correspondences
waits for the next pass and is ranked again; it is tried as soon as nothing stronger
registers before it, so no photo is lost (`core/sfm/register.js`).

**Registration check** (`core/sfm/registrationCheck.js`). A photo can register in a wrong
place and stay there self-consistently: it triangulates its own points, so the residuals,
the track filter and every bundle adjustment are satisfied. Once registration is done, each
camera is scored against its five strongest verified pairs: the median Sampson error of
each pair's matches under the two solved poses, then the median over the pairs. A camera
above ten times the model's median (and at least 5 detection px) is taken out of the model,
placed again by a final registration sweep against the finished model, and left out if it
still disagrees: an unregistered photo is better than a misplaced one. A camera placed
early from few correspondences can pass that test while most of its strongest pairs
disagree with the model by the pair check's test (§4, above: the epipolar error, or matches
split over different points). Such a camera is taken out and placed again too, but stays
where it lands: a correctly placed photo beside a repeated façade can have strong false
pairs, and placing it again puts it back where it was. The bundle adjustment after the
check frees the calibration terms the last solve freed, since the calibration was solved
with those cameras where they sat.

**Stalled-model rescue (one shot, `rescueStalled`).** A sweep that registers nothing while
images still link to the model usually means a slightly wrong focal plus a structure gap,
or a **distortion deadlock at the seed** (a 2-view model absorbs radial distortion into its
points, and self-calibration starts only at `distortionCalMinCams` cameras). The rescue
runs a **focal-only** BA (skipped at two cameras, where no intrinsic is identifiable) and a
**retriangulation**, then retries the sweep once with the recheck relaxed to the PnP gate
(`rescueRefineRatio`). The cameras it admits carry the model past the self-calibration
threshold; Gate 1, the final BA and the track filter still apply.

The retriangulation runs twice. The first pass covers every finished pair at the usual
floor (`filterMinTriAngleDeg`, 1.5°). The second covers only the keypoints of registered
photos that a stalled photo is matched to, down to `rescueMinTriAngleDeg` (0.25°). Between
nearby photos in a close-range scene most shared points sit under 1.5°, so a photo with
hundreds of verified inliers to the model could have fewer than
`minMatchesForRegistration` 3D points to resect against (over half of its matches to the
model can be untriangulated). At
0.25° and a 0.5 px match the depth is uncertain by a few per cent, enough for PnP. The
interim track filter drops whatever is still under 1.5° once the new photo has added its
view. Where the rescue does not fire, nothing changes.

**Placement without 3D points** (`core/sfm/relativePlacement.js`, `register.js`
`placeStalled`). A photo at the end of a strip can share its ground with registered photos
without any of it being triangulated, so there is nothing to resect against. After the
rescue, its matches to each of up to four registered partners still give an essential
matrix, and with it the photo's rotation and the direction from that partner. Where the
rotations agree and the directions of two partners cross at 5° or more, the crossing is the
camera centre. The angle is the one between the lines, so a photo on the line through its
partners is refused, behind them or between them: its position along the line is open. With
one partner, or directions that do not cross, at least three 3D points the photo already
sees must agree on the distance along the direction. Over a plane each essential matrix has
a twin (§4.2); the combination the partners agree on is kept. The pose must then
triangulate the photo's matches, or it is left out.

**Self-calibration is refused below 3 cameras** in every pass: a 2-camera model returns
whatever k1 the noise prefers, and the keypoint view is derived from it.

### 4.4 Track management

A **track** is one 3D point seen in ≥2 images; a per-image `keypoint → point` index makes
extension O(1). A new camera's PnP inliers **extend existing tracks** instead of creating
duplicate 2-view points; only matches with neither keypoint on a track are triangulated.
A new point must clear the parallax floor **and** reproject within `filterMaxReprojPx` in
both images, as COLMAP's triangulator requires: a DLT on a wrong match can land 10⁵ px off
and break the next interim BA. `foldOneEndpointMatches` then adds observations where one
keypoint was already on a track (one round of track completion, §4.9).

### 4.5 Bundle adjustment

`crates/reconstruction/src/bundle.rs`. Sparse **Levenberg–Marquardt** with the **Schur
complement**, analytic Jacobians and **adaptive Huber** robustification (Triggs et al.
2000), dependency-free (no Ceres or g2o); the same family as COLMAP's BA.

- **Parameters**: each camera has `t` and a **left-perturbed so(3)** rotation update
  `R ← exp(δω)·R`; points are 3-DOF.
- **Precision across the call**: cameras, points, lens terms and survey targets go in and
  come out as doubles, about the cameras' centroid; only the pixels and weights are f32
  (0.001 px spacing at 10,000 px). Rounding the state to f32 at each call moves a
  converged model's residuals by a few 10⁻⁴ px RMS, far below what any solve changes, but
  doubles let a problem start exactly where another solver starts it.
- **Schur complement**: points are eliminated, leaving a camera (+ intrinsics) system
  stored **block-sparse** (a 6×6 block per pair of cameras sharing a point), so memory
  grows with co-visibility, not cameras². Below 600 unknowns (~100 cameras) it is solved
  by dense Cholesky (in place in the dense copy, inner products in four lanes as the sparse
  factor's), above by a **sparse block Cholesky** (`sparse_chol.rs`). The sparse factor at
  every size would solve faster, but its lower-triangle Schur step on one range is slower
  than the full-matrix one over point chunks below ~100 cameras. The Schur
  step is split over fixed contiguous camera ranges, so results are bit-identical on any
  thread count. The sparse factor orders the camera graph by minimum degree and groups
  its columns into supernodes; a supernode reads only those below it in the elimination
  tree, so disjoint subtrees factor side by side, then the supernodes above them in
  waves, and a big one in row chunks. Each still takes its updates in the same order, so
  the bits do not depend on the schedule. An aerial block's tree is top-heavy (most of
  the work on one chain), which bounds what this buys: the
  waves overlap the big supernodes' serial parts. The ordering depends on the graph
  alone and is kept from one call to the next; a call on the same graph (the decentring
  trial's second solve, a re-solve after a filter that dropped no camera pair) reuses
  it. A small solve (under 64,000 observations with the dense solve, 32,000 with the
  sparse one) runs on one thread in the threaded build: the pool's hand-offs cost more
  than they share there.
- **Past the memory budget: the implicit Schur solve.** Before ordering, the solve predicts
  what the direct path would hold at its peak (`direct_bytes`: the reduced matrix twice,
  the undamped assembly and the damped copy a try factors, plus the larger of the factor
  and the Schur step's lens-group partials, which share one buffer; ≤ 64 B per observation
  and ≤ 400 B per point, measured with a counting allocator on BAL; an observation is kept
  as the caller's u32 and f32, the step written into the tentative points). These buffers
  are allocated once per bundle adjustment, not per try: wasm32's linear memory never
  shrinks, and per-try allocations fragment it, raising the browser's peak well above the
  native one. Two buffers that only spare
  repeated work come after that decision and never sway it: each observation's residual
  terms (32 B, the accepted state's and the trial's, so an LM iteration projects every
  observation once instead of four times), and for the direct and dense solves each
  observation's coupling rows E in f64 (145 B + 24 B per lens slot, written by the
  assembly and read by every try's Schur step and back-substitution, which otherwise
  linearise every observation again, the Schur step once per camera range its point is
  in). Each is kept only when it fits the budget beside what the solve holds, the rows in
  at most a quarter of it; without them the same values are derived again, the same bits.
  Past `BA_MEMORY_BUDGET` (3 GiB of wasm32's 4) the reduced system is **never stored**: only
  B (camera blocks, lens groups, their couplings) is assembled, and PCG multiplies by
  S = B − Σ_p E_p·C_p⁻¹·E_pᵀ through each point's coupling blocks (Agarwal et al. 2010,
  Ceres' ITERATIVE_SCHUR), point chunks summed in a fixed order. The preconditioner is S's
  diagonal blocks (Schur-Jacobi). Each LM step is a truncated-Newton step: CG stops once
  the quadratic model stops falling, i·(Q_i − Q_{i−1})/Q_i < 0.1 (Nash & Sofer 1990, Ceres'
  forcing value), at most 500 iterations; a residual test (‖r‖ ≤ 0.1·‖b‖) asked for far
  more iterations than LM needs. The observations' weighted Jacobian rows are kept in f32
  for the iteration when they fit the budget (re-deriving them each product cost ~3×),
  else re-derived. The lens σ come from one CG solve of S·x = e_i per lens term on the
  implicit S (to 10⁻⁸), the datum held in B and the preconditioner alike. An aerial block's camera graph is
  a 2-D mesh, so its reduced matrix and factor stay small (0.55 GiB of factor at 10,000
  cameras) and the direct solve holds there; a dense camera graph (thousands of photos of
  one site) turns implicit first, its S alone gigabytes.
  Memory alone decides: forced on problems the direct solve holds, the implicit solve can
  be faster on dense camera graphs but ends at a higher cost on long sequences
  ([BENCHMARKS](BENCHMARKS.md#bundle-adjustment-against-ceres-bal)).
  The **explicit PCG** (`{ direct: false }`, block-Jacobi, 10⁻⁶, ≤ 200 iterations) is the
  older path, kept for comparison.
- **Robust cost**: Huber with δ = 2.5 × median residual (re-derived each iteration,
  ≥ 1 px), as IRLS weight `w = min(1, δ/‖r‖)`; step acceptance evaluates the loss that
  weight descends, ρ = q·(2w − w²).
- **Damping**: λ × 0.3 on an accepted step, × 4 on a rejected one (10⁻⁹ … 10⁸). A rejected
  step is retried until one lowers the robust cost, λ reaches its cap, or the step falls
  below 10⁻⁸ of the model's size (Ceres' `parameter_tolerance`). A fixed retry count (8) would
  end hard problems after one iteration; Ceres' ratio-driven
  damping (Nielsen) ended worse on them.
- **Stopping**: an accepted step lowering the cost by less than `functionTolerance` of that
  iteration's cost (10⁻⁶, Ceres' default; ≥ 10⁻⁵ wherever the step is exact, the sparse
  direct solve and the dense Cholesky of a small project, 10⁻⁴ on re-solves of a
  converged model), no acceptable step, or the iteration cap. The comparison stays within
  one iteration, because δ changes between iterations. The tail past 10⁻⁵ is Huber's
  linear part: a tie point with gross residuals in both its views slides a little further
  along its rays each iteration (an IRLS step under-shoots on |e|), the cameras still.
- **Guard** (`core/sfm/baAcceptance.js`): a solve is judged on the objective it minimised,
  not plain RMS. When RMS rises, one Huber cost with δ fixed from the pre-solve residuals is
  evaluated before and after, and the solve is rejected only if that rose too; one whose
  robust cost fell is kept however little its RMS rose (`solveVerdict`). RMS is
  dominated by the gross outliers Huber down-weights, so it can rise while every inlier
  fits better. Each solve logs RMS before and after and a per-iteration trace.

**Checked against Ceres** on the 98 problems of Bundle Adjustment in the Large (Agarwal et
al. 2010; `scripts/bench/suites/bal/`, `crates/reconstruction/examples/bal.rs`): the app's solver
policy and Ceres 2.2 minimise the same ½Σ‖r‖² from the same start. Results:
[BENCHMARKS.md](BENCHMARKS.md#bundle-adjustment-against-ceres-bal).

**Interleaved BA**: a global BA and track filter run as the model grows (COLMAP-style), so
later PnP registers against a tight model and the final BA starts near the optimum. Solves
are **spaced geometrically**: the next waits until the model has grown by
`interimBaGrowth` (2, doubled) since the last, like COLMAP's `ba_global_images_ratio`. Each
solve costs the whole model, so a fixed spacing makes registration quadratic in the image
count. Local BA between global solves (a new camera and its most co-visible neighbours
free) is available but off: it bought nothing measurable.

### 4.6 Self-calibration

Bundle adjustment can refine a **shared** set of intrinsics per **sensor group** (cameras
sharing a sensor id; unassigned cameras are their own group). The terms are a bitmask
(`bundle.rs` `refine_mask`: 1 = f, 2 = cxcy, 4 = k1, 8 = k2, 16 = k3, 32 = k4 (fisheye),
64 = rolling-shutter τ (§4.7), 128 = rig offsets (§4.8), 256 = p1, p2, 512 = b1,
1024 = b2; JS `refineModeMask` parses strings such as `'f,cxcy,p,k1,k2,k3'`):
- `f`: a focal **scale** (init 1, multiplies fx and fy), which keeps per-camera seed
  differences while sharing one DOF;
- `cxcy`: shared principal-point offsets;
- `k1,k2,k3` and `p` (Brown 1966, OpenCV convention): `x' = x·m + 2p1·xy + p2·(r² + 2x²)`,
  `y' = y·m + p1·(r² + 2y²) + 2p2·xy`, `m = 1 + k1·r² + k2·r⁴ + k3·r⁶`, `u = fx·x' + cx`,
  with exact analytic Jacobians (`distort_jac`, tested against central differences); a
  fisheye group's terms are its Kannala–Brandt k1–k4;
- `b1`, `b2`: the frame's affinity and non-orthogonality in pixels, Metashape's terms,
  after the lens: `u = (fx + b1)·x' + b2·y' + cx` (`camera.rs frame_u`), `v` unchanged.
  With `e_x = 1 + b1/fx`, `e_y = b2/fx`, every u-row derivative through the lens becomes
  `fx·(e_x·∂x' + e_y·∂y')`, and `∂u/∂b1 = x'`, `∂u/∂b2 = y'`. A Brown-family group only (a
  fisheye has none); at b = 0 the code takes the plain branch, so a solve without them is
  unchanged bit for bit. They are seeded from the sensor (the lens list's slots 7–8) and
  held unless the refine string names them; Auto never does. `frame_affinity_tests.rs`
  recovers them from a pinhole seed.

**On by default.** `refineIntrinsics: 'auto'` resolves per run (`sfm.js`): **staged** when
no sensor has a calibrated distortion model (EXIF-only cameras, film scans), `'none'` when a
calibrated lens is given. An explicit string overrides it and bypasses staging.

**Staged schedule** (`core/sfm/selfCalSchedule.js`): distortion is barely observable on a
thin model, so terms unlock as it grows. Registration (interim and rescue BA, once
`distortionCalMinCams` cameras are in) solves `f,k1`, but a focal from the metadata or the
sensor table is held in the interim solves (`registrationTerms`, tuning
`selfCalHoldMeasuredFocal`): nadir photos over flat ground cannot tell the focal from the
flying height, and with `k1` the only lens term the focal also takes up the lens's `k2`, so
on a small model it drifts (by a third on a drone block, far from the maker's own
calibration) and bends the model. A guessed focal is still solved, since
registration needs it. Registration also adds `k2` and `k3` at the gates below
(`registrationRadialTerms`, tuning `registrationLensTerms`): with `k1` alone, a lens with a
strong `k2` of the opposite sign is fitted with a `k1` well short of its own, the photos are
placed with that lens, and a nadir block keeps the bend this leaves (a dome in its heights)
after the post-filter passes correct the lens. The principal point and decentring stay with
the post-filter passes, which add `k2` at
≥ 8 cameras and 10k observations, principal point and decentring at ≥ 10 cameras, `k3` at
≥ 20 cameras and 30k observations. Few dense frames reach `k2` and `k3` from 3 cameras when the
model holds the same observation totals at ≥ 5,000 a camera (`denseObsPerCam`): the camera
counts stand in for points seen at many image radii, and a strip of four satellite frames
carries more observations per frame than a block of twenty photos. The principal point keeps
its camera gate, since over a short strip it trades with the attitude. Never on the
unfiltered model, where cx/cy drift. Results
are logged, never written to the sensor table automatically.

**How well the lens is fixed** (`bundle.rs` lens σ, solver slot 9). The solves that settle
the lens (the post-filter passes, and those held by camera positions, GCPs or a DEM) also
return each group's standard deviations: σ² = σ0²·(S⁻¹)ᵢᵢ, S the reduced camera system with
the points eliminated, assembled once more at the solution without damping (the last
accepted step's own S can carry a large λ), σ0² the final robust (Huber) weighted cost
over the redundancy: two per tie or mark observation, one per direction an anchor holds
(three for a GCP, one for a DEM anchor's height) and three per position prior (six with
its orientation), less the unknowns (six per free camera, three
per point, the free lens terms). The seven gauge freedoms of a solve without control are
not subtracted, which lowers σ0 by a negligible share on any real block
(`bundle/sigma.rs`). So each σ is marginal over every pose and point. Each solve S·x = eᵢ gives
the whole column i of S⁻¹, so the same solves give the correlations of a group's terms,
rᵢⱼ = (S⁻¹)ᵢⱼ / √((S⁻¹)ᵢᵢ(S⁻¹)ⱼⱼ) (mean of the two columns' entries; `LENS_CORR_LEN` per group
after the σ). Quality Report ▸ Calibration names the pairs with |r| ≥ 0.8; a unit test checks
the focal–k1 correlation against that of the solved values over 60 noise draws. Without control S is singular
along the seven similarity directions, which move no lens term; the solve holds one camera
and the scale along one baseline, which leaves the lens marginals as they are. Unit tests
check the σ against the spread of the solved focal over 40 noise draws, and against a
dense numerical (JᵀWJ)⁻¹. It holds when each term is weighted by its noise: a tie
observation 1/f², with f the native size over the detection size (`baObservations.js`
`tieWeightOf`: a keypoint is measured in the detection raster, so its σ is one detection
pixel, f native pixels), a GCP mark 1/σ² of its pixel accuracy, camera positions and GCPs
1/σ² of their stated accuracies. Ties share f, so their own balance and the robust loss
(on raw pixels) do not depend on it; only the pull of the survey terms does. Weighting
ties as one native pixel would have them count f² times what they measure, so that on
downscaled film scans or a drone block with RTK positions they outweigh the GCPs and the
positions, and the checkpoints worsen while the tie residuals stay the same. With every
optical axis parallel, a z-stretch of the scene with the focal scaled alike leaves every
image point in place: a nadir block fixes its focal only through camera positions, GCPs or
oblique photos, and its σ then says so. The log gives fx ± σ and what it means for heights
(`focalSigma.js`: σ_f / f of the distance from the cameras to the ground), the model keeps
it (`calibration.groups[].focalSigmaPx`) and the Quality Report shows it. The model also
keeps every solved term's σ (`calibration.groups[].lensSigma`; a held term has none), and
Export ▸ Calibration writes them beside the estimated lens as `sigma_*` columns
(`cameraEstimated.js estimatedCalibration`): only beside a lens the solve moved whole, since
an older model's radial correction on top of the sensor's lens is a different set of terms.

**The lens is solved, not folded** (`core/sfm/selfCalFold.js`). Ingest keeps every image's
keypoints and GCP marks as the lens recorded them (`ingest.js recordedByUuid`), and each
group carries one complete lens: the sensor's at the start (Brown k1–k3, p1, p2; fisheye
k1–k4; a rational lens, which the solver does not model, stays fixed). The keypoints the
pipeline reads are a **view**: the recorded pixels undistorted by the group's current lens
about the image's current K. Every BA fits the **recorded** pixels with the whole lens
(`bundleSession.js lensFrame`, `fullLens`), as COLMAP and Metashape do; an accepted solve
replaces the lens and re-derives each view, and `summary.selfCalDistortion` carries it to
dense and the exports (`displayFrame.js makeFrameModelResolver`).

**Decentring is a measured choice.** Under `auto`, the first solve that would free p1, p2
runs with and without them from the same start; they stay only when they lower the RMS by
`selfCalDecentringMinGain` (1 %, `bundleSession.js`). On a centred or already undistorted
lens they fit nothing and trade with the poses (worse heights); the size of the solved
decentring does not tell the cases apart, the RMS gain does. On a lens that needs them they
remove most of a GCP-free nadir block's dome
([BENCHMARKS](BENCHMARKS.md#drone-blocks-no-positions-in-the-solve)). Under **survey-grade
camera positions** (at least half the priors within `selfCalDecentringHeldSigma`, 0.1 m, on
every axis, and enough of them for a prior solve; `priorRules.js surveyGradePositions`)
p1, p2 stay without a trial. The positions hold the camera heights, and a decentring too
small to lower the RMS still trades with the focal and so with the ground height under
them: on an RTK-only block that gains nothing in RMS, keeping them gives the decentring
Metashape solves and better checkpoint heights; on an undistorted block it is even.
Positions at consumer-GNSS accuracy do not hold the block (keeping p1, p2 there worsens the
checkpoints severalfold), and GCPs alone do not either (film blocks even or slightly worse),
so both keep the trial.

### 4.7 Rolling shutter

`bundle.rs` `bundle_adjust_rs`, `core/sfm/rollingShutter.js`. A CMOS sensor without a
mechanical shutter reads its rows over the readout time τ. Following Vautherin et al.
(2016), row r is seen from C + τ·s·v, v the camera centre's velocity, with the pose taken
at the middle of the readout, s = (r − h/2)/h along the readout axis (the sensor's rows as
the decoded photo shows them; `geometry.js` `readoutFraction`). Vautherin et al. take the
principal row; a fixed row keeps a pose meaning the same moment when self-calibration
moves the principal point; the angular rate is taken as zero (a gimbal
holds the camera). In the solver the shift goes on the point,
x_cam = R·(X − τ·s·v) + t, with s from the **observed** row, so the pose and point
Jacobians keep their form and τ adds one column, −s·R·v. New points between a
rolling-shutter photo and another (`tracks.js` `retriangulatePairs`, `register.js`) are
triangulated through the camera each observation was read by (`geometry.js` `rowCamera`,
`rowTriangulate`), as the reprojection gate then projects them.

Unlike Vautherin et al., who solve each image's velocities, WebSfM takes v from the
camera's neighbours and capture times (a least-squares line through the centres of up to
five photos in capture order, not across a pause over 8 s) and solves **one τ per camera
group** (refine bit 64) in the global solves, from 0; a common error in v is absorbed by τ.
Local and survey-constrained solves hold τ. A camera without a capture time or neighbour,
and every film scan (its file times are the scanner's), is solved as global shutter; Add to the model forces it off. The
first global solve after the track filter also runs without τ, and τ is dropped when it
raises the reprojection RMS or passes 100 ms (`SFM_TUNING.rollingShutterMinGain`,
`rollingShutterMaxTauS`). The reprojection error is a weak judge of τ: with a camera fixed
to a fixed-wing airframe, v is the same in every image, τ·s·v is a constant stretch along
the flight, and it moves the heights of a camera-position block by a decimetre at a
fraction of a percent of RMS, also on a global shutter, where it stands in for an
affinity of the image axes that the calibration lacks. A global-shutter solve hides
the effect: every camera moves alike, so the row offsets become a consistent shear of the
block at sub-pixel residuals.

Every JS projection of a camera with `rs: { v, h, tau }` (`geometry.js projectPoint`)
follows the same model by a short fixed point on the row, and so does guided track
extension's window search, in JS and in the crate (`guidedExtension.js`, `guided.rs`,
the same four steps). **Products** use the principal
row's pose: the sample map (`displayFrame.js makeSampleMap`, option `rs`;
`rollingShutterPixel`) places each pixel's ray on the plane fitted to the photo's sparse
points and projects X_cam − τ·s·R·v, iterated on the row, before the lens and film
transform; a point ε of its depth off that plane lands off by ε times the shift. Shifts
under 0.01 px are ignored; the depth maps' reuse key includes the warp.

### 4.8 Multispectral rigs

`bundle.rs` `bundle_adjust_rig`, `core/sfm/rigModel.js`. A multispectral camera (MicaSense
RedEdge, Altum) has one lens per band, triggered together. Import reads each band image's
capture, band and lens offset from the XMP (`core/io/metadata.js bandMetadata`); each band
is its own sensor. MicaSense records the offset as `RigRelatives` (degrees,
R = Rx·Ry·Rz, band rays into the reference lens frame) and `RigTranslations` (mm). In the
solver's convention a reference-frame point x is R_o·x + t_o in the band frame,
R_o = Rᵀ·R_ref (`core/sensors/rig.js bandOffset`); on MicaSense's sample captures the
predicted band → green homography K_ref·R_oᵀ·K_band⁻¹ agrees with a SIFT homography to
about a pixel, where the inverse convention misses by tens.

**Matching** pairs the reference band across captures and every other band with its own
capture's reference image (`rigPairs`): tracks run through the reference band, and
blue-to-NIR matching across viewpoints is unreliable.

**Bundle adjustment** keeps one pose per capture: x_cam = R_o·(R_c·X + t_c) + t_o. With
refine bit 128 each band's offset rotation is refined (R_o = Exp(ω)·R_o⁰,
∂x_cam/∂ω = −[R_o·q]×) in the global solves only; the reference band has no ω, which fixes
the gauge. The lever arm t_o stays 0: over a nadir block a lever arm b at height H acts as a
rotation b/H, which ω absorbs (residual b·Δh/H²). Poses stay per image in the saved model,
so dense and the orthophoto are unchanged; a band photo that never registered (thermal)
takes its capture's pose through its band's offset. Prior and GCP solves keep the offsets
fixed; local solves free each camera until the next global solve.

### 4.9 Retriangulation, track completion and filtering

After BA settles: **retriangulate** pairs with the improved poses (`retriangulatePairs`,
parallax floor applied first), **merge split tracks** (`mergeSplitTracks`), and run a
**2-pass track filter** removing observations and points with reprojection error above
`filterMaxReprojPx` or triangulation angle below `filterMinTriAngleDeg`. BA runs again after
filtering. The merge runs again at the start of each filter pass: a long track triangulated in
pieces during registration can fail the merge test (every added observation within
`filterMaxReprojPx` of the kept piece's point) while the model is still bent, and pass it once
the model is solved. Left split, its pieces stop tying their photos together; over a free nadir
block that leaves a dome in the heights.

**Track completion** (`completeTracks`, COLMAP's *CompleteTracks*). A verified match with
one keypoint on a point and the other free adds the free keypoint to that point when it
reprojects within `filterMaxReprojPx` and the point has no observation in that image yet.
During registration one round runs after each sweep and interim BA; after registration it
runs **to a fixpoint** (A↔C can enable C↔D) after the retriangulation and merge and before
each filter pass, against the final poses and self-calibrated keypoints.

**Projection-guided track extension** (`core/sfm/guidedExtension.js`; no COLMAP
equivalent). Completion can only use matches that exist, and the global ratio test fails a
feature with a near-twin elsewhere on a repetitive façade. Once poses exist, that ambiguity
is gone. Before the tight filter pass, every point is projected into each registered camera
that does not observe it; unused keypoints within the search radius are compared by
descriptor (RootSIFT) with up to three of the point's observations, and accepted when
closer than the 0.9 quantile of distances within this run's own ≥3-view tracks **and**
better than the runner-up by ratio 0.8. Proposals are resolved greedily, best first (one
keypoint per point, one point per keypoint per image), then filtered and adjusted like any
observation. The search runs per camera on the threaded crate
(`crates/reconstruction/src/guided.rs`, same arithmetic as the JS fallback). The radius is
the filter gate capped at 3 × the model's p90 residual: on a coarse detection scale the
native-pixel gate is far wider than what the model resolves.

**Epipolar-guided pair matching** (`core/sfm/epipolarGuided.js`; COLMAP's guided matching
in spirit, run inside the refinement; Sparse Model ▸ Guided matching, `guidedMatching`, off
by default). The guided extension lengthens tracks that exist;
a pair whose near-twin features all failed the global ratio test has no track there to
lengthen. In the second refinement pass, before the guided extension, each verified pair
between registered cameras searches, for every keypoint of the first photo no tie point
uses, the segment of its epipolar line in the second photo between the depths its
neighbouring tie points lie at (the cells of 64 px around it, widened by 15 %; the photo's
2 %–98 % depth range, widened by 25 %, where fewer than six are near). Unused keypoints
within the guided radius of that segment are compared by descriptor, with the same 0.9
quantile threshold and ratio 0.8 as the extension; proposals are resolved best first, one
to one per pair, triangulated as new two-view points (`retriangulatePairs`, same angle and
reprojection gates), and then lengthened by the extension, filtered and adjusted like any
other. The search walks only the grid cells the widened segment crosses. It is a setting,
not always on: it costs about half again the SfM time, and its gain in camera accuracy is
not the same on every scene.

**Two-view points at output**: they are kept while the incremental solve needs them, but
omitted from the final model when it has a healthy core of ≥3-view tracks. This removes
false matches that slide along an epipolar line, which reproject well in two images but
have no independent confirmation of depth. Tiny or genuinely two-camera models keep them.

### 4.10 Adding images to a saved model

`core/sfm/extendModel.js`. Sparse Model ▸ *Add to the model* starts the
incremental pipeline from the saved model instead of a seed pair, and registers and refines
(§4.3–4.9) only the images it lacks.

- **The same pinhole frame.** The saved model keeps the solved lens and film transforms
  (`summary.selfCalDistortion`, `fiducialTransforms`); every image is mapped into that
  frame (`displayFrame.js makeScanCentreToPinhole`) about its group's solved K, so a new
  image on a known lens lands where a depth map of it would. The model also stores each
  observation's BA-frame pixel: the old images' rebuilt keypoints are compared with those
  and then take them exactly. A median gap above `SFM_TUNING.extendFrameMaxMedianPx`
  (0.5 px) means the features were detected again and are not the model's, and the run
  stops.
- **Fixed cameras.** Self-calibration is off, and every BA holds the model's cameras fixed
  (`bundle.rs fixed_cam`) and takes only the points a new camera sees: a local adjustment
  whose cost grows with the extension, not the model. Camera-prior and GCP solves do not
  run; the fixed cameras already carry them. *Existing cameras ▸ Refined* then runs
  Optimize cameras (§4.11) over the grown model, which outdates what was built from it.

### 4.11 Sparse cleanup and Optimize cameras

**Gradual selection** removes points by reprojection RMS, track length or maximum ray
angle, then runs a fixed-intrinsics BA on the survivors. A disconnected graph, an
under-supported camera or a missing observation rejects the operation before commit.
Calibration transforms survive; derived geometry and the georeference are invalidated.

**Optimize cameras** (Metashape's *Optimize Cameras*) is the same re-solve without the
deletion, freeing the focal length, the focal length and principal point, or the whole lens
(k1–k3, p1, p2; a fisheye's k1–k4) per sensor (`OPTIMIZE_CAMERAS_DEFAULTS.refine`). Each
camera's observations go back to the pixels it recorded with its lens, which the solve holds
(or, for the whole lens, fits; a film frame's b1, b2 stay held), and the views are re-derived
with the lens about the new K, so they match what dense undistorts. A camera whose view was
undistorted by two lenses, or by a rational one, solves the focal in its view instead.
Both re-solves keep the GCP anchors and camera priors of the original solve (§6.4, through
`core/sfm/surveyConstraints.js`), its tie weight (one detection pixel, `tieWeightOf` with the
run's `detectScaleFactor`) and its acceptance rule: an unconstrained solve may not
raise the reprojection cost, a constrained one may within the survey allowance. Without
the constraints a re-solve would pass its own gate while undoing a GCP doming correction.

The tie weight and the camera rig belong to the run, not to the edited model. An edit drops
the run's statistics from the model's summary but keeps `detectScaleFactor` and the rig
(`core/sfm/runBasis.js`), so a second edit, and one after the project is reopened, solves
with the same weights. A saved model that does not record them gets the factor again from
the detection sizes of its photos, and a rig when they are band photos of one and the
default settings hold a rig; the log says so. An imported model was not solved by a run
here and gets neither.

A focal change over 20 % is refused as a runaway, which a cost gate cannot see (the cost can
fall while f doubles).

**Best lens model** (`chooseLensModel`) runs the whole-lens solve four times from the same
start, with k1; k1, k2; k1–k3; and k1–k3, p1, p2 (a fisheye's k4 joins the last), and keeps
the variant with the lowest Bayesian information criterion (Schwarz 1978), n·ln(RMS²) + k·ln n:
n the residual components, two per observation, and k the focal length, principal point and
lens terms freed over all camera groups. The poses and points are the same in every variant
and cancel. A variant whose solve is refused is left out.

---

### 4.12 Merging another project's model

`core/sfm/modelMerge.js`. Import ▸ WebSfM Project ▸ *Its model: Merge into this model*
places another project's solved model (B) in this one's frame (A) and joins them, as
Metashape's Align Chunks and Merge Chunks do; the blocks need not overlap.

- **Points known in both frames.** Every way of placing B gives pairs of points (B's
  frame, A's frame) and one 7-DOF similarity (`georef.js fitSimilarity`) is fitted through
  them. *Photos in both*: each photo both models solved gives its camera centre, and two
  points one span of the shared centres along its viewing and sideways axes. Shared photos
  along one flight line have nearly collinear centres, which leave the roll about the line
  to rounding; their directions fix it. *GCPs and markers*: each one of the same name
  triangulated in both models (§6.2), each from its marks through its own model's lens;
  surveyed coordinates are not needed. *Georeference*: B's camera centres taken through
  B's georeference into B's CRS, converted to A's CRS (proj4, horizontal only; heights pass
  as they are), and through the inverse of A's georeference into A's frame. *Auto* tries
  them in that order and takes the first accepted.
- **Gates.** At least three photos or GCPs; the position RMS of the fit at most 2 % of the
  span of the common points; the leave-one-out scale spread at most 5 %; for shared photos
  the camera rotations must agree (median ≤ 3°, worst ≤ 8°), the same gates as a secondary
  model (§4). A refused merge leaves the imported photos without B's cameras.
- **The merge.** A's cameras win on a photo both hold. B's cameras and points are moved by
  the similarity (a rolling-shutter camera's velocity turns and scales with them). B's
  tracks lose their views on shared photos (they number B's keypoints, and A keeps its
  own) and points left with one view go. Each B camera keeps B's solved lens as its own
  calibration group, which the frame resolver takes before the sensor's
  (`displayFrame.js`). Nothing is re-adjusted: each block keeps its shape. The merged model
  is a new sparse model and becomes the main one; the georeference is fitted again on it.
  *Optimize cameras* (§4.11) then adjusts the two blocks together.

## 5. Camera model & lens distortion

`core/sfm/distortion.js`. **Brown–Conrady** (radial `k1,k2,k3`, tangential `p1,p2`) by
default: `x_d = x·(1 + k1·r² + k2·r⁴ + k3·r⁶) + [2·p1·xy + p2·(r²+2x²)]` and the symmetric
`y_d`, in normalised coordinates. The inverse is **Newton's method on the exact forward
model** with backtracking, to a tolerance; OpenCV's fixed count of fixed-point steps is
off by pixels at the corners of a strongly distorted wide frame. Where the forward curve
r·(1 + k1r² + …) turns back before the observed corner radius no inverse exists, and the
self-calibration guard rejects such a lens (`radial-fold`).

**Models** (`DISTORTION_MODELS`, per sensor): `pinhole` · `radial` (k1) · `radial2`
(k1, k2) · `brown` (k1–k3, p1, p2) · `rational` (OpenCV's k1–k6, p1, p2, radial factor
`(1 + k1r² + k2r⁴ + k3r⁶) / (1 + k4r² + k5r⁴ + k6r⁶)`) · `fisheye1` / `fisheye2` /
`fisheye` (Kannala–Brandt with one, two or four terms, as COLMAP's `SIMPLE_RADIAL_FISHEYE`,
`RADIAL_FISHEYE`, `OPENCV_FISHEYE`). `distortionOf` applies only the active model's
coefficients, so a stale k3 cannot leak; a sensor with no model set uses all five Brown
terms.

**Frame terms** b1 (affinity) and b2 (non-orthogonality), in pixels, belong to the image
frame rather than the lens: any Brown-family model carries them when the sensor has them
(`FRAME_COEFFS`), a fisheye never. They act at the pixel level only: `distortPixel` maps
the distorted normalised point to `u = (fx + b1)·x_d + b2·y_d + cx`, `v = fy·y_d + cy`, and
`undistortPixel` inverts them exactly first (`y_d = (v − cy)/fy`, then
`x_d = (u − cx − b2·y_d)/(fx + b1)`), the same operations as `distort.rs
undistort_brown_pixels`, so the crate's fold is bit-identical. `distortNormalized` leaves
them out. This is Metashape's frame model with `f` as fx, so its calibrations import and
export with them (`metashapeXml.js`); COLMAP and transforms.json get pinhole cameras with
the keypoints already undistorted, as for every lens.

**A pinhole view of the recorded pixels** (the load-bearing design choice): the pipeline
reads each image's keypoints undistorted by its group's current lens (`undistortPixel`), so
F/E, PnP, triangulation and the filters are pinhole, while BA fits the recorded pixels with
the full lens (§4.6). Dense and ortho rasters are resampled through an
undistorted → distorted sample map (`distortNormalized`, closed-form forward), so
PatchMatch, DEM and ortho are pinhole too. The resamplers (`products/undistort.js
rowSampler`) evaluate that map on a grid every 8 output pixels and interpolate it bilinearly
between the nodes; a cell whose centre or edge midpoints stray more than half of 0.005 px
from the exact map, or with a corner the lens cannot place, is evaluated per pixel. A
greyscale scan is warped as its one channel. The F from matching is fitted on still-distorted
keypoints when no calibration is known; the init pair also tries a five-point E (§4.2), and
self-calibrating BA corrects the rest.

**Fisheye** (Kannala & Brandt 2006): `θ = atan r`,
`θd = θ·(1 + k1θ² + k2θ⁴ + k3θ⁶ + k4θ⁸)`, the image point at `θd/r` times the normalised
ray. Keypoints still get a pinhole view for verification, PnP and triangulation, but a ray
more than 75° off-axis has no useful pinhole image and is dropped there
(`FISHEYE_MAX_RAY_DEG`). BA solves a fisheye camera in its recorded pixels
(`crates/reconstruction` `lens_factor`), refining k1–k3, then k4 last in Auto (solved again
without k4 if it would fold the curve back). An uncalibrated fisheye starts as the bare
equidistant projection. Depth maps use the field up to 60° off-axis
(`FISHEYE_DENSE_MAX_DEG`). Results: [BENCHMARKS](BENCHMARKS.md#fisheye-fiord-meetingroom-200-lens).

### 5.1 Interior orientation for film scans

`core/sfm/fiducials.js`. Scanned film has **scan geometry ≠ camera geometry**: each scan
places the frame differently (translation, rotation, slight scale and shear), so principal
point and pixel pitch are otherwise guesses. A metric film camera exposes **fiducial
marks** (4 or 8) whose positions the calibration certificate gives in millimetres in the
camera frame, with the calibrated focal length and principal point.

A sensor is declared `kind: 'film'`. `image.fiducialDetections` (anonymous raster slots
and scan-pixel positions) is kept apart from `sensor.fiducialCalibration` (slot-to-mark
identity, metric coordinates, focal length, principal point), so detection can be run and
reviewed before a certificate is available. Every detection is stored as a **mark**, in
the viewer's pixel-edge convention (pixel i spans [i, i + 1]), whether it was clicked,
found by the shape or template detector, a reseau cross or imported, as GCP marks are
(`core/sfm/pixelConvention.js`). At SfM ingest, and only there, the two are joined into
point pairs (`calibratedFiducialPairs`), each detection moved to the pixel-centre
convention of the keypoints the fit will map (−½ px), and:

1. **A per-image transform** `scan px → camera mm` is fitted by least squares
   (`fitFiducialTransform`): conformal, affine (default) or projective. It yields pixel
   pitch and the RMS residual (µm); affine also reports rotation and shear. Conformal fits
   the proper and the reflected similarity and keeps the closer, so a y-up certificate
   (below) fits it as well as the affine.
2. **One canonical pixel frame per sensor** (`canonicalFrame`): a virtual grid at the
   median fitted pitch, `fx = fy = focalMm / pitch`, principal point mapped into it, so all
   images of the sensor share **one K** (`resolveK` path 0).
3. **Keypoints move** `scan → mm → canonical px` (`scanToCanonical`), indices preserved;
   GCP marks go through the same map.

Scan geometry is **removed once at ingest**; the dense stage reuses the recorded transform
(never re-fits) and composes `canonicalToScan` into its sample map.

- **Axis orientation**: certificates give fiducial coordinates y-up while scan rows run
  down, so scan → mm is a reflection (det < 0). Mapping mm-y straight to canonical y would
  make a mirrored, left-handed camera that no proper similarity can georeference, so when
  a sensor's fits are reflections the canonical frame flips y (`ySign: −1`). A frame
  without `ySign` keeps the plain mapping.
- **Scan orientation** (`core/sfm/fiducialOrientation.js`): detections are named by
  where they sit in the scan, so a scan turned or mirrored on the scanner pairs its marks
  with the wrong certificate marks. Before the fits, each sensor's batch handedness is
  the majority sign of a least-squares similarity scan → mm over the scans as they are;
  each scan then tries the eight readings (quarter-turns, with and without a mirror,
  the mirrored ones at the opposite handedness) and takes one only when it fits at least
  three times better than every other (with a 2 µm floor); otherwise the slot map is read
  as it is. A layout that maps onto itself ties and stays as it is.
- **Distortion order**: the certificate's radial distortion is defined in camera mm about
  the principal point: `scan px →(affine)→ mm →(lens undistort)→ ideal mm → canonical px`.
  The canonical frame is a scale and offset of mm, so the Brown `undistortPixel` in
  canonical px with the canonical K is identical. Fitting k1/k2 from a certificate's
  distortion table is not implemented.
- **Residuals**: a fit RMS above about half a pixel pitch flags mis-clicked marks.

### 5.2 Fiducial detection and calibration

**Detect Fiducials** (`core/sfm/fiducialDetection.js`) is an image measurement and reads
no certificate. The user declares only image priors: mark type (Generic, Right angle, 45°
cut, Frame), corner, side or combined positions, polarity and tolerance. A coarse
grayscale pass finds the film bounds and searches the anonymous slots; accepted peaks are
refined in native-resolution crops within ±3 coarse pixels, with the coarse winner's
prototype and polarity (`nativeRefinePlan`), since the coarse peak is already sub-pixel.
Frame mode measures the frame corners and is not a substitute for real fiducials.

Two independent checks demote suspect marks to review (never delete):
- **Batch consensus**: each slot against the rest of the flight in frame-relative
  coordinates (raster-relative when a frame is missing or weak).
- **Opposite-pair shape gate** (`fiducialShapeCheck`, needs no batch): a camera's
  fiducials are centrally symmetric and an affine scan preserves midpoints, so the
  midpoints of opposite marks must coincide (to 0.2 % of the mark extent). With ≥ 3 pairs
  the pair off the median centre is named; with 2 disagreeing pairs both go to review.

Confident candidates are saved as `fiducialDetections`; uncertain ones stay drafts until
accepted or rejected. A confident frame may also yield a mask for the scanner background.

**Template retry** (`core/sfm/fiducialDetect.js`): scans left incomplete are retried with
**real scan patches**. A template is cut around each slot's strongest mark that passes both
checks (the donor) and matched coarse to fine around the slot's batch-median position,
with a sub-pixel parabola fit to the ZNCC peak. ZNCC, because scans of one batch differ in
exposure and development density, an affine intensity change it is invariant to. A 90°
rotation probe exists but is disabled in the retry: under a symmetric layout every rotation
aligns every mark with some real mark, so it is rarely decidable; per-scan rotation and
mirroring detection is open.

**Calibrate Fiducials** (`core/sfm/fiducialCalibration.js`) maps slots to named certificate
marks, or estimates a robust centred layout from the batch with a declared scan pitch for
scale; both validate per-image fits and need a calibrated focal length. Uncalibrated
detections do not affect reconstruction.

### 5.3 The film frame

**Masks ▸ Edges, Film frame** (`core/maskFrame.js`, `composables/useFrameMask.js`) masks the film
frame per scan without fiducials. The scan is read at 1,024 px; per side, the profile
running inward is the median of each row or column over the middle 60 % of the other axis
(a white data card or dial on the frame stays out of a median). With the photograph's level
the median of the profile's middle and the frame's the darkest value within the outer 25 %,
the threshold is halfway between; walking in from the edge, the frame must begin within 5 %
(past a bright scanner bed) and ends where the profile stays above the threshold for 3 % of
the side, so a thin bright line inside the frame does not end it. A side darker than the
photograph by less than 15 % of the scan's range has no frame. Scans of one size are then
made consistent: a side more than 1.5 % of the scan from its group's median takes the median
(dark ground or sky at the edge, a bright mark on the frame), as hist_sfm's per-view frame
template does. The mask reaches an inset (default 0.5 % of the long side) inside the frame
found, for the notches and rounded corners. On film scans it registers as well as a frame
drawn from the fiducial corners, with slightly more points and a lower registration error.

### 5.4 Text on the photos

**Masks ▸ Text** (`core/ocr/`, `composables/useTextMask.js`) masks the text printed on
or beside the photograph (frame numbers, the data strip, data cards, annotations), whose
identical copies on every frame of a camera would otherwise match between frames. The
photo is read at most 2,560 px on its long side (about 1/4 of a 10k film scan, where the
data line is 20–30 px high) with PaddleOCR's PP-OCRv5 mobile models on ONNX Runtime Web,
one photo per worker:

- **Detection** (DB, Liao et al. 2020): the network gives each pixel a text probability.
  It reads 960-px tiles overlapping by 128 px whose probability maps are stitched before
  any box is found, so a line across a seam stays one box (960-px tiles: 8.5 s and 350 MB
  for a 10k scan on one thread; 1,280: 15.5 s and 603 MB). Regions above 0.3 become their
  minimum-area rectangles, kept at a mean probability ≥ 0.6 and grown by DB's unclip
  (area · 1.5 / perimeter), PaddleOCR's post-processing exactly.
- **Recognition** (CTC, Graves et al. 2006): each box is cut out upright 48 px high and
  read in both ways it can lie (a wide box as it is and turned half round, a tall one a
  quarter turn either way), keeping the reading with the higher mean character
  probability; data strips run along a side, and frames are scanned upside down.
- **What is masked**: a line read at ≥ 0.9 with at least three letters or digits, where it
  was found. Buildings, field edges and crevasses are detected too; over a town they read
  below 0.9 or as one or two characters (a roof as "T"), while a frame's printed project
  code, scale and date read at 0.98 or more. With **Recurring text** on, lines read at ≥ 0.5 are clustered per camera in
  shared coordinates (film mm through the fiducial fit when every frame has one, else
  fractions of the photo; overlap ≥ 0.5 of the smaller box, areas within 4×), and a cluster
  on at least max(3, 20 %) of the frames is masked on all of them as the boxes' outer
  quartiles (as hist_sfm's `text_regions`), so dials and a frame counter are masked where
  glare hid them. The scene moves between frames, so what is not text does not recur.

The lines read (text, score, box) are kept on the image record (`textLines`), so a second
run with other settings only redraws the masks.

Effect on a film block: unmasked, the print and the frame match between frames, so every
pair is accepted, cameras are lost and the registration check is poor; text masks alone
register every camera with about twice the points; a frame mask (inside the corner
fiducials) does better still and drops the pairs the print made. Printed text usually lies
outside that frame mask, so text masking adds to it only where print lies inside the
photograph.

### 5.5 Colours and flat areas

**Masks ▸ Colour** and **▸ Flat areas** (`core/maskContent.js`,
`composables/useContentMask.js`) mask by what a photo shows, one photo per worker, on the
photo reduced to 2,048 px on its long side; the 0/1 mask is scaled up to the photo with
bilinear filtering and cut at one half, so its edge is not blocky.

- **Colour key**: *Dark* takes pixels whose brightness (Rec. 601 luma) is at most the
  tolerance × 255, *Bright* those at least 255 − tolerance × 255, *Colour* those within the
  tolerance × 255 of a picked colour in each of R, G and B (a max-channel distance).
- **Flat areas**: the mean of |∂x| + |∂y| (central differences on the grey image) over a
  29 × 29 window; an area is flat below the threshold (default 2 grey levels). Judged at
  2,048 px, a clear sky lies near 0 and asphalt, gravel and grass well above 2; at 1,024 px
  their fine texture is averaged away and pavement read as flat. Film grain counts as
  texture, so the default takes a scan's hazy sky above the horizon but not its snowfields.

Each rule's raw mask is opened, then closed (radius 3 px, so dense speckle such as dark
grain is dropped before it can be joined into an area), islands and holes smaller than
0.2 % of the photo are dropped and filled, and by default only the areas connected to the
photo's border are kept: a sky, a backdrop and a scanner bed touch it, a shadow or a wall
inside the scene does not. The rest is grown by the margin asked for (native px times the
reduction). A photo whose mask would cover more than 90 % is left as it was and logged.

### 5.6 The object

**Masks ▸ Object** (`core/objectMask.js`, `composables/useObjectMask.js`) masks everything
but the object. The segmentation model of Smart Select (SAM 2) is prompted with one point per
photo: the photo's centre, or the point the sparse model's cameras look at, projected into the
photo through its lens. That point is the least-squares point nearest every camera's viewing
axis, Σ (I − d dᵀ)(p − c) = 0, and is refused with fewer than three cameras, with axes close to
parallel, or when it lies behind more than a fifth of the cameras. Of the model's three
candidates (a part of a part, a part, the whole) the largest that can still be an object is
taken, since the most confident is often only a part. The segment is grown by the margin and
inverted; one under 1 % or over 95 % of the photo is no object, and the photo is left as it was.

---

## 6. Ground control points & georeferencing

GCPs play two roles: a **post-hoc similarity fit** that places the model in a CRS (§6.3),
and **constraints inside bundle adjustment** that correct its shape (§6.4).

### 6.1 A GCP's shape

Surveyed `x/y/z` with per-axis 1σ accuracy, optional XY/XZ/YZ correlations, accuracy
provenance and vertical datum; pixel `observations` `[{imageId, px, py, accuracyX,
accuracyY}]` with per-observation 1σ; an `enabled` flag; and a `role`:
- enabled **controls** enter the similarity fit and anchored BA;
- enabled **checkpoints** are triangulated and reported against the fit but never
  constrain it, so their CRS RMSE is independent accuracy;
- disabled points enter neither. A point with < 2 marks is unusable (flagged).

Delimited-file import accepts per-row X/Y/Z or horizontal accuracy, correlations and pixel
accuracy; import-wide presets cover 1σ, 2σ, 95 % per axis, HRMS/VRMS and CEP95, in metres,
source-CRS or project-CRS units. Unknown uncertainty excludes a point from control but
keeps it for marking and reporting. A CRS change propagates the full covariance through
the local transform Jacobian and rescales Z between units.

### 6.2 GCP triangulation

`core/sfm/gcpTriangulation.js` places a GCP's marks in the current SfM frame for the
georeference fit (§6.3), the accuracy report, the anchored-BA targets (§6.4), the marking
guides (§6.6) and target detection (§6.7). Every mark is first mapped through its image's
chain (scan → canonical, then the group's solved lens removed; `displayFrame.js`
`makeScanToPinhole`), since marks are clicked on the raw photo. Camera poses are fixed;
only the point moves.

- **Seed**: two-view DLT on the widest-baseline pair (camera-centre distance, a parallax
  proxy before the point is known), the same WASM routine as SfM.
- **Refinement**: Gauss–Newton on the summed reprojection error over **every** mark
  (plain JS: a handful of points), `∂u/∂X = (fx/z_c)·(R₀ − (x_c/z_c)·R₂)`,
  `∂v/∂X = (fy/z_c)·(R₁ − (y_c/z_c)·R₂)`. This is what makes a third to Nth mark count.

**Robust mode** rejects marks in two stages, and the order is the method:
1. an **IRLS fit under Huber** (δ = 2 px, `w = min(1, δ/|r|)`), so a wild mark pulls with
   bounded force;
2. a **median cut** on that fit's residuals: drop views beyond `max(3 × median, 25 px)`,
   only while ≥ 2 marks survive.

Least squares has a breakdown point of zero: an outlier drags the point until its own
residual looks ordinary, so a median cut on that fit rejects nothing. The Huber fit
separates the residuals first. The 25 px floor (`SFM_TUNING.gcpRobustFloorPx`) keeps a
clean set (median ≈ 0) from losing honest marks to noise: the cut is for misclicks, so the
floor is a misclick's size, not a marking accuracy. The **final fit is plain least squares over the
survivors**. Rejected marks are still reported (`perViewReprojPx`, the guide's
`rejectedCount`), and rejection is scoped to that one prediction: the UI says "7 of 9
marks", not "2 ignored".

**Who uses which.** The georeference fit, the accuracy report and anchored BA use **plain**
mode: every placed mark reaches them, because dropping one would hide exactly the
disagreement the report exists to show. The guides (§6.6) and target detection (§6.7) use
**robust** mode: aids that must stay useful, so one misclick must not drag the prediction
in every other image.

### 6.3 Post-hoc similarity fit

`core/products/georef.js`. The SfM frame has a 7-DOF gauge (scale, rotation,
translation). Products in a real CRS come from a **7-parameter similarity**
`dst ≈ s·R·src + t` by **Horn's closed-form absolute orientation** (Horn 1987: the top
eigenvector of the 4×4 `N` built from the cross-covariance; no SVD dependency). When GCPs
carry anisotropic covariance, all seven parameters are then refined against the full
Mahalanobis objective.

Correspondences are **triangulated GCPs ↔ surveyed coordinates** when ≥ 3 GCPs
triangulate (preferred: GCPs define accuracy), else **camera centres ↔ camera positions**.
A sensor with a GNSS lever arm (§6.4) gives antenna positions, so its cameras pair as the
antenna points `C + Rᵀ·a / s`: fitted first with the centres, then twice more at the latest
scale `s`. The DEM-held placement's RMS and Evaluate ▸ Pose Residuals compare the same points.
Positions along one line pass the collinearity test on their noise alone while the roll
about the line stays arbitrary, so the fit reports it: `σ_roll ≈ σ/√(n·λ₂)`, σ the per-axis
residual and λ₂ the second eigenvalue of the targets' covariance (`georef.js`
`rollAboutStrip`). For a strip-like layout (λ₂ < 0.1·λ₁) above 1°, each camera adds a point
one span along its viewing axis in both frames: from its omega/phi/kappa, or straight down
in an aerial project. Without either the fit is refused. The bundle adjustment's prior
frame (§6.4) does the same from omega/phi/kappa.
A model held to a reference DEM by its camera positions is not fitted: it is placed in the
frame of the hold's last round, moved in height between the cameras and the DEM (§6.5).
`gcpAccuracyReport()` gives the per-GCP CRS residual and per-mark reprojection error.

**Camera positions** come from imported pose files (preferred) or EXIF GPS, transformed
into the project CRS at ingest; without altitude they serve the map and preselection only.
EXIF altitude has an unknown datum and a conservative default accuracy unless vendor RTK
fields (DJI `RtkStdLon`/`RtkStdLat`/`RtkStdHgt`) give one. Drone XMP gimbal yaw/pitch/roll
is converted to omega/phi/kappa (never the airframe's attitude); true-north attitude and
RTK sigmas are rotated into the grid including meridian convergence, from canonical ENU
values kept so a CRS change does not accumulate error.

**The fit is done in a local metric frame, not in grid coordinates**
(`core/products/localFrame.js`, `georef.js` `fitGeoreference`). A similarity assumes both
sides are Cartesian. Grid E/N carry the projection's point scale factor k (0.973–0.980 near
the pole in EPSG:3031) while heights do not, and the grid ignores Earth curvature, so a
fit to grid + height leaves metres of model error over a few kilometres that perfect
control cannot remove, and compresses relief by k. A conformal projection is locally a
similarity, so the frame divides out k about the targets' centroid, corrects k's variation
to second order (fixed by ∇log k for a conformal map), places a point h above its foot at
ζ·(1 + h/R) along the tilted normal and restores the curvature drop |ζ|²/2R. That closed
form alone leaves a residual that grows with the cube of the distance in any CRS (the arc
on the ground is not the chord in the tangent plane, k's curvature is not in the series,
the ellipsoid's two radii are one R): about 1 cm at 10 km, 1 m at 50 km, 8 m at 100 km,
and at 100 km a camera 170 km up sits 20 m too high. So when the block's extent is known
(every caller passes it), the frame samples the CRS over twice that radius, takes each
sample's foot and ellipsoid normal in the tangent frame at the origin (axes: the grid's
east and north there, the normal up) and fits what the closed form misses (foot E, N, U
and normal E, N) with a Chebyshev polynomial in ζ (`fit`), of the lowest degree (up to 8)
that leaves under 0.05 mm, the normal's part counted at 20 km of height. A point is then
its foot plus h along its normal, exactly as on the ellipsoid, and the inverse is a fixed
point on that map. Against ECEF every distance in a ±120 km UTM block with heights to
7 km holds to under 1 mm (`localFrame.test.js`). A frame saved without `fit` maps by the
closed form, as before. The similarity carries the frame (`sim.local`)
and every consumer maps through it back to the grid; GCP precision scales by 1/k
horizontally. Without a projected CRS the fit is the plain grid fit.

### 6.4 Camera positions and GCPs inside bundle adjustment

**Camera-position priors.** After sparse SfM the centres are Horn-fit to the positions, and
the inverse maps each position into the SfM frame. The solver adds `C − target`
(`C = −Rᵀt`, Jacobian `[−Rᵀ | −Rᵀ[t]×]`), weighted by the positions' inverse variances.
Those are per survey axis (E, N, Up); the solver gets them as a full precision matrix in
SfM axes, `s²·Rᵀ·diag(1/σ²)·R` (the fit `dst = s·R·src + t`), so an RTK block's loose
height stays vertical whatever pair seeded the model. Two rounds let
the fit settle; a bounded reprojection-increase guard rejects what noisy positions would
buy at the images' expense.

- **Intrinsics are re-estimated** with the terms of the last post-filter pass
  (`cameraPriorRefineIntrinsics: 'auto'`; an accepted solve replaces the lens, §4.6). A
  nadir block measured from its own images has a focal–flying-height correlation, and its
  distortion error bends it into a dome; the positions cannot remove that without changing
  f and k. With loose positions (consumer GNSS, the 5 m import default) the weight is small
  and the intrinsics stay where self-calibration put them.
- **GNSS lever arm**: the priors are antenna positions, a lever arm `a` (camera axes, per
  sensor) from the centre. The antenna is at `C + Rᵀ·a`, so the similarity is fitted to the
  antenna points and each target moved back by `Rᵀ·a / s` (`core/sfm/surveyConstraints.js`,
  rebuilt every round). Without it, self-calibration absorbs the offset into the principal
  point.
- **Survey frame** (`cameraPriors.js` `surveyFrameFor`): GCP anchors and camera priors
  share one frame, the §6.3 local metric frame for a projected CRS or a survey-centred
  azimuthal-equidistant metre frame for a geographic one, used only in the adjustment. With
  GCP anchors, their similarity defines the target frame for both.
- **Orientation priors**: a complete omega/phi/kappa (imported or from XMP) constrains the
  same passes. The angles follow Metashape and Pix4D: R = Rx(ω)·Ry(φ)·Rz(κ) turns the
  photogrammetric image frame (x right, y up, axis −z) onto the ground, so its columns are
  the photo axes in project coordinates. Rᵀ is converted to the solver's camera frame
  (x right, y down, axis +z) and composed with the SfM → project rotation. The residual is
  the wrapped rotation vector `Log(R R_targetᵀ)`, with per-axis 1σ turned into a full
  tangent-space precision matrix. Incomplete orientations act as position priors only.

**Focal–height check** (`core/sfm/focalHeight.js`, a warning that changes no result). Over
a flat block of nadir photos the focal and the camera distance trade one for the other: a
camera with a focal (1 + ε) longer at a distance (1 + ε) greater takes the same photo, so
with every camera at one height the block can move its ground by ε·H (H the flying height)
at no image cost [Benassi et al. 2017: δz = m_b·δc]. Survey-grade positions fix the
cameras, so the error lands on the heights. With the ground fixed in the network, a focal
error changes the cameras' height differences by ε·Δh, which the positions see: they see
the share r = Δh / H of what the focal does to the ground. Least squares on the camera
heights alone gives σ_ε ≈ σ_z / (NMAD_h·√N) (N photos, σ_z their vertical σ), so the focal's
part of the ground's height error is σ_z / (r·√N), which on an RTK block flown at one
height agrees with the focal error a profile of the solved focal shows. The check runs at the end of Sparse Model and warns when: at least half
the camera positions are survey grade (≤ 0.1 m on every axis, the decentring hold's test,
`surveyGradePositions`); a solve held by them refined and kept a group's focal; no
GCP-anchored or DEM-held solve was kept; at most 5 % of the photos tilt more than 20° from
straight down (nadir capture: a few degrees with a gimbal, up to about 15° on a fixed wing
in wind; oblique capture 25–45°, and the depth across an oblique frame fixes the focal);
and r = NMAD of the positions' heights / (their median − the sparse cloud's median height,
in the SfM → survey similarity of the cameras onto their positions) is under 5 %
(`focalHeightMaxSpreadRatio`). 5 % is where σ_z / (r·√N) equals σ_z for a block of about 400
photos, and what a second flight 7 % of H higher gives (a two-height block's NMAD is 1.48 ×
half the step); one flying height holds 1–3 %. The log line and the Quality Report's
Calibration section give H, the spread, r and H × 10⁻⁴, the height a focal 0.01 % off
moves the model. A fixed-wing block just above the threshold holds its focal better than
its heights alone predict: its tilts help.

**GCP anchors.** `bundle_adjust` accepts an **anchor residual** `δᵀPδ` on chosen 3D points
with the full GCP precision matrix `P` (CRS covariance rotated and scaled into the SfM
frame). Each anchored GCP is an extra 3D point with its real marks, pulled toward its CRS
position mapped into the SfM frame by the current similarity. The anchor touches only that
point's 3×3 Schur block, so it is free to add. Anchors and position priors are Huber-robust
in σ units (`baSolver.controlHuber`): δ = max(3, factor × the median Mahalanobis length at
the start of the solve), taken **per kind of control** (GCPs, DEM anchors, position priors;
`bundle/problem.rs` `ControlDelta`), since each kind has its own σ scale and start: pooled,
a few survey GCPs metres off a domed block sit at tens of σ next to thousands of DEM anchors
or GNSS positions at a fraction of theirs, and would all be weighed down as outliers.
`runGcpAnchoredBundleAdjust` runs
*triangulate → Horn fit → inverse-transform targets → anchored BA* twice, against a poor
seed fit. With at least four control GCPs (`gcpRefineIntrinsicsMinGcps`) the anchored solve
also refines the intrinsics the last self-calibration pass refined: over a nadir block only
control pins the focal, and a fixed wrong focal leaves its height error in place (on a
film block, tens of metres at the checkpoints where the refined focal gives about one).
Three GCPs fit the similarity exactly and leave nothing to pin it, so three keep K fixed.
A GCP marked in **one** registered photo (`singleMarkGcps`) cannot be triangulated and stays
out of the similarity, which still comes from the GCPs with two or more marks. It joins the
anchored solve all the same: its point starts at its CRS position mapped into the SfM frame,
its anchor holds it there to the GCP's precision, and its one mark pulls that photo's ray
through it (as Metashape treats a marker seen in one photo). On a strip of few long frames
these are the GCPs at its ends, which no other photo sees; without them the ends are held by
tie points alone. They do not count toward `gcpRefineIntrinsicsMinGcps`: a single ray pins a
photo, not the relief that separates the focal from the flying height. The
**final** georeference for products is a fresh post-hoc fit (§6.3);
anchoring only has to be good enough to correct the shape.

**Camera heights beside GCP heights.** The joint pass holds camera positions in the GCPs'
similarity, so both sets must give heights in one vertical datum (§9.1). They often do
not: a drone's RTK heights are ellipsoidal, a survey's GCPs orthometric, the two apart by
the geoid undulation N (tens of metres). With both at centimetre σ the solve settles the
conflict through the focal–height trade-off of a nadir block, focal error ≈ N / flying
height with relief scaled by it, and every residual stays small (a synthetic 27-camera
block at 60 m, `priorHeights.ba.test.js`: N = 5 m gives fx +9 % and 0.29 m height scatter). So
(`surveyConstraints.js` `priorHeightRule`, `priorHeights`):

- both sets declare one datum each and both convert: the store converts the camera heights
  into the GCPs' datum before the solve (`sparseRun.js` `posesInControlDatum`);
- one known datum: the positions hold all three axes;
- known to differ and not convertible: the positions' heights are moved onto the GCPs' by
  the median offset between them (position − camera placed by the GCP fit), and held;
- either unknown (every EXIF position): that offset is compared with max(5 σ Z, 2 % of the
  height above the GCPs). Above it, the heights are moved likewise, with a warning.

Moving keeps what the heights still know: their differences, which hold the block against
bending. Giving them no weight loses that: checkpoint heights come out worse with the heights
dropped than moved, and moved comes close to converting them into one datum. A datum offset and a focal error both
  shift every camera height alike over a nadir block, so only the size tells them apart:
  2 % is a large self-calibration focal error, geoid undulations are mostly far above it.

After the two rounds, a mean camera-height residual above 5 σ Z is warned about as a
possible datum or antenna-offset error too small for the test.

The constraint builders (`core/sfm/surveyConstraints.js`) also serve §4.11.

### 6.5 Holding the block to a reference DEM

`core/sfm/demAnchors.js`, `bundleSession.js` `runDemAnchoredBundleAdjust`. Georeference ▸
**Hold to a reference DEM** adds one survey-constrained pass after the camera-prior and GCP
passes. A block held only by loose positions or a few GCPs keeps the
focal–distortion–curvature correlation of §6.4 and can dome by metres at small residuals.
A reference DEM (lidar, Copernicus, SRTM) is wrong locally by metres but not bent, so many
weak height observations from it constrain exactly that low-frequency mode.

- **Anchors**: every live tie point with ≥ 3 views is mapped into the survey frame (through
  the GCPs' similarity when ≥ 3 triangulate, else the camera positions'), sampled on the
  reference, and kept on stable ground. Height differences beyond max(4·NMAD, 3σ) from the
  median are left out (buildings missing from the DEM, moved ice, blunders); at most 4,000
  are kept, one per grid cell. σ is at least the NMAD of the differences about their
  least-squares quadratic surface: a DEM that disagrees by metres locally (cliffs at its
  cell size, trees, changed ground) is not held at a declared ±2 m, while the smooth part
  (the bend being removed) does not count. Each becomes a GCP-style anchor on a real point, with target
  = the point moved vertically onto the DEM and a **rank-one precision**
  `P = u uᵀ / (σ·ℓ)²` (`u` the survey vertical in the SfM frame, `ℓ` the SfM length of one
  survey unit): held in height, free horizontally, which a coarse DEM cannot judge. The
  frame's own GCP anchors and camera priors stay in the solve; without them the frame
  drifts in scale between rounds.
- **Rounds**: two, the anchors rebuilt in between (a point that moved sideways meets the
  DEM elsewhere), each with the last pass's self-calibration mode. Fixed intrinsics cannot
  undo the bend.
- **Sampling**: the worker receives the reference once as a height grid in the survey frame
  (`core/sfm/demHoldGrid.js`, ≤ 400 × 400 over the cameras and GCPs grown by half the
  block, NaN off stable ground), in the vertical datum of the control, sampled bilinearly.
- **Placement**: with ≥ 3 GCPs the model is refitted to them afterwards (§6.3), as they
  are accurate. With camera positions alone a refit would undo the hold's height, as it
  puts the block back at the height of the positions. So each round
  fits the frame to the cameras (an outer iteration that also pulls a badly guessed focal
  in), and the model is placed in the last round's frame (`summary.demHold.sim`, kept on
  the cloud as `heldFrame`, georeference method `dem-hold`). A rigid vertical shift of the
  block changes no image residual, and at a DEM's σ of metres the anchors and positions
  are ~10⁻⁴ of the cost, so the iterative solve leaves that direction where it starts;
  the frame is moved by its least-squares value instead,
  `d = (W_dem·median(dz) + Σ wᵢcᵢ) / (W_dem + Σ wᵢ)`, cᵢ each camera's height above its
  position and W, w the inverse vertical variances.
- **Height outside the solve**: with camera positions as the frame, each target is the DEM
  plus the median difference (`demAnchors` `relative`), so the solve sees the DEM's shape and
  not its height, and `d` above sets the height afterwards. Drone GPS heights are off
  together by an amount no residual shows, often metres. A solve given the DEM's height as
  well meets both through the block's **size** (a larger block has its ground further below
  its cameras) or its focal, which moves the edges sideways; a shift of the finished block
  touches neither. Where the positions' heights happen to be right, the DEM's height could
  have corrected the focal; that is given up, as nothing in the data says when they are.
  Where a camera's focal is only the default field-of-view guess, the DEM keeps its height in
  the solve: it is then what tells the focal, and held at the height a wrong focal gives the
  ground, the DEM's relief would drive the focal further off. With
  ≥ 3 GCPs in the solve the DEM keeps its height: surveyed control has no such offset.
- **Datums**: the DEM sets the height only when its heights and the control's are in one
  known datum (converted, or the same ellipsoidal or global-geoid datum). Otherwise each
  target is the DEM plus the median difference (`demAnchors` `relative`), so the hold keeps
  the shape and the control alone places the model: undeclared EXIF heights tens of metres
  off the DEM's datum would otherwise pull the block towards the DEM and shrink it.
  A block held by loose positions comes to within a few decimetres of its checkpoint
  heights when held to a global DEM at σ 2 m; a tighter σ bends the shape. Where the DEM
  disagrees with the tie points by metres (cliffs, an active pit), a declared ±2 m would
  worsen the shape; σ at the local scatter (the floor above) keeps it and still moves the
  heights towards the DEM, and a DEM that agrees closely changes nothing.
- **What it fixes and what it does not**: the ground's height and the block's bend. A focal
  a fraction of a percent short leaves the ground right and the cameras low by that
  fraction of the flying height, so camera heights against GPS are not the measure of a
  held block; checkpoints are. On historical film placed by Find GCPs, where the photos
  disagree with a polar DEM by tens of metres on steep rock, the σ floor takes over and the
  hold narrows the scatter on stable ground it did not use, by a little to a third; it
  does not correct a horizontal misplacement of that size (§6.10 does).

### 6.6 Guided marking

`core/sfm/gcpGuides.js`. Once cameras are posed, the existing marks constrain where the
next one can be, so **epipolar geometry** aims the user (like Metashape's guided marker
placement). For a target image and a GCP marked on other **registered** images:

- **One other mark** → its **epipolar line**. With `R_rel = R_B·R_Aᵀ`,
  `t_rel = t_B − R_rel·t_A`, `E = [t_rel]ₓ·R_rel`, `F = K_B⁻ᵀ·E·K_A⁻¹`, the line is
  `l = F·x_A`, normalised so `a² + b² = 1` (a true pixel distance). A zero-baseline pair is
  rejected; with several candidates the widest-baseline source is used.
- **Two or more** → the GCP triangulates (§6.2, robust) and reprojects to one predicted
  pixel. A point behind the target camera falls back to the epipolar line.

Every placed mark sharpens the guide in the images still unmarked. Guides are drawn for
GCPs not yet marked on the image (a marked one shows its reprojection error), and they come
back to raw pixels through `makeCanonicalToScan`: a point maps exactly; an epipolar line is
straight only in the pinhole frame and is drawn as the chord through two mapped points.

**The guide is never applied to the mark** (no snap-to-guide, by design). A guide is
derived from the reconstruction; snapping would feed the model's own estimate back as
ground truth. Anchored BA and the similarity fit assume marks measure the *world*, and the
gap between the guide and the click is the most useful signal precisely when the
reconstruction is wrong.

### 6.7 Detecting GCP targets

Tools ▸ Images ▸ Detect targets (`core/sfm/targetDetect.js`, `tagDetect.js`).

**Checker mats** carry no identity, so they are searched only where a GCP is expected
(triangulated from ≥ 2 marks, §6.2 robust, or placed from its coordinates through the
inverse georeference), projected into each registered photo and through the lens to raw
pixels. The detector keeps maxima of the saddle response (−det of the Hessian) whose four
quadrants alternate dark and light at the expected half-size (from mat size, depth and
focal length), and refines the best like OpenCV's `cornerSubPix`. Score: quadrant contrast.

**AprilTags** (tag36h11; Olson 2011, Wang & Olson 2016) carry their number, so the whole
photo is searched, following AprilTag 2 in outline: an adaptive threshold (integral image)
and 4-connected dark components with a ring's dark share; a quadrilateral from each convex
hull (the farthest pair of hull points and the farthest point on either side); each side
refined to sub-pixel from the strongest brightness step across its middle 70 % and a
total-least-squares line refitted without samples beyond 3 × the median residual, corners
where the lines meet; a homography from the 8-cell box, the black ring checked against the
white border, and the 36 data cells in four rotations matched to the nearest of 587 codes.
At most 2 wrong bits are accepted (distance 11 would allow 5; 2 keeps random patterns out);
score (11 − 2·errors)/11.

**ArUco markers** (OpenCV's DICT_4X4/5X5/6X6; Garrido-Jurado et al. 2014) use the same
detector with another family (`core/sfm/tags/aruco.js`): an (n + 2)-cell box, n × n data
cells read row-major, correctable bits min(2, ⌊(d − 1)/2⌋) with d the dictionary's
smallest distance over all pairs and rotations (`familyDistance.js`, as OpenCV's
`maxCorrectionBits`), but none for a 4×4 dictionary: with one bit corrected, a random
pattern inside a dark ring decodes to some id of 4x4_50 one time in 20 (4x4_250: one in
4); read exactly, one in 330. With a model, a tag farther than max(40 px, 2 % of the
photo's long side) from where its GCP projects (from its other marks, or its surveyed
position through the georeference; `targetPredict.js`) is not placed.

The centre is the homography's image of the box centre (under perspective not the corners'
mean). Photos are read in 2048-px tiles overlapping by 400 px, large tags in a 2048-px
downscale. A tag becomes a mark of the GCP whose name holds that number and no other, or of
a new marker "Tag N".

### 6.8 Scale constraints

`core/products/scale.js` `fitScale`, applied through the frame
(`core/products/projection.js` `frameFromScaledLocal`). A similarity (3 translation,
3 rotation, 1 scale) leaves every reprojection residual unchanged: the **gauge freedom**
(the datum defect of a free network). The georeference (§6.3) removes all seven; a **scale
bar**, a measured distance between two points the model can locate, removes one, and is
what a close-range project without GCPs or CRS has.

    s = Σ wᵢ·dᵢ_model·dᵢ_known / Σ wᵢ·dᵢ_model²      residualᵢ = s·dᵢ_model − dᵢ_known

with `wᵢ = 1/σᵢ²` from each bar's 1σ (missing σ ⇒ weight 1, reported as equal weight).
Endpoints are **markers** (marks without surveyed coordinates, triangulated as in §6.2) or
**camera centres**.

**Post-hoc is not an approximation.** BA is blind to the gauge, so scaling afterwards gives
exactly the model a scale constraint inside BA would give. They differ only when ≥ 2 bars
**disagree**: inside the optimiser the geometry would deform to split the difference,
while the post-hoc fit keeps the shape and reports the disagreement. A distance residual
would also couple two point blocks and break the block-diagonal structure the Schur
complement eliminates, so it stays out until a dataset needs it. The GCP anchor is no
shortcut: it fixes absolute positions, which a bar does not know.

- **Scale lives in the frame, never in the coordinates**: `fromSfm(p) = s·base.fromSfm(p)`,
  `toSfm(c) = base.toSfm(c/s)`, basis left orthonormal. Rescaling the cloud would break the
  depth-map stamps and recorded `summary.*` numbers and need redoing on every refit.
- **Rank**: one resolver decides the unit, `CRS georeference > scale constraints > none`.
  With a georeference the bars become independent **checks**. Every bar reports its
  residual, including excluded or currently unmeasurable bars (with the reason).
- A scale-bar project is **metric with no CRS**: exports write metric values and no CRS
  identifier.

### 6.9 Control candidates from a reference orthophoto or DEM

Georeference ▸ Find GCPs (`workers/ops/referenceGcps.js`, `core/sfm/referenceMatch.js`).
All coordinates are native pixel-edge coordinates, so a homography maps ortho to reference
pixels at whatever resolution either was read (`core/io/rasterWindow.js overviewLayout`).

1. **Search region**: the georeferenced ortho's footprint, else the photos' GPS box padded
   by half its span (≥ 300 m), else the whole reference.
2. **Coarse look**, one of three `matcher`s:
   - **learned** (default, `core/sfm/referenceLook.js`): DISK, or SuperPoint when
     installed, with LightGlue. Neither is scale- or rotation-invariant (each holds about
     ×0.8–1.25 and ±15°), so each look reads both rasters at the same metres per sample
     (≤ 2,000 samples), turns the ortho to a hypothesised rotation, and fits a homography
     (RANSAC, ≥ 20 inliers). Hypotheses come from a prior 2-D similarity
     (`fitSimilarity2d`: the georeferenced ortho's grid, else camera centres ↔ GPS, else
     near-nadir centres ↔ footprint centroids): its rotation ±15°, then every 30°; without
     a prior, five scales × every 30°. Against modern imagery of old film SIFT rarely finds
     the true homography where DISK + LightGlue does.
   - **`sift`**: one 1,536-px look at the whole ortho and region, mutual ratio 0.75; on
     failure 3×3 then 5×5 overlapping windows, then re-looks at the predicted footprint.
   - **`terrain`** (`core/sfm/terrainControl.js`, `alignTerrain`): no image matching. The
     prior as a 3-D similarity (`terrainInitial`) seeds a scaled ICP (`icpAlign`, §8.6) of
     the sparse points against the reference DEM, **coarse to fine**: point-to-point at two
     shrinking radii, then trimmed point-to-plane at two more. It converges from a few
     hundred metres and a degree off, not from kilometres. Candidates are tracks whose
     aligned point lies within a few RMS of the DEM on stable ground; σ XY = the RMS.
3. **Fine**: ≤ 6×6 tiles of 512 px at the **coarser** native resolution of the two (a
   feature cannot be located better), matches gated near the coarse prediction, one
   homography per tile, kept with ≥ 10 inliers, ≥ 30 % and an inlier box spanning ≥ 20 % of
   the tile both ways (repeated texture matches itself in a tight cluster). Per-tile models
   follow relief and doming. A part of the planned tiles' extent that held a tile but none
   aligned gets 2×2 more tiles of twice the size, kept from 8 inliers and 20 %
   (`gapTiles`; `FIND_GCPS_TUNING.gap*`). The parts (`blockParts`) are the cells of a 3×3
   grid and, along each side, three bands 15 % of the extent deep (`gapEdge`); a band
   counts only while its cell holds something, else the cell already names the gap.
4. **Candidates**: sparse tracks with ≥ 2 photo observations within 2 px of an accepted
   match, placed by the tile homography; spread over a √30 grid, then ≥ 24 px apart.
   Confidence = ratio × min(1, inliers/30) × e^(−r²/2) × (0.8 for a two-photo track), an
   ordering, not an acceptance. Only a small share of the matches lands within 2 px of a
   track, so which parts of a large block end with control is partly chance. A part over
   the block's tracks (1st–99th percentile, `blockExtent`; the cells and edge bands above)
   left without a candidate is searched again within 8 px (`widened`): the tile homography
   carries the offset. That pass, over all such parts at once, takes at most 3 candidates from
   one tile (`gapPerTile`): a tile is one local model, and a dozen GCPs from it carry its
   error into the block together. The bands matter because a cell counts as held by control anywhere
   in it: control a third of the way in leaves the block beyond it to extrapolation, and a
   GCP-held adjustment lets that part bend, the error growing with the distance from the
   last control. A stable-ground layer keeps only candidates inside it, but a part with none
   inside after both passes keeps the ones it turned down there (`offStable`, logged as
   a warning): control on ground that may have changed costs a few metres at one point,
   while a side without any lets the block roll about the rest by more. Parts still
   empty are logged as a warning (`coverageGaps`): a GCP-held adjustment extrapolates
   there.
5. **σ XY** (`referencePick`): the reference pixel in project units × max(1, residual in
   reference px), in quadrature with a declared horizontal accuracy. A click on a reference
   raster uses max(1, 1/zoom, preview downsampling) instead: good to one pixel as drawn.

Nothing is added unreviewed; elevation needs a reference DEM with declared accuracy.
Temporal change and strong radiometric differences remain limitations.

### 6.10 DEM co-registration to a reference DEM

`core/eval/demCoregister.js` (Nuth & Kääb 2011), used by `demCompare.js` (Quality Report ▸
DEM vs reference). On ≤ 20,000 cells on 5–45° slopes, with the reference's slope α and
downhill aspect ψ from central differences: Δh = DEM(p) − ref(p − t);
Δh/tan α = δ_N·cos ψ + δ_E·sin ψ + c, fitted by least squares over cells within 3 NMAD of
the median; t += (δ_E, δ_N) until the step is under 5 % of a cell (≤ 8 passes). `shift` is
where the DEM sits against the reference.

**Co-register DEM** (Tools ▸ Products, `core/products/demCoregistration.js`) applies it in
xDEM's order (NuthKaab, a scale, VerticalShift, Deramp), each optional: the shift on ≤ 20,000 cells
inside a stable-ground layer (sampled more finely when the layer keeps few), the slopes at
the DEM's own cell size; with Scale on, a uniform scale 1 + k about c (the centroid of
the shifted cells, their median height): each cell p goes to p′ = c + (p − t − c)/(1 + k),
z′ = c_z + (z − c_z)/(1 + k), and k comes from Gauss–Newton on r = z′ − ref(p′), with
∂r/∂k = ∇ref·(p′ − c) − (z′ − c_z) and a constant, on cells within 3 NMAD (`fitScale`;
the shift and c trade off, so only the composed move is defined); the median Δh after
the shift (and scale); then a polynomial of order 1 or 2
in centred, scaled position, fitted on cells within 3 NMAD (twice). Results go to:
- **the DEM**: the copy's origin moves by −shift (and with the scale, its cells are
  1/(1 + k) as wide and its heights scaled about c_z), and each cell loses vertical + tilt;
- **the georeference**: 200 cells become pairs (where the fit puts them, where the
  correction puts them), and the similarity refitted to them (Horn, in the fit's local
  frame) replaces the fit's; a scale is part of a similarity and carries over whole. A plane is a shear, which a similarity takes up as a small
  rotation (2 mrad for 2 m/km); a quadratic surface cannot be, and is refused here. A
  sparse rebuild drops the correction.

### 6.11 Atmospheric refraction

`core/sfm/refraction.js`. A ray from the ground to a camera high above it bends in the
thinning air; the camera records each point farther from the vertical than the straight
line to it. Near the vertical the bend is the classical dα = K·tan α, with
K = (1/(H − h))∫ₕᴴ (n(z) − n(H)) dz: flat layers, Snell's law to first order in n − 1
(Bertram's K to within a few percent at aircraft heights, without its fitted constants).
n(z) − 1 = 79.0·10⁻⁶·P/T (dry air at 550 nm, Edlén 1966) in the ISO 2533 standard
atmosphere.

Flat layers fall short far from the vertical (2 % at 80°, 6 % at 84°, a third at 87° for
a camera at 6.8 km), so the bend that is applied is traced through spherical layers:
Bouguer's invariant n·r·sin z = c along the ray, the central angle
φ = ∫ c/(r·√(n²r² − c²)) dr (substituting r = r_g + t², which makes a grazing ray's turning
point finite), the chord's nadir angle α = atan(r_g·sin φ / (r_c − r_g·cos φ)). Each photo
gets a table of 129 recorded angles θ from the vertical to the ray that grazes its ground
(denser toward it), with bend/tan interpolated over θ (recorded → true) and over α
(true → recorded); the inverse is made exact by a secant solve on the forward table.
Rays past the grazing ray keep its bend. A unit test checks the table against an
independent Euler trace through spherical layers to 1 % out to 87°.

The correction is per ray, in the camera frame, about the local vertical at the camera,
so an oblique photo (nadir off its centre or off the frame) gets the right amount and
direction everywhere, which no lens term about the principal point can give it. A warp is
{ up (camera frame), k, cameraM, groundM }:
- **computed** by `bundleSession.js updateRefraction` at the start of every survey-held
  round (camera positions, GCPs, the DEM hold), from the model → survey similarity of that
  round: the camera's height above the datum (survey z plus the tangent-plane drop
  (x² + y²)/2R), the median datum height of the tie points it sees, and its vertical
  (survey up leaning by (x, y)/R). A photo whose largest shift over the frame stays below
  `refractionMinShiftPx` (0.05 px) gets none, so drone blocks are untouched;
- **removed** last in the self-cal fold (`selfCalFold.js setRefraction`), after the lens,
  from the keypoints and GCP marks, about the photo's K; the BA's recorded-pixel frame
  (`lensFrame`) re-distorts that view, so a self-calibrating solve fits the lens to
  refraction-free rays. A warp that moves by less than 10⁻³ keeps the photo's view;
- **applied** after the rolling shutter and before the lens in `displayFrame.js
  makeSampleMap` (depth maps, orthophoto, texture, undistorted-image export) and undone
  in `makeScanCentreToPinhole` (GCP tools, exports of keypoints, extending a model). The
  warps live in the run summary and the cloud's calibration (`refraction`), and in the
  depth-map reuse key.

Without control in the run there is no vertical or height, and no correction. Photos added
to a saved model keep the model's warps for its own photos and get none of their own.
Sparse Model ▸ Atmospheric refraction (`atmosphericRefraction`, on by default) turns it off:
on a vertical film block with its lens held to the certificate, removing the refraction made
the bend past the last GCP column worse (an opposite, larger radial error left uncovered);
with the lens self-calibrated it changed nothing.

### 6.12 Precision and the control check

The last round of each held stage (camera positions, GCPs, reference DEM; §6.4, §6.5)
asks the solver for its a posteriori precision (`bundle/precision.rs`, solver slot 14),
and `core/sfm/controlTest.js` reads it.

- **Covariances.** The solve ends with an undamped pass at the solution. Its reduced
  camera system S (poses and lens terms, points eliminated) is factorised by the sparse
  supernodal Cholesky (§4.5), and the **selected inversion** (Takahashi, Fagan & Chen 1973;
  supernodal as in Lin et al. 2011, `sparse_chol.rs` `selected_inverse`) gives every
  block of S⁻¹ on the factor's pattern, in place, for about the work of the factorisation.
  That pattern covers every pose-pose and pose-lens pair that shares a point. From it come
  the poses' covariances: the centre through C = −Rᵀt, the orientation about the camera's
  own axes. The points' come through the Schur complement:
  Σ_X = C⁻¹ + C⁻¹EᵀS⁻¹EC⁻¹. A point seen once is regularised along its ray, where it moves
  no residual. The covariances are cofactors (σ0 = 1). The summary scales them by σ̂0² and
  takes them into the survey frame (s²RΣRᵀ, the fit of that stage), in metres. A solve
  too large to store S (the implicit path) reports `too-large`, one without a datum
  `no-datum`.
- **Variance components** (Förstner 1979, one step). σ̂0² = Σ vᵀPv / r overall and per
  group: tie points, GCP marks, GCP coordinates, DEM heights, camera positions and
  orientations. r_k is the group's redundancy, Σ(rank − w·tr(PΣ_l̂)) over its
  observations, with w the robust (Huber) weight. The ties take the remainder of the
  total n − u, so the groups sum to it. One step is biased when another group's weight
  is far off, so a group's σ0 is a diagnostic, not a reweighting.
- **Leave-one-out test** (Baarda 1968 data snooping, independent of the Huber weight).
  For a control item with residual v, weighted covariance Σ_eff = Σ_ll / w = LLᵀ and the
  covariance of its adjusted value Σ_l̂: Q_vv = Σ_eff − Σ_l̂, and M = L⁻¹Q_vvL⁻ᵀ = Σ sⱼuⱼuⱼᵀ.
  Only the directions with sⱼ > 0.05 are checked: a GCP in one photo has none along its
  ray, so it is tested across it alone. With eⱼ = uⱼᵀL⁻¹v / sⱼ, the statistic is
  T = Σ eⱼ² / (w + 1/sⱼ − 1), χ²(dof) under the null hypothesis. The leave-one-out offset is
  −L·Σ eⱼuⱼ: where the rest of the solve puts the item, less its target.
- **Verdicts.** α = `controlCheckAlpha` (0.001: χ²(1/2/3) 10.8/13.8/16.3). Declared
  accuracies are often optimistic. With at least `controlCheckMinItems` items checked,
  each group's statistics are divided by s² = max(1, median(T / median χ²(dof))) first,
  so a group-wide excess does not fail every item. If more than
  `controlCheckMaxExcludedShare` of the camera positions fail, the error is a shared one
  (a datum, a lever arm, a time offset): a warning names it and none is left out.
  Otherwise the failing positions are left out (`bundleSession.js` `excludePositions`)
  and that stage is solved again, up to `controlCheckRounds` times. They stay out of the
  post-hoc pose fit (§6.3) and Optimize cameras (`summary.positionsLeftOut`). GCPs are
  only named.
- **Past the memory** (the implicit solve, or a factor of S over the budget; status
  `approximate`): no inverse, so σ0 (exact: it needs none) and the control check alone.
  Each item's covariance is taken conditional on the rest of the block: a camera's pose
  from its own diagonal block of S inverted, a GCP point's from its own C⁻¹. These are
  never larger than the marginals, so Σ_l̂ is underestimated, s and Q_vv are
  overestimated, and T is at most the full one's: the check can miss a borderline error
  but does not fail a right value. Redundancies, group components and the cameras' and
  points' σ are not given.
- **Checked on synthetic blocks** (`bundle/tests/precision_tests.rs`): camera and point
  σ match their spread over repeated noise draws to within ±15 %. The sparse direct and
  dense paths agree. σ̂0² per group is 1 ± 0.1 for correctly weighted groups. A camera
  position 12 σ off and a GCP 10 σ off vertically fail and are located, the rest pass.
  On the implicit path every item's T is at most the full one's (the 12 σ position 94.1
  against 94.6), and the wrong position is still found.

---

## 7. Dense multi-view stereo

**Method**: **PatchMatch stereo** with slanted support planes (Bleyer et al. 2011; the
multi-view form of Galliani et al. 2015 and Schönberger et al. 2016), in
`core/dense/mvs.js` and `crates/reconstruction/src/mvs.rs`, with a WebGPU kernel in
`workers/gpu/patchmatch.wgsl`. Four stages: per-image depth maps (§7.1–7.2), a cross-view
filter (§7.3), fusion (§7.4).

### 7.1 Depth maps

PatchMatch with slanted-plane hypotheses, red–black checkerboard propagation and decaying
random refinement. The cost is photo-consistency of the **plane-induced homography** warp
into the source views. Optional `filterDepthMap` (median and speckle cleanup).

- **Sources and sweeps**: up to 10 neighbours per reference and 5 sweeps at the finest level
  (one more per coarser level); both score better than 6 and 3 on every close-range scene.
  An 11×11 window scores lower than 7×7, and averaging more of the best sources changed
  nothing: the larger candidate pool is what fills the surface.
- **Cost per source**: **bilaterally weighted ZNCC** (`1 − ncc`, in [0, 2]), as COLMAP:
  each window sample weighs `exp(−d²/2σs² − Δ²/2σc²)`, `d` its distance from the centre,
  `Δ` its grey difference from the centre pixel, σs = the window radius, σc = 25 grey
  levels (`DENSE_TUNING.bilateralSigmaColor`; COLMAP uses 51). Narrower bands trade
  completeness for accuracy; 25 was the best of a sweep.
- **Aggregation**: best-K over sources that actually *measured* the pixel: a warp leaving
  the source, a plane point behind its camera, a masked texel (any of the four a bilinear
  sample weighs) or < 4 overlapping samples is excluded. The warp gives `xs = (n·ray/d)·X_src`,
  whose projection is `X_src`'s whatever the factor's sign, except where `X_src` lies behind
  the source (`xs.z·(n·ray/d) < 0`): there it lands mirrored and can correlate, so the source
  is excluded, as `geom_error` treats it. A flat **reference**
  patch (variance < 1e-6 on 0..255, identical in both kernels) is unmeasurable and
  excluded; a textured reference warped onto a flat **source** patch (saturated snow, sky,
  shadow) is evidence against the hypothesis and costs the maximum 2.0. Excluding it would
  let a wrong depth landing on flat areas in all but one source win on that source's chance
  correlation.
- **Numerics**: ZNCC sums are taken about the first sample's value, or the f32 GPU kernel
  loses a bright low-contrast patch's variance to cancellation.
- **Refinement schedule** (`core/dense/refineSchedule.js`): each sweep proposes a random
  normal, a depth step and a joint step at scale `s = s₀·0.5^it`; the depth step is
  `±0.5·s·min(d, d_max − d_min)`, relative to the pixel's **own** depth `d` as COLMAP's
  `PerturbDepth` (a range-sized step is useless to near pixels in a deep oblique scene),
  bounded by the range so shallow scenes keep fine steps. A coarse-to-fine pyramid
  **continues** the decay: each finer level starts at `s₀ = 2×` the scale the coarser one
  ended on (headroom for the upsampled seed's one-coarse-pixel error).
- **Threads** (CPU): rows run on the threaded build's pool (`DENSE_TUNING.cpuDepthThreads`,
  one worker); per-pixel random streams make a map bit-identical on any thread count.
- **Tiles** (`core/dense/depthTiles.js`, `depthMap.js` `kernelOnLevel`): a map past the
  GPU's texture side or its memory share (`planDepthRun`) runs each pyramid level larger
  than `DENSE_TUNING.depthTilePx` (4,096) as overlapping tiles; coarser levels run whole,
  so propagation across the image is unchanged, and each tile is seeded from the whole
  coarser level. A tile is a reference image of its own: a crop of a pinhole image is the
  same camera with the principal point moved by the crop's origin, so the kernels are
  unchanged. Each source is cropped to the box its view of the tile's frustum projects to
  (eight corners at the depth range's ends, which every hypothesis is clamped to, plus a
  margin for the window), and a source that does not see the tile is left out of it. Only
  each tile's share, inside an overlap of `depthTileOverlap` px, is kept. The planar prior
  triangulates the whole map's support points once and is drawn tile by tile
  (`planarPrior.js` `planarSupport` / `drawPlanarPrior`): a textureless area cut by a tile
  edge is still spanned from its far side. The synthetic PatchMatch cases pass the same
  bounds tiled as whole (`patchmatchQuality.test.js`).
- **Rasters in the plan** (`memBudget.js` `peakLiveRasterBytes`): the loop decodes each
  photo once and keeps it (RGBA and its grey plane, 5 B/px, and a mask of 1 B/px, which an
  undistorted photo has for the pixels off the photo even without a mask file; a grey scan
  2 B/px) from the map before its first use, prefetched while that map matches, to the
  map after its last, which is finished behind the loop (`depthRasters.js`
  `createRasterCache`). The plan (`planDepthRun`, the worker's pre-flight) replays that
  order with each map's source views (`depthRunViews`, the selection the run makes) and
  charges the most held at once, not every photo of the run.
  `depthRasters.liveset.test.js` drives the cache as the loop does and holds the replay to
  its ledger.
- **Run order** (`core/dense/depthOrder.js` `depthRunOrder`): which photos are held at once
  depends on the order the maps run in. In file order a flight strip's photos wait for the
  next strip's maps, which read them as sources, and on a block whose sources reach far
  across the strips most of the block is held. The run tries file order, a Cuthill–McKee
  order over the graph "shares a raster" (breadth first from a pseudo-peripheral map,
  neighbours by rising degree; Cuthill and McKee 1969, George and Liu 1979) and a greedy
  order that next takes the map bringing the fewest new bytes net of those it releases, and
  runs the one the replay above charges least, file order on a tie. The order is found once
  from the photos' native sizes (`depthRunOrderFor`), so the page's plan and the worker
  replay the same one. A map does not depend on when it runs (its random streams are
  seeded from the photo), and the maps go to the filter and fusion in image order, so the
  order changes the memory and nothing the run makes.
- **Normals** of a finished map are kept octahedral (`core/dense/octNormals.js`; Cigolle et
  al. 2014): two Int16 per pixel instead of three Float32, within 0.01° of the kernel's
  unit normal, so a map's planes are 15 B/px instead of 23 and a tiled map's largest plane
  is 4 B/px. The kernels still take and return Float32 normals (a tile's seed normals are
  decoded from its crop); maps saved with Float32 normals read as they are (told apart by
  the plane's length).
- **Planes outside the buffer pool**: when a streamed, tiled run would not fit the buffer
  share (`MAX_BUDGET_BYTES`) in plain arrays but the memory limit is larger, `planDepthRun`
  plans against the limit with `wasmPlanes`. The tiled level's planes and the upsampled seed
  are then local WebAssembly memories of the worker (`core/bigArray.js` `localArrays`), and
  the finished map is put together in one shared group (`sharedArrays`,
  `workers/ops/depthMapFinish.js`) that the speckle filter writes into and the page writes to
  its files in chunks, without a copy; `projectDensePeakBytes` counts them in the total and
  not in the pool. Each plane still fits one 2 GiB buffer (4 B/px). A map's coverage median
  is selected from two 2¹⁶-bin histograms of the depths' float bits (`depthCoverage`), not
  sorted from an 8 B/px copy.
- **Rasters**: each image's working raster stays while a later map needs it
  (`workers/ops/depthRasters.js` `createRasterCache`). A greyscale photo, a film scan, is held
  as its one channel, which is also its grey plane: the value itself, not the weighted sum of
  three equal channels, whose float rounding puts about a quarter of the values one level low.
  A grey pyramid is read as that channel, never widened to RGBA (`rasterizePyramid`
  `channel`). `projectDensePeakBytes` charges a grey image 2 B/px (the channel and its mask)
  plus one image being read at 4 B/px, and a colour one 4 B/px; `planDepthRun` takes the
  greyness from the pyramid's channels, else the file's samples per pixel.
- **Window step** (`DENSE_TUNING.windowStep`, 1): sampling every other row and column of a
  larger window, as COLMAP and ACMM do, saves ~30 % time for 1.4–1.5 F1, so it is off.

### 7.2 Method: Fast and Full

`method`, default **auto**: Full on the GPU, Fast on the CPU (`resolveDepthMethod`).
**Fast** is best-K view selection in one pass. **Full** is ACMH view selection, then a
planar-prior pass, then a geometric-consistency pass; each step raises the dense cloud's
accuracy and completeness, for ~2–3× Fast's depth time on the GPU. ACMH on the CPU is two orders of
magnitude slower than on the GPU, hence Fast without one. Results:
[BENCHMARKS](BENCHMARKS.md#eth3d-high-res-eth3ds-own-evaluator).

**ACMH view selection** (Xu & Tao 2019; `patchmatch.wgsl` `acmhSweep`, `mvs.rs` `ACMH_*`).
Each sweep a pixel takes candidate planes from 8 regions of the other checkerboard colour
(4 V-shapes of 7 samples next to it, 4 strips of 11 out to 23 px), the cheapest of each
transferred onto its ray. The 8 candidates' per-view costs vote: a view counts when more
than 2 match it below τ(t) = 0.8·e^(−t²/90) and fewer than 3 above 1.2, weighted by the mean
of e^(−c²/2·0.3²) over its good costs; the pixel's most important view of the last sweep
is doubled (0.2 when not selected). The cost is the weighted mean; refinement tests 6
combinations of a random and a perturbed depth and normal with the current ones. When no
view passes the vote, every view is weighed by its best match (the paper is silent here).
The map hands on the best-K photometric cost. (On periodic texture best-K is better.)

**Planar priors** (ACMP, Xu & Tao 2020; `core/dense/planarPrior.js`, `prior_cost` in
`mvs.rs`, `priorCost` in the WGSL). After the photometric sweeps, the cheapest pixel of
each 5-px cell with cost < 0.1 becomes a support point; the support points are
Delaunay-triangulated in the image (`delaunator`), and each pixel inside a triangle gets
that triangle's plane (planes meeting the ray at |cos| < 0.1 are dropped). A second run of
3 sweeps, seeded with the first map, scores
c′ = c²/α − ln(γ + e^(−Δd²/2σd²)·e^(−θ²/2σn²)), α 0.18, γ 0.5, σd = range/64, σn = 5°
(Δd and θ the depth and normal differences to the prior); pixels without a prior keep the
plain cost. A textureless wall between textured edges gets the plane its edges span. Five
sweeps instead of three gained too little to keep.

**Geometric-consistency pass** (λ 0.1, cap 5 px, 2 sweeps; `geom_error` / `geomError`),
as COLMAP's geometric PatchMatch and ACMM: each source's first-pass depth (after the prior)
enters the cost; a candidate depth is projected into the source, the source's depth there
projected back, and the forward–backward reprojection error e (capped) adds λ·e to that
view's cost. The photometric cost is still handed on for the downstream NCC gates. The pass
is staged: it reads its sources from the saved first-pass maps (an LRU of 24 depth planes
per worker) and writes `<uuid>.g.<key>.bin`, which replaces the first pass only once every
map is done (`promoteStagedDepthPlanes`), so memory does not grow with the image count. On
Fast (best-K) maps it lowered F1, which is why it belongs to Full only.

### 7.3 Cross-view consistency filter

`filterDepthMapsGeometric`, the equivalent of COLMAP's `filter` pass (`filter_min_ncc`,
`filter_min_num_consistent`, `filter_geom_consistency_max_cost`). It runs once after all
depth maps exist and **zeroes rejected pixels in the maps themselves**, so the saved
planes, and the orthophoto that uses them as a z-buffer (§8.3), are cleaned, not only the
fused cloud.

**Why no photometric gate can replace it**: sky and vegetation both have high NCC.
Vegetation is genuinely photo-consistent; gradient sky and cloud correlate at any depth.
Both are exposed only by **disagreement between views**. Per pixel: unproject to `P`,
project into a source, read **that source's depth at that single pixel**, unproject to
`P′`, reproject into the reference: the forward–backward error `e`. A view is consistent
when `e ≤ maxGeomCost` (px) **and** its triangulation angle at `P` is ≥ `minGeomAngleDeg`
(3°, COLMAP's `filter_min_triangulation_angle`); `minConsistent` such views are required,
plus an absolute `minNcc` floor.

- **Two-photo stereo**: where at most one other view sees `P` at all (in front of it,
  inside its frame, not masked there, at the parallax gate), one agreeing view suffices whatever
  `minConsistent` asks; fusion (§7.4) applies the same rule to its `minViews`
  (`DENSE_TUNING.filterTwoPhotoStereo`). Requiring two other views everywhere kept only
  ground that three photos see: on a film block flown at 60 % forward and 20–30 % side
  overlap, a comb of gaps along every strip, about half the area. COLMAP's
  `filter_min_num_consistent` (2) has the same effect on such blocks. A masked pixel (a
  film scan's frame, a mask) is stored as `MASKED_DEPTH` (−1), apart from a hole (0): a
  photo that shows its frame at `P` cannot confirm it and is not counted, one that saw the
  ground and matched nothing is.

- **The angle gate**: at ~0° parallax the round trip is vacuous: a source beside the
  reference looks down the same ray, so any depth, a sky pixel at an arbitrary distance
  included, returns to `(u,v)`. Pixels failing only for want of parallax are logged
  separately.
- **One source pixel, not a window**: fusion's check (§7.4) accepts if *any* pixel in a
  window is within a depth tolerance, which a noisy depth cloud such as a bush almost always
  passes by chance.
- **Candidate views**: at most `DENSE_TUNING.filterMaxViews` (12) overlapping maps per
  reference: first the nearest cameras whose baseline reaches the parallax gate at the
  reference's median depth, then the nearest of the rest (plain nearest-first picks
  cameras that vouch for nothing, such as the cameras of one aerial station). As a rule
  every candidate plane is resident while a reference is judged, so the cap bounds memory.
  Where one worker cannot hold them (very large maps: `filterSplit`), a reference takes its
  candidates one at a time (`judgeByView`): per pixel it counts the views that agree, that
  agree at too little parallax and that see it, at 3 B/px, and decides at the end. The
  verdict depends only on those counts, never on the views' order, so the masks are the
  same; a worker then holds one candidate plane beside the reference.
- **Free space** (Merrell et al. 2007's visibility test): a source whose own depth at the
  projection lies beyond `P` by more than `DENSE_TUNING.freeSpaceRelTol` (2 %) of `P`'s
  depth there, and does not round-trip, has seen through `P`. A pixel that more sources
  see through than agree with it is dropped (`DENSE_TUNING.filterFreeSpace`); a source
  that sees something nearer says nothing (an occlusion). With it on every candidate is
  asked about a kept pixel, until enough agree that the rest cannot outvote them, which
  about doubles the filter's time per pixel. It trades a little completeness for accuracy.
- **Order independence**: all maps are judged against the *unfiltered* planes (rejections
  staged in per-map masks, applied afterwards), as COLMAP filters against the pass-1 maps;
  filtering in place would cascade drops in map order.

### 7.4 Fusion

`fuseDepthMaps`: a depth survives only if it reprojects consistently into enough
neighbour views (`minViews`, within a relative depth tolerance in a `(2·consistencyPx+1)²`
window), after the per-pixel cost gate `maxCost`. With the cross-view filter's NCC floor
upstream, `maxCost` is only a loose fixed backstop (0.8); an adaptive percentile of the
pooled costs would drop a fixed share of pixels the floor has already vetted. The check
compares each map with at most `DENSE_TUNING.fuseMaxViews` (12) maps whose frustum reaches
it, those with enough parallax at its mean depth first (`fusionViews`, chosen once in the
plan, so resident and streamed fusion agree).

**Point position.** With `position` 'mean' a kept pixel is emitted at the mean of its own
depth and each agreeing view's, as COLMAP's fusion averages its consistent views. A view
with centre C′ measures P at depth d′ = its map read at P's exact projection (bilinear in
inverse depth, which is linear on a plane; no value if any of the four pixels is empty),
i.e. at C′ + s·(P − C′) with s = d′ / (P's depth in that view). Depth is linear along a
ray, so in the reference camera that point lies at z_C′ + s·(d − z_C′), z_C′ the
reference-frame depth of C′. Each such depth is held within 1.5 · depth tolerance · d of d
(`MEAN_REACH`): a view far behind the reference camera or far beyond P (|d − z_C′| ≫ d) would
otherwise carry its tolerated error that much further, past the reach the slabs plan for
(below). Only the views counted before the pixel settles (`minViews`
reached with the parallax) enter the mean. 'own' keeps the pixel's own depth, and only
the voxel merge averages. 'auto' resolves by scene type: mean for aerial (and unknown),
own for object captures (`DENSE_POSITION_AUTO`). On the same depth maps the mean lowers a
flat aerial block's scatter about LiDAR by about a fifth, for somewhat fewer points; on
close-range scenes it raises accuracy but lowers completeness more, hence the split.

Three **geometric outlier filters** clean the fused cloud without a segmentation model (all
opt-out):
- **min triangulation angle**: a pixel must agree with a neighbour at ≥ `minTriAngleDeg`
  parallax (sky and haze agree at ~0°);
- **grazing incidence**: drops surfaces seen edge-on, `|n·(C−P)|` below
  `cos(maxIncidenceDeg)` (thins vegetation shells; view-direction fallback normals are
  inert);
- **isolated cells**: drops lone low-support voxel cells whose 26-neighbourhood is nearly
  empty (fusion flyers), each judged against the unfiltered occupancy. At a sample step
  s > 1 px the samples land about s merge cells apart, so the occupancy is counted on cells
  s times as large, anchored at the origin, and a cell needs its neighbours among the 27 of
  those around its own (`voxelAccumulator.js` `filterIsolated` `group`); at s = 1 that is
  the 26-neighbourhood.

The result is independent of cell order, so a large cloud is fused in **slabs** along the
long axis (one slab's accumulator resident, a halo of (radius + 1)·s − 1 cells: one cell at
step 1) and gives the identical cloud. With Point position *mean* a point moves along its ray
by at most 1.5 · depth tolerance · its distance from the camera (each view's depth is held
within it, above), so a slab also checks each
pixel whose point lies within that pixel's own reach of the slab and halo (`pixelReach`), and
merges the points that land there; the visits, pixel boxes and input estimate are planned
from the same per-pixel reach. One reach for the whole scene, from its farthest corner, made
the halo of an oblique block wider than a slab. A slab is cut so that its own cells and its halo's fit the
accumulator it is given (`planFusionSlabs`), so no accumulator grows past the plan's memory.
Slabs run on several workers from 16 maps, or `fuseParallelMinPx` pixels of maps, on: each
worker holds its slab's reference planes. The parallel plan sizes its slabs from the input a
slab holds (its references' pixels in it, `planStreamedInput`), starting from the least and
re-planning from the plan's own a few times, in whole rounds of the workers
(`balancedFusionSlabs`); where the pool's workers cannot each hold a slab side by side, it
takes the most that can, down to two. Every slab reads again each map it spans, so a plan on
k workers is taken only while it reads no more of the saved maps than k times one piece
(`planReadBytes`: each map's planes, or its box, and its views' depth planes per slab that
visits it, cache hits left out): many thin slabs over a few very large maps read each map once
per slab, and four film frames planned for six workers came to thousands of slabs. The workers
take the slabs in order along the axis (`fusionRun.js`), so slabs fused at the same time or one
after the other share most of their maps, and the system's file cache still holds them; out of
order, maps larger than that cache come from the disk again for nearly every slab. When whole
planes leave room for one worker only (a few very large film frames), slabs are planned for
box reads: each slab reads just its outline's pixel box of each map (`readDepthCrop`,
`boxedStreamedInput`). The boxes are guessed from the estimate's per-map bins as bands across
the maps (`guessedBoxedInput`) to size slabs for k workers, then measured by the outline pass;
the plan is taken on as many workers as the measured boxes fit and the read limit allows, and
otherwise the slabs planned for one worker run as before, one outline pass later. A slab
planned for one worker is also tried with boxes on more. The pixels a box leaves out are
counted for the summary from the outline pass, so the counts match a whole read. A
strip-shaped slab's box spans most rows of a map, and a row-major file then costs its whole
read and a copy, so boxes are read only when they buy workers.
The streamed check takes a reference's pixels in a slab in bands of rows of at most
`DENSIFY_CHECK_BATCH_PX` (`checkBands`), each band checked against the reference's views
before the pass walks its rows; the plan charges one band's buffers, so a very large map needs
no slabs for its pixels alone, and the comparison cache holds two whole depth planes where the
budget allows, so the bands do not read the views again. A streamed run reads its planes into
WebAssembly memory (`readWhole` with `local`), outside the tab's buffer pool, and the check's
arrays live there too: the whole planes of very large maps, several GB a map beside the
comparison planes, ran the pool dry between slabs. The plan's pre-passes read the maps on as many workers as the
budget holds their depth and cost, and a plane past 256 MB is read in 64 MB pieces: two
whole-file reads of ~2 GB planes at once failed in Chrome.
The accumulator and a cloud past 2 GiB live in WebAssembly memories (`core/bigArray.js`),
outside Chrome's 2 GiB per-ArrayBuffer cap and 16 GiB per-tab pool: with Memory64 an
accumulator holds 2³⁰ cells and a cloud ~1.4 G points. The slabs, and the cloud they are
joined into, are in shared memory where the page is cross-origin isolated (`sharedArrays`,
`cloudParts.js`), so the octree build and Build Mesh get views, not copies; elsewhere they
are plain arrays up to 2 GiB. The slab workers are released once the last slab is done: an
idle worker never collects its wasm memories, and their accumulators stayed resident
through the join. The plan holds the peak to the RAM budget less what the open project
holds, and its ArrayBuffers to the pool. When even the joined cloud would not fit, an
automatic merge cell grows by 2^¼ at a time, up to `fuseAutoCellMax` ground samples, until
the plan fits: every pixel still lands in a cell, so the cloud stays complete at a wider
spacing. All those cells are measured together in one more read of the maps
(`fusionCellLadderSteps`); the cost statistics and the bounds are kept. Only past that does the sample step double (`fuseAutoStepMax`), which leaves
cells empty. A merge cell set by the caller is never changed. **Streamed fusion** over saved maps
applies the same rules, holding one reference and one comparison map at a time (pair-major,
source order kept); its pre-passes read only depth and cost. Tests require identical
points, normals and summaries from both paths.

**Oriented normals for free**: PatchMatch already estimates a per-pixel plane. Both
backends export the converged camera-frame normal; fusion rotates it to world (`Rᵀ·n_cam`)
and voxel-averages and renormalises it per point (`DenseCloud.nrm`). The kernel keeps
`n_z < 0` (facing the camera), so aerial coverage gives consistently **outward** normals,
which screened Poisson needs (§8.5), with no k-NN PCA and orientation propagation.

### 7.5 Backends and caveats

**Two backends, same maths**: WebGPU when the browser exposes it, else (or by choice) WASM
on the CPU. The GPU path falls back per image and validates the first: its final cost
against the Rust cost of the same planes (`mvs.rs` `plane_costs`), median difference above
`DENSE_TUNING.gpuCheckMax` ⇒ CPU. Both kernels are held to the same depth accuracy on
synthetic scenes (`tests/bench/patchmatchCases.js`; WGSL on SwiftShader nightly).

- **Homography sign**: `H = R + t·nᵀ/d` for plane `n·X = d` with `d = n·P`; the
  Hartley–Zisserman `R − t·nᵀ/d` assumes the opposite plane convention and mirrors the warp.
- **Cost** scales as overlap × sources × pixels²; the levers are `maxDim`, `maxSources`,
  `iterations`.
- **No sky segmentation**, as in COLMAP and Metashape, which compute depth everywhere and
  discard. Manual masks are supported (masked pixels are excluded as source texels, not
  zeroed). A blue/brightness sky prior is unsafe for polar imagery, where snow and ice
  against sky is genuinely ambiguous.

### 7.6 Keeping valid depth maps

`core/dense/depthReuse.js`. A saved map is kept when the index's sparse stamp still matches
the model (Add to the model ▸ Fixed keeps it), the run's shape hashes to `mapsKey`
(`depthRunShape`: the settings that shape a map, Auto resolved, the working resolution, the
scene type, the region), and the map's camera (pose, K, lens, film transform, mask) hashes
to its `cameraKeys` entry, and so does the camera of every source view it was matched
against (its `sources`; a map saved without them is kept only when no camera changed at
all). The index is cut to the kept maps first, so a stopped run never names an overwritten
plane. Only the other maps are computed (the kept ones read as pass-2 neighbours) and
filtered (§7.3, against every map). Kept maps are not recomputed with new neighbours as a
full run would, so reuse is a setting (on).

---

## 8. Products

`core/products/`. The DEM, orthophoto and mesh, the reflectance map, the tools that edit
or measure them, and how they are streamed and saved. Without a georeference (§6) products
live in a local vertical frame; with one they carry CRS coordinates and true scale.

### 8.1 Where "up" comes from, and what a product covers

**Up** (`projection.js`, `core/sfm/geometry.js`). Without a georeference the vertical is
estimated from the cameras. Three readings exist, and each fails somewhere:
- the reversed **mean viewing direction**: right for a nadir survey, tilted with the gimbal
  on an oblique one. It is a trimmed mean (`trimmedViewDirection`: passes keep the cameras
  within 40°, 30°, then 25° of the current mean), so a block mixing verticals with
  unbalanced obliques (a trimetrogon film flight) uses its verticals;
- the mean **image-up axis**: right for hand-held terrestrial photos, horizontal on a nadir
  survey;
- the normal of the **camera-centre plane**: right whenever the cameras share one height
  (a flight plan, a walk on level ground, a turntable ring), undefined for a single strip
  or a 3-D cloud of positions.

The plane normal wins when the centres form a usable plane (thinnest spread ≤ 5 % of the
middle, middle ≥ 20 % of the largest) **and** the cameras look at it more than 25° off its
normal (`planeUpOverride`): a terrain-following flight tilts its camera plane with the
slope (rarely beyond ~25°) while the gimbal still points down. Blind spots: obliques
shallower than 25°, and a vertical camera grid before a façade (a nadir block turned 90°).

**Mixed looks, read against the ground** (`mixedLookUp`). The trim keeps the verticals only
while they are the larger group. A partial model of a trimetrogon flight can be mostly one
oblique side (a few verticals among many left obliques, one bent strip, no usable
camera plane), and its trimmed look is ~60° off. Where the sparse cloud is clearly a plane
(smallest spread ≤ 30 % of the middle, after dropping the farthest 10 % of up to 20,000
sampled points), its normal, turned toward the cameras, is the ground's. When the camera
reading is more than 25° off it, the viewing directions are grouped (a seed and every
direction within 25° of it, largest group first): a group of at least two cameras within
25° of the normal is the vertical one and gives up; without one, a reading more than 40°
off (an oblique-only model) takes the normal itself. A nadir set agrees with its ground
within a few degrees and is never touched; a terrain-following nadir flight over a slope
under 40° keeps its cameras' reading. The auto-orient, the products' local frame and the
viewer all apply it.

**Sign.** The plane normal and viewing direction take their side from the viewing
direction, which assumes the cameras look down; ground-level photos look up at their
subject. Outside an aerial project, the mean image-up axis decides the sign when it lies
within 60° of the answer's line, since an unrolled camera's image-up axis leans up whether
it looks up or down (`estimateUpFromCameras`, option `aerial`). An aerial project keeps the
viewing direction's sign, because a scanned frame can be stored rotated; the aerial
auto-orient warns when the cameras look up (`camerasLookUp`).

**Extent.** A product covers the cloud's **dense core** (`dem.js` `coreExtent`), not its
raw box: an oblique capture sees to the horizon, and a thin far field would set the raster
size and GSD. Background thins out per unit area, so the core is found by density: trim at
the 0.1/99.9 % quantiles, histogram on a 128×128 grid, keep the box of cells holding ≥ 2 %
of the point-weighted median cell count, and repeat inside it. (A cell percentile fails
when background fills most cells.) Points outside are left out and counted (warning above
5 %). Extent ▸ All points restores the raw box; a Region (§8.6) bounds the input first.

### 8.2 DEM

`dem.js`. The dense heights are binned into a grid over the dense core, gaps are filled by
inverse-distance weighting (Shepard 1968), and a hillshade is made for preview.

**Size at Auto** (`rasterSize.js demGridFor`, the dialog's readout and the run alike): a
cell of √(area / points), about one point per cell, up to `demAutoMaxSide` (8,192) cells a
side; past one plane of 4,096 the grid is built in blocks into a Cloud-Optimized GeoTIFF.

**Cell aggregation** (`aggregate`): `median` by default, or `max` (top surface), `mean`,
`min`. `max` biases the DEM upward by the slope across a cell (metres on steep terrain at
coarse cells), not just noise. A median whose per-point buffer exceeds the memory budget
falls back to the mean.

**Enclosed gaps** (`fillEnclosedGaps`, Build DEM ▸ Fill enclosed gaps, on for Ground
only): nodata not connected to the grid border (BFS) is filled by pull–push (Gortler et al.
1996): a pyramid of 2×2 weighted means with weight min(1, Σw), then a push that blends each
level with the bilinear level above by its weight. Border-connected nodata is the survey
edge and stays.

### 8.3 The orthophoto's surface

`ortho.js` is a **true** orthophoto: it reprojects through the cached dense depth maps as
a z-buffer (occlusion-correct) and samples colour from the source photos. `orthorectify`
walks a height grid (`{width, height, gsd, originX, originY, data, mask}`); which surface
fills it is a choice (Metashape's *Build Orthomosaic ▸ Surface*, `core/products/surface.js`):

- **DEM**: every DEM hole becomes a transparent ortho cell, which makes a sparse-coverage
  ortho patchy.
- **Mesh** (`meshSurface`): a from-above z-buffer rasterisation of the Poisson triangles;
  watertight, so a dense mask.
- **Plane** (`fitPlane`, `planeSurface`): a robust least-squares plane, for flat scenes.

`resampleSurface` decouples the ortho's GSD from the surface's (a coarse surface reprojects
fine detail). **At Auto** the cell is two photo pixels (`orthoAutoPhotoPx`), up to 16,384
cells a side and never coarser than the surface: `photoGsd.js` takes, per camera, the
median distance to the tie points it sees over its focal length, measured in the ortho's
frame (so in its unit), and the median over cameras. Two pixels a cell is where the photo
loader, which decodes at about two photo pixels per cell, reaches native resolution. An ortho therefore carries its own geotransform (`gsd`, `originX`,
`originY`, `frame`, `crs`), and rebuilding a DEM outdates only an ortho whose surface was
that DEM.

### 8.4 The mosaic: which photo colours a cell

Each cell takes its colour from one photo and the seams between photos are hidden. The
default (`blend: 'mosaic'`) places seams by **graph cut** (`seamline: 'graphcut'`), evens
out exposure by **gain compensation**, and blends across seams with a **multiband**
pyramid (`seamBlend: 'multiband'`). The simpler choices are nearest-nadir seams and
feathering. The Orthophoto quality cards (`ORTHO_PRESETS`) step between them.

**Visibility.** A view sees a cell when the z-buffer agrees within `depthTolRel`, its
matching cost is ≤ `maxCost`, and it sees the surface from above. A depth-map hole (the
cross-view filter removes weakly matched pixels, §7.3) does not mean "not seen": the
nearest agreeing depth within 2 map pixels stands in, never overriding a nearer (occluding)
depth; otherwise the label map speckles. A nearer depth in the ring searched (or a closer
one) puts the hole on an occluding edge, where the filter often empties the silhouette of
a roof or cliff and the photo's pixel may show the occluder: such a hole stands for no
agreement (`orthoMosaic.js` `holeMatch`).

**Nearest-nadir labels** (`seamline: 'nadir'`). Every visible view is scored by its
foreshortened footprint `depth / (f · cos² θ)`, θ the angle between the ray to the camera
and the vertical, and the lowest wins: on a nadir block at one altitude the most nadir view
(a Voronoi-like partition), with lower flights winning where they overlap. The tilt counts
twice so a nadir view beats a closer oblique one; one cos (the true ground footprint) lets
near obliques win and makes buildings lean. Matching cost is a gate only: as a *choice* it
is a texture statistic that switches source from cell to cell. Two 3×3 majority passes
remove single-cell flips; a cell its smoothed label cannot see keeps its own first choice.

**Graph-cut seamlines** (`core/products/seamCut.js`; Kwatra et al. 2003, Agarwala et al.
2004) choose the labels by energy minimisation instead: data cost 600 · (s_l / s_best − 1)
on the footprint score s (the most nadir view costs 0), seam cost 6 + Σ|ΔRGB| (sRGB levels
after the gains) between the two photos at both cells, 150 where one photo does not see
the cell. Solved by alpha-expansion (Boykov, Veksler & Zabih 2001; moves that the
truncation of a non-metric V would worsen are rejected, so the energy never rises) with a
grid max-flow (`gridMaxflow.js`, Boykov–Kolmogorov 2004), once for the whole ortho on a
coarse grid of ≤ 2²⁰ cells (8 candidate views each), so labels do not depend on the block
layout; deterministic. Graph cut moves seams off roofs and tree crowns.

**Gain compensation**, per image and channel, in linear light, from overlap means on a
lattice of ~65 k cells (clipped samples left out). Unlike Brown & Lowe (2007), the fit is in
the **log domain**: `Σ_pairs N_ij (x_i − x_j − log(Ī_ji/Ī_ij))²/σ² + κ Σ_i W_i (x_i − p_i)²`,
x = log g, W_i the image's overlap weight, κ = 0.01. Brown & Lowe's linear form
`Σ N (g_i Ī_ij − g_j Ī_ji)² + prior on (1 − g)` is minimised by shrinking every gain toward
0 wherever ratios disagree around loops. In logs a common factor costs nothing, so the
prior only fixes the level and limits drift to a correlation length of ~1/√κ ≈ 10 images.

**The prior is the photo's EXIF exposure** (`exposurePriors`): p_i = log(E_med / E_i),
E = exposure time × ISO / f-number² (a factor no photo records is left out of all), 0 for a
photo without it and for a block shot at one exposure. A prior at 0 also damps a *real*
exposure trend: auto-exposure drifting fourfold along a 60-photo strip stays 96 % (in log)
across the levelled block, neighbours 2.3 % apart; centred on the EXIF exposure, 0.2 %
(`colourGains.test.js`). The fit then corrects only what the exposure does not explain
(the camera's tone curve, light, vignetting), and gains are clamped to ±2 stops around
e^{p_i}, which catches a fit gone wrong without cutting a real exposure change. After the
solve the log gains (and the clamp's centres) are shifted so their prior-weighted mean is 0:
the photos keep their own overall level, and the exposures set only how they compare (the
median exposure as the level would brighten or darken a whole product with how the
exposures happen to be spread). The
texture's per-image gains (§8.6, Texture) use the same fit and prior.

**Blending.**
- **Feathering** (`seamBlend: 'feather'`): each image contributes to the cells within
  `seamCells` of its region (1 % of the ortho's short side, ≤ 128 cells) with weight
  `(3·seamCells − d) / (3·seamCells)`, d the 3-4 chamfer distance; averaged in linear light.
- **Multiband** (`multiband.js`; Burt & Adelson 1983): a 5-level Laplacian pyramid written
  as a correction to the hard-seam mosaic, result = base +
  collapse_k(Σ_j G_k(M_j) L_k(d_j) / V_k), d_j = photo j minus the base, non-zero only on a
  ring of 2^(L+1) cells around j's region, so a cell deep inside a region keeps its photo's
  colour exactly. Normalised convolution (V_k) keeps data edges from darkening; block
  windows are aligned to the 2^L lattice with a halo of 4·2^L + ring cells, so blocks join
  bit for bit. It keeps more detail than feathering, which averages two photos over the
  band, at the price of a slightly sharper residual step.

**Streamed orthorectification** keeps the same best-view tie order or weighted average,
rounding only after all views; gap filling runs after every source map has contributed.

**Source index and seamlines.** A Mosaic or Best match ortho keeps the photo of each
cell at one cell in `scale`, sampled at the centre of each `scale`×`scale` block so the
index stays at most 2,048 a side (`orthoSourceIndex.js` createSourceIndex, filled from
every block on the writing worker). Export ▸ Seamlines traces it into polygons: each
label's boundary edges are chained into rings, turning right at a corner where two of its
regions touch diagonally so each 4-connected region gets its own ring, and holes go to
the smallest ring of the same label that contains them. The polygons' shared edges are
the seamlines, at the index's resolution.

### 8.5 Mesh: screened Poisson surface reconstruction

**Method**: **screened Poisson** (Kazhdan & Hoppe 2013), `crates/mesh` (WASM) and
`core/products/mesh.js`: an implicit indicator function whose gradient matches the oriented
normals, with a screening term pulling the level set toward the samples, extracted by
marching cubes. On a photogrammetric cloud the solve alone is not a usable mesh, for the
reason PoissonRecon ships `SurfaceTrimmer`: the solution is closed and defined everywhere,
so it extrapolates a hull past the data and wraps every speck of noise in a shell. The
cleanup below is part of the method.

- **Normals**: Poisson needs oriented normals; the PatchMatch plane normals (§7.4) are
  reused, so the only heavy new compute is the multigrid solve.
- **Convergence**: the multigrid is cascadic, each layer solving by conjugate gradients for
  the residual the coarser layers left. Each layer's CG starts from 0 and runs to a 10⁻⁶
  relative residual; a fixed handful of iterations from `x₀ = b` leaves cell-sized ripples
  that become hundreds of spurious components.
- **Input conditioning**: the octree spans the input's box, so stragglers outside the
  1–99 % per-axis box grown by 25 % of its largest side leave the solve. A depth is
  lowered when its leaves would be finer than the sample spacing (the fusion merge cell,
  or the median nearest-neighbour distance of an imported cloud). Lone stray points go;
  the cloud is voxel-thinned to ≈ one sample per leaf, each keeping how many raw points it
  stands for as its **support weight**.
- **Iso-value**: the support-weighted mean of the implicit function at the samples, not
  `0` (the reference implementation also uses a sample average); the weighting stops
  one-point strays pulling the level off the well-supported surface.
- **Support trimming**: support weights are splatted trilinearly onto a lattice four leaves
  wide; a triangle whose mean vertex support is below a fraction of the *median sample's*
  support is removed (`trim`: gentle 0.1, strong 0.3), a ratio that means the same at any
  scale. Extraction is bounded to non-zero support, so the hull is never generated.
- **Hole refill** (`fillHoles`): a trimmed region that is closed (no open edge) and no
  larger than 5 % of the kept piece it borders is a hole the solve legitimately bridged,
  and is added back (cf. PoissonRecon's `--aRatio`). It is compared with the bordering
  piece, not the whole mesh, next to which a speck's shell also looks small.
- **Floating pieces** (`removeFloaters`, `minPiecePct`): a component is dropped when it
  explains < 1 % of the support of the best-supported one, support being the summed weight
  of the samples whose nearest kept vertex lies on it. Evidence, not area: Poisson inflates
  a 20-point speck into a ball of comparable area to real surface.
- **Distance trim** (`distanceTrim`, off): culls triangles farther than `distanceTrim ×`
  the sample spacing from the input: extrapolated sheets, not a speck's shell.
- **Colour**: from the nearest dense-cloud voxel, then a leaf-sized grid, else gray.
- **Tiles** (`tiles: auto`, `core/products/meshTiles.js`): a scene whose solve would not fit
  one heap (projected from the finest layer's octree cells, those within two of a sample's,
  counted around 400 samples: 2.6 KB a cell, 3.4 KB with Memory64, where a solve may take
  ~12 GiB) is solved in tiles on
  a 2-D grid over its two longest axes, each ≤ 3 GiB of samples plus ≥ 12 leaves of overlap
  (the trim's support cell is 4 leaves and reaches 2 cells, plus a cell of rounding). Every
  tile is solved on the scene's own leaf grid (`build_on_grid`), so neighbouring tiles put
  vertices on the same lattice edges; a tile keeps the triangles whose centroid's cell is in
  its core, and seam vertices are welded by lattice edge. Tiles trim against the scene's
  median support; floating pieces are judged on the stitched mesh. Hole refill is decided
  per tile, so a hole crossing a seam can stay open there. The tiles run on as many pool
  workers as the memory budget holds solves of the largest tile, after what the open
  project and worker 0's copy of the input take; each gets only its tile's samples
  (`tileTask`) and a fresh worker per tile (a reused wasm heap grows past the next solve's
  estimate), and the tile workers are released before worker 0 joins the tiles.
- **Depth Auto** (`depth: 0`, `autoMeshDepth`): the depth whose leaf `E / 2^d` (E the
  longest extent) is nearest `leafSpacings` sample spacings in octaves, then lowered while
  the predicted mesh passes `maxTriangles`. The prediction counts the leaves the surface
  covers: a fused cloud holds about one point per merge cell, so N points at spacing s
  cover ≈ N·s², or N·(s·2^d / E)² leaves, and a leaf yields ≈ 1.6 triangles
  (fitted on six meshes, 0.9–1.4× the real count; never more leaves than points). With
  the cards (16 / 8 / 4 spacings, ≤ 0.25 / 1 / 4 M triangles), a small block's depth is
  set by its spacing and a large block's by the limit, which follows what a tab holds
  (a 347-photo block: depth 9 at 10 GB, depth 10 at 19 GB, depth 11 past 32 GB).
- **Knobs**: `depth` (Auto, or set; capped by the spacing), `leafSpacings`, `maxTriangles`, `screening` (fit tightness; **not**
  PoissonRecon's samples-per-node), and the cleanup settings above.
- **Implementation**: a vendored, rayon-free copy of Dimforge's `poisson_reconstruction`
  (`crates/mesh/vendor/`; rayon's threads panic on threadless wasm). Its assembly is
  restructured without changing the system: the coarse-layer screening term uses the coarser
  solution evaluated once per sample, gradient terms come from tables keyed by integer
  lattice offset, and the coarse-layer gradient term prolongs the coarser solution with the
  exact B-spline refinement (`B_{2w} = Σ [1,3,3,1]/8 · B_w` per axis). The matrix's size is
  told from every 64th cell and reserved at once, so its arrays never double. The coefficients
  agree with the original to 10⁻¹² relative, at about 15× the speed.

### 8.6 Point-cloud, mesh and raster tools

Post-processing of a finished product (Tools tab); every edit makes a new cloud or mesh and
nothing feeds back into the solve.

- **Neighbour search** (`core/products/knn.js`): one exact static k-d tree (median split,
  leaves of 12) behind normals, ICP and distances; unlike a uniform grid it stays fast for
  queries far from the data (another epoch, an unaligned start).
- **Filter** (`cloudEdit.js` `filterCloud`): the steps the dialog turns on run in a fixed
  order, each on the previous one's output (range → voxel thinning → isolated clusters →
  statistical outliers), so thinning first makes the outlier step cheaper. *Range*: z and
  brightness bounds, brightness the Rec. 709 luma (0.2126 R + 0.7152 G + 0.0722 B) of the
  stored 0–255 colour. *Voxel thinning*: one point per cube on a grid aligned near the
  cloud's box (Float32 keeps its precision on CRS-sized coordinates), colours averaged and
  normals averaged and renormalised; a cloud with scalar fields (class, return flags, GPS
  time) keeps each cell's first point instead, since an average of those would be an
  observation that never existed. *Isolated clusters*: occupancy on a grid (auto cell 4×
  the spacing (box volume / n)^(1/d)); a cell is kept when it holds more than `maxSupport`
  points or at least `minNeighbors` of its 26 neighbours are occupied; the original points
  stay (a cleanup, not a resample). *Statistical outliers* (Rusu et al. 2008): each
  point's mean distance to its k nearest neighbours (exact, the k-d tree above) within a
  reach of 4× the spacing; a point with none in reach is dropped, the rest are kept below
  μ + r·σ of the cloud's means. A resident cloud runs the neighbour means in slabs over the
  worker pool (`cloudSlabs.js`: cut along the longer horizontal side at point quantiles,
  each with a margin as wide as the reach, so every point sees the neighbours one run
  would); a streamed cloud runs tile by tile with the outlier step last and its limit from
  the summed statistics of all tiles (`outlierLimit`), the cut a single pass would make.
- **Normals** (`cloudNormals.js`): PCA of the 16 nearest neighbours (smallest eigenvector,
  cyclic Jacobi in double precision), each oriented on its own toward the nearest camera
  or +up: no spanning-tree propagation, so the result is deterministic.
- **Alignment** (`rigidTransform.js`, `icp.js`): point pairs use Horn's similarity (§6.3); the rigid
  variant keeps Horn's rotation and re-solves the translation. ICP (Besl & McKay 1992) is
  trimmed (90 %) and point-to-plane (Chen & Medioni 1992; a linearised 6-DoF step, damped
  Gaussian elimination, Rodrigues update, re-orthonormalised R) when the reference has
  normals, otherwise point-to-point Horn, in a frame centred on the reference. It is local:
  it needs an initial overlap within the search radius.
- **Distance** (`cloudDistance.js`): cloud-to-cloud is the nearest-point distance, signed
  by the reference normal; with k ≥ 3 the distance to a local least-squares plane, which
  removes the point-spacing floor. Cloud-to-mesh is the exact point-to-triangle distance
  (Ericson), candidates from a k-d tree over triangle centroids searched to d* + r_max
  (r_max the largest centroid-to-vertex radius): exact, since no farther triangle can win.
- **Mesh cleanup** (`meshEdit.js`): edge topology by counting sorts of half-edges,
  components by union-find, long-edge bridges against the median edge, boundary loops
  filled by a centroid fan wound against the loop (a manifold seam). **Taubin** smoothing
  (Taubin 1995; λ = 0.5, μ = −0.53) avoids the shrinkage of repeated Laplacian smoothing.
  Volume (⅙ Σ v₀·(v₁×v₂)) is reported only for a closed, consistently wound mesh.
- **Decimation** (`meshDecimate.js`): Garland–Heckbert (1997) quadric edge collapse with
  boundary-constraint quadrics; collapses must pass the link condition, a normal-flip and a
  degenerate-triangle test. The position is the better of the 3×3 solve and the best point
  on the edge, which keeps flat regions flat and straight borders straight.
- **Texture** (`core/products/texture/texture.js`, after Waechter et al. 2014, simplified):
  per-view z-buffer visibility, one view per face chosen with Potts smoothing (loopy belief
  propagation) and a photo-consistency check, charts of connected same-view faces with UVs
  from their projection, atlas packing, per-image gains in linear light and seam levelling.
  Faces no view sees take a flat colour. The visibility and the bake run in shares of the
  views on the worker pool: each share keeps its faces' best views, merged in view order
  (a later share's view replaces the worst only when strictly better, as in one pass), and
  bakes its photos' atlas pieces into its own blocks, pasted onto the pages; the gain
  samples are concatenated in bake order. Any split gives the one-pass atlas, bit for bit
  short of views of exactly equal score.
- **Ground classification** (`groundFilter.js`): the cloth simulation filter (CSF, Zhang et
  al. 2016), mirrored in z (the cloth rises beneath the upright cloud). Collision height per
  cell = the lowest point (isolated one-cell dips > 1 m below their neighbours raised to
  the neighbours' median; empty cells copy the nearest measured cell). Verlet with the
  reference constants and springs to the 8 neighbours and the 8 at distance 2 (the
  reference code's rigidness tables in closed form); stop when no free particle moves 5 mm.
  Slope post-processing pins free particles reached from pinned ones through neighbours
  whose collision heights differ by < 0.3 m (the paper's terrain-continuity rule; without
  it a stiff cloth settles below steep flanks). Class from the height above the cloth:
  within ±0.5 m ground (2), above unclassified (1), below low point (7). The 1 m default
  cloth spans roofs up to ~40 m (2 m spans ~80 m) and suits the steep terrain common here.
- **Buildings and vegetation** (`pointClasses.js`, Classify Points steps 3–4): rules on the
  points above the cloth, in 0.25 m voxels (coarsened up to 1 m on sparse clouds). Each
  voxel's covariance over its neighbours within 1 m gives planarity (λ2 − λ3)/λ1, scatter
  λ3/λ1 and a normal (Weinmann et al. 2015). Planar voxels (planarity ≥ 0.5, scatter
  ≤ 0.06) grow into segments with normals within 20°. A segment reaching 2.5 m above the
  cloth with 10 m² of surface is **building** unless it is green (mean ExG = 2g − r − b
  > 0.06, Woebbecke et al. 1995); a mostly vertical one only near a roof, so a lone
  retaining wall is not a building. Buildings then take the non-green voxels within 1 m
  (edges scatter). **Vegetation** is a voxel that is green, or scatters and lies > 1 m from
  any planar voxel, never one clearly not green, banded by height at 1 and 3 m. Not yet
  scored on labelled data; on a sparse cloud without colour, cars can come out as
  vegetation.
- **Classification of large clouds** (`classifyTiled.js`): where the page has shared memory,
  and the arrays of one worker (about 110 bytes a point) would pass a quarter of the memory
  budget or 2 GiB, Classify Points runs over the worker pool. Every worker reads the cloud's arrays
  in shared memory and writes only the class and the height above ground of its points
  (5 bytes a point). One worker lays the cloth, which is one simulation over the whole
  cloud, so no edge lies between two cloths; all workers then label shares of the points
  against it. The points above ground are listed per tile of whole voxel columns on the
  whole cloud's grid, so a voxel holds the same points in every tile that reads it. Each
  tile reads a margin as wide as the class rules look. A planar segment can cross any
  number of tiles, so the tiles first report the segment pieces at their edges, the pieces
  are joined over the shared voxels, walls near a roof are found, and only then are the
  points labelled. The result is that of one worker, point for point
  (`classifyTiled.test.js`). The voxels are indexed by `cellIndex.js`, so their number has
  no limit of a JavaScript `Set`.
- **Sections** (`cloudSection.js`): points within ±t/2 of the vertical plane through A→B,
  as (station, height, signed offset).
- **Contours** (`contours.js`): marching squares on cell centres; a saddle resolved by the
  quad-centre mean, a level equal to a sample counted as above, quads touching nodata
  skipped, segments joined by exact integer edge ids.
- **Terrain derivatives** (`terrain.js`): Horn's 3×3 gradient (Horn 1981, as gdaldem) with
  horizontal spacing gsd/k for the projection's scale factor k (heights never scaled).
  Aspect is the downhill bearing clockwise from north; hillshade is Lambertian, with GDAL's
  byte encoding and multidirectional weighting (Mark 1992).
- **DEM volume** (`core/products/measure.js` `polygonVolume`): the 2.5-D cell sum of
  Pix4D/Metashape stockpile tools and QGIS *Raster surface volume*,
  V = Σ (z − base(x,y))·|sx·sy| over cells whose **centre** lies inside the polygon
  (scanline, even-odd), split into cut (> 0) and fill (< 0). The base is a least-squares
  plane through the DEM at the vertices (refused when collinear), the lowest vertex height,
  or a user height. Nothing is interpolated: masked, nodata, NaN and off-raster cells are
  counted and reported as a coverage fraction. Units are horizontal² × vertical as recorded.
- **Raster clip** (`rasterClip.js`): even-odd scanline fill of pixel centres within each
  polygon (holes subtract), union across polygons.
- **Orthophoto as a JPEG GeoTIFF** (`jpegTiff.js`, `workers/ops/export.js`
  `exportOrthoJpeg`): GDAL's form for imagery, tiles of 512 px coded by the browser's JPEG
  encoder in YCbCr (Compression 7, Photometric 6, YCbCrSubSampling read from the first
  tile's frame header), one level per level of the source COG, each followed by a 1-bit
  DEFLATE transparency mask (NewSubfileType 4, 5 for an overview's), which GDAL reads as
  the per-dataset mask. Before encoding, empty cells take the nearest opaque colour along
  their row (else the nearest row's): a black fill would ring through the 8 and 16 px blocks
  into the valid cells next to an edge.
- **Raster export on another grid** (`warp.js`, `workers/ops/export.js` `warpRaster`): a DEM
  or orthophoto in another CRS and/or at another cell size. The output grid is the source
  outline's box in the target CRS (edges densified), at the chosen cell or the source's
  ground cell at its centre; in the same CRS it keeps the top-left corner. With *Snap to
  whole cells* the box's edges move out to whole multiples of the cell (`snapTo`, rounded to
  15 significant digits so a coordinate prints clean). Each output
  cell's source position comes from the inverse transform on a lattice, refined where
  interpolation misses by over 0.1 px. Where an output cell covers about one source cell or
  less (area scale √|det J| ≤ 1.01, so a rotation alone does not count), it is sampled
  bilinearly. A coarser cell is the mean of the source's bilinear surface over its
  footprint's box (the box convolved with the bilinear tent, as gdalwarp widens its kernels
  when downsampling): a plane is reproduced exactly and no point sample aliases.
  Empty source cells count as uncovered, and an output cell is empty when they hold half
  its weight, which keeps the outline in place. A coarse output reads the stored COG's
  overview whose cells are the largest no larger than its own (2 × 2 box means); Nearest
  always reads level 0, so it keeps every value as measured. A DEM written in another
  height datum gets N_from − N_to (§9.1) added to each height: computed on a lattice of at
  most 257 × 257 nodes over the source grid (`exports/rasters.js` `datumShiftLattice`) and
  read bilinearly (`latticeAt`), which the 5′ and 15′ geoid grids allow to well under a
  millimetre.
- **Image quality** (`core/features/imageQuality.js`): variance of the 3×3 Laplacian of luma
  on a fixed-size downsampled grid (longest side 1024), judged against the batch median.
  Near-duplicates (`nearDuplicates`): each photo keeps a 40-px luma thumbnail; its
  band-pass (3×3 box less 7×7 box, zero-mean, unit length) is correlated with the next
  eight photos in capture order, links at ≥ 0.8 (a move under about 2 % of the frame)
  join runs, and all but the sharpest of a run are flagged.
- **Region** (`region.js`): an axis-aligned box in the model frame. Depth maps seed their
  depth range only from sparse points inside it, fusion drops points outside it, and mesh
  and DEM inputs are clipped to it.
- **Orientation** (`orientation.js`): a user basis (up from a three-point ground plane
  turned to the cameras' side, an origin, a heading) for the local product frame. Like the
  scale (§6.8) it lives in the frame, never in the coordinates, and a georeference outranks
  it.

### 8.7 Reflectance map

`core/products/reflectanceMap.js`, `core/radiometry/micasense.js`. The bands of a
multispectral rig (§4.8) on the DEM, one Float32 plane per lens, written in 1,024-cell
blocks over the pool into a COG with each band named in GDAL_METADATA, and added as a
reference raster (styled as NDVI when it has NIR and red).

- **Which photo**: each cell goes to the capture whose reference-band photo sees it nearest
  its principal point; every band reads that capture's photo, so a cell's bands come from
  one moment. No occlusion test: meant for open ground and canopy.
- **Which value**: the pinhole projection goes through the lens model to the raw pixel
  (`makeSampleMap`), the raw DN is read bilinearly from the original file, and MicaSense's
  radiometric model, ported from their MIT-licensed `imageprocessing` (MicaSense 2017),
  gives radiance
  L = V(x, y) · (DN − black) / (gain · t_exp) · a1 / 2^bits / (1 + a2·y/t_exp − a3·y), V the
  radial or 2-D vignetting polynomial, with the legacy RedEdge exposure quirk. Thermal DN is
  centikelvin: °C = DN/100 − 273.15. Checked against the panel radiance and irradiance of
  MicaSense's own sample captures.
- **Calibration**: panel: factor = albedo / L_panel (mean over the camera-detected panel
  area, `ReflectArea`). Sun sensor: π / E, E the DLS 2 horizontal irradiance, rebuilt as
  direct·sin(elevation) + scattered on firmware that computed it wrong (MicaSense's rule;
  DLS 1 is not modelled). Both: the panel factor × E_panel / E. A band without a panel
  photo falls back to the sun sensor, else radiance.

Band-to-band registration and reflectance on independent panels are not yet checked on a
real multispectral flight.

### 8.8 Saved measurements and reference rasters

Saved 2-D measurements keep world vertices, units, sampled profiles and their source and
frame stamp. They are evidence snapshots: rebuilding a raster never silently recomputes
them. Reference-candidate review (§6.9) can declare covariance axes, height, vertical datum
and checkpoint role before import; DEM-derived heights carry the DEM's declared accuracy,
and no accuracy is inferred from a good image match.

**Measuring on the map itself** (the measuring window's Layer set to Map, no raster under
the drawing): the points are in the project CRS, which may be degrees, so Ruler and Area
are taken on the WGS84 ellipsoid instead (`core/products/geodesic.js`). Lengths sum
Vincenty's inverse solution per segment (Vincenty 1975), with the great circle on the mean
sphere for a nearly antipodal pair where it does not converge. Areas map each vertex to its
authalic latitude, onto the sphere of the ellipsoid's surface area, then into an oblique
Lambert azimuthal equal-area projection centred on the polygon (Snyder 1987, eq. 3-11 to
3-13 and 24-2/3), where the shoelace sum is the ellipsoidal area; edges are straight in
that projection, not geodesics, which costs about 1e-5 of the area on a cell 110 km across
and nothing measurable at drawing size. These values do not depend on the CRS, so a map
measurement keeps no source stamp and is re-projected, not marked stale, when the project
CRS changes. The model frame has no ellipsoid: there the map measures only over a raster.

**Digitized 3D lines** (`core/sfm/digitize3d.js`) save only what was clicked: per vertex its
marks, in raw photo pixels. A position is never saved, so a new alignment moves the lines. Each
mark goes to the frame of the camera's pinhole matrix (`displayFrame.js` `makeScanToPinhole`:
fiducial transform, refraction and lens distortion taken out) and the marks of the aligned photos
are triangulated as a GCP's are (§6.1): DLT, then Gauss–Newton on the reprojection error. A
vertex is reported uncertain below a ray angle of `DIGITIZE3D_TUNING.minAngleDeg` or above an RMS
reprojection error of `maxRmsPx`; it keeps its position and says why. In a photo without a mark,
a vertex marked elsewhere is shown on its epipolar curve: the viewing ray, over the depths the
tie points of that photo span, projected point by point through the other photo's own lens
model, so it bends with the distortion. The second photo offered is the one that sees the vertex
(by its position, or at the tie points' depth along its ray) at the angle nearest
`goodAngleDeg` to the photos it has. It is shown turned (`turnToMatch`) by the angle between the
first photo's up direction, projected into it at that place, and its own, and at the first photo's
ground scale (`sizeRatio`). Exports place the vertices through the current
georeference and carry each line's vertex count, largest RMS and smallest ray angle.

Reference COG conversion keeps full-resolution sample values; nearest-sample overviews are
for display only, and matching reads the original raster. Shader styles implement the same
band ranges, gamma and normalised-difference formula as the CPU previews (the index colour
ramp sampled into 33 stops).

---

## 9. CRS handling

No step works in latitude/longitude. Each project has a working CRS (proj4); GCPs,
footprints and camera positions are stored in it and reprojected when it changes. A
datum change goes through proj4: a 3- or 7-parameter Helmert shift from the EPSG
definition (`+towgs84`), or none at all, a datum without a shift being taken as WGS 84;
a grid shift only once its file is loaded: the user loads the grid a CRS names (NTv2 `.gsb`
or PROJ GeoTIFF), proj4 reads it (`proj4.nadgrid`), it is kept in app storage and every
worker reads it from there (`crs.js loadDatumGrids`). Until then, and for a point
outside the loaded grid, the EPSG Helmert
transformation for the datum stands in (OSGB36, DHDN, NAD27, NZGD49, AGD84; metre-level, the
picker says so and offers the grid), and a CRS whose datum has neither is refused when
picked. Loaded or removed, a grid re-defines the codes that name it; coordinates already
stored are not converted again. There are no epochs. An
import whose CRS is not the project's logs which it was (`crs.js datumTransformation`).
A non-conformal CRS (Web Mercator, Albers, an equal-area projection) is refused for the
georeference: the frame below holds only where the grid is locally a similarity. The target
domain is polar aerial survey, i.e. **polar stereographic** projections, where a lat-lon
pipeline degenerates near the pole. Georeferencing (§6) produces CRS-tagged products
directly. Fits and adjustments are solved in a local metric frame (scale factor divided
out, curvature restored, §6.3) and mapped back to the grid; raster measurements report
ground values (grid ÷ k, area and volume ÷ k², heights unscaled) with k shown.

### 9.1 Vertical datums and the geoid

h = H + N. `core/verticalDatum.js` converts ellipsoidal ↔ EGM96 ↔ EGM2008 with NGA's grids
(`scripts/build-geoid-grids.mjs`: every node exact, Int16 cm, precached for offline use):
EGM96 at its own 15′ (1.6 MB), bilinear between nodes as PROJ reads it, which it matches to
5 mm; EGM2008 at 5′, every second node of its 2.5′ grid (5.8 MB, each row stored as
differences along it), bicubic (Catmull–Rom) between nodes. Against every 2.5′ node (a
fifth of them sampled), the 5′ bicubic read is 4.4 mm RMS, 1.8 cm at p99, 3.8 cm at p99.9
and 0.22 m at worst (the Sierra Nevada de Santa Marta, where the geoid bends sharpest).
The 15′ grid read bilinearly is 7.2 cm RMS, 30 cm at p99 and 2.5 m at
worst there, and bicubic does not save it (5.1 cm, 1.6 m): the short wavelengths
EGM2008 adds are not in 15′ nodes. 5′ bilinear is 1.2 cm RMS, 0.45 m at worst. National and local
height systems are recorded, never converted.

Where it applies: sampling a reference DEM into the asker's datum (Fill Z, Check Z,
reference picks, Find GCPs heights); an explicit GCP *Convert heights to…* (refits); the
georeference records the datum its control shares (`georef.verticalDatum`, unknown when
mixed) and stamps it on the DEM; DEM vs reference and DEM of difference convert the
reference into it. EXIF altitudes stay `unknown` (EXIF says "above sea level"; DJI varies by
model).

---

## 10. How the choices map to COLMAP

| Stage | WebSfM | COLMAP | Notes |
|---|---|---|---|
| Features | SIFT, RootSIFT (+ SuperPoint, DISK, ALIKED) | SIFT, RootSIFT | + duplicate-blob suppression |
| Matching | ratio + cross-check, LightGlue, or FlexGlue | ratio + cross-check | |
| Verification | F (RANSAC, or MAGSAC++) + H (degeneracy) + inlier ratio + **positional spread** | F/E/H, GRIC | no E at match time; spread gate is extra |
| SfM type | incremental | incremental | same family |
| Resection | **P3P Lambda-Twist** + MSAC + GN | P3P + RANSAC | |
| BA | LM + Schur + adaptive Huber (from scratch) | LM + Schur (Ceres) | no external solver |
| Self-cal | shared f / cx,cy / k1–k3, p1, p2 (b1, b2 when chosen), staged by model size, the full lens in BA | full intrinsic groups | bitmask-selected; on by default (`auto`) |
| Distortion | Brown / rational / fisheye; BA fits the recorded pixels with the full lens | same models, in BA | the rest reads a pinhole view (§5) |
| Dense | PatchMatch MVS (CPU + WebGPU), ACMH + planar priors in Full | PatchMatch MVS | GPU path is WGSL |
| Georef | Horn 7-param + camera/GCP/DEM-constrained BA | model_aligner / GCP | |

Distinctive: **runs in the browser, client-side, no server**; **polar and non-WGS84 CRSs
first-class**; **scanned-film interior orientation** (fiducials, pixel pitch and film
format with sanity checks); the WebGPU PatchMatch path.

## 11. Quality diagnostics

Read-only, in the Quality Report: they derive from the finished graph and cloud and change
nothing, to show the user *where* a reconstruction is weak.

- **Match-graph bridge edges** (`core/eval/matchGraph.js` `bridgeEdges`): the bridges of the
  accepted-pair graph, by iterative Tarjan low-link. A bridge is the single link holding two
  sub-blocks together; a false match there would split the block. Shown as "fragile links",
  fewest inliers first.
- **Match-graph layout** (`core/matchGraphLayout.js`), for the match list's graph view. Only
  each photo's strongest pairs shape it: its 8 strongest with at least 15 % of its best pair's
  inliers, plus a maximum spanning forest, so the kept pairs connect what all pairs connect.
  A pair's target length is √(median inliers / its inliers), within 0.6–2.5. *Force*: per
  connected group, Pivot MDS (Brandes & Pich 2007) on shortest-path lengths to up to 50
  max-min pivots, then 120 capped spring passes (target lengths, short-range repulsion);
  groups packed in rows, largest first. *Geographic* and *Model* pin the photos with a position
  (camera positions, or the sparse model's camera centres in the model-map frame, turned by a 2D
  similarity fitted to the camera positions of the photos that have both), place the
  rest breadth-first at their placed neighbours' mean and refine them with the same springs;
  a group with no position is laid out as in Force, below. Seeded, so a layout is the same
  every time.
- **Coverage** (`core/eval/coverage.js` `coverageGrid`): tie points binned into a top-down
  grid, each cell with its point count and **max view count** (2 = the triangulation
  minimum, ≥ 3 comfortable): the "where is my overlap thin" map, read off the oriented
  sparse points. An object project opens on `aroundGrid` instead: the same per-cell count
  and max view count over directions from the object's centre (72 × 36 cells of 5° in
  azimuth and elevation about the model's up), with the share of the sphere, by solid
  angle, that has a tie point and one seen 3 or more times. The centre is the
  least-squares point nearest every camera's optical axis, where an object capture aims;
  the tie points' median would slide towards the photographed side and make a missing side
  look covered. Axes near parallel, or a point outside the tie points' extent, fall back to
  that median.
- **Focal weakly fixed** (§6.4, focal–height check): on a camera group whose focal survey-grade
  positions alone held over a flat nadir block, Calibration shows the flying height, the
  positions' height spread and what 0.01 % of focal error does to the heights.
- **DEM vs reference** (§6.10): Nuth & Kääb shift, bias and NMAD on stable ground.
- **Accuracy at the checkpoints** (`core/eval/asprsAccuracy.js`), after the ASPRS Positional
  Accuracy Standards, Edition 2 (2023): per axis the mean error, standard deviation (n − 1)
  and RMSE of the checkpoint residuals (triangulated in the adjusted model minus surveyed);
  RMSE_H = √(RMSE_X² + RMSE_Y²), RMSE_3D = √(RMSE_H² + RMSE_V²). Edition 2 counts the
  checkpoints' own survey error in: RMSE = √(RMSE₁² + RMSE₂²), RMSE₁ the fit, RMSE₂ from each
  checkpoint's declared 1σ (RMSE_X₂ = √(mean σx²), likewise Y, Z; RMSE_H₂ = √(RMSE_X₂² +
  RMSE_Y₂²)). The standard's "tested to meet … accuracy class" sentence is written only with
  ≥ 30 checkpoints and their declared accuracy; the screens for a mean error over 25 % and a
  residual over 3 × the RMSE use the measured RMSE, as no target is known; the blunder screen
  that of the other checkpoints (leave one out), since one residual among n ≤ 9 can never
  exceed three times an RMSE it is part of. The residuals test
  the photogrammetric adjustment, not a product: a DEM or orthophoto adds its own error.
- **CE90 and LE90** (`asprsAccuracy.js` `circularError`), with their 95 % values, from the
  same residuals in two ways. From the RMSE (the survey's error counted in), for unbiased
  normal errors: LE_p = z_p · RMSE_V (1.645 and 1.960), and CE_p the radius that holds p of
  the bivariate normal with σx = RMSE_X and σy = RMSE_Y, integrated rather than taken from
  the rule for equal axes. Observed: the nearest-rank percentile of the residuals. Without
  checkpoints the residuals are those of the GCPs, each left out of the georeference in
  turn.
- **Mixed vertical datums** (`core/eval/datumMix.js`): the height differences of the camera
  positions, the checkpoints or the DEM against the GCPs. A mean over three times its standard
  deviation, and within 15 % (at least 0.5 m, or two standard deviations) of the geoid
  undulation N there, is named as ellipsoidal and geoid heights mixed; its sign says which side
  is which. Nothing is said where |N| < 3 m.
- **Residual field** (`core/eval/residualField.js`): a camera group's tie point residuals
  averaged in cells over the image (16 columns, at least five observations a cell) and drawn as
  magnified arrows. A radial or swirling pattern is distortion the lens model did not take up;
  arrows all one way, a principal point that is off.

## 12. Known limitations

- **Incremental SfM**: drift can accumulate on long strips. Interleaved BA, loop closures
  from exhaustive matching, and positions or GCPs inside BA (§6.4) limit it; there is no
  global (rotation-averaging) method.
- **Pairwise rotations from matching are unreliable**: verification fits F without
  calibration, and rotations decomposed from it with a nominal K are often wrong by tens of
  degrees on true pairs. Hence no pre-SfM graph filter (§4); rotation averaging
  would first need a five-point E at match time where K is known (the init pair already
  tries one, §4.2).
- **Sequential matching cannot see a revisit**: a two-lap set splits into two models; it
  needs Similar images (image retrieval) or exhaustive matching.
- **Doming without control**: with no GCPs or positions, a nadir block's height accuracy
  depends on the self-calibrated lens, decentring included (§4.6). Holding it to a reference
  DEM (§6.5) is the remedy where no control exists.
- **The focal of a nadir block** is fixed only by camera positions, GCPs or oblique photos
  (§4.6); without them its σ is several percent and heights scale with it. With RTK
  positions alone it is fixed to a few pixels, which still moves heights by a few
  centimetres ([BENCHMARKS](BENCHMARKS.md)). The solved lens is used for the run, never
  written to the sensor table without the user.
- **Datums**: proj4's transformations only (§9): a Helmert shift where the EPSG
  definition gives one, else none. Realisations of one datum (GDA94 and GDA2020, 1.8 m;
  ITRF epochs) are not shifted, and a CRS that needs a grid-shift file goes through the
  datum's Helmert shift (metre-level against the grid's centimetres) until the user loads
  the grid, or cannot be chosen without it where EPSG gives none (Corrêgo Alegre). WebSfM
  ships no grids.
- **Fisheye**: rays beyond 75° off-axis are dropped at ingest and depth maps use 60° (§5),
  so a 200° lens keeps fewer keypoints than COLMAP and registers a few images fewer.
- **Panoramic satellite cameras** are split into frame segments; motion during the scan is
  not modelled, and there is no RPC model.
- **Dense quality is intrinsics-limited**: a default-FOV guess visibly distorts depth.
  Weakly textured surfaces remain the least complete part of a cloud; the Full method's
  planar priors (§7.2) target them.
- **One browser tab**: the reconstruction runs in 32-bit WebAssembly (4 GiB); fusion and
  the Poisson mesh use 64-bit memories where the browser has them, which bounds a dense
  cloud at about 1.4 G points (§7.4).

## 13. References

The published methods WebSfM implements, from `src/core/help/references.js` — the same
list the app shows (About ▸ References, each glossary entry's *Sources*, the Quality
Report's *Methods and references*). A unit test keeps this section in step with that file.

- Agarwal, S., Snavely, N., Seitz, S. M. & Szeliski, R. (2010). Bundle adjustment in the large. European Conference on Computer Vision (ECCV). https://doi.org/10.1007/978-3-642-15552-9_3
- Arandjelović, R. & Zisserman, A. (2012). Three things everyone should know to improve object retrieval. IEEE Conference on Computer Vision and Pattern Recognition (CVPR). https://doi.org/10.1109/CVPR.2012.6248018
- Arandjelović, R. & Zisserman, A. (2013). All about VLAD. IEEE Conference on Computer Vision and Pattern Recognition (CVPR), 1578–1585. https://doi.org/10.1109/CVPR.2013.207
- ASPRS (2023). ASPRS Positional Accuracy Standards for Digital Geospatial Data, Edition 2, Version 1.0. American Society for Photogrammetry and Remote Sensing. https://publicdocuments.asprs.org/PositionalAccuracyStd-Ed2-V1
- Baarda, W. (1968). A testing procedure for use in geodetic networks. Netherlands Geodetic Commission, Publications on Geodesy, New Series 2(5), Delft.
- Barath, D., Noskova, J., Ivashechkin, M. & Matas, J. (2020). MAGSAC++, a fast, reliable and accurate robust estimator. IEEE/CVF Conference on Computer Vision and Pattern Recognition (CVPR). https://arxiv.org/abs/1912.05909
- Benassi, F., Dall'Asta, E., Diotri, F., Forlani, G., Morra di Cella, U., Roncella, R. & Santise, M. (2017). Testing accuracy and repeatability of UAV blocks oriented with GNSS-supported aerial triangulation. Remote Sensing 9(2), 172. https://doi.org/10.3390/rs9020172
- Besl, P. J. & McKay, N. D. (1992). A method for registration of 3-D shapes. IEEE Transactions on Pattern Analysis and Machine Intelligence 14(2), 239–256. https://doi.org/10.1109/34.121791
- Bleyer, M., Rhemann, C. & Rother, C. (2011). PatchMatch stereo — stereo matching with slanted support windows. British Machine Vision Conference (BMVC). https://doi.org/10.5244/C.25.14
- Boykov, Y. & Kolmogorov, V. (2004). An experimental comparison of min-cut/max-flow algorithms for energy minimization in vision. IEEE Transactions on Pattern Analysis and Machine Intelligence 26(9), 1124–1137. https://doi.org/10.1109/TPAMI.2004.60
- Boykov, Y., Veksler, O. & Zabih, R. (2001). Fast approximate energy minimization via graph cuts. IEEE Transactions on Pattern Analysis and Machine Intelligence 23(11), 1222–1239. https://doi.org/10.1109/34.969114
- Brandes, U. & Pich, C. (2007). Eigensolver methods for progressive multidimensional scaling of large data. Graph Drawing (GD 2006), Lecture Notes in Computer Science 4372, 42–53. https://doi.org/10.1007/978-3-540-70904-6_6
- Brown, D. C. (1966). Decentering distortion of lenses. Photogrammetric Engineering 32(3), 444–462.
- Brown, M. & Lowe, D. G. (2007). Automatic panoramic image stitching using invariant features. International Journal of Computer Vision 74(1), 59–73. https://doi.org/10.1007/s11263-006-0002-3
- Burt, P. J. & Adelson, E. H. (1983). A multiresolution spline with application to image mosaics. ACM Transactions on Graphics 2(4), 217–236. https://doi.org/10.1145/245.247
- Cigolle, Z. H., Donow, S., Evangelakos, D., Mara, M., McGuire, M. & Meyer, Q. (2014). A survey of efficient representations for independent unit vectors. Journal of Computer Graphics Techniques 3(2), 1–30. https://jcgt.org/published/0003/02/01/
- Chen, Y. & Medioni, G. (1992). Object modelling by registration of multiple range images. Image and Vision Computing 10(3), 145–155. https://doi.org/10.1016/0262-8856(92)90066-C
- Chum, O. & Matas, J. (2005). Matching with PROSAC – progressive sample consensus. IEEE Conference on Computer Vision and Pattern Recognition (CVPR). https://doi.org/10.1109/CVPR.2005.221
- Cuthill, E. & McKee, J. (1969). Reducing the bandwidth of sparse symmetric matrices. Proceedings of the 24th National Conference of the ACM, 157–172. https://doi.org/10.1145/800195.805928
- DeTone, D., Malisiewicz, T. & Rabinovich, A. (2018). SuperPoint: self-supervised interest point detection and description. CVPR Workshops. https://doi.org/10.1109/CVPRW.2018.00060
- Edlén, B. (1966). The refractive index of air. Metrologia 2(2), 71–80. https://doi.org/10.1088/0026-1394/2/2/002
- Fischler, M. A. & Bolles, R. C. (1981). Random sample consensus: a paradigm for model fitting with applications to image analysis and automated cartography. Communications of the ACM 24(6), 381–395. https://doi.org/10.1145/358669.358692
- Förstner, W. (1979). Ein Verfahren zur Schätzung von Varianz- und Kovarianzkomponenten. Allgemeine Vermessungs-Nachrichten 86, 446–453.
- Galliani, S., Lasinger, K. & Schindler, K. (2015). Massively parallel multiview stereopsis by surface normal diffusion. IEEE International Conference on Computer Vision (ICCV). https://doi.org/10.1109/ICCV.2015.106
- George, A. & Liu, J. W. H. (1979). An implementation of a pseudoperipheral node finder. ACM Transactions on Mathematical Software 5(3), 284–295. https://doi.org/10.1145/355841.355845
- Graves, A., Fernández, S., Gomez, F. & Schmidhuber, J. (2006). Connectionist temporal classification: labelling unsegmented sequence data with recurrent neural networks. International Conference on Machine Learning (ICML), 369–376. https://doi.org/10.1145/1143844.1143891
- Garland, M. & Heckbert, P. S. (1997). Surface simplification using quadric error metrics. SIGGRAPH 97, 209–216. https://doi.org/10.1145/258734.258849
- Garrido-Jurado, S., Muñoz-Salinas, R., Madrid-Cuevas, F. J. & Marín-Jiménez, M. J. (2014). Automatic generation and detection of highly reliable fiducial markers under occlusion. Pattern Recognition 47(6), 2280–2292. https://doi.org/10.1016/j.patcog.2014.01.005
- Hartley, R. & Zisserman, A. (2004). Multiple View Geometry in Computer Vision (2nd edition). Cambridge University Press. https://doi.org/10.1017/CBO9780511811685
- Hartley, R. I. (1997). In defense of the eight-point algorithm. IEEE Transactions on Pattern Analysis and Machine Intelligence 19(6), 580–593. https://doi.org/10.1109/34.601246
- Horn, B. K. P. (1981). Hill shading and the reflectance map. Proceedings of the IEEE 69(1), 14–47. https://doi.org/10.1109/PROC.1981.11918
- Horn, B. K. P. (1987). Closed-form solution of absolute orientation using unit quaternions. Journal of the Optical Society of America A 4(4), 629–642. https://doi.org/10.1364/JOSAA.4.000629
- Jégou, H., Douze, M., Schmid, C. & Pérez, P. (2010). Aggregating local descriptors into a compact image representation. IEEE Conference on Computer Vision and Pattern Recognition (CVPR), 3304–3311. https://doi.org/10.1109/CVPR.2010.5540039
- Kannala, J. & Brandt, S. S. (2006). A generic camera model and calibration method for conventional, wide-angle, and fish-eye lenses. IEEE Transactions on Pattern Analysis and Machine Intelligence 28(8), 1335–1340. https://doi.org/10.1109/TPAMI.2006.153
- Kazhdan, M. & Hoppe, H. (2013). Screened Poisson surface reconstruction. ACM Transactions on Graphics 32(3), 29. https://doi.org/10.1145/2487228.2487237
- Liao, M., Wan, Z., Yao, C., Chen, K. & Bai, X. (2020). Real-time scene text detection with differentiable binarization. AAAI Conference on Artificial Intelligence 34(07), 11474–11481. https://doi.org/10.1609/aaai.v34i07.6812
- Lin, L., Yang, C., Meza, J. C., Lu, J., Ying, L. & E, W. (2011). SelInv — an algorithm for selected inversion of a sparse symmetric matrix. ACM Transactions on Mathematical Software 37(4), 40. https://doi.org/10.1145/1916461.1916464
- Lindenberger, P., Sarlin, P.-E. & Pollefeys, M. (2023). LightGlue: local feature matching at light speed. IEEE/CVF International Conference on Computer Vision (ICCV), 17581–17592. https://doi.org/10.1109/ICCV51070.2023.01616
- Lindenberger, P., Sarlin, P.-E., Miksik, O. & Pollefeys, M. (2026). FlexGlue: sparse-to-dense feature matching and visual disambiguation. arXiv preprint 2610.32976. https://arxiv.org/abs/2610.32976
- Lowe, D. G. (2004). Distinctive image features from scale-invariant keypoints. International Journal of Computer Vision 60(2), 91–110. https://doi.org/10.1023/B:VISI.0000029664.99615.94
- Malkov, Y. A. & Yashunin, D. A. (2020). Efficient and robust approximate nearest neighbor search using hierarchical navigable small world graphs. IEEE Transactions on Pattern Analysis and Machine Intelligence 42(4), 824–836. https://doi.org/10.1109/TPAMI.2018.2889473
- Merrell, P., Akbarzadeh, A., Wang, L., Mordohai, P., Frahm, J.-M., Yang, R., Nistér, D. & Pollefeys, M. (2007). Real-time visibility-based fusion of depth maps. IEEE International Conference on Computer Vision (ICCV). https://doi.org/10.1109/ICCV.2007.4408984
- Mark, R. K. (1992). Multidirectional, oblique-weighted, shaded-relief image of the Island of Hawaii. U.S. Geological Survey Open-File Report 92-422. https://pubs.usgs.gov/of/1992/of92-422/
- MicaSense (2017). MicaSense RedEdge and Altum image processing tutorials (imageprocessing). GitHub, MIT licence. https://github.com/micasense/imageprocessing
- Nash, S. G. & Sofer, A. (1990). Assessing a search direction within a truncated-Newton method. Operations Research Letters 9(4), 219–221. https://doi.org/10.1016/0167-6377(90)90065-D
- Nistér, D. (2004). An efficient solution to the five-point relative pose problem. IEEE Transactions on Pattern Analysis and Machine Intelligence 26(6), 756–770. https://doi.org/10.1109/TPAMI.2004.17
- Olson, E. (2011). AprilTag: A robust and flexible visual fiducial system. IEEE International Conference on Robotics and Automation (ICRA), 3400–3407. https://doi.org/10.1109/ICRA.2011.5979561
- Persson, M. & Nordberg, K. (2018). Lambda Twist: an accurate fast robust perspective three point (P3P) solver. European Conference on Computer Vision (ECCV). https://doi.org/10.1007/978-3-030-01225-0_20
- Rusu, R. B., Marton, Z. C., Blodow, N., Dolha, M. & Beetz, M. (2008). Towards 3D point cloud based object maps for household environments. Robotics and Autonomous Systems 56(11), 927–941. https://doi.org/10.1016/j.robot.2008.08.005
- Schönberger, J. L. & Frahm, J.-M. (2016). Structure-from-motion revisited. IEEE Conference on Computer Vision and Pattern Recognition (CVPR). https://doi.org/10.1109/CVPR.2016.445
- Schönberger, J. L., Zheng, E., Frahm, J.-M. & Pollefeys, M. (2016). Pixelwise view selection for unstructured multi-view stereo. European Conference on Computer Vision (ECCV). https://doi.org/10.1007/978-3-319-46487-9_31
- Nuth, C. & Kääb, A. (2011). Co-registration and bias corrections of satellite elevation data sets for quantifying glacier thickness change. The Cryosphere 5(1), 271–290. https://doi.org/10.5194/tc-5-271-2011
- Takahashi, K., Fagan, J. & Chen, M.-S. (1973). Formation of a sparse bus impedance matrix and its application to short circuit study. Proceedings of the 8th Power Industry Computer Applications Conference (PICA), 63–69.
- Vautherin, J., Rutishauser, S., Schneider-Zapp, K., Choi, H. F., Chovancova, V., Glass, A. & Strecha, C. (2016). Photogrammetric accuracy and modeling of rolling shutter cameras. ISPRS Annals of the Photogrammetry, Remote Sensing and Spatial Information Sciences III-3, 139–146. https://doi.org/10.5194/isprs-annals-III-3-139-2016
- Wang, J. & Olson, E. (2016). AprilTag 2: Efficient and robust fiducial detection. IEEE/RSJ International Conference on Intelligent Robots and Systems (IROS), 4193–4198. https://doi.org/10.1109/IROS.2016.7759617
- xDEM contributors (2026). xDEM: analysis of digital elevation models for geosciences. Software, Zenodo. https://doi.org/10.5281/zenodo.4809697
- Schwarz, G. (1978). Estimating the dimension of a model. The Annals of Statistics 6(2), 461–464. https://doi.org/10.1214/aos/1176344136
- Shepard, D. (1968). A two-dimensional interpolation function for irregularly-spaced data. Proceedings of the 23rd ACM National Conference, 517–524. https://doi.org/10.1145/800186.810616
- Stewénius, H., Engels, C. & Nistér, D. (2006). Recent developments on direct relative orientation. ISPRS Journal of Photogrammetry and Remote Sensing 60(4), 284–294. https://doi.org/10.1016/j.isprsjprs.2006.03.005
- Taubin, G. (1995). A signal processing approach to fair surface design. SIGGRAPH 95, 351–358. https://doi.org/10.1145/218380.218473
- Triggs, B., McLauchlan, P. F., Hartley, R. I. & Fitzgibbon, A. W. (2000). Bundle adjustment — a modern synthesis. Vision Algorithms: Theory and Practice, LNCS 1883, 298–372. https://doi.org/10.1007/3-540-44480-7_21
- Tyszkiewicz, M. J., Fua, P. & Trulls, E. (2020). DISK: learning local features with policy gradient. Advances in Neural Information Processing Systems (NeurIPS) 33. https://arxiv.org/abs/2006.13566
- Waechter, M., Moehrle, N. & Goesele, M. (2014). Let there be color! Large-scale texturing of 3D reconstructions. European Conference on Computer Vision (ECCV). https://doi.org/10.1007/978-3-319-10602-1_54
- Xu, Q. & Tao, W. (2019). Multi-scale geometric consistency guided multi-view stereo. IEEE/CVF Conference on Computer Vision and Pattern Recognition (CVPR), 5478–5487. https://doi.org/10.1109/CVPR.2019.00563
- Xu, Q. & Tao, W. (2020). Planar prior assisted PatchMatch multi-view stereo. AAAI Conference on Artificial Intelligence 34(07), 12516–12523. https://doi.org/10.1609/aaai.v34i07.6940
- Weinmann, M., Jutzi, B., Hinz, S. & Mallet, C. (2015). Semantic point cloud interpretation based on optimal neighborhoods, relevant features and efficient classifiers. ISPRS Journal of Photogrammetry and Remote Sensing 105, 286–304. https://doi.org/10.1016/j.isprsjprs.2015.01.016
- Woebbecke, D. M., Meyer, G. E., Von Bargen, K. & Mortensen, D. A. (1995). Color indices for weed identification under various soil, residue, and lighting conditions. Transactions of the ASAE 38(1), 259–269. https://doi.org/10.13031/2013.27838
- Zhang, W., Qi, J., Wan, P., Wang, H., Xie, D., Wang, X. & Yan, G. (2016). An easy-to-use airborne LiDAR data filtering method based on cloth simulation. Remote Sensing 8(6), 501. https://doi.org/10.3390/rs8060501
- Zhao, X., Wu, X., Chen, W., Chen, P. C. Y., Xu, Q. & Li, Z. (2023). ALIKED: a lighter keypoint and descriptor extraction network via deformable transformation. IEEE Transactions on Instrumentation and Measurement 72. https://doi.org/10.1109/TIM.2023.3271000
- Snyder, J. P. (1987). Map Projections — A Working Manual. U.S. Geological Survey Professional Paper 1395. https://doi.org/10.3133/pp1395
- Vincenty, T. (1975). Direct and inverse solutions of geodesics on the ellipsoid with application of nested equations. Survey Review 23(176), 88–93. https://doi.org/10.1179/sre.1975.23.176.88
