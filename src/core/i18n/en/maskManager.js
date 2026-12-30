// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// View ▸ Masks (components/modals/inspect/MaskManagerModal.vue): every photo's mask, to
// look at, and the image groups Masks ▸ Film frame checks together (utils/maskGroups.js).
export default {
  title: 'Masks',
  subtitle: '{masked, number} of {total, plural, one {# photo} other {# photos}} masked',
  hint: '{masked, number} of {total, number} masked. Red regions are excluded from feature detection and the dense cloud — applied on the next detect/dense run.',
  where:
    'Red is left out of feature detection and depth maps. Make masks by rules or from files in ' +
    '<strong>Tools ▸ Images ▾ ▸ Masks…</strong>; paint one in <strong>Picture ▸ Edit Mask</strong>.',
  size: '{w, number} × {h, number}',
  unknownSize: 'Unknown size',
  filter: {
    all: 'All',
    masked: 'Masked',
    painted: 'Edited by hand',
    none: 'No mask',
  },
  noImages: 'No images.',
  noMatch: 'No photo matches this filter.',
  badge: {
    base: 'From rules or files',
    painted: 'Edited by hand',
    none: 'No mask',
  },
  open: 'Open',
  openTip: 'Open the photo with its mask shown',
}
