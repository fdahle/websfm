// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Tools ▸ Products ▾ ▸ Slope, Aspect, Hillshade (components/modals/products/TerrainModal.vue)
// and its step effects (core/stepEffects/terrain.js).
export default {
  title: 'Slope, Aspect, Hillshade',
  noDem: 'Build a DEM first (<strong>Reconstruct ▸ DEM</strong>).',
  geographic:
    'This DEM is in degrees of longitude/latitude, so its horizontal and vertical units differ. Rebuild it in a projected CRS for slope and aspect.',
  step: { slope: 'Slope', aspect: 'Aspect', hillshade: 'Hillshade', save: 'Save' },
  // A checkbox row with the product's name as a glossary link in <term>…</term>.
  make: {
    slope: 'Make a <term>slope</term> raster',
    aspect: 'Make an <term>aspect</term> raster',
    hillshade: 'Make a <term>hillshade</term>',
  },
  field: {
    units: 'Units',
    degrees: 'Degrees',
    percent: 'Percent (rise / run × 100)',
    azimuth: 'Sun azimuth',
    azimuthHint: '315 = from the north-west, the cartographic convention.',
    altitude: 'Sun altitude',
    multidirectional: 'Multidirectional',
    multidirectionalHint: 'Blends four sun directions, so no slope disappears into shadow.',
    compression: 'Compression',
    deflate: 'DEFLATE',
    none: 'None',
  },
  run: 'Export',
  disabled: {
    geographic: 'Rebuild the DEM in a projected CRS first',
    none: 'Pick at least one raster',
  },
  // {dir}: the eighth of the compass the sun shines from.
  compass:
    '{dir, select, n {north} ne {north-east} e {east} se {south-east} s {south} sw {south-west} w {west} other {north-west}}',
  effect: {
    off: 'Off.',
    // {percent}: 'true' for percent, else degrees.
    slope: 'Steepness of every cell, in {percent, select, true {percent (rise / run × 100)} other {degrees}}.',
    aspect: 'The direction each cell faces, in degrees clockwise from north.',
    hillshadeMulti: 'Shaded by four suns {alt, number}° high, blended, so no slope disappears into shadow.',
    // {dir}: a compass message.
    hillshade: 'Shaded by a sun from {az, number}° ({dir}), {alt, number}° above the horizon.',
    // {compressed}: 'true' for DEFLATE.
    save: '{n, plural, one {# GeoTIFF} other {# GeoTIFFs}} on the DEM’s grid and CRS, {compressed, select, true {DEFLATE-compressed} other {uncompressed}}.',
    none: 'Pick at least one raster.',
  },
  short: {
    off: 'off',
    // {percent}: 'true' for percent.
    slope: '{percent, select, true {percent} other {degrees}}',
    aspect: 'degrees from north',
    hillshadeMulti: '4 suns · {alt, number}° high',
    hillshade: 'sun {az, number}° · {alt, number}° high',
    save: '{n, plural, one {# GeoTIFF} other {# GeoTIFFs}}{compressed, select, true { · DEFLATE} other {}}',
    none: 'nothing to save',
  },
}
