// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Tools ▸ Products ▾ ▸ Clip to Polygon (components/modals/products/ClipRasterModal.vue) and
// its step effects (core/stepEffects/clipRaster.js).
export default {
  title: 'Clip to Polygon',
  noProduct: 'Build a DEM or orthophoto first.',
  noOverlap:
    'The polygon does not overlap the raster: check that it is in the raster’s CRS, or say which CRS it is in.',
  product: 'Product',
  dem: 'DEM',
  ortho: 'Orthophoto',
  step: { polygon: 'Polygon', save: 'Save' },
  field: {
    polygon: 'Polygon',
    // {ortho}: 'true' for the orthophoto.
    fromMeasurement: 'A saved area measurement on this {ortho, select, true {orthophoto} other {DEM}}',
    fromFile: 'A GeoJSON file',
    measurement: 'Measurement',
    measurementHint: 'Draw one with the raster’s Measure ▸ Area tool and save it.',
    fileHint: 'Polygon / MultiPolygon in the product’s own coordinates (holes supported).',
    compression: 'Compression',
    deflate: 'DEFLATE',
    none: 'None',
  },
  // The file's line under its picker.
  file: {
    read: '{name}: {n, plural, one {# polygon} other {# polygons}}{ignored, plural, =0 {} one {, # other feature ignored} other {, # other features ignored}}{crs, select, none {, in the raster’s CRS} other {, in {crs} (reprojected to the raster’s CRS)}}',
    empty: '{name}: no polygons found',
    unreadable: '{name}: not readable GeoJSON ({error})',
  },
  crs: 'Coordinates in {crs}.',
  run: 'Export clipped',
  disabled: {
    noOrtho: 'Build an orthophoto first (Reconstruct ▸ Orthophoto)',
    noProduct: 'Build a DEM or orthophoto first',
    noMeasurement: 'No saved area measurements to clip by: measure an area on the product first',
    noPolygon: 'Choose or draw a polygon first',
  },
  effect: {
    chooseFile: 'Choose a GeoJSON file with a polygon in the product’s coordinates.',
    noMeasurement: 'No saved area measurement on this product yet: draw one with Measure ▸ Area and save it.',
    fromFile: '{n, plural, one {# polygon} other {# polygons}} from the file.',
    fromMeasurement: 'The area of measurement “{name}”.',
    // {ortho}: 'true' for the orthophoto (transparent outside); {compressed}: 'true' for DEFLATE.
    save: 'One GeoTIFF cropped to the polygon, every pixel outside it {ortho, select, true {transparent} other {nodata}}, {compressed, select, true {DEFLATE-compressed} other {uncompressed}}.',
  },
}
