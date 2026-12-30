// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Import ▸ SfM Project (components/modals/import/InteropSourceModal.vue): which tool the
// files come from, and where they are. COLMAP and the other tools lead on to the
// interop import, Metashape to its own.
export default {
  title: 'Import SfM Project',
  format: { colmap: 'COLMAP', metashape: 'Metashape', other: 'Other SfM' },
  colmap: {
    hint: 'Choose a project ZIP or loose files, or a whole COLMAP workspace folder.',
    filesTitle: 'Files or ZIP',
    files: 'database.db, cameras / images / points3D (.txt or .bin), or a ZIP of them',
    folderTitle: 'Folder',
    folder: 'database, images/ and sparse/ together',
  },
  metashape: {
    hint: 'A project brings its tie points (keypoints, matches, the sparse model) and mesh as well; load the photos first.',
    xmlTitle: 'Cameras or markers XML',
    xml: "Metashape's Export Cameras or Export Markers (its File menu)",
    pszTitle: 'Project file',
    psz: 'a .psz, the project in one file',
    folderTitle: 'Project folder',
    folder: 'the folder that holds the .psx and its .files folder',
  },
  other: {
    hint: 'Bundler needs its bundle.out and the list.txt that names the images: pick both, or their folder.',
    filesTitle: 'Files or ZIP',
    files:
      'Bundler bundle.out + list.txt, VisualSFM .nvm, OpenMVG sfm_data.json, OpenSfM reconstruction.json, transforms.json',
    folderTitle: 'Folder',
    folder: 'a Bundler output folder (bundle/bundle.out and list.txt)',
  },
  // What a chosen file holds, and which parts to import (components/modals/import/InteropImportModal.vue).
  interop: {
    title: 'Import from {format}',
    titleAny: 'Import SfM data',
    inspecting: 'Inspecting {name}…',
    databaseSize: '{mb, number, ::.0} MB database',
    stat: {
      databaseImages: 'database images',
      sourceCameras: 'source cameras',
      matched: 'already matched',
      bundled: 'bundled images',
      models: 'sparse models',
    },
    noModels:
      'A COLMAP database stores cameras and feature relationships, but not image pixels or reconstructed 3D points.',
    database: 'Database contents',
    calibration: 'Camera calibration ({n, plural, one {# group} other {# groups}})',
    keypoints: 'Keypoints ({n, plural, one {# image} other {# images}})',
    descriptors: 'Compatible descriptors',
    descriptorsNeedKeypoints: 'Import the keypoints too: descriptors belong to them',
    noDescriptors: 'The file has no descriptors WebSfM can use',
    matches: 'Matches (requires the imported keypoint indices)',
    matchesNeedKeypoints: 'Import the keypoints too: matches refer to them',
    verified: 'Verified inliers',
    noVerified: 'The file has no verified matches',
    raw: 'Raw matches',
    noRaw: 'The file has no raw matches',
    replace: 'Replace conflicting pairs',
    images: 'Images',
    importImages: 'Import {n, plural, one {# bundled image} other {# bundled images}} missing from this project',
    models: 'Sparse reconstructions',
    model: '{name} — {cameras, number} cameras, {points, number} points',
    incomplete: ' (incomplete)',
    incompleteTip: 'This model is incomplete in the file',
    stillReading: 'Still reading the file',
    chooseSomething: 'Choose something to import',
    importing: 'Importing…',
    run: 'Import selected',
  },
}
