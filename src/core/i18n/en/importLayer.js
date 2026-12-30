// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The layer import (components/modals/import/FootprintImportModal.vue): the polygons
// and lines of a GeoJSON, GeoPackage or Shapefile, as a polygon layer and a line layer
// in Reference Data. Polygons named after photos link to them (image footprints).
export default {
  title: '{what, select, lines {Import Line Layer} both {Import Polygons and Lines} other {Import Polygon Layer}}',
  nameField: '{what, select, lines {Name field} other {Name / image field}}',
  crs: 'Source CRS of these coordinates',
  preview: 'Preview',
  col: { name: 'Name', type: 'Type', vertices: 'Vertices', matched: 'Matched image', height: 'Height' },
  type: { polygon: 'Polygon', line: 'Line' },
  noMatch: 'no match',
  number: '{n, number}',
  more: '… and {n, number} more',
  summary: {
    polygons:
      '{n, plural, one {# polygon} other {# polygons}}, {matched, plural, one {# matched to an image} other {# matched to images}}',
    lines:
      '{n, plural, one {# line} other {# lines}}, {heights, plural, =0 {none with a height} other {# with a height}}',
  },
  none: 'No polygon or line features found.',
  noneReason: 'The file holds no polygons or lines to import',
  import: 'Import',
}
