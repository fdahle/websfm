// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Rekonstruktion ▸ Vor-Ort-Prüfung (components/modals/pipeline/FieldCheckModal.vue).
export default {
  title: 'Vor-Ort-Prüfung',
  subtitle: '{n, plural, one {# Foto} other {# Fotos}}',
  intro:
    'Eine schnelle Prüfung vor Ort, bevor Sie gehen, ob sich die Fotos ausrichten lassen und das Gebiet abdecken, damit eine Lücke auffällt, solange Sie noch Fotos aufnehmen können. Sie funktioniert offline.',
  step: {
    quality: 'Bildqualität',
    align: 'Schnelle Ausrichtung',
    coverage: 'Abdeckungskarte',
  },
  field: {
    imageQuality: 'Unscharfe Fotos und Beinahe-Duplikate markieren',
  },
  effect: {
    quality:
      'Bewertet {n, plural, one {# Foto} other {# Fotos}} auf Schärfe und Beinahe-Duplikate und gruppiert die markierten; kein Foto wird entfernt.',
    qualityDone:
      'Alle {photos, plural, one {# Foto ist} other {# Fotos sind}} schon bewertet: die markierten werden gruppiert.',
    qualityOff: 'Aus: Die Fotos werden nicht bewertet.',
    align:
      'Erkennt und matcht Features und baut ein Sparse-Modell aus {photos, plural, one {# Foto} other {# Fotos}} mit den Presets Niedrig. Noch gültige Keypoints, Matches oder ein Modell bleiben erhalten.',
    coverage:
      'Öffnet den Qualitätsbericht auf der Abdeckungskarte, sobald das Modell steht: wie viele Fotos jede Stelle sehen.',
  },
  short: {
    quality: '{n, plural, one {# Foto} other {# Fotos}} zu bewerten',
    qualityDone: 'alle bewertet',
    off: 'aus',
    align: 'Niedrig · {photos, plural, one {# Foto} other {# Fotos}}',
    coverage: 'am Ende',
  },
  later:
    'Keypoints, Matches und Modell sind schnelle: Führen Sie im Büro Features erkennen, Features matchen und Sparse-Modell mit Ihren üblichen Einstellungen erneut aus.',
  openBuilder: 'Im Workflow-Builder öffnen',
  busy: 'Warten Sie, bis der Lauf fertig ist',
  cancel: 'Abbrechen',
  run: 'Ausführen',
}
