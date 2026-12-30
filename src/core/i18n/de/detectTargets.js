// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Deutsch: Targets erkennen (en/detectTargets.js ist die Referenz).
export default {
  title: 'Targets erkennen',
  intro:
    'Findet die Mitte des Targets jedes GCP in den Fotos und setzt dort die Marke des GCP, als erkannt gekennzeichnet. Prüfen Sie sie in <strong>GCPs bearbeiten</strong> und georeferenzieren Sie dann erneut.',
  step: { targets: 'Targets', search: 'Wo gesucht wird', marks: 'Marken' },
  field: {
    kind: {
      label: 'Target-Art',
      option: { checker: 'Schachbrettmatte', apriltag: 'AprilTag 36h11', aruco: 'ArUco' },
    },
    arucoDict: { label: 'Wörterbuch' },
    sizeM: { label: 'Target-Größe' },
    searchPx: { label: 'Suchradius' },
    minScore: { label: 'Mindestwert' },
    addMarkers: { label: 'Marker für andere Tags hinzufügen' },
    replaceDetected: { label: 'Frühere Erkennungen ersetzen' },
  },
  run: 'Targets erkennen',
  disabled: {
    invalid:
      'Geben Sie eine Target-Größe über 0, einen Suchradius von mindestens 5 px und einen Mindestwert zwischen 0 und 1 ein',
    noPhotos: 'Keine Fotos zu durchsuchen',
    nothing: 'Nichts zu suchen: Ein GCP braucht Koordinaten und eine Georeferenzierung, oder Marken in zwei Fotos',
  },
  effect: {
    checker: 'Schachbrettmatten von {size, number} m, in diesen Fotos etwa {px, number} px breit.',
    checkerUnscaled:
      'Schachbrettmatten: Das Modell hat keinen Maßstab, daher wird eine mittlere Größe angenommen; eine Georeferenzierung oder Maßstäbe bestimmen sie.',
    nothing: 'Nichts zu suchen: Ein GCP braucht Koordinaten und eine Georeferenzierung, oder Marken in zwei Fotos.',
    search:
      '{places, plural, one {# Stelle} other {# Stellen}} in {photos, plural, one {# Foto} other {# Fotos}} für {gcps, plural, one {# GCP} other {# GCPs}}, jede im Umkreis von {radius, number} px um den Ort gesucht, an den das Modell sie setzt{unplaced}.',
    unplaced: '; {n, plural, one {# GCP} other {# GCPs}} ohne Koordinaten oder zwei Marken ausgelassen',
    marks:
      'Eine Erkennung braucht einen Wert von {score, number} oder mehr; Marken, die Sie gesetzt haben, bleiben{replace}.',
    replace: ', frühere Erkennungen werden ersetzt',
    keep: ', frühere Erkennungen ebenso',
    april: 'AprilTag-36h11-Tags',
    aruco: 'ArUco-Marker {dict}',
    tagsNoGcps: '{what}; noch keine GCPs, daher wird jedes gefundene Tag ein Marker.',
    tagsNoGcpsOff: '{what}; noch keine GCPs, und neue Marker sind aus: Es wird nichts gesetzt.',
    tagsGcps:
      '{what}: Ein GCP steht für das Tag mit der Nummer in seinem Namen ({tagged, number} von {gcps, plural, one {# GCP hat} other {# GCPs haben}} eine).',
    tagsSearch:
      'Jedes Tag in jedem von {photos, plural, one {# Foto} other {# Fotos}}, das ganze Bild in voller Auflösung; kein Modell nötig.',
    noPhotos: 'Keine Fotos zu durchsuchen.',
    tagMarksAdd:
      'Marken, die Sie gesetzt haben, bleiben{replace}; ein Tag, nach dem kein GCP benannt ist, wird ein Marker „Tag N“.',
    tagMarksSkip:
      'Marken, die Sie gesetzt haben, bleiben{replace}; ein Tag, nach dem kein GCP benannt ist, wird ausgelassen.',
  },
}
