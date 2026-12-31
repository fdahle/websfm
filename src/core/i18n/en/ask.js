// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The questions asked before an action that cannot be undone or that needs a choice
// (useConfirmations.js and the composables that call confirmDialog).
export default {
  removeImages: {
    one: 'Remove “{name}”? This also deletes its keypoints, mask, depth map and matches. This can’t be undone.',
    many: 'Remove {n, number} images? This also deletes their keypoints, masks, depth maps and matches. This can’t be undone.',
    thisImage: 'this image',
  },
  removeSensor: {
    title: 'Remove sensor?',
    message: 'Remove sensor “{name}”? Images assigned to it will be left without a sensor.',
  },
  removeCloud: { title: 'Remove cloud?', message: 'Remove “{name}”? This can’t be undone.', fallback: 'this cloud' },
  removeRaster: {
    title: 'Remove reference raster?',
    message: 'Remove “{name}”? The imported file is deleted from the project. This can’t be undone.',
    fallback: 'this raster',
  },
  removeGcp: {
    title: 'Remove GCP?',
    message: 'Remove GCP “{name}” and all its image observations? This can’t be undone.',
  },
  removeLine3d: {
    title: 'Remove 3D line?',
    message:
      'Remove “{name}” with its {n, plural, one {# point} other {# points}} and their marks? This can’t be undone.',
  },
  removeVertex3d: {
    title: 'Remove point?',
    message:
      'Remove point {n, number} of “{name}” with its marks in {photos, plural, one {# photo} other {# photos}}? This can’t be undone.',
  },
  removeMark: { title: 'Remove mark?', message: 'Remove the mark of “{gcp}” in “{image}”?' },
  removeLayer: {
    title: 'Remove layer?',
    lines: 'Remove “{name}” and its {n, plural, one {# line} other {# lines}}? This can’t be undone.',
    polygons: 'Remove “{name}” and its {n, plural, one {# polygon} other {# polygons}}? This can’t be undone.',
    fallback: 'this layer',
  },
  removeFootprints: {
    title: 'Remove footprints?',
    message:
      'Remove the {n, plural, one {# image footprint} other {# image footprints}}? Tools ▸ Model ▸ Footprints from poses computes them again.',
  },
  clearKeypoints: {
    title: 'Delete keypoints?',
    one: 'Delete keypoints for “{name}”? Its matches are dropped too and it must be detected again before matching.',
    many: 'Delete keypoints for {n, number} images? Their matches are dropped too and they must be detected again before matching.',
    confirm: 'Delete',
  },
  removeMatches: {
    title: 'Remove matches?',
    message:
      'Remove all {n, plural, one {# match pair} other {# match pairs}}? Existing sparse clouds are kept, but Sparse Model cannot run again until the images are matched again. This can’t be undone.',
    confirm: 'Remove',
  },
  removeProduct: {
    titleOrtho: 'Remove orthophoto?',
    titleDem: 'Remove DEM?',
    message: 'Remove “{name}”? The product can be built again, but this can’t be undone.',
  },
  rasterToImage: {
    title: 'Convert to source image?',
    message:
      'Import “{name}” again as a source image, a photo the reconstruction uses? It is removed from Reference data. Only for a photo that was taken for a georeferenced raster on import.',
    confirm: 'Convert',
  },
  imageToRaster: {
    title: 'Convert to reference data?',
    message:
      'Import “{name}” again as an imported DEM or orthophoto? It is removed from the source images, along with its keypoints, mask, depth map and matches.',
    confirm: 'Convert',
  },
  duplicates: {
    more: '{list} and {n, number} more',
    title: 'Duplicate images',
    some: '{dups, number} of {n, number} images are already in the project (same file name and size): {shown}. Skip them, or add them anyway as separate images?',
    one: 'This image is already in the project (same file name and size): {shown}. Skip it, or add it anyway as a separate image?',
    all: 'All {n, number} images are already in the project (same file name and size): {shown}. Skip them, or add them anyway as separate images?',
    confirm: 'Add anyway',
    cancel: 'Skip duplicates',
  },
  unsaved: {
    title: 'Some changes were not saved',
    message:
      '{why}. Go on and {action} anyway? The changes that failed to save are lost; Cancel keeps this project open, so you can export it first (Other ▸ Export Project).',
    confirm: 'Continue',
  },
  openElsewhere: {
    title: 'Project open in another tab',
    message:
      '“{name}” is open in another tab of this browser, and only one tab can work on a project. Close it there, then try again. Nothing was changed.',
    confirm: 'Try again',
  },
  meshMemory: {
    title: 'The mesh does not fit in memory',
    quality: 'This browser cannot solve a mesh this fine. Build it again as {quality}?',
    depth: 'This browser cannot solve a mesh this fine. Build it again with the octree depth lowered by one?',
    confirm: 'Build again',
  },
  folderNotEmpty: {
    title: 'Folder not empty',
    create: '“{name}” is not empty. Create the project in it anyway?',
    move: '“{name}” is not empty. Move the project into it anyway?',
    duplicate: '“{name}” is not empty. Put the copy into it anyway?',
    unpack: '“{name}” is not empty. Unpack the project into it anyway?',
    confirmCreate: 'Create',
    confirmMove: 'Move',
    confirmDuplicate: 'Duplicate',
    confirmUnpack: 'Unpack',
  },
  bigImport: {
    title: 'Keep this project in a folder?',
    message:
      'With these {n, plural, one {# photo} other {# photos}}, the project holds {size} of photos, and its keypoints, depth maps and products will take several times that. Browser storage may be limited or cleared by the browser; a folder on your disk holds as much as the disk does. Move the project to a folder first? The photos are then added there.',
    confirm: 'Choose a folder…',
    cancel: 'Keep in browser',
  },
  runStorage: {
    title: 'Not enough browser storage?',
    message:
      '{step} will write about {need}, and the browser reports {free} free for WebSfM. Move the project to a folder on your disk first, where it has as much room as the disk? The run then starts there.',
    messageNoFolder:
      '{step} will write about {need}, and the browser reports {free} free for WebSfM. The run may stop when storage is full; free space first (delete a project, or clear derived data in Project settings), or run it anyway.',
    move: 'Choose a folder…',
    runAnyway: 'Run anyway',
    step: {
      detect: 'Detect Features',
      depth: 'Depth Maps',
      dense: 'Dense Model',
      dem: 'DEM',
      ortho: 'Orthophoto',
    },
  },
  storageFull: {
    title: 'Browser storage is full',
    running:
      'The browser has no room left for this project. Move it to a folder on your disk, and the run continues there. If you stop, the run ends and has to start again.',
    idle: 'The browser has no room left for this project, so the last changes could not be saved. Move it to a folder on your disk, and they are saved there.',
    confirm: 'Choose a folder…',
    stopRun: 'Stop the run',
    notNow: 'Not now',
  },
  toBrowser: {
    title: 'Move into browser storage?',
    message:
      'Copy this project into browser storage? The folder on disk is left in place, and WebSfM will stop writing to it.',
    confirm: 'Copy',
  },
  openFile: {
    title: 'Open project file',
    message:
      '“{name}” ({size}) is unpacked into a new project, which WebSfM then saves into as you work. Keep it in this browser, or in a folder on your disk?',
    confirm: 'In a folder…',
    alt: 'In this browser',
  },
  crs: {
    title: 'Change the project CRS?',
    switch: 'Switch from {from} to {to}.',
    named: '{code} ({name})',
    gcps: '{n, plural, one {# GCP} other {# GCPs}}',
    poses: '{n, plural, one {# camera position} other {# camera positions}}',
    polygons: '{n, plural, one {# footprint polygon} other {# footprint polygons}}',
    reprojected: '{what} will be reprojected into the new CRS.',
    nothing: 'Nothing stored in the project needs reprojecting.',
    georef: 'The current georeference is cleared; run Georeference again afterwards.',
    rasters: 'Imported rasters, DEMs and orthophotos keep the CRS they were made in.',
    confirm: 'Change CRS',
  },
}
