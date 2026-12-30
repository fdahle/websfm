// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Realen Maßstab setzen (components/modals/georef/ScaleBarsModal.vue) und warum ein
// Maßstab nicht gemessen werden kann (stores/reconstruction/scaling.js).
export default {
  title: 'Realen Maßstab setzen',
  noModelWarn:
    'Erstellen Sie zuerst das Sparse-Modell — ein Maßstab wird <strong>über die Rekonstruktion</strong> gemessen, seine Endpunkte brauchen also Kameraposen.',
  intro:
    'Nutzen Sie eine Strecke, die Sie am realen Objekt gemessen haben, um diese Rekonstruktion von Modelleinheiten in Meter umzurechnen. Wählen Sie zwei genaue physische Punkte — etwa gegenüberliegende Ecken eines Lineals oder einer Objektkante — und geben Sie die reale Strecke dazwischen ein.',
  status: {
    georef:
      'Dieses Projekt ist georeferenziert ({crs}), daher bestimmt die Georeferenz den Maßstab. Die Maßstäbe unten werden als unabhängige Prüfungen berichtet.',
    scalebars:
      'Maßstab: {scale, number, ::.######} m je Modelleinheit aus {n, plural, one {# Maßstab} other {# Maßstäben}}, RMS {rms, number, ::.###} m.',
    stale:
      'Der eingepasste Maßstab ist veraltet ({reason}). Messungen werden in Modelleinheiten gezeigt, bis Sie ihn erneut anwenden.',
    none: 'Noch kein Maßstab — Längen in diesem Projekt sind nur maßstäblich (Modelleinheiten).',
  },
  staleReason: {
    none: 'keiner',
    unstamped: 'er hält nicht fest, auf welchem Modell er eingepasst wurde',
    rebuilt: 'Modell neu erstellt',
    changed: 'Messungen geändert',
  },
  steps: 'Schritte zum Maßstab',
  setUp: 'Eine <term>bekannte Strecke</term> einrichten',
  step: {
    first: 'Den ersten physischen Punkt markieren',
    second: 'Den zweiten physischen Punkt markieren',
    distance: 'Die real gemessene Strecke eingeben',
  },
  progress: {
    notSet: 'Nicht gesetzt',
    notRegistered: 'Kamera ist nicht registriert',
    removed: 'Punkt wurde entfernt',
    marks: '{name} · {n, number} von 2 Markierungen im Foto{done, select, yes { ✓} other {}}',
    ready: 'Bereit, den Maßstab zu setzen ✓',
    enter: 'Geben Sie sie in der hervorgehobenen Zeile unten ein',
    after: 'Nachdem beide Punkte markiert sind',
  },
  removedImage: '(Bild entfernt)',
  removedMarker: '(Marker entfernt)',
  noModel:
    'Erstellen Sie zuerst das Sparse-Modell (Rekonstruktion ▸ Sparse-Modell): Punkte werden in ausgerichteten Fotos markiert.',
  working: 'Läuft…',
  needsBar: 'Braucht eine Strecke mit beiden Punkten in zwei Fotos markiert und eingegebener realer Länge.',
  action: {
    another: 'Punkt 1 für eine weitere Strecke markieren',
    first: 'Punkt 1 in Fotos markieren',
    continue: 'Punkt {n, number} weiter markieren',
    mark: 'Punkt {n, number} in Fotos markieren',
  },
  pointName: '{bar} Punkt {n, number}',
  markHint:
    'Dieses Fenster schließt sich. Klicken Sie denselben <strong>physischen Punkt</strong> in zwei verschiedenen Fotos an. Nach der zweiten Markierung öffnet sich diese Einrichtung wieder.',
  distanceHint:
    'Beide Punkte sind bereit. Geben Sie die gemessene Strecke unten im Feld <strong>Reale Strecke</strong> ein, wählen Sie ihre Einheit und klicken Sie dann auf <strong>Projektmaßstab setzen</strong>.',
  known: 'Bekannte Strecken',
  useExisting: '+ Vorhandene Punkte nutzen',
  useExistingTip: 'Eine Zeile hinzufügen und aus vorhandenen Punkten oder registrierten Kamerazentren wählen',
  advanced: 'Erweitert: Auch Kamerazentren lassen sich als Endpunkte wählen.',
  empty:
    'Beginnen Sie oben mit „Punkt 1 in Fotos markieren“. Eine Zeile für die bekannte Strecke entsteht dabei von selbst.',
  column: {
    use: 'Nutzen',
    useTip: 'Diesen Maßstab in die Einpassung aufnehmen',
    label: 'Bezeichnung',
    point: 'Punkt {n, number}',
    real: 'Reale Strecke',
    realTip: 'Die Strecke, die Sie in der realen Welt gemessen haben',
    uncertainty: 'Unsicherheit',
    uncertaintyTip: 'Optionale 1σ-Unsicherheit Ihrer realen Messung. Leer lassen für gleiches Gewicht.',
    unit: 'Einheit',
    model: 'Modellstrecke',
    modelTip: 'Strecke zwischen den Punkten in der unskalierten Rekonstruktion',
    scaled: 'Skaliertes Ergebnis',
    scaledTip: 'Rekonstruierte Strecke nach Anwenden des aktuellen Maßstabs',
    difference: 'Differenz',
    differenceTip: 'Skaliertes Ergebnis minus reale Strecke. Kleiner ist besser.',
  },
  pick: '— wählen —',
  markers: 'Marker',
  cameras: 'Kamerazentren',
  weighting: { equal: 'gleiches Gewicht', inverse: 'inverse Varianz' },
  normalized: '{sigma, number, ::.00}σ · {weighting}',
  remove: 'Diesen Maßstab entfernen',
  removeTitle: 'Maßstab entfernen?',
  removeMessage: 'Den Maßstab „{name}“ entfernen? Seine beiden Punkte bleiben als Marker.',
  footer:
    'Den Maßstab zu setzen wendet eine Einheitenumrechnung auf das ganze Projekt an. Er wird bei jeder Nutzung gegen das Modell und Ihre Markierungen geprüft.',
  recalculate: 'Maßstab neu berechnen',
  set: 'Projektmaßstab setzen',
  reason: {
    noEndpoint: 'kein Endpunkt',
    imageRemoved: 'Bild entfernt',
    notRegistered: '{name} ist nicht registriert',
    markerRemoved: 'Marker entfernt',
    notMarker: '{name} ist kein Marker mehr',
    disabled: '{name} ist deaktiviert',
    needsMarks: '{name} braucht ≥2 Markierungen in registrierten Bildern',
    noTriangulation: '{name} wurde nicht trianguliert',
    endpointMissing: 'Endpunkt fehlt',
    samePoint: 'beide Endpunkte sind derselbe Punkt',
    distance: 'Strecke muss > 0 sein',
    coincide: 'Endpunkte fallen im Modell zusammen',
  },
}
