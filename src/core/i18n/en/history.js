// Other ▸ Earlier Versions (components/modals/project/ProjectHistoryModal.vue,
// core/documentHistory.js).
export default {
  title: 'Earlier Versions',
  intro:
    'GCPs, scale bars, sensors, camera positions, measurements, vector layers and workflows are kept as they were before each burst of edits, the last 20 of each. Putting one back reads the project again; the version it replaces is kept too.',
  loading: 'Reading the earlier versions…',
  none: 'No earlier versions yet: they are kept from the first edit after a few minutes.',
  restore: 'Restore',
  close: 'Close',
  busy: 'Wait for the run to finish',
  working: 'Putting the version back…',
  noProject: 'Open a project first',
  doc: {
    gcps: 'GCPs',
    sensors: 'Sensors',
    poses: 'Camera positions',
    scalebars: 'Scale bars',
    measurements: 'Measurements',
    footprints: 'Vector layers',
    workflows: 'Workflows',
  },
  summary: {
    gcps: '{n, plural, one {# GCP} other {# GCPs}}',
    sensors: '{n, plural, one {# sensor} other {# sensors}}',
    poses: '{n, plural, one {# camera position} other {# camera positions}}',
    scalebars: '{n, plural, one {# scale bar} other {# scale bars}}',
    measurements: '{n, plural, one {# measurement} other {# measurements}}',
    footprints: '{n, plural, one {# layer} other {# layers}}',
    workflows: '{n, plural, one {# workflow} other {# workflows}}',
  },
  confirm: {
    title: 'Restore an earlier version?',
    message:
      'The {doc} go back to how they were saved on {when}, and the project is read again. The {doc} as they are now are kept among the earlier versions.',
    restore: 'Restore',
  },
}
