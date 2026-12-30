// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Set Real-World Scale (components/modals/georef/ScaleBarsModal.vue) and why a scale
// bar cannot be measured (stores/reconstruction/scaling.js).
export default {
  title: 'Set Real-World Scale',
  noModelWarn:
    'Build the sparse model first — a scale bar is measured <strong>across the reconstruction</strong>, so its endpoints need camera poses.',
  intro:
    'Use one distance that you measured on the real object to convert this reconstruction from model units to metres. Pick two precise physical points—such as opposite corners of a ruler or object edge—and enter the real distance between them.',
  status: {
    georef:
      'This project is georeferenced ({crs}), so the georeference defines the scale. Bars below are reported as independent checks.',
    scalebars:
      'Scale: {scale, number, ::.######} m per model unit from {n, plural, one {# bar} other {# bars}}, RMS {rms, number, ::.###} m.',
    stale: 'The fitted scale is out of date ({reason}). Measurements are shown in model units until you apply again.',
    none: 'No scale yet — lengths in this project are up to scale (model units).',
  },
  staleReason: {
    none: 'none',
    unstamped: 'it carries no record of the model it was fitted on',
    rebuilt: 'model rebuilt',
    changed: 'measurements changed',
  },
  steps: 'Scale setup steps',
  setUp: 'Set up a <term>known distance</term>',
  step: {
    first: 'Mark the first physical point',
    second: 'Mark the second physical point',
    distance: 'Enter the real measured distance',
  },
  progress: {
    notSet: 'Not set',
    notRegistered: 'Camera is not registered',
    removed: 'Point was removed',
    marks: '{name} · {n, number} of 2 photo marks{done, select, yes { ✓} other {}}',
    ready: 'Ready to set the scale ✓',
    enter: 'Enter it in the highlighted row below',
    after: 'After both points are marked',
  },
  removedImage: '(image removed)',
  removedMarker: '(marker removed)',
  noModel: 'Build the sparse model first (Reconstruct ▸ Sparse Model): points are marked in aligned photos.',
  working: 'Working…',
  needsBar: 'Needs a distance with both points marked in two photos and its real length entered.',
  action: {
    another: 'Mark point 1 for another distance',
    first: 'Mark point 1 in photos',
    continue: 'Continue marking point {n, number}',
    mark: 'Mark point {n, number} in photos',
  },
  pointName: '{bar} point {n, number}',
  markHint:
    'This window will close. Click the <strong>same physical point</strong> in two different photos. After the second mark, this setup will reopen automatically.',
  distanceHint:
    'Both points are ready. Enter the distance you measured in the <strong>Real distance</strong> field below, choose its unit, then click <strong>Set project scale</strong>.',
  known: 'Known distances',
  useExisting: '+ Use existing points',
  useExistingTip: 'Add a row and choose from points or registered camera centres that already exist',
  advanced: 'Advanced: camera centres can also be selected as endpoints.',
  empty: 'Start with “Mark point 1 in photos” above. A known-distance row will be created automatically.',
  column: {
    use: 'Use',
    useTip: 'Include this bar in the fit',
    label: 'Label',
    point: 'Point {n, number}',
    real: 'Real distance',
    realTip: 'The distance you measured in the real world',
    uncertainty: 'Uncertainty',
    uncertaintyTip: 'Optional 1σ uncertainty of your real-world measurement. Leave blank for equal weight.',
    unit: 'Unit',
    model: 'Model distance',
    modelTip: 'Distance between the points in the unscaled reconstruction',
    scaled: 'Scaled result',
    scaledTip: 'Reconstructed distance after applying the current scale',
    difference: 'Difference',
    differenceTip: 'Scaled result minus the real distance. Smaller is better.',
  },
  pick: '— pick —',
  markers: 'Markers',
  cameras: 'Camera centres',
  weighting: { equal: 'equal weight', inverse: 'inverse-variance' },
  normalized: '{sigma, number, ::.00}σ · {weighting}',
  remove: 'Remove this bar',
  removeTitle: 'Remove scale bar?',
  removeMessage: 'Remove the scale bar “{name}”? Its two points stay, as markers.',
  footer:
    'Setting the scale applies one unit conversion to the whole project. It is re-checked against the model and your marks each time it is used.',
  recalculate: 'Recalculate scale',
  set: 'Set project scale',
  reason: {
    noEndpoint: 'no endpoint',
    imageRemoved: 'image removed',
    notRegistered: '{name} is not registered',
    markerRemoved: 'marker removed',
    notMarker: '{name} is no longer a marker',
    disabled: '{name} is disabled',
    needsMarks: '{name} needs ≥2 marks in registered images',
    noTriangulation: '{name} did not triangulate',
    endpointMissing: 'endpoint missing',
    samePoint: 'both endpoints are the same point',
    distance: 'distance must be > 0',
    coincide: 'endpoints coincide in the model',
  },
}
