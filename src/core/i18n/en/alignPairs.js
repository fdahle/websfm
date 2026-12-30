// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Tools ▸ Point Cloud ▾ ▸ Align by point pairs (components/viewers/AlignPairsToolbox.vue),
// and why a set of pairs cannot be fitted (core/products/rigidTransform.js).
export default {
  title: 'Align by point pairs',
  close: 'Cancel point-pair alignment',
  move: 'Move',
  onto: 'Onto',
  isSource: 'This is the cloud being aligned',
  // <name>…</name>: the cloud to click in, drawn in its colour.
  clickIn: 'Click point {n, number} in <name>{cloud}</name>',
  pair: 'pair {n, number}',
  needed: '{n, plural, one {# more pair} other {# more pairs}} needed. Pick well-spread, sharp features.',
  // {scaled}: 'true' when the scale is fitted too.
  summary:
    'RMS {rms, number, ::@@@} · rotation {deg, number, ::.00}°{scaled, select, true { · scale {scale, number, ::.00000}} other {}}',
  allowScale: 'Also fit scale',
  undo: 'Undo',
  undoTitle: 'Remove the last click',
  clear: 'Clear',
  noPairs: 'No point pairs picked yet',
  apply: 'Apply',
  needThree: 'Pick at least three point pairs first',
  error: {
    few: 'Point-pair alignment needs at least 3 pairs (got {n, number}).',
    notFinite: 'Pair {i, number} has a missing or non-finite coordinate.',
    degenerate: 'The point pairs are degenerate: pick at least 3 points that do not lie on one line, in both clouds.',
  },
}
