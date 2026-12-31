// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Quality Report ▸ Accuracy (components/modals/eval/EvalAccuracySection.vue): GCP and
// pose residuals, scale bars, the DEM against the GCPs, a reference DEM hold and the
// precision and control check of the held solve.
export default {
  // The model is placed by drone GPS alone (stepEffects/demHold.js offersDemHold).
  demOffer: {
    text:
      'The camera positions alone place this model, and without RTK their heights can all be metres too high or too ' +
      'low together, which no number here shows. Without GCPs, a free reference DEM gives a better height where the ' +
      'ground has not changed much.',
    button: 'Hold to a reference DEM…',
    title: 'Open Georeference, which fetches a free DEM and rebuilds the sparse model on it',
  },
  tab: {
    gcps: 'GCP Accuracy',
    poses: 'Pose Residuals',
    scale: 'Scale Bars',
    dem: 'DEM vs GCPs',
    hold: 'Reference DEM Hold',
    precision: 'Precision',
  },
  tile: {
    rmse: '{basis, select, check {Checkpoint RMSE} loo {Leave-one-out RMSE} other {Control fit RMSE}}',
    rmseHint:
      '{basis, select, check {Independent accuracy} loo {Each control predicted by a fit that excludes it} other {No valid checkpoints — not independent}}',
    rmseAxis: 'RMSE {axis}',
    asprs: 'ASPRS RMSE_H / RMSE_V',
    asprsHint:
      '{n, plural, one {# checkpoint} other {# checkpoints}} (the standard asks for 30), their survey accuracy counted in',
    ceLe: 'CE90 / LE90',
    ceLeHint:
      '{basis, select, check {At the checkpoints} other {From the control points left out one at a time}}: the radius and the height error that hold 90 % of the errors, from the RMSE of each axis',
    controlsChecks: 'Controls / checks',
    pointsTotal: '{n, plural, one {# point} other {# points}} total',
    normalizedRms: 'Normalized RMS',
    normalizedHint: '≈1 means residuals match declared uncertainty',
    overSigma: 'Any axis >2σ / >3σ',
    source: 'Georef source',
    sourceValue: '{m, select, gcps {GCPs} demHold {reference DEM} other {poses}}',
    sourcePoses: 'pose fit — fewer than 3 GCPs',
    sourceDem: 'heights from the reference DEM, placed by the camera positions',
    rmseTotal: 'RMSE total',
    warnAbove: 'warn > {v, number} {unit}',
    rmseH: 'RMSE horizontal',
    rmseV: 'RMSE vertical',
    posesCompared: 'Poses compared',
    scaleSource: 'Scale source',
    scaleSourceValue: '{src, select, georef {Georeference} scalebars {Scale bars} other {None}}',
    scaleChecks: 'bars are independent checks',
    scaleNone: 'lengths are up to scale — model units',
    metresPerUnit: 'Metres per model unit',
    weightedRms: 'Weighted residual RMS',
    worst: 'Worst residual',
    barsReported: 'Bars reported',
    unmeasurable: 'Not measurable',
    unmeasurableHint: 'endpoint missing or not registered',
    dzRmse: 'ΔZ RMSE',
    bias: 'Mean bias',
    biasHint: 'systematic offset',
    sampled: 'Sampled',
    outside: 'Outside DEM',
    held: 'Tie points held',
    heldHint: 'of {n, number} over stable ground',
    leftOut: 'Left out',
    leftOutHint: 'too far from the DEM',
    nmadBefore: 'NMAD before',
    nmadAfter: 'NMAD after',
    vsDem: 'height vs DEM',
    medianAfter: 'Median after',
    minusDem: 'height − DEM',
    sigma0: 'σ0',
    sigma0Hint: '≈1: the observations are as precise as declared',
    camSigma: 'Camera σ E / N / Up',
    camSigmaHint: 'median over the cameras',
    oriSigma: 'Orientation σ tilt / swing',
    oriSigmaHint: 'median over the cameras',
    tieSigma: 'Tie point σ horizontal / vertical',
    tieSigmaHint: 'median of {n, number}; 95 % within {h} / {v} m',
    controlCheck: 'Control failing / left out',
    controlCheckHint: '{n, plural, one {# item checked} other {# items checked}}',
  },
  pairOf: '{a} / {b}',
  col: {
    on: 'On',
    name: 'Name',
    role: 'Role',
    views: 'Views',
    total: 'Δ total',
    normalized: 'Normalized',
    image: 'Image',
    source: 'Source',
    bar: 'Bar',
    inFit: 'In fit',
    known: 'Known',
    model: 'Model',
    measured: 'Measured',
    residual: 'Residual',
    when: 'When',
    held: 'Held',
    leftOut: 'Left out',
    medianDh: 'Median Δh',
    gcp: 'GCP',
    demZ: 'DEM Z',
    gcpZ: 'GCP Z',
    kind: 'Kind',
    count: 'Count',
    redundancy: 'Redundancy',
    testRatio: 'Test / limit',
    verdict: 'Verdict',
    sigmaAboutX: 'σ about x (°)',
    sigmaAboutY: 'σ about y (°)',
    sigmaSwing: 'σ swing (°)',
  },
  group: {
    ties: 'Tie points',
    marks: 'GCP marks',
    gcps: 'GCP coordinates',
    dem: 'Reference DEM heights',
    positions: 'Camera positions',
    orientations: 'Camera orientations',
  },
  controlKind: { position: 'Camera position', gcp: 'GCP' },
  verdict: { pass: 'pass', fail: 'fails', excluded: 'left out', unchecked: 'not checked' },
  exif: 'EXIF GPS',
  imported: 'Imported',
  yes: 'yes',
  no: 'no',
  equalWeight: 'equal weight',
  outside: 'outside',
  round: 'Round {n, number}, before',
  after: 'After',
  px: '{v, number, ::.00} px',
  computing: 'Computing residuals…',
  refitting: 'Refitting…',
  noObs: 'No triangulable observations.',
  noGcps: 'No GCPs.',
  gcpNote:
    'Checkpoint RMSE is independent: checkpoints never enter the adjustment. Without checkpoints, four or more controls use leave-one-out prediction; with fewer controls, the displayed control residual is only a fit residual. Normalized values compare residuals with declared covariance.',
  georefFirst: 'Georeference the model first.',
  noPoses: 'No imported poses match registered images.',
  poseNote: 'Registered camera centre (through the georeference) vs the imported pose, worst-first.',
  measuring: 'Measuring bars…',
  noBars: 'No scale bars — add them from Reconstruct ▸ Georeferencing ▸ Scale Bars.',
  scaleNote:
    "Every bar is reported, whether or not it defined the scale — a georeferenced project's bars are independent checks against the CRS fit, and a bar excluded from the fit still shows its residual. Bars with no declared 1σ are equally weighted, not surveyed.",
  holdNote:
    "Tie points over stable ground held to “{reference}” (± {sigma} {unit}) in the frame of the {frame, select, gcps {GCPs} other {camera positions}}: their height minus the DEM's, as the solve saw them. A falling NMAD is the bend taken out; the median is what the DEM and the control disagree by.",
  precisionNone:
    'No precision for this run: {why, select, tooLarge {the model is too large to invert in the memory budget} singular {the held solve is not determined, a weak network} other {nothing fixes its position, rotation and scale}}.',
  noControl: 'No camera positions or GCPs held the solve.',
  precisionApprox:
    'This model is too large to invert in the memory budget, so the σ of its cameras and tie points are not given, and each camera position and GCP is tested against the rest of the block held as it is. That test can miss a borderline error, but does not fail a right value.',
  precisionNote:
    'The precision of the last solve held by {stage, select, gcps {GCPs} dem {the reference DEM} other {camera positions}}, scaled by its σ0. σ0 per kind compares each kind’s residuals with its declared accuracy: well above 1, that kind is less accurate than declared. Each camera position and GCP is tested against where the rest of the solve puts it (Δ, in metres); past 1 it disagrees beyond its accuracy. Failing camera positions are left out and the model solved again; GCPs are kept, check their coordinates and marks.',
  noDem: 'Build a DEM first.',
  noDemGcps: 'No enabled GCPs with coordinates.',
  demNote:
    'DEM height at each GCP minus its surveyed Z, worst-first. A non-zero mean bias is a systematic vertical offset.',
  datumMix: {
    title: 'Heights may mix two vertical datums',
    finding:
      '{kind, select, poses {Camera positions against the solved cameras} checkpoints {Checkpoints against the ' +
      'model} other {The DEM against the GCPs}}: {n, plural, one {# point sits} other {# points sit}} {mean} ' +
      'apart on average, about the geoid undulation here ({geoid}). {kind, select, poses {The model’s heights ' +
      '(from the GCPs)} checkpoints {The GCPs’ heights} other {The DEM’s heights}} look {sense, select, ' +
      'ellipsoidal {ellipsoidal and {kind, select, poses {the camera positions’} checkpoints {the checkpoints’} ' +
      'other {the GCPs’}} orthometric (above the geoid)} other {orthometric (above the geoid) and {kind, ' +
      'select, poses {the camera positions’} checkpoints {the checkpoints’} other {the GCPs’}} ellipsoidal}}. ' +
      'Check the vertical datum each was imported with.',
  },
}
