// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The overlay while a project opens, is created, moved or copied
// (composables/useProjectLifecycle.js, utils/loadProgress.js).
export default {
  project: 'Loading project…',
  creating: 'Creating project…',
  example: 'Downloading example “{name}”…',
  toFolder: 'Moving project to folder…',
  duplicating: 'Duplicating project…',
  toBrowser: 'Moving project into browser storage…',
  file: 'Opening project file…',
  files: '{n, plural, one {# file} other {# files}} — {label}',
  images: 'Loading images{hasLabel, select, yes { — {label}} other {}}',
  // The example's download: its photos, and the bytes so far of all of them.
  examplePhotos: 'Photos',
  bytesOf: '{done} of {total}',
  restoring: 'Restoring {stores}…',
  step: '{store}: {label}',
  also: 'Also restoring: {stores}',
  store: {
    reconstruction: 'Reconstruction',
    matches: 'Matches',
    external: 'Reference data',
    gcps: 'Ground control',
    scaleBars: 'Scale bars',
    footprints: 'Footprints',
    poses: 'Camera poses',
    measurements: 'Measurements',
    vectors3d: '3D lines',
    workflows: 'Workflows',
    log: 'Log',
  },
}
