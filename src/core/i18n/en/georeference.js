// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Reconstruct ▸ Georeference… (components/modals/georef/GeoreferenceModal.vue) and its
// effects (core/stepEffects/georeference.js, core/stepEffects/demHold.js).
export default {
  title: 'Georeference',
  source: {
    title: 'Source',
    crs: 'Coordinate system',
    crsHint: 'The model is fitted into this CRS. Change it in Project Settings.',
    crsNamed: '{crs} · {name}',
    notSet: 'Not set',
    control: 'Control',
    controlCount:
      '{gcps, plural, one {# GCP} other {# GCPs}} ready · ' +
      '{poses, plural, one {# camera position} other {# camera positions}}',
  },
  method: 'Method',
  // The method cards.
  card: {
    adjust: {
      label: 'Adjust with GCPs',
      blurb: 'Rebuild with the GCPs in the bundle adjustment. Best after adding control.',
    },
    dem: {
      label: 'Hold to a reference DEM',
      blurb: 'Rebuild with the tie points held to a DEM, so the block cannot bend.',
    },
    transform: {
      label: 'Transform only',
      blurb: 'Fit scale, rotation and shift. Cameras and points keep their shape.',
    },
  },
  // Why a method cannot run: the disabled cards' tooltips and the warning.
  reason: {
    degrees: 'The project CRS is in degrees: choose a projected CRS in Project Settings.',
    match: 'Match features first.',
    adjust: 'Needs three GCPs with X, Y, Z and an accuracy, each marked in two aligned photos.',
    adjustFirst:
      'Needs three GCPs with X, Y, Z and an accuracy, each marked in two aligned photos. ' +
      '“{name}”: {needs}{more, plural, =0 {} other { (# more not ready)}}.',
    frame: 'Needs three or more GCPs or camera positions to place the model on the reference DEM.',
    transform:
      'Needs a sparse model with three GCPs marked in two aligned photos each, or three aligned camera positions.',
  },
  step: {
    adjust: 'Adjust and fit',
    fit: 'Fit',
    reference: 'Reference DEM',
    stable: 'Stable ground',
  },
  // The fit step's effect for Adjust with GCPs and Transform only.
  fit: {
    projectCrs: 'the project CRS',
    adjust:
      'Build Sparse Model opens next and rebuilds the model with {gcps, plural, one {# GCP} other {# GCPs}} ' +
      'held in the bundle adjustment, so cameras and points move to agree with them; then the model is fitted ' +
      'into {into}.',
    transform:
      'Scale, rotation and shift that carry the model into {into}, fitted to ' +
      '{from, select, gcps {the GCPs} other {the aligned camera positions}}. Cameras and points keep their ' +
      'shape; nothing is rebuilt.',
  },
  // Hold to a reference DEM.
  hold: {
    reference: 'Reference DEM',
    noneImported: 'None imported',
    noReference: 'Import a reference DEM (Import ▸ Reference DEM / Ortho), or fetch the Copernicus DEM below',
    fetchHint: 'Or fetch the free global Copernicus DEM (from TanDEM-X) around the camera positions and GCPs.',
    fetching: 'Fetching…',
    fetchingCop: 'Fetching the Copernicus DEM…',
    copernicus: 'Copernicus DEM (30 m)',
    noPlaces: 'Needs camera positions or GCPs to know where to fetch.',
    sigma: 'Height uncertainty (m)',
    stable: 'Stable ground',
    everywhere: 'Everywhere',
    named: '"{name}"',
    theReference: 'the reference DEM',
    effect: {
      reference:
        'Each tie point seen in three or more photos is held to the height of {ref} there, ± {sigma, number} m' +
        '{why, select, declared {, its declared vertical accuracy} none {; it declares no vertical accuracy} other {}} ' +
        '(or the DEM’s own disagreement with the photos, where larger), along the vertical only: the photos keep ' +
        'where it lies. Up to {anchors, number} tie points spread over the block, in {rounds, number} rounds, with ' +
        'the focal length and distortion re-estimated; ' +
        '{byGcps, select, true {the {gcps, number} GCPs place the model on it.} other {the ' +
        '{poses, plural, one {# camera position} other {# camera positions}} place the model on it, its height set ' +
        'between them and the DEM by their accuracies.}}',
      stableIn: 'Only tie points inside "{name}" are held: ground that changed stays free.',
      stableAll:
        'Tie points anywhere on {ref} are held, except those far from its height. Ground that changed since ' +
        '(ice, pits, new buildings) is better left out with a layer of stable ground.',
    },
    blocked: {
      noReference: 'Import a reference DEM (Import ▸ Reference DEM / Ortho), or fetch the Copernicus DEM.',
      sigma: 'The height uncertainty must be above 0.',
    },
  },
  replaces:
    'The adjusted sparse model replaces the current one. Depth maps, the computed dense model, DEM, orthophoto and ' +
    'mesh will need to be rebuilt.',
  run: { transform: 'Georeference', adjust: 'Continue to adjustment…' },
}
