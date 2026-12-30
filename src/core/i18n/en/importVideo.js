// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Import Video (components/modals/import/ImportVideoModal.vue): which frames of a
// video become images.
export default {
  title: 'Import Video',
  mode: { auto: 'Automatic', interval: 'Fixed interval' },
  unit: { seconds: 'seconds', frames: 'frames' },
  format: { jpeg: 'JPEG', png: 'PNG (lossless)' },
  field: {
    every: 'Every',
    overlap: 'Overlap',
    maxFrames: 'Max frames',
    minSharpness: 'Blurry below',
    jpegQuality: 'JPEG quality',
    maxDim: 'Max size',
    mode: 'Frame selection',
    format: 'Format',
  },
  minutes: '{m, number}:{s} min',
  seconds: '{s, number, ::.0} s',
  info: '{w, number} × {h, number} · {time} · {fps, select, none {frame rate unknown} other {{fps} fps}}',
  scanning: 'Scanning the video… {done, number} / {total, number}',
  scanFirst: 'Scan the video to plan the frames.',
  planAuto:
    '{n, plural, one {# frame} other {# frames}}, {capped, select, yes {spaced for ~{overlap, number} % overlap to stay within {max, number}} other {~{overlap, number} % overlap}}',
  planInterval: '{n, plural, one {# frame} other {# frames}}, every {avg, number, ::.00} s on average',
  note: {
    blurry: '{pct, number} % of the scanned moments are blurry; the sharpest nearby frame is used instead.',
    blurryKept:
      '{n, plural, one {# blurry frame} other {# blurry frames}} kept where there was no sharp one, so the sequence stays connected.',
    gaps: "{n, plural, one {# place} other {# places}} where the view moved more than a frame's spacing between two scanned moments (fast motion or a cut).",
    still: 'The camera hardly moves in this video. A reconstruction needs viewpoints that move around the subject.',
  },
  opening: 'Opening the video…',
  waitScan: 'Wait for the scan to finish',
  noFrames: 'No frames planned',
  cannotRead:
    'This video cannot be read here: {error}. Chrome and Edge play MP4 (H.264, AV1) and WebM (VP8, VP9, AV1); Firefox the same (H.264 through the system); Safari MP4/MOV (H.264, HEVC) and WebM. Convert the video to an H.264 MP4 and try again.',
  frames: 'Frames',
  hint: {
    auto: 'Spaces the frames by how far the view moves and keeps the sharpest frame in each step: a pause gives one frame, a fast pan many.',
    interval: 'Takes a frame at a fixed time step, whatever the camera does.',
    every: 'Frames at 0, then every step after it.',
    overlap: 'How much of the view consecutive frames share. Higher = more, closer frames.',
    maxFrames: 'The spacing widens until the frames fit.',
    minSharpness: 'Frames less sharp than this are avoided; 0 keeps every frame eligible.',
    format:
      'JPEG at high quality is the usual choice; PNG keeps every pixel of the decoded frame but is several times larger.',
    maxDim: "Long side of the saved frames; 0 = the video's own size.",
  },
  fpsUnknown: 'Frame rate unknown — counted at 30 fps.',
  sharpUnit: '× nearby median',
  stopScan: 'Stop scan',
  scan: 'Scan video',
  scanStopped: 'The scan stopped: {error}',
  tooMany:
    '{n, number} frames is a lot for one reconstruction in the browser. Consider a longer interval or the automatic mode.',
  output: 'Output',
  extractN: 'Extract {n, plural, one {# frame} other {# frames}}',
  extract: 'Extract frames',
}
