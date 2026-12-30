// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The settings suggested for this dataset (core/recommend.js) and their card
// (core/recommendUi.js): each reason says why the value suits the photos.
export default {
  card: 'Tuned to this dataset · {names}',
  detect: {
    maxDim: 'Half of the native {native, number} px long edge, clamped to [{lo, number}, {hi, number}].',
    maxKeypoints:
      '{n, plural, one {# image} other {# images}} ({scale, select, small {small} medium {medium} other {large}} set) — SIFT budget; the learned detectors keep their own ~2048 cap.',
    tiling:
      'Native long edge {native, number} px > 6000 — automatic tiled detection preserves fine keypoints a single downscaled pass would miss.',
    tileSize: 'Larger tiles than the 1024 default for a high-resolution scan.',
  },
  match: {
    preselect: 'Camera positions present — preselect by proximity instead of matching all pairs.',
    position: 'Nearest-camera preselection from the available positions.',
    video:
      'Frames extracted from a video, in capture order — match each to the next few; enable loop closure if the video returns to where it started.',
    retrieval:
      '{n, plural, one {# image} other {# images}} without camera positions — match each with the images that look most like it instead of all {pairs, number} pairs.',
    exhaustive:
      'No motion priors — match all pairs so no loop closure is missed (the subset gate still skips non-overlapping pairs cheaply).',
  },
  sfm: {
    reseau: 'film corrected through its reseau keeps its certificate: nothing is self-calibrated.',
    allCalibrated: 'every camera group has a calibrated lens, which is kept: nothing is self-calibrated.',
    someCalibrated:
      '{n, number} of {of, number} camera groups have a calibrated lens and keep it; the others solve focal length and lens distortion, more terms as the model grows.',
    none: 'no calibrated lens: focal length and lens distortion are solved per camera group, more terms as the model grows.',
  },
  depth: {
    balanced: 'Balanced ¼-native default.',
    lowMemory: 'Low device memory (~{gb, number} GB) — ⅛-native depth maps to stay within budget.',
    large: 'Large set ({n, number} images) — ⅛-native keeps the depth maps tractable; raise it for a subset.',
    small: 'Small set with ample memory (~{gb, number} GB) — ½-native depth maps for a denser cloud.',
  },
}
