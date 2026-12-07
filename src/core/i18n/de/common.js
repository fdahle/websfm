// Deutsch: Wörter, die viele Dialoge teilen (en/common.js ist die Referenz).
export default {
  off: 'aus',
  enabled: 'Aktiviert',
  invalidNumbers: '{fields} prüfen: ein Wert fehlt oder liegt außerhalb des Bereichs',
  invertedRange: '{field}: der untere Wert liegt über dem oberen',
  cancel: 'Abbrechen',
  min: 'min',
  max: 'max',
  units: 'Einheiten',
  source: 'Quelle',
  cloud: 'Punktwolke',
  reset: 'Zurücksetzen',
  preset: { modified: '{preset} · geändert' },
  sourceOption: {
    cloud: '{name} — {count, plural, one {# Punkt} other {# Punkte}}{tags}',
    mesh: '{name} — {count, plural, one {# Dreieck} other {# Dreiecke}}{tags}',
    reference: '{name}{tags}',
    referenceMesh: '{name} (Mesh){tags}',
    main: 'Haupt',
    outdated: 'veraltet',
  },
  close: 'Schließen',
  discard: {
    title: 'Änderungen verwerfen?',
    message: 'Die Änderungen in diesem Dialog wurden noch nicht übernommen.',
    confirm: 'Verwerfen',
  },
  nothingToShow: 'Nichts anzuzeigen.',
  advanced: 'Erweitert',
  dragResize: 'Ziehen, um die Größe zu ändern',
  showAdvanced: 'Erweiterte Einstellungen anzeigen',
  noAdvanced: 'Hier gibt es keine erweiterten Einstellungen',
  advancedHidden:
    '{n, plural, one {# erweiterte Einstellung ausgeblendet} other {# erweiterte Einstellungen ausgeblendet}}',
  save: {
    saved:
      'Alle Änderungen sind gespeichert: WebSfM speichert beim Arbeiten. Weiteres ▸ Projekt exportieren schreibt eine Projektdatei.',
    failed: 'Speichern fehlgeschlagen. Die Konsole sagt, warum.',
    noProject: 'Es ist kein Projekt geöffnet.',
  },
  length: '{v, number, ::@##} {unit}',
}
