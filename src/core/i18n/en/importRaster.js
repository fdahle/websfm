// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Import Reference Raster (components/modals/import/ImportRasterModal.vue): confirm
// whether a reference raster is a DEM or an orthophoto, and declare its accuracy.
export default {
  title: { accuracy: '{name} — accuracy & datum', confirm: 'Reference raster — confirm type' },
  aria: { accuracy: 'Reference raster accuracy', confirm: 'Import Reference Raster' },
  size: '{w, number} × {h, number} px',
  bands: '{n, plural, one {# band} other {# bands}}',
  noCrs: 'no CRS',
  guessed:
    'Guessed <strong>{kind, select, dem {DEM} other {orthophoto}}</strong>, {confidence, select, high {high} other {low}} confidence:',
  isLabel: 'This raster is',
  dem: 'DEM (elevation)',
  ortho: 'Orthophoto (imagery)',
  hAcc: 'Horizontal accuracy (σ, metres)',
  unknown: 'unknown',
  hAccHint:
    'How well this raster is positioned on the ground. A GCP picked off it gets this and its pixel size combined; left blank, the pixel size alone.',
  vDatum: 'Vertical datum',
  // Which common products use which datum.
  datumHint: {
    ellipsoidal: '{label} — REMA, ArcticDEM, most photogrammetric DSMs',
    geoidEGM2008: '{label} — Copernicus DEM',
    geoidEGM96: '{label} — SRTM',
  },
  unknownWarn:
    '⚠ Ellipsoid vs geoid differs by tens of metres in polar regions. Elevations taken from this raster will carry a standing warning.',
  vAcc: 'Vertical accuracy (σ, metres)',
  vAccPlaceholder: 'e.g. 1 for REMA, 4 for COP30',
  vAccHint:
    "Used as <code>accuracyZ</code> when a GCP's Z is filled from this DEM. Leave blank and the fill action will refuse rather than let a GCP claim survey-grade Z.",
  vOffset: 'Vertical offset (added to every height)',
  asImage: 'This is a source photo, not reference data — import it as an image instead',
  done: 'Done',
  // Why the import took it for a DEM or an orthophoto (core/io/rasterKind.js), one line each.
  reason: {
    float: 'float{bits} sample format, 1 band ⇒ elevation',
    grey: '{bands, plural, one {# band} other {# bands}}, {bits}-bit{tagged, select, yes {, nodata {nodata}} other {}} ⇒ panchromatic or greyscale imagery',
    classicNodata: 'nodata {nodata} (a usual elevation placeholder) ⇒ elevation',
    nodata: 'nodata tag {nodata} present (orthophotos mask with alpha, not nodata) ⇒ elevation',
    nodataOutweighed: 'nodata {nodata} present, but {bands} bands outweigh it',
    bands: '{bands} bands ⇒ imagery',
    vertical: 'VerticalCSTypeGeoKey {key} ⇒ elevation',
    negatives:
      'values {min, number, ::@@@@}…{max, number, ::@@@@} include negatives within the elevation range ⇒ elevation',
    byteRange: 'values {min, number, ::@@@@}…{max, number, ::@@@@} confined to 0–255 ⇒ imagery',
    saturated: 'values saturate at the top of the {bits}-bit range ⇒ imagery',
    plausible:
      'values {min, number, ::@@@@}…{max, number, ::@@@@} sit inside the plausible elevation range ⇒ elevation',
    inconclusive: 'values {min, number, ::@@@@}…{max, number, ::@@@@} are inconclusive',
    nameDem: 'file name "{name}" reads as elevation',
    nameOrtho: 'file name "{name}" reads as imagery',
    default: 'no decisive signal, so elevation (the usual case for a 1-band 16-bit raster)',
  },
}
