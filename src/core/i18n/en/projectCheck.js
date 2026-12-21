// Project ▸ Check and Repair (components/modals/project/ProjectCheckModal.vue,
// core/projectCheck.js).
export default {
  title: 'Check and Repair Project',
  intro:
    'Compares the files in this project’s storage with what the project says it holds: parts that went missing, and files left behind that nothing uses. Nothing is changed until you choose Repair.',
  checking: 'Checking the project’s files…',
  checked: '{files, number} files, {size} checked.',
  allGood: 'Everything the project refers to is there, and nothing is left behind.',
  again: 'Check again',
  repair: '{n, plural, one {Repair # item} other {Repair # items}}',
  repairing: 'Repairing…',
  nothingToRepair: 'Nothing here can be repaired; the items above say what to do',
  busy: 'Wait for the run to finish',
  noProject: 'Open a project first',
  frees: 'frees {size}',
  level: { error: 'Missing', warn: 'Incomplete', info: 'Left over' },
  found: {
    unreadable:
      '{n, plural, one {{doc} is there but could not be read} other {# documents, {doc} among them, are there but could not be read}}, so nothing that depends on {n, plural, one {it} other {them}} is offered for removal. If a sync program (OneDrive, Dropbox) holds the project folder, wait for it and check again.',
    missingPart:
      '{name, select, none {{doc}} other {“{name}”}}: {n, plural, one {a saved part is} other {# saved parts are}} missing or cut short, so its data cannot be read. {redo}',
    missingPhotos:
      '{n, plural, one {# photo’s original file is} other {# photos’ original files are}} missing from the project. Remove {n, plural, one {the photo} other {them}} and import {n, plural, one {it} other {them}} again.',
    depthIncomplete:
      '{n, plural, one {# depth map lacks} other {# depth maps lack}} some of {n, plural, one {its files} other {their files}}. Repair leaves {n, plural, one {it} other {them}} out, so Depth Maps makes {n, plural, one {it} other {them}} again.',
    orphanParts: '{n, plural, one {# saved part} other {# saved parts}} that no document uses any more.',
    orphanPhotoFiles:
      '{n, plural, one {# file} other {# files}} (keypoints, descriptors, masks, previews or originals) of photos no longer in the project.',
    orphanDepth:
      '{n, plural, one {# depth map file} other {# depth map files}} of maps the depth index does not list, or staged by a run that did not finish.',
  },
  redo: {
    reconstruction: 'Run the step that made it again (Sparse Model, Dense Model or Mesh), or remove it.',
    matches: 'Run Match Features again.',
    products: 'Build the DEM or orthophoto again, or remove it.',
    depth: 'Run Depth Maps again.',
    other: 'Run the step that made it again.',
  },
  repaired:
    '{n, plural, one {# item repaired} other {# items repaired}}{size, select, none {} other {, {size} freed}}.',
}
