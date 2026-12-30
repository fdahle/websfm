// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Inspect ▸ Camera Poses (components/modals/inspect/CameraPoseTableModal.vue).
export default {
  title: 'Camera Poses',
  ariaLabel: 'Camera Poses Table',
  subtitle:
    '{n, plural, one {# pose} other {# poses}} · {matched, number} matched to loaded images' +
    '{crs, select, none {} other { · positions in {crs}}}',
  note: 'Unmatched rows are retained and will link automatically when an image with the same filename is added.',
  col: {
    imageName: 'Image',
    match: 'Match',
    source: 'Source',
  },
  matched: 'Matched',
  unmatched: 'Unmatched',
  exif: 'EXIF GPS',
  imported: 'Imported',
  empty: 'No camera poses imported.',
}
