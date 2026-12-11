// Words many dialogs share. ICU MessageFormat: `{n, number}` formats a number in the
// user's language, `{n, plural, one {…} other {…}}` picks the form.
export default {
  off: 'off',
  enabled: 'Enabled',
  // A dialog's Run button while a number field is blank or out of its range.
  invalidNumbers: 'Check {fields}: a value is blank or out of range',
  invertedRange: '{field}: the lower value is above the upper one',
  cancel: 'Cancel',
  min: 'min',
  max: 'max',
  units: 'units',
  source: 'Source',
  cloud: 'Cloud',
  reset: 'Reset',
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
  },
  close: 'Close',
  closeTab: 'Close tab',
  dismiss: 'Dismiss',
  dontShowAgain: "Don't show this again",
  showAll: 'Show all {n, number}',
  // A step's progress after its label: "(3/12)".
  progress: '({done, number}/{total, number})',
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
}
