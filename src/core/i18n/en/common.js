// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Words many dialogs share. ICU MessageFormat: `{n, number}` formats a number in the
// user's language, `{n, plural, one {…} other {…}}` picks the form.
export default {
  off: 'off',
  enabled: 'Enabled',
  recommended: 'Recommended',
  // A blank number field that the run fills in itself.
  auto: 'auto',
  // A dialog's Run button while a number field is blank or out of its range.
  invalidNumbers: 'Check {fields}: a value is blank or out of range',
  invertedRange: '{field}: the lower value is above the upper one',
  cancel: 'Cancel',
  remove: 'Remove',
  min: 'min',
  max: 'max',
  units: 'units',
  source: 'Source',
  cloud: 'Cloud',
  reset: 'Reset',
  // The name a new product gets, numbered when taken ("Dense cloud 2"), in the language of
  // the app when it is made; after that it is the user's name.
  defaultName: { dense: 'Dense cloud', mesh: 'Mesh', dem: 'DEM', ortho: 'Orthophoto' },
  // A quality preset the user has changed a setting of.
  preset: { modified: '{preset} · modified' },
  // An item in a dialog's Source list; {tags} is " · main", " · outdated" or nothing.
  sourceOption: {
    cloud: '{name} — {count, plural, one {# point} other {# points}}{tags}',
    mesh: '{name} — {count, plural, one {# triangle} other {# triangles}}{tags}',
    reference: '{name}{tags}',
    referenceMesh: '{name} (mesh){tags}',
    main: 'main',
    outdated: 'outdated',
    edited: 'edited',
    imported: 'imported',
  },
  // Two short facts in one step's chip.
  pair: '{a} · {b}',
  close: 'Close',
  closeTab: 'Close tab',
  dismiss: 'Dismiss',
  dontShowAgain: "Don't show this again",
  showAll: 'Show all {n, number}',
  // A step's progress after its label: "(3/12)".
  progress: '({done, number}/{total, number})',
  // A text file's column delimiter (core/io/gcp.js DELIMITER_OPTIONS), by id.
  delimiter: { tab: 'Tab', comma: 'Comma', semicolon: 'Semicolon', space: 'Whitespace' },
  zoom: { label: 'Zoom (%)', edit: 'Zoom — click to type a value' },
  tiledRaster: 'Tiled raster',
  thumb: {
    sourceLost: 'Image file no longer available — re-add the file',
    decodeFailed: 'Preview unavailable — decode failed',
  },
  browserWarning: {
    title: 'In this browser',
    systemInfo: '<strong>Other ▸ System info</strong> shows what this browser offers.',
    otherBrowser:
      'Chrome and Edge have all of these (WebGPU where the graphics driver allows it). <strong>Other ▸ System info</strong> shows what this browser offers.',
  },
  // Closing a dialog with edits not yet applied (a click beside it is easily made).
  discard: {
    title: 'Discard your changes?',
    message: 'The changes in this dialog have not been applied yet.',
    confirm: 'Discard',
  },
  nothingToShow: 'Nothing to show.',
  advanced: 'Advanced',
  // A panel's edge that can be dragged.
  dragResize: 'Drag to resize',
  showAdvanced: 'Show advanced settings',
  // The footer's switch where nothing would show: a Settings tab whose rows all show, a
  // dialog whose steps have no advanced fields now.
  noAdvanced: 'There are no advanced settings here',
  advancedHidden: '{n, plural, one {# advanced setting hidden} other {# advanced settings hidden}}',
  // Ctrl+S (app.save): WebSfM saves as you work, so the key waits for the writes and says so.
  save: {
    saved: 'All changes are saved: WebSfM saves as you work. Other ▸ Export Project writes a project file.',
    failed: 'Saving failed. The console says why.',
    noProject: 'No project is open.',
  },
  // A length in project units, three significant digits ("0.05 units", "1,230 m").
  length: '{v, number, ::@##} {unit}',
  // A feature not yet checked on enough real data (its hover says what is open).
  experimental: 'Experimental',
  // The confirmation dialog's defaults.
  confirm: { title: 'Are you sure?', ok: 'Confirm', dontAsk: "Don't ask again" },
  // The gate on phones and tablets (layout/MobileWarning.vue).
  mobileWarning: {
    title: 'WebSfM is not designed for mobile',
    what: 'This is a desktop photogrammetry application. It runs feature detection, bundle adjustment and dense reconstruction directly in your browser, and it expects a large window, a mouse and plenty of memory.',
    risk: '<strong>Mobile layout is not supported.</strong> On a phone or tablet the interface will be cramped or unusable, processing may be very slow, and larger projects are likely to run out of memory and fail.',
    advice: 'For real work, please open WebSfM on a desktop or laptop in a Chromium-based browser.',
    ok: 'I understand — continue anyway',
  },
  // A tab strip's right-click menu (layout/TabContextMenu.vue).
  tabMenu: {
    close: 'Close',
    others: 'Close others',
    noOthers: 'No other tabs are open',
    left: 'Close to the left',
    noLeft: 'No tabs to the left',
    right: 'Close to the right',
    noRight: 'No tabs to the right',
    all: 'Close all',
  },

  // Saves that failed (layout/UnsavedChangesCard.vue).
  unsaved: {
    title: 'Unsaved changes',
    fullTitle: 'Browser storage is full',
    notSaved: '{n, plural, one {# change} other {# changes}} could not be saved.',
    moveHint: 'Move the project to a folder on your disk, and they are saved there.',
    freeHint: 'Free space, then retry: delete another project, or clear the recomputable data in Project settings.',
    diskFull: 'The disk holding the project folder is full: free space on it, then retry.',
    writeFailed: 'Storage write failed',
    waitSaves: 'Wait for the saves in progress to finish',
    move: 'Move to folder…',
    projectSettings: 'Project settings…',
    retry: 'Retry saving',
    dismissTitle: 'Dismiss the unsaved changes?',
    dismissMessage:
      '{n, plural, one {# change} other {# changes}} could not be saved. They stay in this session, and are lost when the page closes or the project is switched.',
  },
  // A new version deployed (layout/UpdatePrompt.vue). {waitFor} is one of waitFor.*.
  update: {
    title: 'A new version of WebSfM is available',
    later: 'Later',
    reload: 'Reload',
    waitFor: {
      run: 'the current run has finished',
      workflow: 'the workflow has finished',
      opening: 'the project has opened',
      images: 'the images are imported',
      rasters: 'the rasters are imported',
      saving: 'the project is saved',
      saveFailed: 'the failed save is resolved (see the console)',
      other: 'the current task has finished',
    },
    staleBusy: 'Part of this tab could not be loaded because it is on an old version: it reloads once {waitFor}.',
    stale: 'Part of this tab could not be loaded because it is on an old version: reload to switch to the new one.',
    switchingOnce: 'Switching to it once {waitFor}.',
    switching: 'Switching to it…',
    otherTab: 'It is already active in another tab, so this tab reloads once {waitFor}.',
    reloadOnce: 'You can reload once {waitFor}.',
    reloadTo: 'Reload to switch to it.',
    reloadTip: 'You can reload once {waitFor}',
    // version.json names another build than this tab's (composables/useAppUpdate.js).
    versions: '{deployed} is on the site; this tab runs {running}.',
    // version.json was redirected to a sign-in page (dev and experimental sites).
    signInTitle: 'WebSfM could not check for a new version',
    signIn: 'The site asks you to sign in again. Reload to sign in and get the newest version.',
    signInBusy: 'The site asks you to sign in again. You can reload once {waitFor}.',
  },
  // What a tool needs before it can run: one wording wherever it is the reason.
  need: {
    denseCloud: 'No dense cloud yet: build one with Reconstruct ▸ Dense Model, or import one',
    mesh: 'No mesh yet: build one with Reconstruct ▸ Mesh, or import one',
    dem: 'Build a DEM first (Reconstruct ▸ DEM)',
    sparse: 'Build a sparse model first (Reconstruct ▸ Sparse Model)',
  },
  // Under a mesh tool's source (Clean, Smooth, Decimate).
  newMeshHint: 'The result is a new mesh; this one is left untouched.',
}
