// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// GCPs and markers in the views: the Points toolbox over a photo or the map
// (components/viewers/GcpToolbar.vue).
export default {
  toolbox: {
    title: 'Points',
    close: 'Exit point editing',
    // What a click does now. `name` is the selected point's.
    markImage: 'Click the photo to mark “{name}”',
    placeGround: 'Click the {where, select, raster {raster} other {map}} to place “{name}”',
    addImage: 'Click the photo to add a new {role, select, marker {marker} other {control point}}',
    addGround: 'Click the {where, select, raster {raster} other {map}} to add a new control point',
    newControl: '＋ New control',
    newControlTip: 'A surveyed point that constrains georeferencing',
    newMarker: '＋ New marker',
    newMarkerTip: 'A scale-bar endpoint: image marks, no surveyed position',
    // Group headers of the list, by role.
    group: {
      control: 'Control ({n, number})',
      check: 'Checkpoints ({n, number})',
      marker: 'Markers ({n, number})',
    },
    markedImage: 'Marked on this photo',
    unmarkedImage: 'Not marked on this photo',
    placed: 'Has a ground position',
    unplaced: 'No ground position yet',
    disabled: '“{name}” is disabled: it is not used',
    delete: 'Delete this point',
    empty: 'No points yet. Click to add one.',
    markersHidden:
      '{n, plural, one {# marker is} other {# markers are}} not listed: a marker has no ground position. ' +
      'Mark {n, plural, one {it} other {them}} on a photo.',
  },
  // The Control & Markers table (components/controls/GcpTable.vue).
  table: {
    addControl: '+ Add control',
    addControlTip: 'A surveyed point that constrains georeferencing',
    addMarker: '+ Add marker',
    addMarkerTip: 'A scale-bar endpoint: image marks, no surveyed position',
    fillZ: 'Fill Z from reference DEM',
    fillZTip: 'Set Z (and its accuracy) from the imported reference DEM for every GCP that has no elevation yet',
    checkZ: 'Check Z',
    checkZTip: 'Report reference-DEM minus GCP elevation for every GCP — non-destructive',
    convert: 'Convert heights',
    convertTip:
      "Convert every GCP's Z to this vertical datum: ellipsoidal and EGM96/EGM2008 heights convert, others are skipped",
    convertChoose: 'Choose a height system from the list',
    convertTo: 'Convert heights to…',
    name: 'Name',
    role: 'Role',
    roleTip: 'Controls constrain the solution; checkpoints only measure independent accuracy',
    roles: { control: 'Control', check: 'Check', marker: 'Marker' },
    axisAccuracy: '{axis} accuracy',
    axisAccuracyTip: '{axis}-axis ground accuracy in {crs} units',
    imageSigma: 'Default image {axis} σ (px)',
    imageSigmaTip: 'Default {axis} accuracy for newly marked image observations',
    observations: 'Observations',
    observationsTip: 'Number of images this GCP is marked in — needs ≥2 to be used',
    residual: 'Residual (CRS)',
    residualTip: 'Fitted-vs-surveyed position residual, in CRS units',
    reproj: 'Reproj (px)',
    reprojMeanTip: "Mean reprojection error across this GCP's marked observations",
    reprojTip: 'Reprojection error of this mark',
    marker: 'no surveyed position',
    markerTip: 'A marker has no surveyed position — it exists to give a scale bar a reproducible endpoint',
    needsTwo: 'Needs ≥2 marked images to be usable',
    showMarks: 'Show marked images and their accuracy',
    mahalanobis: 'Mahalanobis residual {sigma, number, ::.00}σ',
    remove: 'Remove point',
    markedImage: 'Marked image',
    markSigma: 'Image {axis} σ (px)',
    markSigmaTip: 'Per-observation {axis} marking accuracy (1σ pixels)',
    notLoaded: '{name} — not loaded yet',
    photoNotLoaded: 'This photo is not loaded yet',
    empty:
      'No ground control points — click "{control}" or "{marker}" above, or import a GCP file. Mark image positions by right-clicking in an image tab.',
    awaitGeoreference:
      'Three or more GCPs can be used, but the model is not georeferenced with them: run Georeference ' +
      '(Adjust with GCPs, to let the cameras and lens follow them).',
    georeference: 'Georeference…',
    status: 'Status',
    statusTip: 'What the point still needs before it is used: X, Y and Z, an accuracy, and marks in two photos',
    datum: 'Height datum',
    datumTip:
      'What the Z values are measured from. RTK and GNSS receivers give ellipsoidal heights unless set to a ' +
      'geoid model; heights "above sea level" from a survey sheet or a national grid are Other geoid / national. ' +
      'It does not change the numbers or stop the point being used; it lets heights from different sources be ' +
      'converted (Convert heights to…).',
    accuracy: 'Accuracy',
    accuracyTip:
      'How well the coordinates are known, as σ in X/Y and Z: the method you measured them with. It sets X, Y and ' +
      'Z accuracy (type them for other values). Without one the point does not constrain the georeference.',
    summary: '{ready, number} of {control, plural, one {# control point} other {# control points}} can be used.',
    summaryFirst: '“{name}”: {needs}{more, plural, =0 {} other { (# more not ready)}}.',
    needThree: 'The georeference needs three.',
    estimateTip:
      'Greyed: where the georeferenced model puts this point, to help you find it. Type the surveyed value; ' +
      'until then the point is not used as control.',
    customTip: 'Shown when the accuracy was typed: type σ X/Y/Z to change it',
  },
  // The GCP view (components/viewers/ViewerGcp.vue): a square per photo around the mark.
  view: {
    fallbackName: 'GCP',
    coords: 'X {x} · Y {y}',
    coordsZ: 'X {x} · Y {y} · Z {z}',
    noCoords: 'no coordinates',
    estimate: 'the model puts it at ≈ X {x} · Y {y} · Z {z}',
    photos: '{n, plural, one {# photo} other {# photos}}',
    notLoaded: '+{n, number} not loaded',
    notLoadedTip: '{n, plural, one {# mark is} other {# marks are}} on photos that are not in the project (yet)',
    acceptAll: 'Accept {n, plural, one {# detection} other {# detections}}',
    acceptAllTip: 'Keep every mark Detect targets placed here as yours; remove the bad ones first ({key})',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    open: 'Open {name}',
    detected: 'detected {score, number, ::.00}',
    detectedTip: 'Placed by Detect targets (score); drag it if it is off, then it counts as yours',
    reproj: '{px, number, ::.0} px',
    reprojTip: 'Reprojection error',
    accept: 'Accept the detected mark in {name}: it counts as yours ({key} on the highlighted one)',
    remove: 'Remove the mark in {name}',
    removeKey: 'Remove the mark in {name} ({key} on the highlighted one)',
    dragTip: 'Drag to move the mark',
    empty: 'This GCP has no marks on the photos yet. Mark it in a photo (Edit GCPs, or right-click a photo).',
    // The likely places: photos with no mark of this GCP, where the model puts it.
    likely: 'Likely in {n, plural, one {# more photo} other {# more photos}}',
    fromMarks: 'from its {n, plural, one {# mark} other {# marks}}',
    fromMarksRejected: 'from {used, number} of its {n, number} marks; {rejected, number} disagree with the rest',
    fromCoordinates: 'from its coordinates through the georeference',
    likelyHint: 'Click where the point is, or drag the crosshair onto it, to mark it there.',
    likelyNone:
      '{why, select, oneMark {Mark it in one more photo, and the photos it is likely in show here.} noModel {Run Sparse Model, and the photos it is likely in show here.} other {}}',
    likelyTip: 'Where the model puts the point in {name}. Click it where the point is, or drag the crosshair',
    place: 'Mark it here: at the crosshair ({key} on the highlighted one)',
    dismiss: 'Not in this photo: hide it ({key} on the highlighted one)',
    showMore: 'Show {n, plural, one {# more} other {# more}}',
  },
  // What a point still needs before it is used (core/gcpReadiness.js).
  need: {
    xy: 'no X/Y',
    z: 'no Z',
    accuracy: 'no accuracy (σ)',
    marks: 'marked in {n, number} of 2 photos',
  },
  status: {
    ready: { control: '✓ used', check: '✓ measured', marker: '✓ marked' },
    oneMark: '◑ holds its photo · mark a second for Georeference',
    oneMarkTip:
      'Marked in one photo: Sparse Model and Adjust with GCPs hold that photo to it. ' +
      'Georeference fits only points marked in two or more photos.',
    off: 'disabled',
  },
  datum: {
    unknown: 'Not set',
    ellipsoidal: 'Ellipsoidal (WGS 84)',
    geoidEGM2008: 'Geoid EGM2008',
    geoidEGM96: 'Geoid EGM96',
    orthometric: 'Other geoid / national',
    local: 'Local',
  },
  accuracy: {
    'unknown': 'Not set',
    'rtk-fixed': 'RTK fixed',
    'rtk-float': 'RTK float',
    'total-station': 'Total station',
    'map-picked': 'Picked off a map or orthophoto',
    'custom': 'Custom',
    'withValues': '{name} · {xy, number} / {z, number} m',
  },
  sidebar: {
    notReady: 'Not used yet: {needs}. Fill them in View ▸ Control & Markers.',
  },
}
