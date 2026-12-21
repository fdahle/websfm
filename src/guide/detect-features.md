---
id: detect-features
title: Detect Features
summary: Finds distinctive points in every image—the raw material used to connect views.
category: Reconstruction pipeline
order: 20
---
Detection finds repeatable [keypoint](help:keypoint)s in each image and describes the
image around them. More keypoints help difficult images but make matching slower, and
they can't make up for blur, poor overlap or repeated texture. SIFT descriptors are
stored as RootSIFT, one byte per value as in COLMAP: 128 bytes a keypoint, about 2.5 MB
for a photo of 20,000 keypoints. Keypoints and matches from another tool come in
through [Import Keypoints & Matches](guide:import-features) or
[Import from COLMAP](guide:import-sfm).

## Only some images
Right-click images ▸ **Detect features…** detects only those images again; their old
keypoints and matches are replaced, and every other image keeps its own. If the sparse
model holds one of them, rebuild the model afterwards.

## How the settings fit together
Detection runs four steps, in the order of the dialog's numbered steps: **Resize**
each image to the detection resolution (never enlarged), **Tile** the resized image if
tiling is on, **Detect**, and **Keep** the strongest keypoints up to the limit. The line
under the quality cards shows them for the largest image; click a step's header for
its settings and what it does to your images (its rarely changed fields show with
**Show advanced settings**).

## Detector
<!-- param: detector  default: SIFT -->
**SIFT** is the dependable default and needs no download. **ALIKED**, **DISK** and
**SuperPoint** are learned detectors paired with LightGlue matching; they can do better
across large changes in viewpoint, season or sensor. ALIKED (BSD) and DISK (Apache)
download once with your permission; ALIKED is about four times faster. SuperPoint's
weights are for non-commercial research only, so you supply `superpoint.onnx`
yourself. Don't mix detectors in one project: use **Overwrite** when switching.

## Quality preset
<!-- param: preset  default: Balanced -->
Start with **Balanced**. **Detailed** suits high-resolution aerial images and film scans
where small texture matters; **Fast** is a first check. Higher settings cost more in
matching than in detection.

## Resolution rule
<!-- param: maxDimMode  default: By project type (SIFT) · Fixed for all images (learned detectors) -->
**Fixed for all images** detects every image at the same long side. **Scale with image
size** detects each at a share of its own size, never below the set value: in an object
project the whole photo, up to 8,000 px, with up to four times the keypoint limit, so
close-range photos keep their fine texture. **By project type** scales in an object
project and keeps one size in an aerial one, where more resolution did not help.

## Detection resolution
<!-- param: maxDim  default: 2400 px (SIFT) · 1600 px (SuperPoint) · 1024 px (DISK, ALIKED) -->
The long side, in pixels, each image is reduced to before detection. Higher finds finer
texture on large scans, at more cost in detection and matching. Raise it for film scans
and large aerial frames; lower it for a quick pass. DISK and ALIKED need far more memory
per pixel, so they start lower. There is no upper limit; past about 64 MP per image SIFT
needs Tiling, and the dialog warns about a size no image can reach.

## Contrast threshold
<!-- param: contrastThreshold default: 0.01 -->
SIFT only. Lower keeps weaker features, which helps snow, ice and low-contrast scans;
higher keeps fewer, stronger ones. If raising Max keypoints changes nothing, this
threshold is what limits the count.

## Retry faint images
<!-- param: faintRetry  default: On -->
SIFT only, untiled. An image that finds fewer than half the keypoint limit is detected
again at half the contrast threshold. It adds features only where they are missing
(interiors, plain walls, uniform fields), and costs matching time where it does. Turn
it off to detect every image once.

## Max keypoints
<!-- param: maxKeypoints default: 10000 (SIFT) · 2048 (SuperPoint, DISK, ALIKED) -->
The keypoint limit per image. SIFT keeps the largest features first, as COLMAP does,
since they survive viewpoint changes best. Raise it when many images log exactly the
limit; there is no upper bound, and the field says what a large value costs in
matching. The learned detectors keep their best-scoring points; their default stays
lower because LightGlue's time grows with its square.

## Tiling
<!-- param: tiling  default: Off -->
Detects overlapping tiles of the **resized** image, so it saves memory but never adds
resolution: raise the detection resolution for that. Use it when a learned detector's
input is too large for one pass, or a high resolution makes one pass too large for
memory. **Auto** picks the tile size (for learned detectors, what fits the GPU);
**Manual** uses Max tile size. With Off, an image too large for one SIFT pass is still
detected in tiles, and the log says so.

## Max tile size
<!-- param: tileSize  default: 1024 -->
**Manual** tiling: the largest tile; WebSfM uses the fewest tiles that fit. Lower it
only if a learned detector still runs out of GPU memory.

## Tile overlap
<!-- param: overlap  default: 64 -->
How far tiles overlap, in resized pixels. Each tile keeps only features away from its
edges, so none is cut. 64 px suits SIFT; raise it only if tiled runs match worse.

## Mode
<!-- param: overwrite  default: Append -->
**Append** skips images already detected. **Overwrite** detects all again and replaces
their keypoints and the results built on them: use it after changing the detector or
settings.

## Batch throughput
SIFT spreads images over every worker the memory budget (Settings ▸ Compute) allows;
very large images run one at a time. The log reports how many ran in parallel. Cancel
stops new work and discards unfinished results.

## For experts
<!-- methods: 2-feature-detection -->
WebSfM's own SIFT (Lowe): a Difference-of-Gaussians scale space, sub-pixel and sub-scale
extremum refinement, one dominant orientation per keypoint and 128-d gradient-histogram
descriptors, matched as RootSIFT (the Hellinger kernel). The keypoint cap keeps the coarse
scales first, as COLMAP does. SuperPoint, DISK and ALIKED are the learned alternatives,
run as ONNX models and matched with LightGlue.
