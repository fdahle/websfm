// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Project settings ▸ Automatic backups (components/modals/project/ProjectHistoryModal.vue,
// core/documentHistory.js).
export default {
  title: 'Automatic Backups',
  intro:
    'Deleted or changed something by mistake? WebSfM makes a backup of what you enter by hand before you change it, and you can restore it here. Restoring one list, such as the GCPs, leaves everything else as it is.',
  notAll: 'Photos, models and products are not in these backups. Export Project saves the whole project.',
  open: 'Restore a backup…',
  loading: 'Reading the backups…',
  none: 'No backups yet. WebSfM makes one by itself when you change GCPs, scale bars, sensors, camera positions, measurements, vector layers, 3D lines or workflows you entered earlier.',
  now: 'Now',
  nothingNow: 'none',
  effect: 'Restoring {list}',
  same: 'Same as now',
  change: {
    removed: 'brings back {n, number}',
    added: 'removes {n, number} added since',
    changed: 'undoes changes to {n, number}',
  },
  restore: 'Restore',
  sameReason: 'This backup is the same as what you have now',
  unreadable: 'could not be read',
  close: 'Close',
  busy: 'Wait for the run to finish',
  working: 'Restoring the backup…',
  noProject: 'Open a project first',
  doc: {
    gcps: 'GCPs',
    sensors: 'Sensors',
    poses: 'Camera positions',
    scalebars: 'Scale bars',
    measurements: 'Measurements',
    footprints: 'Vector layers',
    vectors3d: '3D lines',
    workflows: 'Workflows',
  },
  summary: {
    gcps: '{n, plural, one {# GCP} other {# GCPs}}',
    sensors: '{n, plural, one {# sensor} other {# sensors}}',
    poses: '{n, plural, one {# camera position} other {# camera positions}}',
    scalebars: '{n, plural, one {# scale bar} other {# scale bars}}',
    measurements: '{n, plural, one {# measurement} other {# measurements}}',
    footprints: '{n, plural, one {# layer} other {# layers}}',
    vectors3d: '{n, plural, one {# 3D line} other {# 3D lines}}',
    workflows: '{n, plural, one {# workflow} other {# workflows}}',
  },
  confirm: {
    title: 'Restore this backup?',
    message:
      '{now, select, none {Restores {then}} other {Replaces the {now} you have now with the {then}}} from {when}. The project is loaded again; nothing else in it changes. What you have now is backed up first, so you can switch back.',
    restore: 'Restore',
  },
}
