// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Rekonstruieren ▸ Sparse-Modell (components/modals/pipeline/ReconstructModal.vue).
export default {
  preset: {
    low: { label: 'Niedrig', blurb: 'Schneller · lockerere Schwelle, weniger Ausgleichsiterationen' },
    medium: { label: 'Mittel', blurb: 'Ausgewogener Standard für die meisten Projekte' },
    high: { label: 'Hoch', blurb: 'Langsamer · strengere Schwelle, mehr Ausgleichsiterationen' },
  },
  filmGuess: {
    text:
      '{n, plural, one {# Foto sieht} other {# Fotos sehen}} wie gescannter Film aus ({why}), aber ' +
      '{groups, plural, one {sein Sensor ist} other {ihre # Sensoren sind}} nicht auf Film gesetzt: die Brennweite ' +
      'beginnt bei der Schätzung für eine Digitalkamera, viel zu lang für eine Luftbild-Filmkamera. Als Film beginnt ' +
      'sie bei einem 6-Zoll-Objektiv auf 9-Zoll-Film, und die Selbstkalibrierung verfeinert sie.',
    film: 'Als Film behandeln',
    digital: 'Sie sind digital',
  },
  title: 'Sparse-Rekonstruktion',
  titleGcp: 'Mit Passpunkten ausgleichen',
  adjustIntro:
    'Das Sparse-Modell wird neu berechnet, die geeigneten GCPs in der Bündelausgleichung. Gelingt das, wird ' +
    'das Modell automatisch in das Projekt-CRS eingepasst.',
  model: 'Modell',
  mode: 'Modus',
  modes: { add: 'Zum Modell hinzufügen', rebuild: 'Neu berechnen' },
  existingCameras: 'Vorhandene Kameras',
  existing: { auto: 'Auto (empfohlen)', fixed: 'Fest', refined: 'Verfeinert' },
  step: {
    register: 'Bilder registrieren',
    ba: 'Bündelausgleichung',
    calibration: 'Selbstkalibrierung',
    rollingShutter: 'Rolling Shutter',
    rig: 'Kamera-Rig',
    refraction: 'Atmosphärische Refraktion',
  },
  minMatches: 'Min. Korrespondenzen',
  minMatchesHint: 'Mindestzahl an 3D–2D-Paaren, um eine neue Kamera per PnP zu registrieren.',
  pts: 'Pkt.',
  reprj: 'Rückprojektionsschwelle',
  reprjHint:
    'Inlier-Schwelle für das RANSAC der Kamerapose. Kleiner = strenger. Gemessen in der Detektionsauflösung, ' +
    'daher passt sie sich verkleinerten Bildern an.',
  detectionPx: 'Detektions-px',
  baIterations: 'Iterationen der Bündelausgleichung',
  baIterationsHint:
    'Iterationen der Bündelausgleichung je Durchgang. 0 überspringt die Ausgleichung – und mit ihr die ' +
    'Selbstkalibrierung.',
  selfCal: 'Selbstkalibrierung',
  selfCalOption: {
    auto: 'Auto (empfohlen)',
    none: 'Aus – Sensortabelle verwenden',
    f: 'Brennweite',
    fcxcy: 'Brennweite + Hauptpunkt',
    fk1: 'Brennweite + radial k1',
    fcxcyk123: 'Brennweite + Hauptpunkt + k1,k2,k3',
    fcxcyk1234: 'Brennweite + Hauptpunkt + k1–k4 (Fisheye)',
    fcxcyk123pb: 'Volle Kalibrierung: + p1, p2, b1, b2',
  },
  selfCalHint: {
    auto:
      'Je Kameragruppe: eine mit kalibriertem Objektiv behält es; die anderen bestimmen Brennweite + k1, dann k2 / ' +
      'Hauptpunkt / k3 (k4 bei einem vierteiligen Fisheye), soweit ihre eigenen Fotos es erlauben. Feste Häkchen in ' +
      'der Sensortabelle gelten immer. Am besten für Kameras nur mit EXIF und für Filmscans.',
    none: 'Der Sensortabelle unverändert vertrauen; die Bündelausgleichung ändert die innere Orientierung nicht.',
    f: 'Eine gemeinsame Brennweite je Sensor bestimmen.',
    fcxcy: 'Brennweite und Hauptpunkt je Sensor bestimmen.',
    fk1: 'Brennweite und den ersten radialen Verzeichnungskoeffizienten bestimmen.',
    fcxcyk123:
      'Brennweite, Hauptpunkt und alle drei radialen Koeffizienten bestimmen (braucht viele gut verteilte Ansichten).',
    fcxcyk1234:
      'Brennweite, Hauptpunkt und alle vier Fisheye-Terme eines Fisheye-Objektivs (k1–k4) bestimmen; bei jedem anderen ' +
      'Objektiv wie k1,k2,k3.',
    fcxcyk123pb:
      'Brennweite, Hauptpunkt, k1–k3, die Dezentrierung p1, p2 und die Bildterme b1 (Affinität) und b2 ' +
      '(Nichtorthogonalität) bestimmen, wie Metashapes volle Kalibrierung. Braucht einen starken Kalibrierblock; ' +
      'bei einem Filmscan nehmen die Rahmenmarken die Affinität schon heraus. Das Ergebnis an Checkpoints prüfen.',
  },
  rollingShutter: 'Rolling Shutter',
  rollingShutterOption: { off: 'Aus', on: 'Auslesezeit schätzen' },
  rig: 'Multispektral-Rig',
  rigOption: { on: 'Eine Pose je Aufnahme', off: 'Eine Pose je Foto' },
  refraction: 'Atmosphärische Refraktion',
  refractionOption: { on: 'Korrigieren', off: 'Aus' },
  guidedMatching: 'Geführtes Matching',
  guidedMatchingOption: { off: 'Aus', on: 'Paare erneut durchsuchen' },
  fixedWhileAdding: 'Fest, solange Bilder zum Modell hinzugefügt werden: zum Ändern neu berechnen',
  needsBa: 'Braucht die Bündelausgleichung: ihre Iterationen über 0 setzen',
  noRig: 'Kein Multispektral-Rig unter den Bildern',
  cancel: 'Abbrechen',
  run: { gcp: 'Ausgleichen & georeferenzieren', add: 'Bilder hinzufügen', rebuild: 'Rekonstruktion starten' },
  effect: {
    add: {
      register:
        '{n, plural, one {# neues Bild kann} other {# neue Bilder können}} zu den {cams, plural, one {# Kamera} other {# Kameras}} des Modells kommen. ' +
        'Ein Bild wird aufgenommen, sobald mindestens {min, number} seiner Verknüpfungspunkte Punkte sehen, die schon im Modell sind, und RANSAC ' +
        'daraus seine Pose auf {px, number} px genau in der Detektionsauflösung findet.',
      ba: 'Die neuen Kameras und die Punkte, die sie sehen, werden verfeinert, jedes Mal bis zu {it, plural, one {# Iteration} other {# Iterationen}}; die Kameras des Modells halten sie fest.',
      baOff: 'Aus: Die neuen Kameras behalten die Posen, die die Registrierung gefunden hat.',
      calibration: 'Aus beim Hinzufügen von Bildern: Jede Kamera behält die Kalibrierung des Modells.',
      rollingShutter: 'Aus beim Hinzufügen von Bildern: Die neuen Kameras werden als Global Shutter gelöst.',
      rig: 'Aus beim Hinzufügen von Bildern: Jedes neue Foto bekommt eine eigene Pose.',
      refraction:
        'Aus beim Hinzufügen von Bildern: Die Fotos des Modells behalten ihre Korrektur, die neuen bekommen keine.',
    },
    register: {
      noPairs: 'Zuerst Features matchen: Bilder kommen über ihre gematchten Paare ins Modell.',
      on:
        '{n, plural, one {# Bild} other {# Bilder}}, verbunden durch {pairs, plural, one {# gematchtes Paar} other {# gematchte Paare}}, {n, plural, one {kann} other {können}} ins Modell kommen. ' +
        'Ein Bild wird aufgenommen, sobald mindestens {min, number} seiner Verknüpfungspunkte Punkte sehen, die schon im Modell sind, und RANSAC ' +
        'daraus seine Pose auf {px, number} px genau in der Detektionsauflösung findet.',
      guided:
        '{line} Sobald die Fotos platziert sind, wird jedes Paar erneut entlang der Linie durchsucht, auf der der Partner eines Features liegen muss.',
    },
    ba: {
      on: 'Kameras und Punkte werden gemeinsam verfeinert, bis zu {it, plural, one {# Iteration} other {# Iterationen}} bei jeder Ausgleichung des Modells.',
      off: 'Aus: Posen und Punkte werden nie gemeinsam verfeinert, und die Selbstkalibrierung läuft nicht.',
    },
    sensors: ' ({n, plural, one {# Sensor} other {# Sensoren}})',
    calibration: {
      notUsed: 'Nicht genutzt: Sie läuft in der Bündelausgleichung, die aus ist.',
      none: 'Aus: Die Kalibrierung aus der Sensortabelle wird unverändert genutzt{per}.',
      reason: 'Dieses Projekt{per}: {reason}',
      auto: 'Je Kameragruppe{per}: Ein kalibriertes Objektiv bleibt, die anderen werden gelöst, mit mehr Termen, je größer das Modell wird.',
      solved: 'Für jeden Sensor gelöst{per}: {terms}.',
      loose:
        '{line} Nichts hält die Form des Blocks: Ohne GCPs oder Kamerapositionen kann die gelöste Verzeichnung den ganzen ' +
        'Block über flachem Gelände zu einer Kuppel oder Schüssel biegen. Fügen Sie Kontrolle hinzu oder wählen Sie Aus, wenn der Block flach bleiben muss.',
    },
    terms: {
      f: 'die Brennweite',
      fc: 'die Brennweite und der Hauptpunkt',
      fk1: 'die Brennweite und radial k1',
      fck3: 'die Brennweite, der Hauptpunkt und radial k1–k3',
      fck4: 'die Brennweite, der Hauptpunkt und k1–k4 bei einem Fisheye (k1–k3 bei jedem anderen)',
      fck3pb: 'die Brennweite, der Hauptpunkt, k1–k3, p1, p2 und b1, b2 des Bildes',
    },
    rollingShutter: {
      off: 'Aus: Jede Zeile eines Fotos gilt als im selben Moment gelesen, richtig für einen mechanischen oder Global Shutter.',
      notUsed: 'Nicht genutzt: Die Auslesezeit wird in der Bündelausgleichung geschätzt, die aus ist.',
      none: 'Nichts zu schätzen: Kein Bild hat eine Aufnahmezeit, aus der die Bewegung der Kameras abgeleitet wird.',
      few: 'Nichts zu schätzen: Nur {n, plural, one {# Bild hat} other {# Bilder haben}} eine Aufnahmezeit, aus der die Bewegung der Kameras abgeleitet wird.',
      on:
        '{n, plural, one {# Bild} other {# Bilder}} mit Aufnahmezeit: Die Bewegung jeder Kamera wird aus den Fotos direkt davor ' +
        'und danach abgeleitet, und jede Kameragruppe bekommt eine Auslesezeit, die bleibt, wo sie den Fehler senkt.',
    },
    rig: {
      none: 'Keine Multispektralkamera unter den Fotos: Jedes Foto bekommt eine eigene Pose.',
      off: 'Aus: Jedes der {bands, number} Band-Fotos einer {label}-Aufnahme bekommt eine eigene Pose.',
      on:
        '{captures, plural, one {# {label}-Aufnahme} other {# {label}-Aufnahmen}}: Die {bands, number} Band-Fotos einer Aufnahme teilen eine ' +
        'Pose, jedes Band mit seinem Objektivversatz zu {reference}, aus den Fotos verfeinert; ' +
        'ein Band, das nichts matcht (Thermal), nimmt die Pose seiner Aufnahme.{others}',
      reference: 'dem Referenzband',
      others: ' (und {n, plural, one {# weitere Kamera} other {# weitere Kameras}})',
    },
    refraction: {
      off: 'Aus: Jeder Strahl gilt als gerade, wie in den meisten Programmen.',
      notUsed: 'Nicht genutzt: Die Korrektur geschieht in der Bündelausgleichung, die aus ist.',
      on:
        'Sobald GCPs oder Kamerapositionen das Modell verorten, wird bei jedem hoch über dem Boden aufgenommenen Foto die Krümmung ' +
        'durch die Luft Strahl für Strahl entfernt, bei Schrägaufnahmen bis zum Horizont; Drohnenfotos bleiben, wie sie sind.',
    },
    splits: {
      one: '{label} enthält womöglich Fotos von {groups, number} Kameras, die sich eine Kalibrierung teilen würden: Teilen Sie die Gruppe zuerst unter Sensoren (Rechtsklick, dann Kameragruppe teilen…).',
      many: '{label} und {n, plural, one {# weitere Kameragruppe} other {# weitere Kameragruppen}} enthalten womöglich je Fotos von mehr als einer Kamera, die sich eine Kalibrierung teilen würden: Teilen Sie sie zuerst unter Sensoren (Rechtsklick auf jede, dann Kameragruppe teilen…).',
    },
    mode: {
      replace:
        'Ein neues Modell aus allen Bildern ersetzt das mit {n, plural, one {# Kamera} other {# Kameras}}' +
        '{products, select, yes {; Tiefenkarten und die Georeferenz werden verworfen, und was gebaut wurde, bleibt, als veraltet markiert.} other {; seine Tiefenkarten und Georeferenz, falls vorhanden, werden verworfen.}}',
      blocked: 'Hinzufügen nicht möglich: {why}.',
      fixed:
        '{n, plural, one {# neues Bild kommt} other {# neue Bilder kommen}} ins Modell; {cams, plural, one {seine # Kamera bleibt} other {seine # Kameras bleiben}}, wo sie {cams, plural, one {ist} other {sind}}' +
        '{products, select, yes {, sodass daraus gebaute Tiefenkarten, Punktwolken und Raster aktuell bleiben} other {}}' +
        '{auto, select, yes { (Auto: Es wurde etwas daraus gebaut).} other {.}}',
      refined:
        '{n, plural, one {# neues Bild kommt} other {# neue Bilder kommen}} ins Modell, dann verfeinert Kameras optimieren jede Kamera mit ihnen' +
        '{products, select, yes {; Tiefenkarten und die Georeferenz werden verworfen, und was gebaut wurde, wird als veraltet markiert} other {}}' +
        '{auto, select, yes { (Auto: Aus dem Modell wurde noch nichts gebaut).} other {.}}',
    },
    blocker: {
      noModel: 'es gibt noch kein Sparse-Modell',
      imported: 'ein importiertes Modell hat keine Beobachtungen, auf denen sich aufbauen lässt',
      noPixels: 'das Modell hat keine Bildbeobachtungen; rechnen Sie es einmal neu',
      nothingNew: 'jedes Bild mit Features ist schon im Modell',
    },
  },
  short: {
    add: {
      register: '{n, plural, one {# neues Bild} other {# neue Bilder}}',
      ba: 'nur neue Kameras',
      calibration: 'die des Modells',
    },
    matchFirst: 'zuerst matchen',
    register: '{n, plural, one {# Bild} other {# Bilder}} · {px, number} px',
    guided: '{line} · geführt',
    ba: '≤ {n, plural, one {# Iteration} other {# Iterationen}}',
    notUsed: 'nicht genutzt',
    auto: 'auto',
    noControl: '{cal} · keine Kontrolle',
    noTimes: 'keine Aufnahmezeiten',
    readout: 'Auslesezeit geschätzt',
    noRig: 'kein Rig',
    captures: '{n, plural, one {# Aufnahme} other {# Aufnahmen}}',
    corrected: 'korrigiert',
  },
}
