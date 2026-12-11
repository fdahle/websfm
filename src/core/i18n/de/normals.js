// Deutsch: Normalen schätzen (en/normals.js ist die Referenz).
export default {
  title: 'Normalen schätzen',
  hasNormals: '{label} · hat Normalen',
  sourceHint: 'Fügt eine neue Wolke mit Normalen hinzu; diese bleibt unverändert.',
  resultName: '{name} (Normalen)',
  step: { fit: 'Lokale Ebenen einpassen', orient: 'Ausrichten' },
  field: {
    k: { label: 'Nachbarn', hint: 'Mehr glättet stärker und dauert länger; weniger erhält scharfe Kanten.' },
    orient: {
      label: 'Punktnormalen zeigen',
      option: {
        auto: 'Automatisch',
        cameras: 'Zu den Kameras',
        up: 'Nach oben (+Z)',
        existing: 'Bisherige Seite behalten',
      },
      noCameras: 'Braucht ein Sparse-Modell (Rekonstruktion ▸ Sparse-Modell)',
      noNormals: 'Diese Wolke hat noch keine Normalen',
    },
  },
  run: 'Schätzen',
  disabled: {
    noSource:
      'Noch keine Dense-Punktwolke: Erstellen Sie eine mit Rekonstruktion ▸ Dense-Modell, oder importieren Sie eine',
    k: 'Verwenden Sie mindestens 6 Nachbarn',
  },
  effect: {
    fit: '{n, plural, one {Der eine Punkt erhält} other {Jeder der # Punkte erhält}} die Normale einer Ebene, die in seine {k, number} nächsten Nachbarn eingepasst ist.',
    orient: {
      cameras: 'Jede Normale wird zur nächsten Kamera gedreht: richtig für Wände und Überhänge.',
      up: 'Jede Normale wird nach oben (+Z) gedreht: richtig für Gelände, von oben gesehen.',
      existing:
        'Jede Normale behält die Seite, zu der die bisherigen Normalen der Wolke zeigen; nur die Richtung wird neu geschätzt.',
    },
    auto: 'Automatisch: {text}',
  },
}
