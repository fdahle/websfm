// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Tools ▸ Cloud ▾ ▸ Crop and Tools ▸ Mesh ▾ ▸ Crop (components/modals/cloud/CropCloudModal.vue)
// and their step effects (core/stepEffects/cropCloud.js).
export default {
  title: { cloud: 'Crop Cloud', mesh: 'Crop Mesh' },
  noCloud:
    'No editable point cloud. Build one (<strong>Reconstruct ▸ Dense Model</strong>) or import one first: cropping applies to dense clouds; a sparse cloud carries the view tracks the later stages read and is left intact on purpose.',
  source: { cloud: 'Cloud', mesh: 'Mesh' },
  sourceHint: {
    cloud: 'The crop adds a new cloud; this one is left untouched.',
    mesh: 'The crop adds a new mesh; this one is left untouched.',
  },
  resultName: '{name} (cropped)',
  step: { box: 'Set the box', keep: 'Keep' },
  field: {
    axisHint: 'Leave a field empty to leave that side unbounded.',
    min: 'min',
    max: 'max',
    fullExtentHint: 'Reset the box to the full extent of the source.',
    fullExtent: 'Use full extent',
    invert: 'Keep outside the box instead',
  },
  run: 'Crop',
  disabled: {
    // {mesh}: true for vertices.
    allInside:
      'The box holds every one of its {mesh, select, true {vertices} other {points}}: shrink it, or turn off Keep outside the box',
    noneKept: 'The crop keeps no {mesh, select, true {vertices} other {points}}: move or resize the region',
    // {axis}: X, Y or Z.
    crossed: 'The minimum {axis} is above the maximum {axis}: swap them',
  },
  effect: {
    // {x}, {y}, {z}: one side each (side.*).
    box: 'X {x} · Y {y} · Z {z}.',
    side: {
      both: '{lo, number} – {hi, number}',
      from: 'from {lo, number}',
      upTo: 'up to {hi, number}',
      open: 'open',
    },
    streamedOutside: 'The points outside the box go into a new streamed cloud, at full detail.',
    streamedInside:
      'The points inside the box are copied out of the octree into a new cloud; past 25 million points the copy is thinned evenly.',
    kept: 'Keeps {kept, number} of {total, plural, one {# {mesh, select, true {vertex} other {point}}} other {# {mesh, select, true {vertices} other {points}}}}, {invert, select, true {outside} other {inside}} the box{mesh, select, true {; a triangle stays when all three corners do} other {}}.',
    uncounted:
      '{total, number} {mesh, select, true {vertices} other {points}}: too many to count live. The {mesh, select, true {vertices} other {points}} {invert, select, true {outside} other {inside}} the box are kept.',
  },
}
