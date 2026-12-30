// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Footprints from Poses (components/modals/model/FootprintFromPosesModal.vue) and the
// effects of its steps (core/stepEffects/footprintsFromPoses.js).
export default {
  title: 'Footprints from Poses',
  intro:
    'Project each image’s corners onto the ground using its camera position, orientation and sensor intrinsics. The footprints are drawn on the map (View ▸ Map ▸ Footprints shows and hides them); a new run replaces them.',
  geographic:
    'Working CRS {crs} is geographic — footprints are computed in a local metric frame and stored back in lat/lon.',
  step: { ground: 'Ground', cameras: 'Cameras' },
  ground: { label: 'Ground', dem: 'Terrain model', absolute: 'Fixed elevation', agl: 'Height above ground' },
  terrain: 'Terrain model',
  globalTerrain: 'Global terrain (online, ~30 m)',
  cameraHeights: 'Camera heights',
  elevation: 'Ground elevation',
  elevationUnit: '{unit} (project CRS)',
  flyingHeight: 'Flying height',
  aglUnit: '{unit} below each camera',
  assumeNadir: 'Assume nadir',
  assumeNadirFor: 'For images without orientation angles',
  intrinsics: 'Manual intrinsics',
  intrinsicsFor: 'For poses with no calibrated sensor',
  focal: 'Focal',
  unit: 'Unit',
  pixels: 'pixels',
  pixelSize: 'Pixel size (mm)',
  width: 'Image width (px)',
  height: 'Image height (px)',
  mmNeedsPitch: 'A mm focal needs a pixel size to convert to pixels.',
  noPose: 'No pose can be placed yet: step 2 says why.',
  noPoseTitle: 'No pose can be placed yet: step 2 says why',
  field: {
    groundElev: 'Ground elevation',
    agl: 'Height above ground',
    focal: 'Focal length',
    pixelSize: 'Pixel size',
    width: 'Width',
    height: 'Height',
  },
  run: 'Compute footprints',
  effect: {
    theTerrain: 'the terrain model',
    absolute: 'Every corner lands on one level plane at {elev, number} {unit}.',
    agl: 'Each photo’s corners land on a level plane {agl, number} {unit} below its camera.',
    dem: 'Each corner lands where its ray meets {dem}; {datum, select, assumed {the camera heights are taken to be in its datum ({demDatum}).} same {the camera heights are in its datum ({demDatum}).} other {the camera heights are {poseDatum}, and the terrain ({demDatum}) is converted to it.}}',
    noPoses: 'There are no camera poses: import them, or photos with GPS.',
    cameras:
      '{ok, number} of {total, plural, one {# pose} other {# poses}} {ok, plural, one {gets} other {get}} a footprint{skipped}{fill, select, yes { Fill in the manual intrinsics to place those without a sensor.} other {}}',
    skipped: '; skipped: {list}.',
    none: '.',
    reason:
      '{n, number} with {why, select, noPose {no X/Y position} noElevation {no height (Z)} noAngles {no orientation angles (Assume nadir is off)} noSensor {no calibrated sensor or intrinsics} other {the camera at or below the ground}}',
  },
}
