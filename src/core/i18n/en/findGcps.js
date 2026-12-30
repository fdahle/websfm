// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Find GCPs (components/modals/georef/FindGcpsModal.vue) and the effects of its steps
// (core/stepEffects/findGcps.js).
export default {
  title: 'Find GCPs',
  intro:
    'Match the orthophoto to a georeferenced reference, then review the sparse tracks found next to the matches. Only the candidates you select are added as control.',
  notReady: {
    ortho: 'Build an orthophoto first: Find GCPs matches it to the reference.',
    sparse: 'Find GCPs needs a sparse model.',
    stale: 'The orthophoto is out of date with the model: rebuild it.',
    reference: 'Choose a reference orthophoto with a resolved CRS: import one, or fetch Sentinel-2.',
  },
  wait: 'Wait for Find GCPs to finish',
  terrainNoImage: 'Terrain matching uses a reference DEM, not an image',
  reference: {
    label: 'Reference orthophoto',
    choose: 'Choose a reference from the list',
    select: 'Select a reference',
    sentinel2: 'Sentinel-2…',
    hint: 'A georeferenced raster of the same ground: an imported satellite image or older orthophoto, or a Sentinel-2 image of the search area fetched online.',
  },
  searchArea: 'Search area',
  computeFootprints: 'Compute footprints…',
  step: { match: 'Match', pick: 'Pick candidates', review: 'Review', heights: 'Heights' },
  matcher: {
    label: 'Coarse matcher',
    auto: 'Auto (SuperPoint if installed, else DISK)',
    disk: 'DISK + LightGlue',
    superpoint: 'SuperPoint + LightGlue',
    sift: 'SIFT',
    terrain: 'Terrain (reference DEM, ICP)',
  },
  referenceDem: 'Reference DEM',
  chooseDem: 'Choose DEM',
  band: { label: 'Reference band', rgb: 'Mean of bands 1–3 (RGB)', n: 'Band {n}' },
  candidates: 'Candidates',
  stable: { label: 'Stable ground', anywhere: 'Anywhere' },
  busy: 'Matching the reference… Closing this dialog discards the results.',
  projectOrtho: 'Project orthophoto',
  referenceCaption: 'Reference',
  selectConfident: 'Select confidence ≥ 50 %',
  selectNone: 'Select none',
  noneSelected: 'No candidates are selected',
  selectRow: 'Select candidate {n}',
  previous: 'Previous candidate',
  next: 'Next candidate',
  candidate: 'Candidate {n}',
  where: '{confidence, number} % confidence · E {x, number, ::.000} · N {y, number, ::.000} ({crs})',
  selected: 'Selected',
  closeup: { local: 'Project close-up', reference: 'Reference close-up', aria: 'Candidate close-up' },
  acceptHint:
    "Accept only a candidate that shows the same stable feature in both close-ups: change since the reference and relief make false matches. σ XY comes from the reference's pixel size; edit it if you know better.",
  role: { label: 'Role', control: 'Control point', check: 'Checkpoint', controlShort: 'Control' },
  height: 'Height',
  sigma: 'σ {axis} (1σ)',
  verticalDatum: 'Vertical datum',
  unknown: 'Unknown',
  projectUnits: 'project units',
  fill: 'Fill selected heights',
  chooseDemFirst: 'Choose a DEM first',
  selectFirst: 'Select candidates in the table first',
  invalid: 'Enter a finite height and positive accuracies, or leave unknown values blank.',
  invalidTitle: 'A selected candidate has an invalid height or accuracy: correct it in the table',
  chooseDemToFit: 'Choose the reference DEM to fit the sparse cloud to',
  find: 'Find candidates',
  findAgain: 'Find again',
  add: 'Add {n, plural, one {# candidate} other {# candidates}}',
  column: {
    confidence: 'Confidence',
    residual: 'Residual (px)',
    sigmaXY: 'σ XY',
    photos: 'Photos',
    role: 'Role',
    height: 'Height',
  },
  stat: {
    icpRms: 'ICP RMS',
    inRange: 'Tie points in range',
    matches: 'Verified matches',
    fineTiles: 'Fine tiles',
    fineHint: 'p95 {p95, number, ::.00} working px',
    coarseOnly: 'coarse alignment only',
    candidates: 'Candidates',
    covered: 'Block covered',
    cells: 'cells',
    hull: 'hull {pct, number} %',
  },
  note: {
    searched:
      'Searched around {source, select, manual {the polygons of "{name}"} ortho {the georeferenced orthophoto} footprints {the photos\' footprints} other {the photos\' GPS positions}}.',
    noFine: 'No fine tile aligned.',
    offStable: '{n, plural, one {# match} other {# matches}} off the stable ground of "{name}" left out.',
    keptOff:
      '{n, plural, one {# candidate} other {# candidates}} off the stable ground kept, in parts of the block with none on it: check them for change since the reference.',
    none: 'No nearby sparse tracks were suitable; try another reference band or mark control manually.',
    gaps: "No candidate in {n, number} of the block's {parts, number} parts: the block may tilt or bend there. Mark GCPs there by hand.",
    widened:
      '{n, plural, one {# candidate comes} other {# candidates come}} from a second, wider search in parts the first left empty.',
  },
  filled:
    'Filled {n, plural, one {# height} other {# heights}}. Points outside the DEM, on nodata, or without declared DEM accuracy were left unchanged.',
  added:
    'Added {n, plural, one {# point} other {# points}}. Checkpoints are excluded from fitting; incomplete control points still need elevation and accuracy before use.',
  // The steps' short facts (core/stepEffects/findGcps.js findGcpsShorts): a few words.
  short: {
    matcher: { auto: 'Auto', disk: 'DISK', superpoint: 'SuperPoint', sift: 'SIFT', terrain: 'terrain fit' },
    pick: 'up to {n, number}',
    reviewFirst: 'after the run',
    review: '{selected, number} of {total, number} chosen',
    noneFound: 'none found',
    heightsFirst: 'after the run',
    noneChosen: 'none chosen',
    allHaveHeight: 'all have heights',
    someLack: '{n, number} without height',
  },
  effect: {
    matcher: {
      auto: 'DISK + LightGlue (SuperPoint + LightGlue when its weights are installed)',
      disk: 'DISK + LightGlue',
      superpoint: 'SuperPoint + LightGlue',
      sift: 'SIFT',
    },
    terrainArea:
      "Terrain starts from the orthophoto's georeference, GPS or vertical photos' footprints; the search area is not used.",
    terrain:
      "The sparse cloud's {n, number} points are fitted to \"{dem}\" by ICP with scale, in four passes from 600 m to 60 m, starting from the orthophoto's georeference, GPS or vertical photos' footprints.",
    chooseDem: "Choose the reference DEM to fit the sparse cloud's {n, number} points to.",
    chooseReference: 'Choose a reference orthophoto to match the orthophoto to.',
    bandMean: ' (mean of bands 1–3)',
    band: ' (band {n})',
    match:
      '{matcher} matches the orthophoto to "{reference}"{band}: first {sift, select, yes {a 1,536-pixel look at both} other {both at the same ground resolution}}, then up to 6 × 6 tiles at the coarser of the two resolutions.',
    pick:
      'Up to {n, plural, one {# sparse track} other {# sparse tracks}} seen in two or more photos, ' +
      "{terrain, select, yes {each within three times the fit's RMS of the DEM} other {each next to a verified match}}, " +
      'spread over a {g, number} × {g, number} grid of the block{stable}',
    pickStable: '; only inside the {n, plural, one {# polygon} other {# polygons}} of "{name}".',
    pickAnywhere: '; anywhere.',
    reviewFirst: 'Find candidates first; they are listed here to check one by one.',
    heightsFirst: 'After review, fill the selected candidates’ heights from a reference DEM or type them in.',
    noneFound: 'No candidates were found.',
    noneToFill: 'No candidates to fill.',
    review:
      '{selected, number} of {total, plural, one {# candidate} other {# candidates}} selected: {control, number} control, {check, plural, one {# checkpoint} other {# checkpoints}}. Only selected rows are added.',
    selectToFill: 'Select candidates to fill their heights.',
    oneHasHeight: 'The selected candidate has a height.',
    allHaveHeight: 'All {n, number} selected have a height.',
    someLack:
      '{without, number} of the {selected, number} selected have no height; without one a candidate cannot constrain the adjustment.',
    area: {
      manual:
        'The reference is searched within the {n, plural, one {# polygon} other {# polygons}} of "{name}", padded by a quarter.',
      ortho: "The reference is searched around the georeferenced orthophoto's footprint.",
      footprints:
        'The reference is searched around the footprints of {n, plural, one {# photo} other {# photos}}, padded by a quarter.',
      gps: "The reference is searched around the GPS positions of {n, plural, one {# photo} other {# photos}}, padded by half their spread. The photos' footprints would give a tighter area, and the matcher their rotation.",
      poses:
        'Nothing yet says where the photos are, so the whole reference is searched. Compute the footprints from the {n, plural, one {# camera pose} other {# camera poses}}, or mark the area on a map.',
      nothing:
        'Nothing says where the photos are, so the whole reference is searched. Mark the area on a map, or import a polygon layer (GeoJSON) around them and choose it as the search area.',
    },
  },
}
