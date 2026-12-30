// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Import ▸ GCP File (components/modals/import/GcpImportModal.vue): ground control from
// a delimited text file or GeoJSON points.
export default {
  title: 'Import Ground Control Points',
  aria: 'Import GCPs',
  uncertainty: 'Ground-coordinate uncertainty',
  preset: 'Method / preset',
  accuracy: '{axis} accuracy',
  represent: 'Values represent',
  convention: {
    '1sigma': '1σ',
    '2sigma': '2σ',
    '95': '95% per axis',
    'hrms': 'HRMS / VRMS',
    'cep95': 'CEP95 / 95% Z',
  },
  accuracyUnit: 'Accuracy unit',
  unit: { metres: 'Metres', project: 'Project CRS units', source: 'Source CRS units' },
  heightUnit: 'Height unit',
  height: { crs: "As the CRS's X and Y", m: 'Metres', ft: 'Feet', ftUS: 'US survey feet' },
  datum: 'Height datum',
  imageSigma: 'Default image X/Y σ (px)',
  help: 'Used when a row has no mapped accuracy value. “Not set” imports the points for reporting but does not let them constrain the solution.',
  sourceCrs: 'Source CRS of these coordinates',
  preview: 'Preview',
  name: 'Name',
  role: {
    name: 'Name / ID',
    image: 'Image name',
    px: 'Pixel X',
    py: 'Pixel Y',
    role: 'Control / check',
    accuracy: '{axis} accuracy (σ)',
    accuracyXY: 'Horizontal accuracy',
    accuracyImg: 'Image {axis} accuracy (px)',
    correlation: '{axes} correlation (ρ)',
  },
  reason: {
    accuracies: 'Accuracies must be numbers above 0 (ground accuracy: all three, or leave all three empty)',
    name: 'Choose the column with the point names',
    xy: 'Choose the X and Y columns, or the image and pixel columns for marks only',
    none: 'No points were found in the file',
  },
  summary: {
    name: 'Assign a <strong>Name / ID</strong> column.',
    xy: 'Assign <strong>Abs {x}</strong> and <strong>Abs {y}</strong> columns, or image name and pixel columns.',
    accuracy: 'Accuracy values must be greater than zero.',
    marks:
      '{obs, plural, one {# image observation} other {# image observations}} of {n, plural, one {# point} other {# points}}, no ground coordinates: {parts}',
    joining: '{n, number} added to points already in the project',
    markers: '{n, number} new as markers (not used as control until coordinates are added)',
    gcps: '{n, plural, one {# GCP} other {# GCPs}}{obs, plural, =0 {} one {, # image observation} other {, # image observations}}{skipped, plural, =0 {} one { · # row skipped} other { · # rows skipped}}',
  },
  run: 'Import GCPs',
}
