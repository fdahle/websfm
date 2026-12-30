// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Tools ▸ Point Cloud ▾ ▸ Distance to Reference (components/modals/cloud/CloudDistanceModal.vue)
// and its step effects (core/stepEffects/cloudDistance.js).
export default {
  title: 'Distance to Reference',
  noSource: 'Needs a dense cloud and another cloud or a mesh to measure against.',
  resultName: '{name} (distance)',
  source: {
    measure: 'Measure',
    measureHint: 'Every point of this cloud gets a distance.',
    to: 'To',
    toHint: 'A mesh gives exact surface distances; a cloud gives distance to its nearest point.',
  },
  unit: { file: 'file units', model: 'model units' },
  step: { nearest: 'Find the nearest', sign: 'Sign' },
  field: {
    maxDistance: { label: 'Ignore beyond', hint: '0 = no limit.' },
    signed: {
      label: 'Signed (above / below)',
      disabled:
        'Needs a reference with normals: a mesh, or a cloud with normals (Tools ▸ Point Cloud ▾ ▸ Estimate normals…)',
    },
  },
  run: 'Compute',
  disabled: {
    noReference: 'Choose a reference to measure against',
  },
  effect: {
    // {limit}: limit (below) or nothing.
    nearest: {
      mesh: 'Each of the {n, plural, one {# point} other {# points}} gets its distance to the nearest triangle of the mesh{limit}.',
      cloud:
        'Each of the {n, plural, one {# point} other {# points}} gets its distance to the nearest reference point{limit}.',
    },
    // {d}: a length with its unit.
    limit: '; farther than {d} it gets none (grey)',
    unsignable: 'Unsigned: the reference cloud has no normals. Estimate normals on it, or use a mesh, to sign it.',
    signed: 'Positive above the reference surface, negative below.',
    unsigned: 'Off: distances are unsigned.',
  },
}
