// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Export ▸ Web Page (components/modals/products/WebPageModal.vue), its step effects
// (core/stepEffects/webPage.js) and the export's failures (composables/exports/webPage.js).
// The page's own words are in src/shareViewer/text.js.
export default {
  title: 'Export Web Page',
  intro:
    'One .zip with a small viewer. Unpack it on any web host and send the link: anyone who has the link can see the page. WebSfM uploads nothing.',
  step: { contents: 'Contents', detail: 'Detail', text: 'Text', extras: 'Also on the page' },
  field: {
    ortho: 'Orthophoto',
    dem: 'DEM',
    compare: 'Compare with',
    dod: 'Include DEM of difference',
    mesh: 'Mesh',
    cloud: 'Point cloud',
    none: 'None',
    zooms: 'Map detail',
    full: 'Full resolution',
    half: 'Half',
    quarter: 'Quarter',
    texture: 'Texture size',
    textureSide: 'Up to {n, number} px',
    textureFull: 'As built',
    pageTitle: 'Title',
    note: 'Note',
    notePlaceholder: 'What the page shows, for whom',
    date: 'Date',
    credit: 'Credit',
    creditPlaceholder: 'Photos, data sources',
    vectors: 'Show visible vector layers (contours, lines and polygons)',
    downloads: 'Offer the orthophoto and the DEM for download (GeoTIFF)',
    cameras: 'Show where the photos were taken',
    background: 'Street map in the background (OpenStreetMap)',
    madeWith: '“Made with WebSfM” in the footer',
  },
  disabled: {
    none: 'The project has none yet',
    noCompare: 'Import a reference DEM or orthophoto, or build a second DEM, to compare on the map',
    noDod: 'Choose both a DEM and a second DEM under Compare with',
    noVectors: 'No visible contour, line or polygon layers in the project',
    local: 'Has no CRS, so it has no place on a map',
    noTexture: 'Only for a mesh with a texture',
    noMap: 'Needs an orthophoto or a DEM on the page',
    noGeoref: 'Georeference the sparse model first',
    nothing: 'Choose something to show first',
  },
  effect: {
    // {map}: 'both' | 'ortho' | 'dem' | 'compareOnly' | 'none';
    // {compare}: 'swipe' | 'dod' | 'none';
    // {model}: 'both' | 'mesh' | 'cloud' | 'none'.
    contents:
      '{map, select, both {A map with the orthophoto and the DEM’s heights} ortho {A map with the orthophoto} dem {A map with the DEM’s heights} compareOnly {A map with the comparison layer} other {No map}}{compare, select, dod { (with swipe comparison and DEM of difference)} swipe { (with swipe comparison)} other {}}{model, select, both {, and a 3D view with the mesh and the point cloud} mesh {, and a 3D view with the mesh} cloud {, and a 3D view with the point cloud} other {, no 3D view}}.',
    empty: 'Nothing chosen yet.',
    detail: 'About {files, number} files, {size}.',
    detailMap: 'The map down to {cell} per pixel. About {files, number} files, {size}.',
    measuring: 'Working out the size…',
    text: 'The title and the note are shown to every visitor. The project’s name is only a suggestion.',
    // {cameras}, {background}: 'true' | 'false'.
    extras:
      'The photos themselves are never on the page. {cameras, select, true {It shows where they were taken.} other {It does not say where they were taken.}} {background, select, true {OpenStreetMap’s servers see who opens the map.} other {It loads nothing from other sites.}}',
  },
  // A free host the page is too large for. {why}: 'files' | 'bytes' | 'file'.
  host: '{name}’s free plan takes {why, select, files {{limit, number} files} bytes {{size} in all} other {files of up to {size}}}: choose less detail or another host.',
  cm: '{n, number} cm',
  m: '{n, number} m',
  run: 'Export page',
  error: {
    viewer: 'The page’s viewer could not be loaded (HTTP {status}): check the connection and try again',
    cloud: '“{name}” could not be written as 3D tiles: the log says why',
    compare: '“{name}” could not be read for comparison: re-import the raster and try again',
    nothing: 'Nothing chosen has a place on the page',
  },
}
