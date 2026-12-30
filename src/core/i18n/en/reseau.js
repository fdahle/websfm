// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Detect Reseau (components/modals/images/ReseauModal.vue): the reseau crosses of film
// scans, as a per-scan correction, or to stitch scans made in two halves.
export default {
  title: 'Detect Reseau',
  noSensor:
    'No sensor has a scan pixel size. Set the <strong>px size</strong> (mm per pixel) of the film sensor in the sensor table first.',
  busy: 'Wait for the reseau detection to finish',
  sensor: 'Sensor',
  sensorOption: '{label} — {pitch, number, ::.######} mm/px',
  mode: 'Scans',
  whole: 'Whole frames',
  halves: 'Half frames ({n, plural, one {# pair} other {# pairs}})',
  noPairs: "No pairs of scans named …_a and …_b among this camera group's scans",
  spacing: 'Cross spacing',
  filmSize: 'Film size',
  filmSizeValue: '{w, number} × {h, number} mm',
  filmWidth: 'Film width',
  filmHeight: 'Film height',
  arm: 'Cross arm',
  lineWidth: 'Line width',
  hintWhole:
    '{crosses, plural, one {# cross} other {# crosses}} per frame, searched on {scans, plural, one {# scan} other {# scans}}.',
  hintHalves:
    "Each pair is stitched into one frame on the film grid; the lattice's size comes from the halves themselves.",
  removeHalves: 'Remove the halves after stitching',
  status:
    '{kind, select, frame {Frame} other {Scan}} {i, number} of {n, number}{hasName, select, yes { — {name}} other {}}',
  col: {
    frame: 'Frame',
    scan: 'Scan',
    crosses: 'Crosses',
    lattice: 'Lattice',
    shared: 'Shared',
    sharedTip: 'Columns both halves show',
    deformation: 'Deformation',
    deformationPairTip: "Film deformation beyond each half's placement",
    deformationTip: "Film deformation beyond the scan's placement",
    left: 'Left',
    leftTip: "Left after the correction (the crosses' measurement noise)",
    outliers: 'Outliers',
  },
  sum: '{a, number} + {b, number}',
  grid: '{columns, number} × {rows, number}',
  found: '{found, number} / {of, number}',
  pairOf: '{a} / {b}',
  um: '{v, number, ::.0} µm',
  correlation: 'Scene correlation {ncc, number, ::.00}',
  toast: {
    applied: 'Reseau calibration applied',
    appliedDetail: '{usable, number} of {n, plural, one {# scan} other {# scans}} — run Sparse Model again',
    none: 'No reseau found',
    noneDetail: 'Check the spacing, the scan pixel size and the cross size',
    failed: 'Reseau detection failed',
    stitched: '{n, plural, one {Stitched # frame} other {Stitched # frames}}',
    stitchedDetail: 'Detect features and reconstruct the stitched frames',
    noneStitched: 'No frame stitched',
    seeLog: 'See the log',
    stitchFailed: 'Stitching failed',
  },
  reason: {
    sensor: 'Choose a camera group first',
    noImages: 'This camera group has no images',
    noCrosses: 'The grid settings give no crosses: check the spacing and size',
  },
  stitch: 'Stitch',
  detect: 'Detect',
}
