// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Products ▸ right-click ▸ Symbology… for a DEM or an orthophoto
// (components/modals/products/ProductSymbologyModal.vue). The ramp names are
// cloudStyle.ramps.
export default {
  title: { dem: 'DEM symbology', ortho: 'Orthophoto symbology' },
  name: { dem: 'DEM', ortho: 'Orthophoto' },
  size: '{w, number} × {h, number} px',
  heightRange: 'Height range',
  auto: 'Automatic (DEM min–max)',
  manual: 'Manual',
  min: 'Minimum',
  max: 'Maximum',
  badRange: 'Maximum must be greater than minimum.',
  badRangeTip: 'Set a valid range: the maximum must be above the minimum',
  outside: 'Heights outside the range take the ramp’s end colours.',
  hillshade: 'Hillshade',
  brightness: 'Brightness',
  contrast: 'Contrast',
  gamma: 'Gamma',
  gammaHint: 'Above 1 brightens midtones; 1 leaves them unchanged.',
  displayOnly: {
    dem: 'Changes the display only. Exports and value readouts use the original heights; the hillshade PNG export uses this styling.',
    ortho: 'Changes the display only. Exports and value readouts use the original pixels.',
  },
  reset: 'Reset',
  apply: 'Apply',
  ok: 'OK',
}
