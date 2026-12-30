// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Deutsch: Fiducials erkennen (en/fiducialDetect.js ist die Referenz).
export default {
  title: 'Fiducials erkennen',
  percent: '{v, number, ::percent}',
  noImages: 'Diesem Filmsensor sind keine Bilder zugeordnet.',
  family: {
    label: 'Markentyp',
    generic: { label: 'Allgemein', blurb: 'Punkt, Kreuz oder Ring' },
    rightAngle: { label: 'Rechter Winkel', blurb: 'L-förmige Ecke' },
    cut45: { label: '45°-Schnitt', blurb: 'Diagonale Kerbe' },
    frame: { label: 'Rahmen', blurb: 'Ecke des Filmrands' },
  },
  hint: {
    generic:
      'Findet Punkte, Kreuze, Ringe und Ringe mit Kreuz automatisch: Marken, die um eine Vierteldrehung gedreht ' +
      'gleich aussehen, auf leerem Film, geprüft am Rest des Bildflugs. Hier beginnen.',
    rightAngle: 'Zwei Striche im rechten Winkel, wie bei Kameras mit Eckkerben. Alle vier Lagen werden versucht.',
    cut45: 'Eine 45°-Diagonale über die Ecke mit einem kleinen versetzten Punkt.',
    frame:
      'Ohne Markenvorlage: Die Ecke des erkannten Filmrahmens wird direkt gemessen. Für Scans mit fehlenden, ' +
      'abgeschnittenen oder unleserlichen Marken.',
  },
  step: {
    search: 'Filmrahmen durchsuchen',
    match: 'Vorlage zuordnen',
    store: 'Marken speichern',
  },
  field: {
    positions: { label: 'Lage der Marken', hint: 'Wo die Marken relativ zum erkannten Filmrahmen erwartet werden.' },
    tolerance: 'Toleranz',
    polarity: {
      label: 'Polarität',
      hint: 'Ob die Marken dunkler oder heller als der umgebende Film sind. Auto versucht beides.',
    },
    overwrite: 'Vorhandene Erkennungen überschreiben',
    masks: {
      label: 'Hintergrundmasken erzeugen',
      hint: 'Maskiert den Scannerhintergrund außerhalb des Filmrahmens; vereint mit einer vorhandenen Maske, außer Überschreiben ist eingeschaltet.',
    },
  },
  positions: { corners: 'Ecken', sides: 'Seiten', both: 'Ecken und Seiten' },
  polarity: { auto: 'Auto', dark: 'Dunkle Marken', light: 'Helle Marken' },
  slot: {
    cornerTl: 'Ecke oben links',
    cornerTr: 'Ecke oben rechts',
    cornerBr: 'Ecke unten rechts',
    cornerBl: 'Ecke unten links',
    sideTop: 'Oberer Rand',
    sideRight: 'Rechter Rand',
    sideBottom: 'Unterer Rand',
    sideLeft: 'Linker Rand',
  },
  reason: {
    missingSlot: 'Hier nichts gefunden',
    weakPeak: 'Übereinstimmung zu schwach',
    twoPeaks: 'Zwei ähnliche Kandidaten',
    frameUncertain: 'Filmrahmen unsicher',
    batchOutlier: 'Weicht vom Rest ab',
    shapeInconsistent: 'Bricht die Symmetrie der Anordnung',
  },
  column: {
    image: 'Bild',
    found: 'Gefunden',
    review: 'Prüfen',
    confidence: 'Konfidenz',
    frame: 'Rahmen',
    position: 'Lage',
    reason: 'Grund',
  },
  results: {
    title: 'Ergebnisse',
    accepted: 'Angenommene Marken',
    existed: '{n, number} gab es schon vor diesem Lauf',
    complete: 'Vollständige Bilder',
    review: 'Zu prüfen',
    notStored: 'Wartet auf Prüfung',
    masks: 'Erzeugte Masken',
    empty: 'Es wurden keine Bilder durchsucht.',
  },
  review: {
    title: 'Zu prüfen',
    hint: 'Unsichere Kandidaten warten hier, auch nachdem Sie den Dialog schließen, und werden erst zu Marken, wenn Sie sie annehmen.',
    accept: 'Annehmen',
    reject: 'Verwerfen',
    minConfidence: 'Konfidenz mindestens',
    acceptAll: 'Alle annehmen ({n, number})',
    noneAbove: 'Keine wartende Marke erreicht {pct, number} %: senken Sie die Konfidenz',
    cannotAccept:
      'Hier wurde nichts gemessen: Öffnen Sie das Bild, klicken Sie mit der rechten Maustaste auf die Mitte der Marke und wählen Sie Fiducial setzen…',
  },
  progress: 'Erkenne {done, number} / {total, number}…',
  disabled: {
    running: 'Warten Sie, bis die Erkennung fertig ist',
    noImages: 'Diese Kameragruppe hat keine Bilder',
  },
  cancelTitle: 'Erkennung abbrechen und schließen; aus diesem Lauf wird nichts gespeichert',
  done: 'Fertig',
  run: 'Fiducials erkennen',
  running: 'Erkenne…',
  effect: {
    where: {
      corners: 'den vier Ecken',
      sides: 'den vier Randmitten',
      both: 'den Ecken und Randmitten',
    },
    search: {
      generic:
        '{images, plural, one {# Bild wird} other {# Bilder werden}} an {where} des Filmrahmens nach Marken durchsucht, ' +
        'die um eine Vierteldrehung gedreht gleich aussehen (Punkte, Kreuze, Ringe), auf leerem Film; danach passt der ' +
        'Bildflug jeden Scan an seine gemeinsame Anordnung an und findet die Marken, die ein Scan übersehen hat.',
      other:
        '{images, plural, one {# Bild wird} other {# Bilder werden}} an {where} des Filmrahmens durchsucht; bei ' +
        '{tolerance, number} % Toleranz gehen umso mehr schwache Kandidaten zur Prüfung, statt verworfen zu werden, je höher sie ist.',
    },
    match: {
      frame: 'Nicht verwendet: Der Typ Rahmen misst die Filmecke, keine Marke.',
      generic:
        'Jede Lage wird mit ihrer Marke zugeordnet, wie der Bildflug sie zeigt, aus den Scans gelernt; helle und dunkle Marken gleichermaßen.',
      auto: 'Polarität: Dunkle und helle Marken werden beide versucht.',
      dark: 'Polarität: Marken dunkler als der Film.',
      light: 'Polarität: Marken heller als der Film.',
    },
    store: {
      keep: 'Vorhandene angenommene Erkennungen bleiben erhalten.',
      keepMask:
        'Vorhandene angenommene Erkennungen bleiben erhalten; eine Hintergrundmaske außerhalb des Filmrahmens kommt hinzu.',
      replace: 'Vorhandene Erkennungen werden ersetzt.',
      replaceMask:
        'Vorhandene Erkennungen werden ersetzt; eine Hintergrundmaske außerhalb des Filmrahmens kommt hinzu.',
    },
  },
  short: {
    noImages: 'keine Bilder',
    search: '{images, plural, one {# Bild} other {# Bilder}} · {where}',
    where: { corners: 'Ecken', sides: 'Randmitten', both: 'Ecken + Ränder' },
    match: {
      frame: 'Filmecke',
      generic: 'je Bildflug gelernt',
      auto: 'Auto-Marken',
      dark: 'dunkle Marken',
      light: 'helle Marken',
    },
    store: {
      keep: 'Angenommene behalten',
      keepMask: 'behalten · Maske',
      replace: 'ersetzen',
      replaceMask: 'ersetzen · Maske',
    },
  },
}
