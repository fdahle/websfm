// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The project list: the start screen and the Projects dropdown
// (components/layout/ProjectPicker.vue).
export default {
  aria: 'Projects',
  projects: 'Projects',
  actions: 'Project actions',
  empty: 'No projects yet.',
  new: '+ New project…',
  edited: 'edited {date}',
  openElsewhere: 'open in another tab',
  openElsewhereTip: 'Open in another tab of WebSfM. Close it there to open it here.',
  elsewhere: {
    renamed: '“{from}” was renamed to “{name}” in another tab',
    moved: '“{name}” was moved {to, select, folder {to a folder} other {into this browser}} in another tab',
    deleted: '“{name}” was deleted in another tab',
  },
  local: 'Local',
  crsTip: 'Coordinate system {crs}',
  noCrsTip: 'No coordinate system: the model is in a local frame',
  storedFolder: 'Stored in the folder {name} on disk',
  storedBrowser: "Stored in this browser's private storage",
  rowTitle:
    '{kind, select, object {Object capture} other {Aerial}}, {version, select, none {creation version unknown} other {created with WebSfM v{version}}}',
  openExisting: 'Open existing',
  file: 'Project file…',
  fileSub:
    'A <code>.websfm</code> file, unpacked into {folder, select, yes {this browser or a folder} other {this browser}}',
  folder: 'Project folder…',
  folderSub: 'A folder on your disk, edited in place',
  folderNeeds: 'Needs {browsers}',
  folderNeedsSub: 'A folder on your disk. Needs {browsers}.',
  tryExample: 'Try an example',
  example: {
    aukerman: '42 drone photos of a park in Ohio, with GPS. Builds a dense cloud, DEM and orthophoto.',
  },
  exampleCredit: 'Photos: {credit} ({license}) · {size} download',
  usage: "WebSfM uses {size} of this browser's storage",
  mayClear:
    'The browser may clear it when the disk runs low: keep a project file{folder, select, yes {, or use a folder} other {}}.',
  keep: 'Ask the browser to keep it',
  declined:
    'The browser declined for now. Browsers usually agree once a site is used regularly, bookmarked or installed as an app.',
  askFailed: 'Could not ask: {error}',
  openFirst: 'Open this project first',
  menu: {
    settings: 'Project settings…',
    settingsTip: 'Edit this project’s properties and storage',
    rename: 'Rename',
    duplicate: '{folder, select, yes {Duplicate…} other {Duplicate}}',
    duplicateTip:
      '{folder, select, yes {Copy the whole project into another folder, to try other settings on the copy} other {Copy the whole project, to try other settings on the copy}}',
    exportFile: 'Export project file…',
    exportTip: 'Write the whole project into one .websfm file, to keep or to open elsewhere',
    toFolder: 'Move to folder…',
    toFolderTip: 'Move out of browser storage into a folder on disk',
    toBrowser: 'Move to browser storage',
    toBrowserTip: 'Copy into browser storage; the folder on disk is left in place',
    remove: '{folder, select, yes {Remove from WebSfM} other {Delete}}',
  },
  confirm: {
    title: '{folder, select, yes {Remove project?} other {Delete project?}}',
    message:
      '{folder, select, yes {Remove “{name}” from WebSfM? Its folder on disk is left untouched.} other {Delete “{name}”? This cannot be undone.}}',
    ok: '{folder, select, yes {Remove} other {Delete}}',
  },
}
