// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Detect Fiducials (components/modals/images/FiducialDetectModal.vue) and its step
// effects (core/stepEffects/fiducialDetect.js).
export default {
  title: 'Detect Fiducials',
  percent: '{v, number, ::percent}',
  noImages: 'No images are assigned to this film sensor.',
  family: {
    label: 'Detection type',
    generic: { label: 'Generic', blurb: 'Dot, cross or ring' },
    rightAngle: { label: 'Right angle', blurb: 'L-shaped corner' },
    cut45: { label: '45° cut', blurb: 'Diagonal notch' },
    frame: { label: 'Frame', blurb: 'Film edge corner' },
  },
  hint: {
    generic:
      'Finds dots, crosses, rings and rings with a cross automatically: marks that look the same turned a ' +
      'quarter turn, on plain film, checked against the rest of the flight. Start here.',
    rightAngle: 'Two strokes meeting at a right angle, as on corner-notch cameras. All four orientations are tried.',
    cut45: 'A 45° diagonal across the corner with a small offset dot.',
    frame:
      'No mark template at all: the corner of the detected film frame is measured directly. For scans whose marks ' +
      'are missing, cropped or unreadable.',
  },
  step: {
    search: 'Search the film frame',
    match: 'Match the template',
    store: 'Store the marks',
  },
  field: {
    positions: { label: 'Fiducial positions', hint: 'Where marks are expected relative to the detected film frame.' },
    tolerance: 'Tolerance',
    polarity: {
      label: 'Polarity',
      hint: 'Whether marks are darker or lighter than the surrounding film. Auto tries both.',
    },
    overwrite: 'Overwrite existing detections',
    masks: {
      label: 'Generate background masks',
      hint: 'Masks the scanner background outside the film frame, merging with an existing mask unless overwrite is enabled.',
    },
  },
  positions: { corners: 'Corners', sides: 'Sides', both: 'Corners and sides' },
  polarity: { auto: 'Auto', dark: 'Dark marks', light: 'Light marks' },
  slot: {
    cornerTl: 'Top-left corner',
    cornerTr: 'Top-right corner',
    cornerBr: 'Bottom-right corner',
    cornerBl: 'Bottom-left corner',
    sideTop: 'Top edge',
    sideRight: 'Right edge',
    sideBottom: 'Bottom edge',
    sideLeft: 'Left edge',
  },
  reason: {
    missingSlot: 'Nothing found here',
    weakPeak: 'Match too weak',
    twoPeaks: 'Two similar candidates',
    frameUncertain: 'Film frame uncertain',
    batchOutlier: 'Disagrees with the batch',
    shapeInconsistent: 'Breaks the layout symmetry',
  },
  column: {
    image: 'Image',
    found: 'Found',
    review: 'Review',
    confidence: 'Confidence',
    frame: 'Frame',
    position: 'Position',
    reason: 'Reason',
  },
  results: {
    title: 'Results',
    accepted: 'Marks accepted',
    existed: '{n, number} existed before this run',
    complete: 'Images complete',
    review: 'Need review',
    notStored: 'Waiting for review',
    masks: 'Masks generated',
    empty: 'No images were searched.',
  },
  review: {
    title: 'Needs review',
    hint: 'Uncertain candidates wait here, also after you close this dialog, and become marks only once you accept them.',
    accept: 'Accept',
    reject: 'Reject',
    minConfidence: 'Confidence at least',
    acceptAll: 'Accept all ({n, number})',
    noneAbove: 'No mark waiting here reaches {pct, number} %: lower the confidence',
    cannotAccept:
      'Nothing was measured here: open the image, right-click the centre of the mark and choose Mark fiducial…',
  },
  progress: 'Detecting {done, number} / {total, number}…',
  disabled: {
    running: 'Wait for the detection to finish',
    noImages: 'This camera group has no images',
  },
  cancelTitle: 'Stop detecting and close; nothing from this run is stored',
  done: 'Done',
  run: 'Detect Fiducials',
  running: 'Detecting…',
  effect: {
    where: {
      corners: 'the four corners',
      sides: 'the four edge midpoints',
      both: 'the corners and edge midpoints',
    },
    search: {
      generic:
        '{images, plural, one {# image is} other {# images are}} searched at {where} of the film frame, for marks ' +
        'that look the same turned a quarter turn (dots, crosses, rings) on plain film; the flight then fits every ' +
        'scan to its common layout and finds the marks a scan missed.',
      other:
        '{images, plural, one {# image is} other {# images are}} searched at {where} of the film frame; at ' +
        '{tolerance, number} % tolerance, the higher the more weak candidates go to review instead of being dropped.',
    },
    match: {
      frame: 'Not used: the Frame type measures the film corner, not a mark.',
      generic:
        'Each slot is matched with its mark as the flight shows it, learned from the scans; light and dark marks alike.',
      auto: 'Polarity: dark and light marks are both tried.',
      dark: 'Polarity: marks darker than the film.',
      light: 'Polarity: marks lighter than the film.',
    },
    store: {
      keep: 'Existing accepted detections are kept.',
      keepMask: 'Existing accepted detections are kept; a background mask outside the film frame is added.',
      replace: 'Existing detections are replaced.',
      replaceMask: 'Existing detections are replaced; a background mask outside the film frame is added.',
    },
  },
  short: {
    noImages: 'no images',
    search: '{images, plural, one {# image} other {# images}} · {where}',
    where: { corners: 'corners', sides: 'edge midpoints', both: 'corners + edges' },
    match: {
      frame: 'film corner',
      generic: 'learned per flight',
      auto: 'auto marks',
      dark: 'dark marks',
      light: 'light marks',
    },
    store: {
      keep: 'keep accepted',
      keepMask: 'keep accepted · mask',
      replace: 'replace',
      replaceMask: 'replace · mask',
    },
  },
}
