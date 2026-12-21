// Weiteres ▸ Frühere Versionen (components/modals/project/ProjectHistoryModal.vue).
export default {
  title: 'Frühere Versionen',
  intro:
    'GCPs, Maßstäbe, Sensoren, Kamerapositionen, Messungen, Vektorebenen und Workflows werden so aufbewahrt, wie sie vor jeder Reihe von Änderungen waren, die letzten 20 von jedem. Eine zurückzuholen liest das Projekt neu; die ersetzte Version wird ebenfalls aufbewahrt.',
  loading: 'Frühere Versionen werden gelesen…',
  none: 'Noch keine früheren Versionen: Sie werden ab der ersten Änderung nach einigen Minuten aufbewahrt.',
  restore: 'Wiederherstellen',
  close: 'Schließen',
  busy: 'Warten, bis der Lauf fertig ist',
  working: 'Version wird zurückgeholt…',
  noProject: 'Zuerst ein Projekt öffnen',
  doc: {
    gcps: 'GCPs',
    sensors: 'Sensoren',
    poses: 'Kamerapositionen',
    scalebars: 'Maßstäbe',
    measurements: 'Messungen',
    footprints: 'Vektorebenen',
    workflows: 'Workflows',
  },
  summary: {
    gcps: '{n, plural, one {# GCP} other {# GCPs}}',
    sensors: '{n, plural, one {# Sensor} other {# Sensoren}}',
    poses: '{n, plural, one {# Kameraposition} other {# Kamerapositionen}}',
    scalebars: '{n, plural, one {# Maßstab} other {# Maßstäbe}}',
    measurements: '{n, plural, one {# Messung} other {# Messungen}}',
    footprints: '{n, plural, one {# Ebene} other {# Ebenen}}',
    workflows: '{n, plural, one {# Workflow} other {# Workflows}}',
  },
  confirm: {
    title: 'Frühere Version wiederherstellen?',
    message:
      'Die {doc} werden so zurückgeholt, wie sie am {when} gespeichert waren, und das Projekt wird neu gelesen. Die {doc} von jetzt bleiben unter den früheren Versionen.',
    restore: 'Wiederherstellen',
  },
}
