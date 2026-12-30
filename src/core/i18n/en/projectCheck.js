// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Project settings ▸ Project storage ▸ Check files (components/modals/project/
// ProjectFilesCheck.vue, core/projectCheck.js).
export default {
  title: 'Checking the project’s files',
  label: 'Project files',
  desc: 'Looks for files that are missing and files nothing uses any more. Checking changes nothing.',
  check: 'Check files',
  checking: 'Checking…',
  allGood: '{files, number} files checked: all are there, and none is left over.',
  busy: 'Wait for the run to finish',
  remove: 'Remove {size}',
  takeOut: 'Take out',
  working: 'Working on it…',
  confirm: {
    title: 'Remove the unused files?',
    message:
      'Removes {n, plural, one {# file} other {# files}} ({size}) that nothing in this project uses. The project stays as it is; the files cannot be brought back.',
    remove: 'Remove',
  },
  removed: '{n, plural, one {# file} other {# files}} removed, {size} freed.',
  takenOut: 'Taken out. Run Depth Maps to make them again.',
  what: {
    reconstruction: 'The models, clouds and meshes',
    matches: 'The matches',
    products: 'A DEM or orthophoto',
    other: 'Some data',
  },
  found: {
    unused:
      '{n, plural, one {# file is} other {# files are}} not used any more, left from removed photos, replaced results or runs that did not finish.',
    unreadable:
      '{n, plural, one {{doc} is there but could not be read} other {# files, {doc} among them, are there but could not be read}}. If a sync program (OneDrive, Dropbox) holds the project folder, wait for it and check again. Until then, files they may name are not offered for removal.',
    missingPart:
      '{name, select, none {{what}} other {“{name}”}}: {n, plural, one {a file is} other {# files are}} missing or cut short, so it cannot be opened. {redo}',
    missingPhotos:
      '{n, plural, one {# photo is} other {# photos are}} missing from the project’s storage. Remove {n, plural, one {it} other {them}} from the project and import {n, plural, one {it} other {them}} again.',
    depthIncomplete:
      '{n, plural, one {# depth map is} other {# depth maps are}} incomplete. Take {n, plural, one {it} other {them}} out, then run Depth Maps to make {n, plural, one {it} other {them}} again.',
  },
  redo: {
    reconstruction: 'Run the step that made it again (Sparse Model, Dense Model or Mesh), or remove it.',
    matches: 'Run Match Features again.',
    products: 'Build the DEM or orthophoto again, or remove it.',
    depth: 'Run Depth Maps again.',
    other: 'Run the step that made it again.',
  },
}
