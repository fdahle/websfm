// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// View ▸ Map ▸ Layers (components/viewers/map/MapLayersPanel.vue): the layers on the 2D
// map, top first, and the selected layer's settings.
export default {
  title: 'Layers',
  close: 'Close the layers panel',
  empty:
    'No layers on the map. Tick a DEM, orthophoto, reference raster, contour or polygon layer in the sidebar to add ' +
    'it here.',
  list: 'Map layers, top first',
  // What a row is, under its name.
  kind: {
    referenceDem: 'Reference DEM',
    referenceOrtho: 'Reference orthophoto',
    dem: 'DEM',
    ortho: 'Orthophoto',
    contours: 'Contour lines',
    polygons: 'Polygons',
    lines3d: 'Digitized 3D lines',
    photos: 'Source images on the ground',
  },
  // The Photos layer's name in the list.
  photos: 'Photos',
  unplaced: 'No coordinate system or preview: the map cannot place it',
  row: '{kind} · click for its settings',
  drag: 'Drag to restack: the top of the list draws on top',
  show: { label: 'Show {name} on the map', title: 'Shown on the map; unticked, it stays in the list' },
  up: { label: 'Move {name} up', title: 'Up: draw above the layer over it' },
  down: { label: 'Move {name} down', title: 'Down: draw below the layer under it' },
  remove: { label: 'Remove {name} from the map', title: 'Remove from the map (it stays in the sidebar)' },
  settingsOf: 'Settings of {name}',
  opacity: { label: 'Opacity of {name}', title: 'Opacity on the map', value: '{v, number, percent}' },
  zoomTo: { label: 'Zoom to', title: 'Fit the map to this layer', hidden: 'Tick it to show it first' },
  photosShow: {
    label: 'Show',
    all: 'Every image (thumbnails)',
    selected: 'The selected image',
    hint: 'Click a camera or footprint (or an image in the sidebar) to show its photo.',
  },
  above: 'Footprints, GCPs and cameras always draw above the layers.',
  // On the map, one line per layer asked for that this frame cannot show
  // (composables/useMapProducts.js): "{name} is not shown: {reason}."
  notShown: {
    line: '{name} is not shown: {reason}.',
    buildFirst: 'Build the product first',
    noPreview: 'This product has no preview image — rebuild it',
    noGeometry: 'This product has no recorded geometry — rebuild it',
    inModelFrame: 'it is in the model frame — turn on Map ▸ Model Frame to see it',
    olderModel: 'it was built on an older sparse model — rebuild it',
    inProjectCrs: 'it was built in the project CRS',
    turnedFrame: 'it was built in a differently oriented model frame — rebuild it',
    otherScale: 'it was built at a different scale — rebuild it',
  },
  frameNote: {
    model:
      'Model frame ({unit}, no CRS): GCPs, footprints, GPS positions, reference rasters and vector layers are hidden.',
    modelUnits: 'model units',
    photosStretched:
      'Photos: the sparse model is not georeferenced, so the photos are stretched into their footprints, flat and ' +
      'turned only as far as the camera poses give angles. Reconstruct ▸ Georeference places them by their aligned ' +
      'cameras.',
    photosUnplaced:
      'Photos: the sparse model is not georeferenced, so its photos cannot be placed on this map. Run Reconstruct ▸ ' +
      'Georeference, or show them in Model Frame.',
  },
}
