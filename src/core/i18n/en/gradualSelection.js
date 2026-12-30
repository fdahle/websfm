// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Model ▸ Gradual Selection (components/modals/model/GradualSelectionModal.vue) and its step
// effects (core/stepEffects/gradualSelection.js).
export default {
  title: 'Gradual Selection',
  source: '<strong>{name}</strong> · {n, plural, one {# point} other {# points}}',
  step: { select: 'Select tie points', refine: 'Delete and refine' },
  field: {
    metric: {
      label: 'Criterion',
      option: { error: 'Reprojection error', track: 'Track length', angle: 'Maximum triangulation angle' },
    },
    threshold: { label: 'Threshold', aria: 'Selection threshold' },
  },
  // The threshold's unit, and which side of it is selected.
  unit: { error: 'px RMS, above', track: 'views, below', angle: 'degrees, below' },
  warn:
    'This replaces the main sparse model after successful bundle adjustment. Depth maps, computed dense ' +
    'cloud/mesh, DEM, orthophoto, scale and georeference must then be rebuilt or refitted. Cancel or a failed ' +
    'refinement keeps the original model.',
  run: 'Delete selected + refine',
  disabled: {
    measuring: 'Still measuring the points',
    threshold: 'Enter a threshold of 0 or more',
    none: 'No points pass this threshold',
    tooFew: 'This would leave fewer than 6 points: raise the threshold',
  },
  effect: {
    computing: 'Computing point statistics…',
    selected: {
      error:
        '{n, plural, one {# point with a reprojection error above {t, number} px is selected} other {# points with a reprojection error above {t, number} px are selected}}; {rest, number} remain.',
      track:
        '{n, plural, one {# point seen in fewer than {t, number} views is selected} other {# points seen in fewer than {t, number} views are selected}}; {rest, number} remain.',
      angle:
        '{n, plural, one {# point with a triangulation angle below {t, number}° is selected} other {# points with a triangulation angle below {t, number}° are selected}}; {rest, number} remain.',
    },
    tooFew: 'Too few points would remain: lower the threshold.',
    refine: 'The selected points are deleted and the model is re-adjusted; a failed refinement keeps the original.',
  },
}
