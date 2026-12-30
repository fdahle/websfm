// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Optimize Cameras (components/modals/model/OptimizeCamerasModal.vue).
export default {
  effect: {
    free: 'Bundle adjustment of {cameras, plural, one {# camera} other {# cameras}} and {points, plural, one {# point} other {# points}}, the {what} free and shared per sensor; {tail}',
    held: 'Bundle adjustment of {cameras, plural, one {# camera} other {# cameras}} and {points, plural, one {# point} other {# points}}, the {what} free and shared per sensor, held to {gcps, plural, one {# control point} other {# control points}} where they qualify; {tail}',
    what: {
      f: 'focal length',
      fcxcy: 'focal length and principal point',
      full: 'focal length, principal point and lens (k1–k3, p1, p2; a fisheye’s k1–k4)',
      best: 'focal length, principal point and lens, solved as k1, k1–k2, k1–k3 and k1–k3 with p1, p2, keeping the one with the lowest BIC',
    },
    keepLens: 'distortion stays as calibrated.',
    replaceLens: 'the solved lens replaces the calibrated one.',
  },
  title: 'Optimize Cameras',
  noModel: 'Build the sparse model first.',
  source: 'Source',
  step: 'Re-adjust the cameras',
  freeParameters: 'Free parameters',
  hint: 'The principal point and the lens need a well-spread, strongly overlapping block with varied viewing angles.',
  refine: {
    f: 'Focal length',
    fcxcy: 'Focal length + principal point',
    full: 'Full lens (f, cx, cy, k1–k3, p1, p2)',
    best: 'Best lens model (by BIC)',
  },
  replaces:
    'The model is replaced in place: its depth maps and georeference are cleared, and the dense cloud, mesh, DEM ' +
    'and orthophoto are kept, marked outdated. <strong>Reconstruct ▸ Rebuild Outdated</strong> rebuilds them. ' +
    'Imported data and your edited copies are kept.',
  cancel: 'Cancel',
  run: 'Optimize',
  needsModel: 'Needs a sparse model (Reconstruct ▸ Sparse Model)',
}
