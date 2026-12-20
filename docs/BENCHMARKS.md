# WebSfM — benchmarks

How WebSfM compares with COLMAP, Metashape, OpenDroneMap (ODM) and reference data on
public datasets. Every number is a measured run; the weak results stand beside the strong
ones. [METHODS.md](METHODS.md) explains the methods.

**Where the numbers come from.** The tables of the sparse, dense, film and held-out
sections are written from one scoreboard run, `results/1.0` (WebSfM 1.0.0, commit
11114dca: its jobs ran on two cuts of the release, 218af2fa with the tag's code and, for
ETH3D, PUTI, UseGeo and Casa Grande, c5c57169 from before the rolling-shutter fix, which
gives the same results on those jobs, as `published.json` ▸ `equivalent` explains; the
reference tools' runs reused from earlier dates, their versions as stated), by `npm run bench -- publish` from
`scripts/bench/published.json`; the scores are in [benchmarks.json](benchmarks.json). Don't
edit those tables by hand: a unit test fails when they differ from the data. The README's
results table and the paper's tables are made from the same run. The sections with a date
of their own (fisheye, bundle adjustment, TMA, the reference DEM hold) are separate
runs, not yet part of the scoreboard.

**Setup.** One Linux workstation: Intel i9-10900X (20 threads), 64 GB RAM, NVIDIA Quadro
RTX 5000. WebSfM runs in Chromium through the headless bench (`scripts/bench/`, the app's
own code paths) on WebGPU. COLMAP 4.0.3 (CUDA), Metashape 2.2.2 and ODM 3.6.2 (GPU Docker
image) run on the same machine at their defaults, one job at a time.

**On the same terms.** Every tool gets what the photos lack in the same way: a dataset's
own calibration (UseGeo) is every tool's starting calibration, each refining it as it does
by default; positions in the solve carry the same per-photo accuracies; pairing by position
is mirrored in COLMAP and Metashape. WebSfM's time includes copying the photos into the
browser. WebSfM runs three times per job (five on ETH3D sparse, as every tool does there);
the other tools once. A table gives the median of the sound runs: a run whose camera error is
more than ten times the median of its runs went wrong (a wrong camera arrangement) and is
counted as failed. Camera positions are compared after a seven-parameter similarity fit, so
only the shape of the block counts; "off" counts cameras more than five times the median
error away. A reference tool's run is reused from an earlier run when the tool's version,
its config, the photos and our runner are unchanged (each job's `record.json` says which).

**Home ground.** WebSfM's defaults were developed on most of these sets: the regression gate
holds ETH3D, South Building and Casa Grande, and quarry and PUTI were studied in depth. The
[held-out sets](#held-out-sets) were never used to tune it.

---

## Sparse reconstruction

### ETH3D high-res and South Building

Registered cameras · median camera-centre error: against ETH3D's laser-scanned ground
truth (mm), and against COLMAP's South Building model (model units). The ETH3D images
carry no EXIF focal length. Three runs of WebSfM and five of each other tool per scene.

<!-- table:eth3d-sparse -->
| scene | WebSfM | COLMAP | Metashape | SfM time, s (in tool order) |
| --- | --- | --- | --- | --- |
| courtyard | 38/38 · 5.18 | 38/38 · 32.9 | **38/38 · 5.06** | 238 · 80 · 36 |
| delivery_area | 44/44 · 2.16 | 44/44 · 27.1 | **44/44 · 1.40** | 117 · 76 · 32 |
| office | **26/26 · 2.29** | 26/26 · 10.4 | 26/26 · 2.56 · 2 of 5 runs failed | 47 · 33 · 19 |
| pipes | 14/14 · 1.45 | 14/14 · 4.73 | **14/14 · 1.08** | 34 · 18 · 10 |
| playground | 38/38 · 2.18 | 38/38 · 4.36 | **38/38 · 1.49 · 1 of 5 runs failed** | 227 · 54 · 35 |
| terrace | 23/23 · 2.43 | 23/23 · 5.80 · 1 off | **23/23 · 2.11 · 1 of 5 runs failed** | 106 · 35 · 21 |
| South Building | **128/128 · 0.0050** | reference | 128/128 · 0.0055 | 254 · – · 90 |
<!-- /table -->

- **Every camera registers** in every WebSfM run, and its three runs agree to 0.02 mm.
- **Metashape is the more accurate on five of the six ETH3D scenes**, by 0.12 mm (courtyard)
  to 0.76 mm (delivery_area), but some of its runs fail with a wrong camera arrangement, 100
  to 1,000 times off: office in two of five runs, playground and terrace in one. WebSfM leads
  on office and South Building. COLMAP's median errors are 2.0 to 13 times WebSfM's.
- **Time**: WebSfM takes 2.5 to 6.6 times Metashape's time and longer than COLMAP on every
  scene. A close-range project detects on the full photo with up to 40,000 keypoints (since
  1.0); the earlier rule (two thirds of the long side, at most 4,000 px) took 1.1 to 1.7
  times Metashape's time with every ETH3D camera error larger.

### Drone blocks, no positions in the solve

Camera centres against the reference positions (RTK for quarry, PUTI and EuroSDR; UseGeo's
reference orientations), horizontal / vertical RMS in cm. No tool uses the positions in its
solve (ODM's copies of the photos have their GPS removed). In brackets: cameras registered,
when not all.

<!-- table:drone-free -->
| block | WebSfM | COLMAP | COLMAP GLOMAP | Metashape | ODM |
| --- | --- | --- | --- | --- | --- |
| quarry | 19.0 / 11.6 (346/347) | 49.5 / 85.3 | 48.6 / 86.5 | **13.3 / 11.8** | 441 / 76.4 (346/347) |
| GeoScan PUTI | 25.9 / 22.4 | 24.4 / 61.8 | 104 / 63.3 | **9.54 / 29.1** | 33.0 / 85.3 |
| EuroSDR Wards Hill | 21.3 / 13.4 | 78.0 / 596 | 82.2 / 701 | **3.79 / 3.56** | 3.76 / 3.61 |
| UseGeo dataset 1 | 3.75 / 7.42 | 3.75 / 3.33 | **3.78 / 2.97** | 3.33 / 8.65 | 4.55 / 16.5 |
<!-- /table -->

- **Metashape is the most accurate on three of the four blocks.** On EuroSDR, ODM matches it
  (3.8 / 3.6 cm) and WebSfM is about five times behind (21.3 / 13.4 cm).
- **Heights without control:** COLMAP's blocks bend on quarry, PUTI and EuroSDR (62 to 701 cm
  vertical); WebSfM stays within 23 cm on every block.
- **PUTI and EuroSDR trade off:** WebSfM now holds a measured focal while it registers the
  photos. That keeps EuroSDR from breaking (572 / 1,405 cm before) and costs PUTI 8 cm of
  height (14.8 cm before).
- ODM's quarry RMS comes from a few cameras metres off; its median is about 13 / 7 cm.
- **UseGeo**, every tool from the same calibration: COLMAP and GLOMAP are the closest in
  height, Metashape horizontally.

Time for detection, matching and SfM (s; WebSfM's includes copying the photos into the browser):

<!-- table:drone-free-time -->
| block | WebSfM | COLMAP | COLMAP GLOMAP | Metashape | ODM |
| --- | --- | --- | --- | --- | --- |
| quarry | 383 | 1,551 | 1,079 | **299** | 11,255 |
| GeoScan PUTI | **409** | 2,002 | 2,185 | 417 | 20,982 |
| EuroSDR Wards Hill | 697 | 5,335 | 3,261 | **498** | 24,765 |
| UseGeo dataset 1 | 427 | 931 | 738 | **221** | 5,407 |
<!-- /table -->

### Drone blocks, RTK positions in the solve

The same blocks with each camera's RTK position and its stated accuracy in the bundle
adjustment, every GCP a checkpoint. Checkpoints (their count in brackets) and cameras against
RTK, horizontal / vertical RMS in cm. Metashape at its defaults with the same marks and
accuracies (`prep/quarry_marks.py`, `ref/metashape_checkpoints.py`).

<!-- table:drone-rtk -->
| block | run | checkpoints (cm) | mean height error (cm) | cameras vs RTK (cm) | SfM time (s) |
| --- | --- | --- | --- | --- | --- |
| quarry | WebSfM | 3.68 / 11.7 (9) | +11.4 | 5.45 / 3.71 | 389 |
|  | Metashape | 3.76 / 18.1 (9) | +17.9 | 4.50 / 3.21 | 314 |
|  | Metashape + Optimize Cameras | 3.80 / 17.9 (9) | +17.6 | 4.39 / 3.17 | 313 |
| GeoScan PUTI | WebSfM | 3.18 / 7.95 (15) | +6.01 | 0.56 / 0.91 | 414 |
|  | Metashape | 2.43 / 6.44 (15) | +4.19 | 0.52 / 0.96 | 410 |
|  | Metashape + Optimize Cameras | 2.43 / 6.28 (15) | +4.06 | 0.51 / 0.96 | 413 |
| EuroSDR Wards Hill | WebSfM | 0.95 / 1.09 (58) | -0.70 | 0.93 / 0.66 | 696 |
|  | Metashape | 0.98 / 1.63 (58) | -1.48 | 0.54 / 0.60 | 710 |
|  | Metashape + Optimize Cameras | 0.98 / 1.60 (58) | -1.44 | 0.53 / 0.59 | 486 |
<!-- /table -->

- **EuroSDR:** level horizontally, WebSfM closer in height (1.1 against 1.6 cm).
- **PUTI:** Metashape is ahead by 0.8 cm horizontally and 1.5 cm in height.
- **Quarry:** WebSfM's checkpoint heights are the closer (11.7 against 18.1 cm). Both tools
  put the ground too high (+11 and +18 cm). The GCPs come in LV03 / LN02 and are converted to
  ETRS89 with swisstopo's CHENyx06 and CHGeo2004 grids, the camera heights are the drone's
  ellipsoidal RTK heights: a datum offset between the two would show the same in both tools.

### Tie points against the control (2026-12-19)

The held solves report how accurate each kind of observation was against its declared
accuracy (Quality Report ▸ Accuracy ▸ Precision). Tie points, weighed as one detection pixel,
come out at σ0 0.37–0.46 on every block, so a variance-component reweighting would weigh them
2.7–7× more against the control. Each block's sparse model built four times on the same
matches, the ties weighed ×1 (as shipped), ×2.7, ×7.3 and ×20 (`SFM_TUNING.tieWeightScale`),
scored on checkpoints (RTK blocks: every GCP; film: every fourth GCP; RSH-5: one GCP left out
in turn). Commit dba1a7ca with the flag, `exp/2026-12-19-tie-weight`.

| block | checkpoints | tie σ0 | ×1 | ×2.7 | ×7.3 | ×20 |
| --- | --- | --- | --- | --- | --- | --- |
| PUTI, RTK | 15 | 0.44 | 3.3 / 8.8 cm | 3.5 / 8.7 cm | 3.6 / 9.1 cm | 3.7 / 9.9 cm |
| Quarry, RTK | 9 | 0.45 | 3.5 / 11.9 cm | 4.0 / 13.5 cm | 6.1 / 14.3 cm | 10.1 / 14.8 cm |
| EuroSDR P4, RTK | 58 | 0.41 | 0.9 / 1.7 cm | 1.1 / 1.6 cm | 1.5 / 2.0 cm | 6.1 / 5.9 cm |
| Casa Grande, GCPs | 11 | 0.37 | 1.07 / 0.98 m | 1.10 / 1.03 m | 1.16 / 1.06 m | 1.24 / 1.07 m |
| Iceland, GCPs | 18 | 0.46 | 1.80 / 1.10 m | 1.92 / 1.33 m | 1.99 / 1.75 m | 2.03 / 2.31 m |
| RSH-5, 4 GCPs (5 splits) | 1 each | 0.37 | unchanged at every weight (±2 mm) | | | |

Heavier ties are worse wherever the control is redundant, and neutral where it only fixes
the datum and the focal (RSH-5). The tie residuals are what the fit leaves, after it has
absorbed their systematic part (lens residuals, matching bias); the control sees that part,
so the residual σ0 understates what a tie point is worth against it.

Lighter ties, on the same blocks (`exp/2026-12-19-tie-weight-light`, commit e147cc3b; ×1
repeats the run above to the millimetre):

| block | ×1 | ×0.5 | ×0.25 |
| --- | --- | --- | --- |
| Casa Grande, GCPs | 1.07 / 0.98 m | 1.06 / 0.94 m | 1.05 / 0.92 m |
| Iceland, GCPs | 1.80 / 1.10 m | 1.70 / 1.05 m | 1.61 / 1.05 m |
| Quarry, RTK | 3.5 / 11.9 cm | 3.4 / 10.8 cm | 3.2 / 9.6 cm |
| PUTI, RTK | 3.3 / 8.8 cm | 3.2 / 9.0 cm | 3.1 / 9.3 cm |
| EuroSDR P4, RTK | 0.9 / 1.7 cm | 0.9 / 1.9 cm | 0.9 / 2.1 cm |

The film blocks and quarry gain, PUTI and EuroSDR lose height: a trade-off by block, not a
better default. One detection pixel stays.

### Fisheye: FIORD MeetingRoom (200° lens)

106 images of 3264² px from one lens of a 200° camera (FIORD, CC BY 4.0). WebSfM
self-calibrates from the bare equidistant projection with the focal 5 % short, and also runs
from FIORD's calibration; COLMAP (OPENCV_FISHEYE) and Metashape (Fisheye) self-calibrate as
they do by default. Camera centres against FIORD's own model after a similarity
fit, in % of the scene span (the largest distance between two cameras, 10.6 units):
median / p90 / max. WebSfM 1.0.0, three runs, identical (2026-12-08); COLMAP 4.0.3 and
Metashape 2.2.2 from 2026-10-15.

| run | registered | centre error | self-calibrated f · cx · cy (px) |
| --- | --- | --- | --- |
| WebSfM, FIORD's calibration | 104/106 | 0.164 / 0.291 / 1.035 % | — |
| WebSfM, self-calibrated | 104/106 | 0.160 / 0.370 / 0.687 % | 995.0 · 1610.5 · 1616.6 |
| COLMAP, self-calibrated | 106/106 | 0.180 / — / 0.631 % | 995.7 · 1610.9 · 1616.9 |
| Metashape, self-calibrated | 106/106 | 0.175 / — / 0.629 % | 996.1 · 1610.9 · 1617.0 |

The self-calibrations agree to about 1 px (the principal point in COLMAP's convention, from
the pixel's edge). WebSfM registers two images fewer: it drops rays more than 75° off-axis,
which leaves the two with too few correspondences.

---

## Full pipeline: time and memory

Each tool from photos to dense cloud, DSM, orthophoto and textured mesh at its defaults,
positions in the solve, one run at a time on the same machine and GPU. Seconds; peak memory
in GiB.

<!-- table:pipeline -->
| block | tool | total | import + SfM | depth + dense | mesh | texture | DSM + ortho | peak | dense points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| quarry (347) | WebSfM | **2,324** | 389 | 1,275 | 181 | in mesh | 480 | 14 | 64 M |
|  | Metashape | 2,791 | 283 | 1,010 | 705 | 308 | 485 | **10** | 27 M |
|  | ODM | 3,011 | 1,267 | 269 | 367 | 806 | 263 | 35 | 22 M |
| GeoScan PUTI (444) | WebSfM | **2,756** | 443 | 1,551 | 217 | in mesh | 543 | 15 | 110 M |
|  | Metashape | 3,658 | 351 | 1,122 | 1,152 | 299 | 734 | **12** | 77 M |
|  | ODM | 4,896 | 2,301 | 453 | 277 | 1,515 | 298 | 49 | 34 M |
| UseGeo dataset 1 (224) | WebSfM | **3,418** | 424 | 1,620 | 230 | in mesh | 1,144 | **14** | 89 M |
|  | Metashape | 3,830 | 212 | 1,553 | 936 | 404 | 726 | **14** | 50 M |
|  | ODM | 3,913 | 1,409 | 389 | 367 | 1,562 | 149 | 36 | 29 M |
<!-- /table -->

The products are not the same size, so read the stage columns with this:

- **Depth:** WebSfM and Metashape compute depth at 1/4 of the photo size (Medium in both),
  ODM at 1/8 (its default `pc-quality` medium).
- **Mesh:** WebSfM's default mesh has 490–640 k triangles and is textured within the mesh
  step (hence "in mesh"); Metashape's (High, from the depth maps) has 4.6–9.2 M, ODM's at
  most 200 k (its default `mesh-size`).
- **DSM and ortho:** WebSfM's Auto orthophoto has a cell of two photo pixels (12,100–16,400 px
  on the long side) and its DSM stops at 8,192 px. Metashape builds its orthophoto at the
  photos' ground resolution (26,900–36,600 px) and its DSM at four times that; ODM builds
  both at its default 5 cm.
- **Peak memory:** WebSfM's is the browser tab's process, without the GPU process;
  Metashape's the process; ODM's the container.
- ODM's features, matching and texturing run on the CPU; the GPU only speeds its dense step.
- WebSfM's total includes copying the photos into browser storage (60–180 s).

### 1,940 photos: Mill19 building

WebSfM alone on Mill19's *building* scene (1,940 drone photos of 4,608 × 3,456 px), from
photos to orthophoto and mesh in one browser tab, defaults throughout, Similar images
matching, the reference positions (Mill19's, from PixSfM) in the solve at σ 5 m. Camera
positions are RMS against the reference.

<!-- table:mill19 -->
| block | run | cameras | cameras vs reference (m) | total (s) | import + SfM | depth + dense | DSM + ortho | mesh | peak (GiB) | dense points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Mill19 building (1,940) | WebSfM | 1940/1940 | 0.47 / 0.44 | 12,382 | 2,215 | 5,851 | 3,815 | 474 | 17 | 160 M |
<!-- /table -->

- **The stages:** import 350 s, detection 675 s (17.5 M keypoints), matching 611 s
  (31,874 pairs), sparse model 580 s (1.36 M points), depth maps 4,935 s (at up to
  1,152 px), dense cloud 916 s (160 M points), DSM 160 s (8,192 × 4,062 px), orthophoto
  3,654 s (12,142 × 6,021 px), mesh with its texture 474 s (601 k triangles).
- **Camera positions:** median 0.24 m horizontal and 0.15 m vertical.
- **No limit reached:** the next limits are the bundle adjustment's 32-bit WebAssembly
  memory (about 9,500 cameras) and the dense cloud's 16 GB fusion budget.
- Depth maps are 40 % of the time, the orthophoto 30 %. These times are from a rerun on an
  otherwise idle machine (2026-12-16/17, v1.0.0, a fresh browser profile): the first 1.0 run
  shared its last hours with other jobs and took 13,720 s. Every count, digest and camera
  error of the two runs is identical.

---

---

## Bundle adjustment against Ceres (BAL)

The 98 problems of Bundle Adjustment in the Large (Agarwal et al. 2010), 16 to 13,682
cameras, from their published starts. WebSfM's solver (the app's policy, run natively; the
app runs the same Rust as WebAssembly) against Ceres 2.2 (SPARSE_SCHUR), both minimising
the same cost on 20 threads, each run capped at 2 h (`scripts/bench/suites/bal/`). 2026-11-06.

| set | problems | cameras | cost vs Ceres (median) | worst | time vs Ceres (median) |
| --- | --- | --- | --- | --- | --- |
| Ladybug | 31 | 49–1,723 | +0.00005 % | +4.0 % | 1.51× |
| Trafalgar | 14 | 21–257 | +0.00004 % | +0.3 % | 1.15× |
| Dubrovnik | 16 | 16–356 | +0.008 % | +2.6 % | 0.94× |
| Venice | 29 | 52–1,778 | −0.07 % | +10 % | 2.31× |
| Final | 5 of 8 | 93–1,936 | −0.003 % | +0.002 % | 1.19× |
| **all** | **95 of 98** | | **+0.00004 %** | | **1.40×** |

- **Same minimum on most problems**: 72 of 95 end within 1 % of Ceres' cost and 12 more
  than 1 % below it; 11 end more than 1 % above (dense Ladybug problems, dubrovnik-135,
  venice-1672).
- **Speed depends on size**: about 1.1× Ceres' time below 500 cameras, 2.3× above 1,000.
- **The largest problems**, on 2026-11-06: final-1936 took 3,929 s against Ceres' 353 s,
  final-3068 and final-4585 did not finish in 2 h (Ceres: 144 s, 1,018 s), and neither
  tool finishes final-13682. The implicit solve below replaces that path.

### Past the memory budget: the implicit solve (2026-11-13)

Where the direct solve would hold more than 3 GiB (the reduced matrix twice, its factor,
the observations and points), WebSfM now solves the reduced system without storing it
(PCG on the implicit Schur complement, as Ceres' ITERATIVE_SCHUR). These three dense
"final" problems are where that happens: final-1936's reduced matrix alone is 2.2 GB, too
big for the browser twice over. Same machine, 20 threads; peak = what the solve allocated
at most (`peak_alloc_mb`).

| problem | WebSfM before | WebSfM now | peak | in Chrome | Ceres SPARSE_SCHUR | Ceres ITERATIVE_SCHUR |
| --- | --- | --- | --- | --- | --- | --- |
| final-1936 | 3,929 s, cost 4,650,456 | **114 s**, 4,650,385 | 1.1 GB | 156 s, 1.1 GB | 353 s, 4,650,388 | 101 s, 4,650,391 |
| final-3068 | > 2 h | **226 s**, 1,561,126 | 0.4 GB | 295 s, 0.5 GB | 144 s, 1,686,400 | 22 s, 1,701,437 |
| final-4585 | > 2 h | **822 s**, 5,071,546 | 2.1 GB | 924 s, 2.0 GB | 1,018 s, 5,086,913 | 627 s, 5,099,288 |
| final-13682 | > 2 h | ~2,300 s, 21,698,424 | 4.9 GB | – (past wasm32) | fails, 1,126,371,623 | – |

final-13682 (13,682 cameras, 29 M observations) ran natively with the implicit solve
forced and the Jacobian cache allowed, from a cost of 1,126,371,468 to 21,698,424 in 60
iterations; Ceres' SPARSE_SCHUR ends without a successful step. Its 4.9 GB peak does not
fit wasm32's 4 GiB, so in the browser it would need a Memory64 build. The time is the run's
active time (it was paused for the browser runs).

*In Chrome*: the app's threaded WebAssembly build (19 threads) in headless Chrome, the same
inputs (dev probe), memory the WebAssembly memory's high-water mark. final-1936 and -4585
end at the native cost to the last digit; final-3068 at 1,561,412 (+0.02 %, after 48
iterations against 40), a path that diverges from rounding differences in the maths
library. The direct solve in Chrome, final-961: 394 s against 248 s natively, the same
final cost, 1.9 GB.

- **The direct solve stays wherever it fits**, though the implicit one is often faster
  there. WebSfM's implicit solve forced on problems the direct solve holds (time, then
  final cost against the direct solve's): final-394 18 vs 29 s (+0.01 %), final-871 59 vs
  104 s (+0.27 %), final-961 82 vs 248 s (−0.004 %), but ladybug-1723 stops at the
  iteration cap 2.7 % above the direct solve's cost (22 vs 114 s), and venice-1778 is
  slower (1,106 vs 877 s, −0.06 %).
  Ceres shows the same split (its implicit solve on venice-1778: 1,051 s against 92 s).
  Faster sometimes and worse sometimes, by nothing the problem size shows, is a trade-off,
  so memory alone decides.
- The memory model (`direct_bytes`, bundle/solve.rs) predicts the measured peak or a
  little more (ladybug-1723 662 vs 661 MB, venice-1778 1,679 vs 1,469 MB). Keeping the
  observations in the caller's 32-bit form and writing the step into the tentative points
  cut the peak by 13–18 % on trafalgar-257 and dubrovnik-356, the results bit for bit the
  same. An aerial block's
  factor is 0.55 GiB at 10,000 cameras (synthetic grid, each camera overlapping three
  rings of neighbours), so aerial projects stay on the direct solve.
- Reproduce: `crates/reconstruction/examples/bal.rs <problem> app` (the memory-chosen
  solve; `implicit` forces it, `BAL_MEMORY_MB` sets the budget) and
  `ceres_bal <problem> 100 20 iterative_schur`.

---

---

## Dense reconstruction

### ETH3D high-res, ETH3D's own evaluator

Depth maps from ETH3D's ground-truth cameras, every cloud scored by ETH3D's own evaluator:
F1 at 2 cm (%) · time for the depth maps and the cloud. WebSfM: Depth Maps at Medium, Method
Full, WebGPU. COLMAP: `patch_match_stereo` and `stereo_fusion` at 2,000 px. Metashape: depth
maps at Medium (a quarter of the photo size) and High (half).

<!-- table:eth3d-dense -->
| scene | WebSfM | COLMAP | Metashape Medium | Metashape High |
| --- | --- | --- | --- | --- |
| courtyard | 80.5 · 160 s | 66.7 · 1,422 s | 83.4 · 108 s | **85.4 · 394 s** |
| delivery_area | 82.1 · 181 s | 69.5 · 1,908 s | **82.6 · 96 s** | 82.3 · 363 s |
| office | **64.0 · 108 s** | 39.0 · 1,186 s | 55.9 · 62 s | 54.1 · 217 s |
| pipes | **67.3 · 83 s** | 39.2 · 455 s | 44.7 · 49 s | 44.0 · 167 s |
| playground | 62.9 · 160 s | 57.2 · 1,343 s | 67.2 · 83 s | **67.5 · 326 s** |
| terrace | **87.5 · 110 s** | 78.9 · 792 s | 84.0 · 58 s | 82.7 · 214 s |
| **mean / total** | 74.0 · 802 s | 58.4 · 7,106 s | 69.6 · 456 s | 69.3 · 1,681 s |
<!-- /table -->

- **WebSfM ahead on average:** mean F1 74.0 (WebSfM), 69.6 and 69.3 (Metashape Medium and
  High), 58.4 (COLMAP). WebSfM leads on the low-texture interiors (office, pipes) and on
  terrace, Metashape on courtyard and playground; delivery_area is level.
- **Time:** WebSfM takes 1.8 times Metashape Medium's time, half of High's and a ninth of
  COLMAP's.

### UseGeo dataset 1 against airborne LiDAR

224 nadir 42 MP drone images, ~2 cm GSD (UseGeo, CC BY-NC-SA 4.0), reference positions in
the solve (given without accuracies, so each tool uses its default). Dense cloud against the
LiDAR on flat ground, after a horizontal shift and a vertical offset: the full-pipeline runs
above.

<!-- table:lidar -->
| block | run | dense points | median / within 10 cm | without the bowl | bowl at the edge (m) |
| --- | --- | --- | --- | --- | --- |
| UseGeo dataset 1 (224) | WebSfM | 89 M | 9.8 cm · 51 % | 2.6 cm · 94 % | -0.41 |
|  | Metashape | 50 M | 12.7 cm · 40 % | 1.9 cm · 97 % | -0.51 |
|  | ODM | 29 M | 9.4 cm · 54 % | 2.5 cm · 96 % | -0.44 |
<!-- /table -->

All three clouds bend into a bowl, which points at what they share (the reference positions
or the LiDAR heights) rather than at any one SfM. WebSfM's bowl is the shallowest
(−0.41 m at the edge against −0.44 and −0.51 m), and its cloud and ODM's are about level
overall (median 9.8 and 9.4 cm); without the bowl, Metashape's is the closest on flat ground
and ODM's and WebSfM's are about level. WebSfM's Method Fast, measured on an earlier version (2026-10-28), came
to 10 cm, and 5.1 cm / 78 % without the bowl.

---

---

### Gaussian splatting from the undistorted images (2026-12-20)

South Building (128 photos): WebSfM's sparse model and Export ▸ Undistorted Images at
1,600 px (crop), commit 4d848a9a, against COLMAP's model of the same photos (the dataset's
poses, triangulated with COLMAP 4.0.3 and undistorted by its `image_undistorter` at
1,600 px). pycolmap 4.2.1 reads WebSfM's workspace as it comes (128 PINHOLE cameras, the
images the size of their cameras, tie points reprojecting 0.21 px on average). Brush 0.3.0,
7,000 steps, every eighth photo held out (the same 16 in both), exp/2026-12-20-splat-export:

| workspace | tie points | held-out PSNR | SSIM |
| --- | --- | --- | --- |
| WebSfM | 124,366 | 22.49 dB | 0.750 |
| COLMAP | 61,098 | 21.21 dB | 0.678 |

Not a measure of camera accuracy alone: WebSfM's workspace seeds the splats with twice as
many tie points. It shows the export trains in a splatting tool with no conversion, and at
least as well as COLMAP's own workspace.

## Historical aerial film

Casa Grande and Iceland are two of the image sets of
[HistoriX](https://isprs-archives.copernicus.org/articles/XLIX-B2-2026/9/2026/), the
Historical Images for Surface Topography Reconstruction Intercomparison eXperiment
(Dehecq et al., 2026, ISPRS Archives XLIX-B2-2026, 9–16): scanned film with GCPs and a
modern reference DEM. WebSfM and Metashape put the GCPs into their bundle adjustment, every
fourth one a checkpoint, the same split for both. COLMAP has no GCPs in its adjustment, so
its block keeps its bend: it is fitted to them afterwards by a similarity, every GCP scored
leave-one-out. Checkpoints in metres (H / V RMS, their count in brackets); each DEM against
the reference on its own cells, every tool's at 2 m; coverage is the share of the reference
area a DEM covers.

### Casa Grande 1978: 37 scans of 9139² px, 44 GCPs

<!-- table:film-cg -->
| block | run | cameras | checkpoints (m) | DEM vs reference RMSE / NMAD (m) | DEM coverage |
| --- | --- | --- | --- | --- | --- |
| Casa Grande 1978 | WebSfM | 37/37 | 1.08 / 1.02 (11) | 5.03 / 0.73 | 62 % |
|  | COLMAP (GCP similarity fit) | 37/37 | 1.17 / 13.2 (40) | 12.2 / 12.6 | 14 % |
|  | Metashape defaults | 37/37 | 1.08 / 0.88 (11) | 11.3 / 0.78 | 65 % |
|  | Metashape, 80,000 points + guided | 37/37 | 1.20 / 1.31 (11) | 6.53 / 0.90 | 65 % |
<!-- /table -->

Every tool aligns all 37 scans. The checkpoints of WebSfM and Metashape are level
horizontally, Metashape's 0.14 m closer in height. WebSfM's DEM covers less (62 against
65 %): where matching finds no texture, WebSfM leaves the cell empty rather than
interpolating. Each DEM is scored on its own cells, so Metashape's RMSE includes the ground
it interpolated. On the same ground (Metashape's DEM covers all but 0.03 % of WebSfM's
cells) the typical error is level (NMAD 0.73 against 0.76 m), but WebSfM's RMSE is about
twice Metashape's (5.02 against 2.31 m): its DEM holds more large errors.

### Iceland 1980: 125 scans of 11425² px, 70 GCPs

<!-- table:film-il -->
| block | run | cameras | checkpoints (m) | DEM vs reference RMSE / NMAD (m) | DEM coverage |
| --- | --- | --- | --- | --- | --- |
| Iceland 1980 | WebSfM | 124/125 | 1.74 / 1.03 (18) | 20.7 / 1.41 | 64 % |
|  | COLMAP (GCP similarity fit) | 125/125 | 4.63 / 156 (67) | 156 / 142 | 8 % |
|  | Metashape defaults | 125/125 | 1.55 / 0.98 (18) | 40.7 / 1.38 | 66 % |
<!-- /table -->

Metashape leads: it aligns all 125 scans against WebSfM's 124, its checkpoints are 0.19 m
closer horizontally and level in height, and its DEM covers 66 against 64 % with a lower
NMAD (1.38 against 1.41 m). On the same ground Metashape's DEM is the better too (RMSE /
NMAD 14.57 / 1.29 against 20.36 / 1.41 m).

### Self-calibration ▸ Full frame on film (2026-12-20)

The frame terms b1, b2 freed with the rest of the lens (`f,cxcy,k1,k2,k3,p,b1,b2`) against
Auto and `f,cxcy,k1,k2,k3`, same matches per block, GCPs in the solve, checkpoints RMS
H / V (m), commit 425f13b1 (exp/2026-12-20-full-frame-film).

| block | Auto | f,cxcy,k1–k3 | Full frame | b1, b2 solved |
| --- | --- | --- | --- | --- |
| Casa Grande 1978 (11 checks) | 1.073 / 0.985 | 1.074 / 0.986 | 0.695 / 1.088 | 0.39, 0.99 px |
| Iceland 1980 (18 checks) | 1.804 / 1.104 | 1.806 / 1.100 | 1.801 / 1.130 | −1.83, −0.07 px |

b1, b2 stay within 2 px: each scan's fiducial affine already takes out the scanner's scale
and shear. On Casa Grande the extra terms let the GCP-anchored solve move the focal 5.7 %
below the certificate (6,115 → 5,766 px, ± 109), which trades horizontal for vertical
error; on Iceland the control fits better and the checkpoints do not. Full frame stays a
setting for calibration blocks, off by default.

### Antarctic trimetrogon film (TMA), no ground control

A 1960s glacier block georeferenced only from matches against Sentinel-2 (Find GCPs). DEM
against REMA on stable rock, NMAD. 2026-10-24.

| run | NMAD on rock |
| --- | --- |
| WebSfM, Medium depth maps | 9.1 m |
| WebSfM, High depth maps, strict fusion | 7.1 m |
| hist-sfm (a Metashape-based research pipeline) | 6.4 m |

Coverage over snow and ice is the gap: WebSfM's DEM covered 55 % of the area against
Metashape's 99 %, because it does not interpolate where matching finds no texture.

### Holding a block to a reference DEM (2026-12-16)

Georeference ▸ Hold to a reference DEM, each block's sparse model built three times on the
same matches: without the hold, held at σ 2 m (Copernicus) or 5 m (REMA), and at σ 0.5 or
1 m. Commits 17348b6f (drone, `exp/2026-12-16-f13-drone`) and dbd04eb8 (film,
`exp/2026-12-16-f13-tma`).

**Drone blocks without GCPs, against a global DEM** (Copernicus GLO-30, ±2 m). PUTI: its RTK
positions in the solve at a hundred times their accuracy (about 1.5 m, as drone GPS), scored
on its 15 GCPs as checkpoints through the app's own georeference. Quarry: positions raised
3 m at σ 2 m, scored on the cameras' RTK positions (it has no checkpoints). *Dome*: the
cameras' height RMS against RTK after a best-fit similarity (the block's bend).

| block | run | checkpoints H / V | dome V | cameras' height, mean |
| --- | --- | --- | --- | --- |
| PUTI | no hold | 29.7 / 98.9 cm | 27.6 cm | +0.03 m |
| PUTI | held, σ 2 m | 6.5 / 23.7 cm | 12.1 cm | −0.62 m |
| PUTI | held, σ 0.5 m | 13.8 / 27.1 cm | 5.7 cm | −0.69 m |
| Quarry | no hold | – | 8.8 cm | +3.00 m |
| Quarry | held, σ 2 or 0.5 m | – | 6.4 cm | +2.36 m |

On PUTI the hold puts the ground within a quarter metre and removes most of the bend; its
focal is short, so the cameras then sit 0.6–0.7 m below RTK. Quarry is an active pit with
cliffs: Copernicus disagrees with the tie points by 5.6 m about a smooth surface, so the hold
takes that as its σ (either σ given gives the same run), keeps the shape and moves the
heights by 0.6 m of the 3 m.

**Antarctic film, against REMA** (4 m, Find GCPs control on rock, the paper's withheld 3 km
blocks as checkpoints). Sparse points seen in ≥ 3 photos minus REMA on withheld rock:

| block | NMAD, no hold → held | RMS, no hold → held | median, no hold → held |
| --- | --- | --- | --- |
| Rachel (58 photos) | 20.8 → 13.9 m | 62.6 → 52.7 m | +4.95 → +0.87 m |
| Stubb (67) | 14.9 → 12.2 m | 45.9 → 37.2 m | −12.4 → −11.0 m |
| Pequod (109) | 24.2 → 23.2 m | 50.3 → 48.1 m | −5.25 → −4.15 m |

The photos disagree with REMA by 10–26 m about a smooth surface here, so σ 1 and 5 m give the
same run, and the hold never made the withheld rock worse. The limit is the blocks' own
geometry and Find GCPs' placement (its checkpoints 8–30 m in height), not the reference.

---

---

## Held-out sets

Sets never used to choose a default or tune a method, run only at a release
(`--heldout`): they show how WebSfM does on data nobody fitted it to.

### Strecha multi-view sets

<!-- table:strecha -->
| set | WebSfM | COLMAP | Metashape | SfM time, s (in tool order) |
| --- | --- | --- | --- | --- |
| fountain-P11 | 11/11 · 2.68 | 11/11 · 6.18 | **11/11 · 2.53** | 31 · 18 · 11 |
| Herz-Jesu-P8 | 8/8 · 9.51 | 8/8 · 9.19 | **8/8 · 4.66** | 28 · 8 · 7 |
| Herz-Jesu-P25 | **25/25 · 5.07** | 25/25 · 16.2 | 25/25 · 5.50 | 50 · 39 · 41 |
| entry-P10 | **10/10 · 11.9** | 10/10 · 23.7 | 10/10 · 12.8 | 26 · 11 · 28 |
| castle-P19 | 19/19 · 31.4 | 19/19 · 117 | **19/19 · 24.4** | 27 · 22 · 41 |
| castle-P30 | **30/30 · 25.8** | 30/30 · 124 | 30/30 · 27.4 | 40 · 52 · 24 |
<!-- /table -->

Strecha et al.'s multi-view sets, cameras against the ground truth fitted to a laser scan,
median error in mm. WebSfM is the most accurate on three of the six sets, Metashape on the
other three; COLMAP is far behind on the castle sets.

### Iceland 1980, KH-9 mapping camera

<!-- table:film-heldout -->
| block | run | cameras | checkpoints (m) | DEM vs reference RMSE / NMAD (m) | DEM coverage |
| --- | --- | --- | --- | --- | --- |
| Iceland 1980 KH-9 | WebSfM | 4/4 | 7.83 / 8.19 (5) | 71.0 / 12.3 | 44 % |
|  | COLMAP (GCP similarity fit) | 4/4 | 13.5 / 554 (28) | 380 / 255 | 2 % |
|  | Metashape defaults | 4/4 | 9.58 / 9.82 (5) | 22.2 / 9.98 | 64 % |
<!-- /table -->

Four KH-9 mapping-camera frames, scanned and used at a quarter of their size, 28 GCPs (every
fourth a checkpoint for WebSfM and Metashape); every tool's DEM at 30 m. WebSfM's checkpoints
are the closer (7.8 / 8.2 against 9.6 / 9.8 m), Metashape's DEM covers more (64 against
44 %) and is more accurate (RMSE / NMAD 22.2 / 10.0 against 71.0 / 12.3 m).

### Drone block with RTK positions: helenenschacht

<!-- table:drone-heldout -->
| block | run | cameras | checkpoints (cm) | mean height error (cm) | SfM time (s) |
| --- | --- | --- | --- | --- | --- |
| helenenschacht (176) | WebSfM | 176/176 | 4.42 / 8.56 (5) | +4.76 | 190 |
|  | Metashape | 176/176 | 12.5 / 235 (5) | -235 | 152 |
|  | Metashape + Optimize Cameras | 176/176 | 12.1 / 260 (5) | -260 | 156 |
<!-- /table -->

176 photos from an Autel EVO II Pro RTK, their RTK positions and accuracies in the photos'
metadata, used in the solve by both tools; all five GCPs are checkpoints. Metashape puts the
ground 2.35 m too low. Its self-calibration stays near the drone's stated focal (4,372
against 4,404 px; 4,392 px from the images alone, without the positions), while WebSfM's
comes to 4,197 px from the same photos (nadir and oblique, from a constant 50 m), and the
checkpoints confirm it: from 50 m, a 4 % longer focal lowers the ground by about 2 m.
Fixing Metashape's focal at the stated value makes it worse (2.76 m), at WebSfM's better
(1.23 m); with WebSfM's whole calibration fixed (focal, principal point, distortion)
Metashape's checkpoints are 4.7 / 15.2 cm. The difference is in the self-calibration, not in
the adjustment or the setup.

---

## Not yet measured

- COLMAP, Metashape and ODM on a 1,000+ image block (Mill19 so far has WebSfM alone;
  Metashape 2.2.2 at its defaults aligned 704 of its 1,940 photos).
- Real blocks past 2,000 images (the 3,000-camera runs so far are synthetic).
