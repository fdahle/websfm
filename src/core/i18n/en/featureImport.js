// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Import ▸ Keypoints or Matches (components/modals/import/FeatureImportModal.vue).
export default {
  title: 'Import Keypoints & Matches',
  reading: 'Reading {name}…',
  stat: { keypointImages: 'images with keypoints', keypoints: 'keypoints', pairs: 'image pairs', matches: 'matches' },
  // A count in one of the four boxes, in the user's number format.
  count: '{n, number}',
  legend: 'Import',
  keypoints: 'Keypoints ({n, plural, one {# image} other {# images}})',
  replaced:
    '{n, plural, one {# image already has keypoints: they are replaced, and the matches of that image are removed.} other {# images already have keypoints: they are replaced, and the matches of those images are removed.}}',
  noDescriptors:
    'The files carry no descriptors, so Match Features cannot match these images: import their matches too.',
  matches: 'Matches ({n, plural, one {# pair} other {# pairs}})',
  onExisting: '{n, plural, one {# pair refers} other {# pairs refer}} to keypoints already in the project.',
  verify: 'Verify geometrically, as Match Features does',
  verifyTitle: 'F-RANSAC and the acceptance rules of Match Features, at their defaults',
  replace: 'Replace pairs already matched',
  replaceTitle: 'A pair the project already has keeps its matches unless this is on',
  unverified: 'Every match is taken as correct: use this only for matches another tool has already verified.',
  progress: 'Verifying pair {done, number} of {total, number}…',
  importing: 'Importing…',
  run: 'Import selected',
  reason: {
    noMatches: 'The files hold no matches for images in this project',
    needKeypoints: 'Import the keypoints too: these matches refer to them',
    noKeypoints: 'The files hold no keypoints for images in this project',
    busy: 'Wait for the import to finish',
    reading: 'Still reading the files',
    nothing: 'Choose something to import',
  },
}
