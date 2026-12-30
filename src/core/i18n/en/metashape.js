// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Import from Metashape (components/modals/import/MetashapeImportModal.vue): what one
// chunk of a Metashape XML export or project brings in.
export default {
  title: 'Import from Metashape',
  kind: { project: 'Metashape project', xml: 'Metashape XML' },
  crs: { local: 'Local frame', unnamed: 'Unnamed CRS' },
  chunk: 'Chunk',
  chunkOption: '{label} — {n, plural, one {# camera} other {# cameras}}',
  reading: 'Reading {name}…',
  stat: {
    aligned: 'of {n, plural, one {# camera} other {# cameras}} aligned',
    sensors: '{n, plural, one {calibrated camera} other {calibrated cameras}}',
    markers: '{n, plural, one {marker} other {markers}}, {marks, plural, one {# mark} other {# marks}}',
  },
  importLegend: 'Import',
  calibration: 'Calibration',
  updates: 'updates {n, plural, one {# camera group} other {# camera groups}}',
  created: '{n, number} new',
  poses: 'Camera positions and orientations',
  posesDetail: '— {n, plural, one {# photo} other {# photos}} of this project in {crs}, as priors',
  posesNone: '— none of its photos is in this project',
  gcps: 'GCPs and markers with their marks',
  gcpsDetail:
    '— {n, plural, one {# point} other {# points}}{joining, plural, =0 {} other {, # joining a GCP of the same name}}{hasDatum, select, yes {, heights {datum}} other {}}',
  scaleBars: 'Scale bars',
  scaleBarsDetail: '— {n, plural, one {# bar} other {# bars}}, {checks, number} as checks',
  scaleBarsNone: '— their photos are not in this project',
  fromProject: 'From the project',
  features: 'Keypoints and matches',
  featuresDetail:
    '— the tie points of {photos, plural, one {# photo} other {# photos}}, {pairs, plural, one {# pair} other {# pairs}}',
  verify: 'Check the matches geometrically again, as Match Features does',
  model: 'Sparse model',
  modelDetail: '— {cameras, plural, one {# aligned camera} other {# aligned cameras}}, {points, number} tie points',
  mesh: 'Mesh',
  meshDetail: '— {n, plural, one {# triangle} other {# triangles}}, in the frame of the sparse model',
  notRead: 'Not read: {items}.',
  // What a project holds that WebSfM does not read, and how to bring it in (Metashape's
  // own menus are written with ›).
  unread: {
    dense: 'the dense cloud (File › Export › Export Point Cloud as LAS/LAZ, then Import ▸ Point Cloud / Mesh)',
    dem: 'the DEM (Export DEM as GeoTIFF, then Import ▸ Reference DEM / Ortho)',
    ortho: 'the orthomosaic (Export Orthomosaic as GeoTIFF, then Import ▸ Reference DEM / Ortho)',
    depth: 'the depth maps (Build Depth Maps here instead)',
  },
  xmlHint: 'Export Cameras holds the calibration and the cameras; Export Markers holds those and the markers too.',
  sizeNote: {
    cropped:
      'Calibration of {label}: made for {w0, number} × {h0, number} photos, these are {w, number} × {h, number} (cropped?); left out.',
    scaled:
      'Calibration of {label}: made for {w0, number} × {h0, number} photos, scaled to these {w, number} × {h, number}.',
  },
  reason: {
    calibration: 'The file has no calibration for photos in this project',
    poses: 'None of its aligned photos is in this project',
    gcps: 'The file has no GCPs or markers',
    scaleBars: 'None of its scale bars ends on a marker or photo in this project',
    features: 'The project has no tie points on photos in this project',
    model: 'Fewer than two of its aligned photos are in this project',
    mesh: 'The project has no mesh',
    reading: 'Still reading the file',
    choose: 'Choose something to import',
  },
  import: 'Import',
}
