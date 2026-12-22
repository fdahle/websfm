// Projekteinstellungen ▸ Änderungsverlauf (en/history.js ist die Referenz).
export default {
  title: 'Änderungsverlauf',
  intro:
    'Was Sie von Hand bearbeiten, wird so aufbewahrt, wie es vor jeder Runde von Änderungen war. So können Sie dahin zurück, etwa nachdem Sie GCPs gelöscht oder Messungen geleert haben.',
  open: 'Änderungsverlauf öffnen…',
  loading: 'Der Verlauf wird gelesen…',
  none: 'Noch nichts, wohin Sie zurückkönnen. Eine Version wird aufbewahrt, wenn Sie GCPs, Maßstäbe, Sensoren, Kamerapositionen, Messungen, Vektorebenen oder Workflows ändern, ab der zweiten Runde von Änderungen.',
  now: 'Jetzt',
  nothingNow: 'keine',
  since: 'seitdem {list}',
  same: 'wie jetzt',
  change: {
    added: '{n, number} hinzugefügt',
    changed: '{n, number} geändert',
    removed: '{n, number} entfernt',
  },
  restore: 'Dahin zurück',
  sameReason: 'Diese Version ist dieselbe wie jetzt',
  unreadable: 'ließ sich nicht lesen',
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
    title: 'Zu dieser Version zurück?',
    message:
      '{doc}: zurück zur Version vom {when}. Sonst ändert sich nichts im Projekt. Die jetzige Version bleibt in dieser Liste, sodass Sie zu ihr zurückkehren können.',
    restore: 'Zurück',
  },
}
