// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The exported Quality Report (Evaluate ▸ Quality Report ▸ Export report): the HTML
// document a user hands on, in the language picked beside Export (English by default).
// Numbers come in formatted in that language; names, settings (`key=value`) and symbols
// (ΔX, RMSE₁, σ) are the same in every language.
export default {
  // The frame (core/products/report.js).
  title: '{name} — Quality Report',
  generated: 'Generated {date} · WebSfM',
  untitled: 'Project',
  overview: 'Overview',
  metric: 'Metric',
  value: 'Value',
  status: 'Status',
  note: 'Note',
  statusLabel: { ok: 'OK', warn: 'Warn', bad: 'Bad', missing: 'n/a' },
  language: 'Report language',
  languageTitle: 'The language the exported report is written in',

  flags: {
    title: 'Changed flags',
    flag: 'Flag',
    default: 'Default',
    note:
      'Internal tuning values changed in Other ▸ Debug ▸ Flags when this report was exported. Runs made ' +
      'with them say so in the log, and their results may differ from a run with the defaults.',
  },

  // The run strip (core/eval/reportExtras.js): the stages by their command names.
  runs: {
    title: 'Runs',
    stage: 'Stage',
    settings: 'Settings',
    time: 'Time',
    note:
      'The settings each stage last ran with, as recorded with its result; a time is the wall clock of ' +
      'that run, where the run recorded it.',
    detect: 'Detect Features',
    match: 'Match Features',
    sparse: 'Sparse Model',
    depth: 'Depth Maps',
    dense: 'Dense Cloud',
    dem: 'DEM',
    ortho: 'Orthophoto',
    mixed: '(photos detected with different settings)',
    lastRun: '(last run: {n, plural, one {# photo} other {# photos}})',
  },

  sparse: {
    title: 'Sparse reconstruction',
    registered: 'Registered',
    points: 'Points',
    median: 'Reproj median',
    p95: 'Reproj P95',
    max: 'Reproj max',
    observations: 'Observations',
    image: 'Image',
    obs: 'Obs',
    rms: 'RMS px',
    note:
      'Top 20 images by reprojection RMS. The chart counts tie points by how many photos see them: ' +
      'longer tracks tie the block together more firmly.',
    chartX: 'Photos per tie point',
    chartY: 'Tie points',
    chartCaption: 'Tie points by photos per tie point',
  },

  products: {
    title: 'Products',
    dem: 'DEM',
    ortho: 'Orthophoto',
    caption: '{kind} "{name}"',
  },

  calibration: {
    title: 'Calibration',
    sensor: 'Sensor',
    cams: 'Cams',
    refined: 'Refined fx',
    nominal: 'Nominal fx',
    field:
      '{sensor}: mean image residual of each cell over {n, number} observations, drawn {m, number}× enlarged. A pattern is lens or frame error the model did not take up.',
  },

  gcp: {
    title: 'Control and checkpoint accuracy',
    point: 'Point',
    role: 'Role',
    views: 'Views',
    total: 'Δ total',
    imageRms: 'Image RMS px',
    normalized: 'Normalized',
    loo: 'LOO Δ',
    roleLabel: { control: 'Control', check: 'Check', marker: 'Marker' },
    datum: {
      unknown: 'in an undeclared vertical datum',
      ellipsoidal: 'ellipsoidal',
      geoid: 'above the {name} geoid',
    },
    note:
      'In {crs} ({unit}), heights {datum}; ΔX, ΔY on the ground (grid ÷ scale factor k = {k}). Image RMS: ' +
      'the mark against the triangulated point, over its photos. Checkpoints are independent; ' +
      'leave-one-out (LOO) predicts each control from the others. Normalized residuals divide by the ' +
      'residual’s own uncertainty ({unit}): a control’s declared covariance less what the fit absorbs, a ' +
      'checkpoint’s or a LOO prediction’s declared covariance plus the fit’s own.',
  },

  // ASPRS Positional Accuracy Standards, Edition 2 (core/eval/asprsAccuracy.js).
  ceLe: {
    title: 'Circular and linear error at the checkpoints (CE90, LE90)',
    titleLoo: 'Circular and linear error, control points left out one at a time (CE90, LE90)',
    checkpoints: 'Checkpoints',
    controls: 'Control points',
    measure: 'Measure',
    p90: '90 %',
    p95: '95 %',
    observed: 'Observed 90 %',
    ce: 'Circular error (horizontal)',
    le: 'Linear error (vertical)',
    note:
      'CE is the radius and LE the height error that hold 90 % (95 %) of the errors, from the RMSE of each ' +
      'axis assuming unbiased normal errors (the checkpoints’ survey accuracy counted in, as for ASPRS). ' +
      'Observed 90 % is the 90th percentile of the residuals themselves, which assumes nothing but needs ' +
      'many points to be stable.',
    noteLoo:
      'There are no checkpoints: each control point is predicted by the georeference fitted without it. ' +
      'That tests the fit at points it did not use, but they still shaped the model, so it is not as ' +
      'independent as a checkpoint.',
  },
  asprs: {
    title: 'Accuracy at the checkpoints (ASPRS 2023)',
    demTitle: 'DEM accuracy at the checkpoints (ASPRS 2023, NVA)',
    checkpoints: 'Checkpoints',
    fewHint: 'The standard asks for at least {n, number}',
    component: 'Component',
    mean: 'Mean error',
    sd: 'Std dev',
    fit: 'RMSE₁ (fit)',
    fitDem: 'RMSE₁ (DEM)',
    survey: 'RMSE₂ (survey)',
    x: 'X (east)',
    y: 'Y (north)',
    horizontal: 'Horizontal',
    vertical: 'Vertical',
    verticalNva: 'Vertical (NVA)',
    labelH: 'RMSE_H horizontal',
    labelV: 'RMSE_V vertical',
    labelVNva: 'RMSE_V (NVA) vertical',
    meets:
      'This data set was tested to meet the ASPRS Positional Accuracy Standards for Digital Geospatial ' +
      'Data, Edition 2 (2023) for a {value} {label} positional accuracy class.',
    notCompliant: '{label}: {value} at the checkpoints ({why}), not a compliant ASPRS statement.',
    fewPoints:
      '{n, plural, one {# checkpoint} other {# checkpoints}}, fewer than the {min, number} the standard asks for',
    noSurvey: 'the checkpoints declare no survey accuracy, so RMSE₂ is left out',
    residuals:
      'Residuals are the checkpoints triangulated in the adjusted model minus their surveyed coordinates: ' +
      'the accuracy of the photogrammetric adjustment. RMSE₂ is the checkpoints’ own survey accuracy, ' +
      'from their declared 1σ; RMSE = √(RMSE₁² + RMSE₂²).',
    demResiduals:
      'Residuals are the DEM’s height at each checkpoint (bilinear) minus its surveyed height: the ' +
      'accuracy of the elevation product itself. The standard tests NVA on checkpoints in open, ' +
      'non-vegetated ground; a checkpoint under vegetation or on a structure measures something else.',
    meanShift:
      'Mean error over 25 % of the RMSE in {axes}: a systematic shift the standard asks to remove first ' +
      '(it recommends under 25 % of the target RMSE).',
    demMeanShift:
      'Mean error over 25 % of the RMSE: a vertical shift between the DEM and the checkpoints the ' +
      'standard asks to remove first.',
    blunders: 'Over 3 × the RMSE of the other checkpoints (blunders by the standard): {list}.',
    off: '{n, plural, one {# checkpoint} other {# checkpoints}} outside the DEM or on a gap, left out.',
  },

  scale: {
    title: 'Scale constraints',
    source: 'Scale source',
    georef: 'Georeference',
    bars: 'Scale bars',
    none: 'None',
    metresPerUnit: 'Metres per model unit',
    count: 'Bars',
    bar: 'Bar',
    inFit: 'In fit',
    known: 'Known',
    measured: 'Measured',
    residual: 'Residual',
    yes: 'yes',
    no: 'no',
    equalWeight: 'equal weight',
    noteGeoref: 'The georeference defines the scale; these bars are independent checks against it.',
    noteBars: 'Residuals are measured minus entered. Bars with no declared 1σ are equally weighted, not surveyed.',
  },

  demRef: {
    title: 'DEM vs reference DEM ({name})',
    titlePlain: 'DEM vs reference DEM',
    notCompared: 'Not compared: {error}',
    base: 'ΔZ = DEM − reference at each compared DEM cell',
    step: ' (every {step, selectordinal, one {#st} two {#nd} few {#rd} other {#th}} cell each way)',
    stable: ', on the stable ground of "{name}"',
    area: ', inside "{name}"',
    datum: '; reference vertical datum: {datum}',
    conversion: ', converted to the DEM’s {to} by adding the geoid separation ({range})',
    end: '.',
    range: '{min} to {max} m',
  },

  methods: {
    title: 'Methods and references',
    step: 'Step',
    method: 'Method',
    after: 'After',
    references: 'References',
    reference: 'Reference',
  },

  // What each step ran (core/help/methodsUsed.js); a method's own name (SuperPoint,
  // LightGlue, MAGSAC++) stays as published.
  step: {
    features: 'Features',
    pairs: 'Pair selection',
    matching: 'Matching',
    verification: 'Verification',
    sfm: 'Structure from motion',
    lens: 'Lens model',
    rollingShutter: 'Rolling shutter',
    demHold: 'Reference DEM hold',
    georef: 'Georeferencing',
    dense: 'Depth maps and fusion',
    ground: 'Ground classification',
    classes: 'Point classes',
    mesh: 'Mesh',
    texture: 'Texture',
    dem: 'DEM',
    coreg: 'DEM co-registration',
    ortho: 'Orthophoto',
  },
  method: {
    sift: 'SIFT keypoints, RootSIFT descriptors',
    retrieval: 'Image retrieval: VLAD with intra-normalisation, on a codebook learned from the project',
    nn: 'Nearest-neighbour matching with the ratio test',
    magsac: 'MAGSAC++ on the fundamental matrix (normalised eight-point)',
    ransac: 'RANSAC on the fundamental matrix (normalised eight-point)',
    sfm:
      'Incremental SfM: five-point initial pair, P3P registration, bundle adjustment ' +
      '(Levenberg–Marquardt, Schur complement, preconditioned conjugate gradients)',
    fisheye: 'Kannala–Brandt fisheye',
    brown: 'Brown–Conrady radial and tangential distortion',
    rollingShutter: 'Readout time per camera group in bundle adjustment, camera motion from the capture times',
    demHold: 'Tie points over stable ground held to a reference DEM along the vertical in bundle adjustment',
    georef: 'Similarity from control (unit quaternions)',
    dense: 'Slanted-plane PatchMatch with bilateral-weighted NCC, {parts}cross-view geometric filtering and fusion',
    acmh: 'adaptive checkerboard sampling and multi-hypothesis joint view selection (ACMH), ',
    checkerboard: 'checkerboard propagation, ',
    planar: 'planar priors from triangulated support points (ACMP), ',
    geomPass: 'a geometric-consistency pass, ',
    csf: 'Cloth simulation filter',
    classes: 'Buildings and vegetation from neighbourhood covariance features and excess green',
    poisson: 'Screened Poisson surface reconstruction',
    texture: 'View selection by a Markov random field, global seam levelling',
    idw: 'Gaps filled by inverse-distance weighting',
    coreg: 'To a reference DEM on stable ground, as xDEM chains them: {parts}',
    coregH: 'horizontal shift (Nuth & Kääb)',
    coregV: 'vertical shift',
    tiltPlane: 'tilt plane',
    tiltQuad: 'quadratic surface',
    blend: 'Photos blended per pixel ({blend})',
    mosaic: 'Mosaic: {parts}',
    mosaicPlain: 'one photo per area',
    graphcut: 'graph-cut seamlines',
    seamlines: '{name} seamlines',
    gains: 'per-image exposure gains',
    multiband: 'multiband blending',
    seams: '{name} seams',
  },
}
