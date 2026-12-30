// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The Quality Report (components/modals/eval/): its sections' labels. Numbers come in
// as parameters, so they get the language's decimal sign.
export default {
  // Evaluate ▸ Project Health's overview (components/modals/eval/EvalOverviewSection.vue).
  overview: {
    loading: 'Computing project health…',
    ok: '{n, number} OK',
    warn: '{n, number} warn',
    bad: '{n, number} bad',
    missing: '{n, number} n/a',
    vsPrevious: 'vs previous run',
    openGcp: 'GCP view',
  },
  // A value with one or two decimals.
  decimal1: '{v, number, ::.0}',
  decimal2: '{v, number, ::.00}',
  // When a value is flagged (core/eval/health.js thresholdHintMsg).
  threshold: {
    above: 'warn > {warn, number} {unit}',
    aboveAbs: 'warn > ±{warn, number} {unit}',
    below: 'warn < {warn, number} {unit}',
  },
  // Quality Report ▸ Calibration (EvalCalibrationSection.vue).
  calibration: {
    noSensors: 'No reconstructed sensors.',
    selfCalOff:
      'Self-calibration was off for this run: no solved lens to report. The focal comparison below still applies.',
    notRecorded:
      'This model was saved before WebSfM kept each model’s own lens, so the lens shown is the last Sparse Model ' +
      'run’s. Run Sparse Model again for this model’s own.',
    cameras: '{n, plural, one {# camera} other {# cameras}}',
    refinedFx: 'Refined fx',
    nominalFx: 'Nominal fx',
    focalDelta: 'Δ focal',
    fxValue: '{v, number, ::.0}',
    fxSigma: '{v, number, ::.0} ± {s, number, ::.0}',
    deltaPx: '{v, number, ::.0} px',
    deltaPct: '({v, number, ::sign-always .0} %)',
    // The focal's σ (bundle.rs ▸ lens σ; core/sfm/focalSigma.js).
    focalUnfixed:
      'These photos do not fix the focal (± {pct, number} %), and the model’s heights scale with it. Camera ' +
      'positions with their accuracies, GCPs or some oblique photos fix it.',
    focalSigmaNote:
      'The focal’s ± is how far heights can move from it alone: about ± {pct, number} % of the distance from the ' +
      'cameras to the ground.',
    // The correlations of the solved lens terms (bundle.rs ▸ lens σ).
    correlations: 'Strongly correlated terms: {pairs}. Each pair is told apart only weakly by these photos.',
    correlationPair: '{a} ↔ {b} {r, number, ::.00}',
    // The focal–height check of the run (core/sfm/focalHeight.js).
    focalHeight:
      'Survey-grade camera positions fix the cameras but not this focal length: they span {spread, number, ::.0} m ' +
      'in height against {height, number, ::.} m of flying height ({ratio, number, ::.0} %), the photos look ' +
      'straight down and no GCPs control the model. Each 0.01 % of focal error moves the heights by ' +
      '{cm, number, ::.0} cm, and the residuals do not show it. Use GCPs as control, or a calibration from a block ' +
      'flown with control (<strong>Import ▸ Calibration</strong>, or Use for next run on the group’s Estimated ' +
      'values in the Sensor table).',
    fitRms: 'Lens correction fit, RMS',
    fitRmsValue: '{v, number, ::.000} px',
    term: '{v, number, ::.0000}',
    termP: '{v, number, ::.00000}',
    termPx: '{v, number, ::.00} px',
    fieldTitle: 'Residuals over the image',
    field:
      'Mean residual of each cell over {n, number} observations, drawn {m, number}× enlarged. A pattern (a swirl, arrows outwards or all one way) is lens or frame error the model did not take up; short arrows in every direction are a lens that fits.',
    curve: 'Δr(r): {dr, number, ::.000} at the edge (r ≈ {r, number, ::.00})',
    noLens: 'No lens distortion for this camera group.',
  },
  // Quality Report ▸ Sparse (EvalSparseSection.vue).
  // Project Health's rows (core/eval/health.js projectHealth), by id.
  // Overview ▸ vs previous run (core/eval/compareRuns.js), by key.
  runDiff: {
    nCameras: 'Registered',
    nPoints: 'Points',
    pct3plusViewTracks: '≥3-view tracks',
    postBaMedianPx: 'Median after bundle adjustment',
    preBaP95px: 'P95 before bundle adjustment',
  },
  // Products ▸ DEM vs reference DEM (composables/useQualityReport.js demReferenceTiles).
  demRef: {
    n1: '{v, number, ::.0}',
    n3: '{v, number, ::.000}',
    signed3: '{v, number, ::.000 sign-always}',
    pm: '{a} ± {b}',
    slash: '{a} / {b}',
    en: 'E {e}, N {n}',
    tile: {
      median: 'Median ΔZ',
      medianHint: 'robust bias (DEM − reference)',
      nmadHint: 'robust spread (≈σ)',
      nmadSigma: 'robust spread · reference σ {sigma, number}',
      rmseHint: 'includes bias and blunders',
      meanStd: 'Mean ± std',
      le90Hint: '90 % of |ΔZ| are below',
      minMax: 'Min / max',
      overlap: 'Overlap',
      overlapHint: '{n, number} of {total, number} DEM cells',
      offset: 'Horizontal offset',
      offsetHint: 'DEM relative to the reference (Nuth & Kääb co-registration)',
      nmadAfter: 'NMAD after shift',
      nmadAfterHint: 'slopes 5–45°: {before} before; bias {bias} after',
      support: 'RMSE direct / interp.',
      supportHint: '{direct, number} cells with points, {interp, number} interpolated',
    },
    warn: {
      units: "The DEM's heights are in {dem} and the reference's in {ref}: the differences mix units.",
      noDatum:
        'The reference DEM declares no vertical datum: a constant bias may be a datum offset (ellipsoidal and geoid heights differ by tens of metres) rather than an error.',
      datums:
        "The DEM's heights are {dem} and the reference's {ref}, which cannot be converted: a constant bias may be that datum offset.",
      noCrs: "The reference DEM declares no CRS; it is read as if it were in the DEM's frame.",
    },
  },
  health: {
    label: {
      registered: 'Registered images',
      reproj: 'Reprojection error, median (photo px)',
      tracks: '≥3-view tracks',
      graph: 'Separate groups of matched photos',
      selfcal: 'Lens correction fit, RMS',
      focal: 'Focal length change from the camera table',
      checkRmse: 'Checkpoint RMSE',
      controlRmse: 'Control fit RMSE',
      pose: 'Pose RMSE',
      dem: 'DEM ΔZ RMSE',
      depth: 'Depth-map coverage',
      gcpOutlier: 'Worst GCP against the others',
      overlap: 'Ground seen by one or two photos',
      georef: 'Georeferenced',
    },
    gcpOutlier: '"{name}": {d, number, ::.000} {unit}, against the median of the others',
    overlapHint: 'no check on the heights there; more photos or a denser flight plan help',
    georefSet: 'in this CRS',
    georefNone: 'the photos have positions or there are GCPs: georeference the model',
    ofImages: '{n, number} / {total, number}',
    split: 'split, {n, number} isolated',
    connected: 'connected',
    independent: 'independent accuracy',
    notIndependent: 'no valid checkpoints, so not independent',
    missing: {
      noData: 'no data',
      noImages: 'no images',
      sparse: 'run Sparse Model first',
      matching: 'run matching first',
      selfCal: 'self-calibration was off, or no run summary',
      sensors: 'no registered sensors',
      gcps: 'needs triangulated GCPs or checkpoints',
      poses: 'needs imported poses and a georeference',
      dem: 'build a DEM and add GCPs first',
      depth: 'build depth maps first',
      georef: 'no camera positions or GCPs: the model stays in its own frame',
    },
  },
  sparse: {
    noModel: 'No sparse model.',
    tile: {
      registered: 'Registered',
      registeredValue: '{n, number} / {total, number}',
      photos: 'photos',
      tiePoints: 'Tie points',
      count: '{n, number}',
      reprojMedian: 'Reprojection median (photo px)',
      reprojP95: 'Reprojection P95',
      reprojMax: 'Reprojection max',
      observations: 'Observations',
    },
    summary: {
      title: 'Run summary',
      note: '(from the last reconstruction)',
      tracks3: '≥3-view tracks',
      p95Before: 'P95 before bundle adjustment',
      medianAfter: 'Median after bundle adjustment',
      date: 'Run date',
    },
    // Sparse Model ▸ Add to the model: one entry per extension.
    added: {
      title: 'Photos added {when}: {added, number} added{notPlaced, plural, =0 {} other {, # not placed}} ({how})',
      refined: 'then every camera refined',
      fixed: 'the model’s cameras fixed',
      notPlaced: 'not placed',
      retry: 'Try again…',
      retryNote:
        'Opens Sparse Model to add the {n, plural, one {# photo} other {# photos}} again with looser ' +
        'registration gates ({matches, number} correspondences, {px, number} px).',
    },
    tracks: {
      title: 'Track-length distribution',
      foot: 'photos per tie point (tie points seen in 2 or more photos)',
    },
    table: {
      photo: 'Photo',
      keypoints: 'Keypoints',
      pairs: 'Pairs',
      observations: 'Observations',
      rms: 'RMS',
      median: 'Median',
      max: 'Max',
      empty: 'No registered photos.',
      note: 'Click a row to open that photo with its reprojection errors drawn. Sorted worst first by RMS.',
    },
    notRegistered: 'Not registered ({n, number})',
    // Why a photo is not in the model (core/eval/imageStats.js unregisteredReasonKind),
    // and, once under the list for each reason it shows, what to do about it.
    reason: {
      disabled: 'disabled',
      noFeatures: 'no features',
      fewFeatures: 'few features ({n, number})',
      noPairs: 'no accepted pairs',
      otherModel: 'in "{name}"',
      disconnected: 'disconnected (component {n, number})',
      notPlaced: 'not placed ({n, plural, one {# accepted pair} other {# accepted pairs}})',
    },
    hintsTitle: 'What to try',
    hint: {
      noFeatures:
        '{masked, select, yes {No features: the mask covers what the photo shows. Mask less of it, or mask the background only after the sparse model (see Masks).} other {No features: the photo is blank, black or badly blurred. Check it, or remove it.}}',
      fewFeatures:
        '{masked, select, yes {Few features: much of the photo is masked, and the rest has little texture. Leave the background in for Detect Features and mask it before Depth Maps instead.} other {Few features: plain, shiny or blurred surfaces give few. Raise Max keypoints in Detect Features, or take sharper photos.}}',
      noPairs:
        '{masked, select, yes {No accepted pairs: no other photo shared enough matches with it. Its mask may leave too little to match; otherwise it overlaps too little with the others.} other {No accepted pairs: no other photo shared enough matches with it. It overlaps too little with the others, or looks too different (light, distance, angle). Add photos in between.}}',
      otherModel:
        'In another sparse model: the photos split into groups that did not match each other well enough to make one model. Add photos that join the groups (for a video, raise its overlap), then run Sparse Model again.',
      disconnected:
        'Disconnected: its matches link it only to a group of photos the main block never reached. Add photos that overlap both.',
      notPlaced:
        'Not placed: it matched other photos, but too few of those matches fit the solved cameras. Often a repeated pattern, reflections, or a moving background behind the object (mask it).',
    },
  },
  // Quality Report ▸ Coverage (EvalCoverageSection.vue).
  coverage: {
    noSparse: 'No sparse cloud.',
    modePhotos: 'Photos',
    modeTiePoints: 'Tie points',
    modeTip: 'Photos: how many photos see each patch of ground. Tie points: where the matches landed.',
    modeAround: 'Around the object',
    modeTopDown: 'Top-down',
    modeTipObject: 'Around the object: every side of it, seen from its centre. Top-down: the tie points from above.',
    aroundShare:
      'Tie points cover {seen, number, ::percent} of the directions around the object; {good, number, ::percent} have one seen in three or more photos.',
    noteAround:
      'Every direction from the centre of the object, unrolled: across is the way round (the cameras in the middle), up is from below to above, the dashed line level with the centre. Each cell is coloured by the longest track of the tie points in it; an empty band is a side no photo shows well enough to match, red and amber are sides only one or two photos share. Ground or a base under the object fills the lower half.',
    photos: '{n, plural, one {# photo} other {# photos}}',
    photosPlus: '{n, number}+ photos',
    views: '{n, plural, one {# view} other {# views}}',
    viewsMinimum: '2 (minimum)',
    viewsGood: '3+ (good)',
    camera: 'camera',
    notePhotos:
      'How many photos see each patch of ground, on the surface the tie points give. Where only two photos see it, ' +
      'the dense cloud has one other photo to confirm each depth; where one does, it has none.',
    twoPhotoShare:
      'Of the ground the photos cover, {one, number, ::percent} is seen by one photo, {two, number, ::percent} by two ' +
      'and {more, number, ::percent} by three or more.',
    noteTiePoints:
      'Top-down tie-point density, cells coloured by the longest track in them. Thin (red, amber) regions are where ' +
      'the matching is weakest.',
  },

  decimal3: '{v, number, ::.000}',
  decimal4: '{v, number, ::.0000}',
  // Quality Report ▸ Dense (EvalDenseSection.vue).
  dense: {
    none: 'No depth maps.',
    coverage: 'Per-map coverage',
    maps: '({n, plural, one {# map} other {# maps}})',
    note: 'Sorted lowest coverage first. GSD = median depth ÷ fx; “~” marks an estimate from the middle of the depth range, for depth maps saved without their median.',
    cull: 'Fusion cull breakdown',
    cullNote: 'Why fusion dropped pixels.',
    tile: {
      costMedian: 'Cost median',
      kept: 'Kept',
      mergeCell: 'Merge cell',
      noDepth: 'No depth',
      highCost: 'High cost',
      lowViews: 'Low views',
      lowParallax: 'Low parallax',
      grazing: 'Grazing',
    },
    col: {
      image: 'Image',
      size: 'Size',
      valid: 'Valid %',
      depthMedian: 'Median depth',
      min: 'Min',
      max: 'Max',
      gsd: 'GSD',
    },
    percent: '{v, number, ::.0}%',
    approx: '~{v}',
  },
  // Quality Report ▸ Matching (EvalMatchingSection.vue).
  matching: {
    tile: {
      components: 'Components',
      split: 'graph is split',
      connected: 'connected',
      largest: 'Largest component',
      ofImages: 'of {n, plural, one {# image} other {# images}}',
      isolated: 'Isolated',
      fragile: 'Fragile links',
      bridges: 'bridge edges',
      verified: 'Verified pairs',
      weak: 'Weak pairs',
    },
    col: {
      image: 'Image',
      degree: 'Accepted edges',
      component: 'Component',
    },
    components: 'Components ({n, number})',
    rank: '#{n, number}',
    images: '{n, plural, one {# image} other {# images}}',
    fragile: 'Fragile links ({n, number})',
    pair: '{a} ↔ {b}',
    inliers: '{n, plural, one {# inlier} other {# inliers}}',
    fragileNote: 'A bridge pair failing would split the block — check the weakest ones.',
    noImages: 'No images.',
    note:
      'Click a row or a name to open that image. Sorted weakest-first. An image in a small or non-largest ' +
      'component often cannot register.',
    openList: 'Open match list →',
  },
  // The Quality Report's frame (QualityReportModal.vue).
  hub: {
    title: 'Quality Report',
    section: {
      overview: 'Overview',
      matching: 'Matching',
      sparse: 'Sparse',
      calibration: 'Calibration',
      accuracy: 'Accuracy',
      coverage: 'Coverage',
      dense: 'Dense',
      products: 'Products',
    },
    needs: {
      matching: 'Match the photos first (Reconstruct ▸ Match Features)',
      sparse: 'Build a sparse model first (Reconstruct ▸ Sparse Model)',
      accuracy: 'Needs a sparse model, and GCPs or camera positions to check it against',
      dense: 'Build depth maps first (Reconstruct ▸ Depth Maps)',
      products: 'Build a DEM first (Reconstruct ▸ DEM)',
    },
    exporting: 'Exporting…',
    export: 'Export report',
  },
}
