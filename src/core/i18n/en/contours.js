// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Tools ▸ Products ▾ ▸ Contour Lines (components/modals/products/ContoursModal.vue) and its
// step effects (core/stepEffects/contours.js).
export default {
  title: 'Contour Lines',
  noDem: 'Build a DEM first (<strong>Reconstruct ▸ DEM</strong>).',
  unit: { model: 'model units' },
  step: { levels: 'Pick the levels', shape: 'Trace and shape', result: 'Place and save' },
  field: {
    interval: 'Interval',
    // {v}: the automatic interval; {unit}: the DEM's height unit.
    intervalHint: '0 = auto ({v, number, ::.######} {unit}).',
    indexEvery: 'Index contour every',
    indexEveryUnit: 'lines',
    indexEveryHint: 'Index contours go on their own layer (drawn heavier in GIS/CAD).',
    generalize: 'Smooth the DEM first',
    generalizeUnit: 'cells',
    generalizeHint: 'Gaussian σ. Removes the noise rings of a photogrammetric DEM; 0 traces the heights as they are.',
    smooth: 'Smoothing',
    smoothUnit: 'passes',
    smoothHint: '0 keeps the exact grid crossings.',
    minCells: 'Drop lines shorter than',
    minCellsUnit: 'cells',
    minCellsHint: '0 keeps every line.',
    format: 'Download',
    formatNone: 'No download',
    formatGeojson: 'GeoJSON (GIS)',
    formatDxf: 'DXF R12 (CAD)',
  },
  run: 'Create contours',
  disabled: {
    tooMany: 'That interval gives too many levels: use a larger one',
    none: 'No contour level falls inside the DEM’s heights: use a smaller interval',
  },
  effect: {
    tooMany: 'That interval gives too many levels (more than {max, number}): use a larger one.',
    // {index}: how many lines make one index contour (1: every line).
    levels:
      '{n, plural, one {# level} other {# levels}} every {interval, number, ::.######} {unit}, between {zMin, number, ::@####} and {zMax, number, ::@####} {unit}{index, plural, =1 {; every line is an index contour} other {; one line in # is an index contour}}.',
    // {heights}; {lines}; {drop}.
    shape: '{heights}; {lines}; {drop}.',
    heightsSmoothed: 'Heights smoothed over about {n, number} cells first, so noise traces no rings',
    heightsRaw: 'Heights traced as they are, noise included',
    linesSmoothed: 'lines smoothed with {n, plural, one {# pass} other {# passes}}',
    linesExact: 'exact grid crossings',
    // {len}: '' or dropLength.
    drop: 'lines shorter than {n, plural, one {# cell} other {# cells}}{len} are dropped',
    dropLength: ' ({d})',
    dropNone: 'no line is dropped for length',
    // {fmt}: none, GeoJSON or DXF.
    onMap:
      '{fmt, select, none {The lines go on the 2D map as a layer under Products.} other {The lines go on the 2D map as a layer under Products, and are downloaded as {fmt}.}}',
    noCrs: 'This DEM has no coordinate system, so the lines cannot go on the map: they are downloaded as {fmt}.',
  },
  short: {
    tooMany: 'too many levels',
    levels: '{n, plural, one {# level} other {# levels}} · every {interval, number, ::.######} {unit}',
    shapeSmoothed: 'σ {g, number} · {n, plural, one {# pass} other {# passes}}',
    shapeRaw: 'raw · {n, plural, one {# pass} other {# passes}}',
    // {fmt}: none, GeoJSON or DXF.
    mapLayer: '{fmt, select, none {map layer} other {map layer + {fmt}}}',
  },
}
