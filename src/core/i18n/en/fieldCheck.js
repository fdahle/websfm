// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Reconstruct ▸ Field Check (components/modals/pipeline/FieldCheckModal.vue).
export default {
  title: 'Field Check',
  subtitle: '{n, plural, one {# photo} other {# photos}}',
  intro:
    'A quick check on site, before you leave, that the photos align and cover the area, so a gap shows while you can still take more. It works offline.',
  step: {
    quality: 'Image quality',
    align: 'Quick alignment',
    coverage: 'Coverage map',
  },
  field: {
    imageQuality: 'Flag blurry photos and near-duplicates',
  },
  effect: {
    quality:
      'Scores {n, plural, one {# photo} other {# photos}} for sharpness and near-duplicates and groups the flagged ones; no photo is removed.',
    qualityDone:
      'All {photos, plural, one {# photo is} other {# photos are}} scored already: the flagged ones are grouped.',
    qualityOff: 'Off: the photos are not scored.',
    align:
      'Detects and matches features and builds a sparse model of {photos, plural, one {# photo} other {# photos}} at the Low presets. Keypoints, matches or a model still valid are kept.',
    coverage: 'Opens the Quality Report on the coverage map when the model is built: how many photos see each spot.',
  },
  short: {
    quality: '{n, plural, one {# photo} other {# photos}} to score',
    qualityDone: 'all scored',
    off: 'off',
    align: 'Low · {photos, plural, one {# photo} other {# photos}}',
    coverage: 'at the end',
  },
  later:
    'The keypoints, matches and model are quick ones: at the office, run Detect Features, Match Features and Sparse Model again at your usual settings.',
  openBuilder: 'Open in Workflow Builder',
  busy: 'Wait for the run to finish',
  cancel: 'Cancel',
  run: 'Run',
}
