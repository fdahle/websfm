// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What an import of another tool's results left out or could not read: the lists in the
// Metashape, SfM interop and feature import dialogs (core/io/metashapeXml.js,
// metashapeProject.js, sfmInterop.js; composables/useSfmInterop.js, useFeatureImport.js).
export default {
  aSensor: 'a sensor',
  unnamed: 'unnamed',
  sensorSkip: 'Calibration: {reason}; its photos keep their own.',
  skip: {
    noCalibration: '{sensor} has no calibration',
    type: '{sensor} is a {type} camera, which WebSfM does not model',
    film: '{sensor} is a film camera, whose calibration WebSfM does not read',
  },
  dropped: 'Calibration of {sensor}: {terms} left out (WebSfM has no such terms).',
  droppedPx:
    'Calibration of {sensor}: {terms} left out (WebSfM has no such terms), up to {px, number, ::.00} px at the corners.',
  posesCrs: "Camera poses left out: the chunk's coordinate system ({crs}) could not be used.",
  posesLocal: 'Camera poses left out: the chunk is in a local frame, with no coordinate system to place them in.',
  scaleBars: '{n, plural, one {# scale bar} other {# scale bars}} without two endpoints or a distance left out.',
  components: 'The chunk has {n, number} components; each keeps its own frame, so they do not line up',
  noTracks: 'This format contains cameras but no tie points',
  lens: '{format} {lenses} cameras have no WebSfM lens: imported as pinhole cameras',
  nvmPrincipal: 'NVM principal points are inferred from the loaded image dimensions',
  nvmDistortion:
    '{n, number} of {total, number} NVM cameras carry a radial distortion, which has no exact WebSfM lens and is not imported: their tie points keep it; run Optimize cameras (whole lens) after the import',
  openSfmNoObs: 'OpenSfM reconstruction.json does not preserve point observations; tracks are unavailable',
  noList: 'No list.txt: the cameras have no image names, so none can be matched to photos',
  listCount: 'list.txt names {names, number} images, bundle.out has {cams, number} cameras',
  bundlerDistortion: '{n, number} cameras carry Bundler radial distortion (k1, k2), which the import leaves out',
  bundlerUnplaced: '{n, number} cameras Bundler did not place are left out',
  unsupportedLens:
    '{n, plural, one {# camera} other {# cameras}} with an unsupported lens model (FOV, thin-prism fisheye) will be skipped',
  rigs: 'Rig/frame records are detected but rig constraints are not imported',
  posePriors:
    '{n, plural, one {# pose prior} other {# pose priors}} detected; their coordinate reference is not self-describing and they will be skipped',
  incomplete: '{name}: {error}',
  incompleteModel: 'incomplete sparse model',
  noModel: 'A database contains feature data, but no reconstructed sparse 3D model',
  external: '{n, plural, one {# external image} other {# external images}} not loaded or bundled',
  twoFiles: '{name}: keypoints in two files; the later file is used',
  fileLeftOut: '{name} left out: {error}',
  notInProject:
    '{n, plural, one {# image name} other {# image names}} not in this project: {names}{more, plural, =0 {} other { and # more}}',
  badIndex: "{n, plural, one {# match} other {# matches}} with an index past the image's keypoints left out",
  noKeypoints:
    '{n, plural, one {# pair} other {# pairs}} left out: an image has no keypoints, in the files or in the project',
  nothingFound: 'No keypoints or matches for images in this project were found',
}
