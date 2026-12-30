// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Tools ▸ Point Cloud ▾ ▸ Transform (components/modals/cloud/TransformCloudModal.vue), its
// step effects (core/stepEffects/transformCloud.js) and why a pasted matrix cannot be used
// (core/products/rigidTransform.js).
export default {
  title: 'Transform Cloud',
  source: 'Cloud',
  sourceHint: 'Adds a transformed copy; this one is left untouched.',
  resultName: '{name} (transformed)',
  defineBy: 'Define by',
  mode: { params: 'Move / rotate / scale', matrix: '4×4 matrix' },
  step: { rotate: 'Rotate and scale', move: 'Move', matrix: 'Apply the matrix' },
  field: {
    rotate: 'Rotate (X, Y, Z)',
    rotateHint: 'About fixed world axes, X first, then Y, then Z.',
    rotateX: 'Rotate X',
    rotateY: 'Rotate Y',
    rotateZ: 'Rotate Z',
    scale: 'Scale',
    pivot: 'About',
    pivotCentre: 'The cloud’s centre',
    pivotOrigin: 'The coordinate origin',
    move: 'Move (X, Y, Z)',
    moveHint: 'In the cloud’s own coordinates.',
    moveX: 'Move X',
    moveY: 'Move Y',
    moveZ: 'Move Z',
    matrix: 'Row-major 4×4 (or 3×4)',
    matrixHint: '16 or 12 numbers, separated by spaces, commas or new lines, e.g. pasted from CloudCompare.',
  },
  run: 'Transform',
  matrixError: {
    notNumber: 'Could not read “{tok}” as a number.',
    count: 'Expected 16 numbers (4×4) or 12 numbers (3×4), found {n, number}.',
    perspective: 'The last row of the 4×4 matrix must be 0 0 0 1: perspective transforms are not supported.',
    cornerZero: 'The 4×4 matrix has 0 in its bottom-right entry.',
    singular: 'The matrix is singular (it flattens space): not a usable transform.',
  },
  effect: {
    notApplied: 'Not applied yet: {reason}',
    asGiven: 'Every point is multiplied by the matrix, as given.',
    notSimilarity: 'Not a pure move, rotation and scale: shear or uneven scaling will be applied as given.',
    unchanged: 'No rotation and scale 1: the shape is unchanged.',
    // {pivot}: centre or origin.
    rotated:
      'Rotated {rx, number, ::.######}°, {ry, number, ::.######}°, {rz, number, ::.######}° about X, then Y, then Z, about {pivot, select, origin {the coordinate origin} other {the cloud’s centre}}.',
    rotatedScaled:
      'Rotated {rx, number, ::.######}°, {ry, number, ::.######}°, {rz, number, ::.######}° about X, then Y, then Z and scaled {scale, number, ::.######}×, about {pivot, select, origin {the coordinate origin} other {the cloud’s centre}}.',
    scaled:
      'Not rotated, scaled {scale, number, ::.######}×, about {pivot, select, origin {the coordinate origin} other {the cloud’s centre}}.',
    notMoved: 'Not moved.',
    moved: 'Moved by {tx, number, ::.######}, {ty, number, ::.######}, {tz, number, ::.######} along X, Y, Z.',
  },
}
