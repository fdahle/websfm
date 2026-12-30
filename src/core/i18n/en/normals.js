// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Tools ▸ Point Cloud ▾ ▸ Estimate Normals (components/modals/cloud/NormalsModal.vue) and its
// step effects (core/stepEffects/normals.js).
export default {
  title: 'Estimate Normals',
  // A source cloud's option: {label} is its usual "name — n points".
  hasNormals: '{label} · has normals',
  sourceHint: 'Adds a new cloud with normals; this one is left untouched.',
  resultName: '{name} (normals)',
  step: { fit: 'Fit local planes', orient: 'Orient' },
  field: {
    k: { label: 'Neighbours', hint: 'More is smoother and slower; fewer keeps sharp edges.' },
    orient: {
      label: 'Point normals face',
      option: {
        auto: 'Automatic',
        cameras: 'Towards the cameras',
        up: 'Upwards (+Z)',
        existing: 'Keep existing side',
      },
      noCameras: 'Needs a sparse model (Reconstruct ▸ Sparse Model)',
      noNormals: 'This cloud has no normals yet',
    },
  },
  run: 'Estimate',
  disabled: {
    k: 'Use at least 6 neighbours',
  },
  effect: {
    fit: 'Each of the {n, plural, one {# point} other {# points}} gets the normal of a plane fitted to its {k, number} nearest neighbours.',
    orient: {
      cameras: 'Each normal is turned to face the nearest camera: right for walls and overhangs.',
      up: 'Each normal is turned to face upward (+Z): right for terrain seen from above.',
      existing: 'Each normal keeps the side the cloud’s existing normals face; only the direction is re-estimated.',
    },
    // {text}: one of orient.*
    auto: 'Automatic: {text}',
  },
}
