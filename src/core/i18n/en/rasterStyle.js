// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Style bands (components/modals/products/RasterStyleModal.vue) and the one-line summary
// of a raster's style (core/io/rasterStyle.js styleMessage).
export default {
  title: 'Style bands',
  aria: 'Style raster bands',
  bands: '{n, plural, one {# band} other {# bands}}',
  format: '{float, select, yes {float} other {uint}}{bits}',
  size: '{w, number} × {h, number} px',
  current: 'Current: {style}',
  display: 'Display',
  mode: { gray: 'Greyscale', rgb: 'RGB', index: 'Index' },
  needsThree: 'Needs at least three bands',
  needsTwo: 'Needs at least two bands',
  band: 'Band',
  bandN: 'Band {n}',
  bandNamed: 'Band {n} · {name}',
  red: 'Red',
  green: 'Green',
  blue: 'Blue',
  rgbHint:
    'Nothing in the file records which plane is which wavelength — for a Sentinel-2 B2/B3/B4/B8… stack, true colour is bands 3, 2, 1.',
  index: 'Index',
  preset: {
    ndvi: 'NDVI — vegetation',
    ndre: 'NDRE — canopy chlorophyll',
    gndvi: 'GNDVI — green NDVI',
    ndwi: 'NDWI — water',
    ndsi: 'NDSI — snow / ice',
    custom: 'Custom — (A−B) / (A+B)',
  },
  presetName: { ndvi: 'NDVI', ndre: 'NDRE', gndvi: 'GNDVI', ndwi: 'NDWI', ndsi: 'NDSI', custom: 'Custom' },
  role: { nir: 'NIR', red: 'Red', rededge: 'Red edge', green: 'Green', swir: 'SWIR', a: 'A', b: 'B' },
  ramp: 'Colour ramp',
  rampHint:
    'Index values are rendered on their own fixed −1…1 scale, not stretched — a stretch would move the zero crossing that gives the index its meaning.',
  stretch: 'Contrast stretch',
  stretchMode: { percentile: 'Percentile', minmax: 'Min–max', manual: 'Manual' },
  minmaxHint:
    'A single bright pixel (cloud, sensor artefact) sets the top of the range and darkens everything else — percentile is usually the better default.',
  lowPct: 'Low %',
  highPct: 'High %',
  manualLimits: 'Manual limits (per channel)',
  lower: '{chan} lower limit',
  upper: '{chan} upper limit',
  gamma: 'Gamma',
  gammaHint: 'Above 1 brightens midtones; 1 is a straight linear ramp.',
  willApply: 'Will apply: <strong>{style}</strong>',
  apply: 'Apply',
  describe: {
    index: '{name} (bands {a, number}, {b, number}), {ramp}',
    rgb: 'RGB ← bands {r, number}, {g, number}, {b, number}, {stretch}',
    gray: 'grey ← band {band, number}, {stretch}',
    manual: 'manual',
    minmax: 'min–max',
    percent: '{lo, number}–{hi, number}%',
  },
}
