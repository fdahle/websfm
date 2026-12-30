// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Der Qualitätsbericht (components/modals/eval/): die Beschriftungen seiner Abschnitte.
export default {
  overview: {
    loading: 'Projektzustand wird berechnet…',
    ok: '{n, number} OK',
    warn: '{n, number} Warnung',
    bad: '{n, number} schlecht',
    missing: '{n, number} k. A.',
    vsPrevious: 'gegenüber dem letzten Lauf',
    openGcp: 'GCP-Ansicht',
  },
  decimal1: '{v, number, ::.0}',
  decimal2: '{v, number, ::.00}',
  threshold: {
    above: 'Warnung > {warn, number} {unit}',
    aboveAbs: 'Warnung > ±{warn, number} {unit}',
    below: 'Warnung < {warn, number} {unit}',
  },
  calibration: {
    noSensors: 'Keine rekonstruierten Sensoren.',
    selfCalOff:
      'Die Selbstkalibrierung war in diesem Lauf aus: kein gelöstes Objektiv. Der Vergleich der Brennweite unten gilt trotzdem.',
    notRecorded:
      'Dieses Modell wurde gespeichert, bevor WebSfM das Objektiv jedes Modells behielt; gezeigt wird das Objektiv des ' +
      'letzten Sparse-Modell-Laufs. Sparse-Modell erneut ausführen, um das eigene zu erhalten.',
    cameras: '{n, plural, one {# Kamera} other {# Kameras}}',
    refinedFx: 'Verfeinerte fx',
    nominalFx: 'Nominelle fx',
    focalDelta: 'Δ Brennweite',
    fxValue: '{v, number, ::.0}',
    fxSigma: '{v, number, ::.0} ± {s, number, ::.0}',
    deltaPx: '{v, number, ::.0} px',
    deltaPct: '({v, number, ::sign-always .0} %)',
    focalUnfixed:
      'Diese Fotos legen die Brennweite nicht fest (± {pct, number} %), und die Höhen des Modells skalieren mit ihr. ' +
      'Kamerapositionen mit ihren Genauigkeiten, GCPs oder einige Schrägaufnahmen legen sie fest.',
    correlations: 'Stark korrelierte Terme: {pairs}. Diese Fotos trennen jedes Paar nur schwach.',
    correlationPair: '{a} ↔ {b} {r, number, ::.00}',
    focalSigmaNote:
      'Das ± der Brennweite ist, wie weit sich die Höhen allein durch sie verschieben können: etwa ± {pct, number} % ' +
      'des Abstands der Kameras zum Boden.',
    focalHeight:
      'Vermessungsgenaue Kamerapositionen legen die Kameras fest, aber nicht diese Brennweite: Sie streuen in der Höhe ' +
      'um {spread, number, ::.0} m bei {height, number, ::.} m Flughöhe ({ratio, number, ::.0} %), die Fotos blicken ' +
      'senkrecht nach unten, und keine GCPs stützen das Modell. Jede 0,01 % Brennweitenfehler verschiebt die Höhen um ' +
      '{cm, number, ::.0} cm, und die Residuen zeigen es nicht. GCPs als Passpunkte verwenden oder eine Kalibrierung ' +
      'aus einem Block mit Passpunkten (<strong>Import ▸ Kalibrierung</strong>, oder „Für nächsten Lauf verwenden“ bei ' +
      'den geschätzten Werten der Gruppe in der Sensortabelle).',
    fitRms: 'Anpassung der Objektivkorrektur, RMS',
    fitRmsValue: '{v, number, ::.000} px',
    term: '{v, number, ::.0000}',
    termP: '{v, number, ::.00000}',
    termPx: '{v, number, ::.00} px',
    fieldTitle: 'Residuen über das Bild',
    field:
      'Mittleres Residuum jeder Zelle aus {n, number} Beobachtungen, {m, number}-fach vergrößert gezeichnet. Ein Muster (ein Wirbel, Pfeile nach außen oder alle in eine Richtung) ist ein Objektiv- oder Rahmenfehler, den das Modell nicht aufgenommen hat; kurze Pfeile in alle Richtungen zeigen ein passendes Objektiv.',
    curve: 'Δr(r): {dr, number, ::.000} am Rand (r ≈ {r, number, ::.00})',
    noLens: 'Keine Verzeichnung für diese Kameragruppe.',
  },
  runDiff: {
    nCameras: 'Registriert',
    nPoints: 'Punkte',
    pct3plusViewTracks: 'Tracks mit ≥3 Ansichten',
    postBaMedianPx: 'Median nach der Bündelausgleichung',
    preBaP95px: 'P95 vor der Bündelausgleichung',
  },
  demRef: {
    n1: '{v, number, ::.0}',
    n3: '{v, number, ::.000}',
    signed3: '{v, number, ::.000 sign-always}',
    pm: '{a} ± {b}',
    slash: '{a} / {b}',
    en: 'O {e}, N {n}',
    tile: {
      median: 'Median ΔZ',
      medianHint: 'robuste Abweichung (DEM − Referenz)',
      nmadHint: 'robuste Streuung (≈σ)',
      nmadSigma: 'robuste Streuung · Referenz-σ {sigma, number}',
      rmseHint: 'enthält Abweichung und grobe Fehler',
      meanStd: 'Mittel ± Std.',
      le90Hint: '90 % der |ΔZ| liegen darunter',
      minMax: 'Min / Max',
      overlap: 'Überlappung',
      overlapHint: '{n, number} von {total, number} DEM-Zellen',
      offset: 'Horizontaler Versatz',
      offsetHint: 'DEM gegenüber der Referenz (Co-Registrierung nach Nuth & Kääb)',
      nmadAfter: 'NMAD nach Verschiebung',
      nmadAfterHint: 'Hänge 5–45°: {before} vorher; Abweichung {bias} nachher',
      support: 'RMSE direkt / interp.',
      supportHint: '{direct, number} Zellen mit Punkten, {interp, number} interpoliert',
    },
    warn: {
      units: 'Die Höhen des DEM sind in {dem}, die der Referenz in {ref}: Die Differenzen mischen Einheiten.',
      noDatum:
        'Das Referenz-DEM nennt keinen Höhenbezug: Eine konstante Abweichung kann ein Datumsversatz sein (ellipsoidische und Geoidhöhen unterscheiden sich um Dutzende Meter) statt eines Fehlers.',
      datums:
        'Die Höhen des DEM sind {dem}, die der Referenz {ref}, und lassen sich nicht umrechnen: Eine konstante Abweichung kann dieser Datumsversatz sein.',
      noCrs: 'Das Referenz-DEM nennt kein CRS; es wird gelesen, als läge es im System des DEM.',
    },
  },
  health: {
    label: {
      registered: 'Registrierte Bilder',
      reproj: 'Reprojektionsfehler, Median (Foto-px)',
      tracks: 'Tracks mit ≥3 Ansichten',
      graph: 'Getrennte Gruppen gematchter Fotos',
      selfcal: 'Passung der Objektivkorrektur, RMS',
      focal: 'Brennweitenänderung gegenüber der Kameratabelle',
      checkRmse: 'Checkpoint-RMSE',
      controlRmse: 'RMSE der Passpunkt-Einpassung',
      pose: 'Posen-RMSE',
      dem: 'DEM-ΔZ-RMSE',
      depth: 'Tiefenkarten-Abdeckung',
      gcpOutlier: 'Schlechtester GCP gegenüber den übrigen',
      overlap: 'Gelände, das ein oder zwei Fotos sehen',
      georef: 'Georeferenziert',
    },
    gcpOutlier: '„{name}“: {d, number, ::.000} {unit}, gegenüber dem Median der übrigen',
    overlapHint: 'dort keine Kontrolle der Höhen; mehr Fotos oder ein dichterer Flugplan helfen',
    georefSet: 'in diesem CRS',
    georefNone: 'die Fotos haben Positionen oder es gibt GCPs: das Modell georeferenzieren',
    ofImages: '{n, number} / {total, number}',
    split: 'getrennt, {n, number} isoliert',
    connected: 'verbunden',
    independent: 'unabhängige Genauigkeit',
    notIndependent: 'keine gültigen Checkpoints, daher nicht unabhängig',
    missing: {
      noData: 'keine Daten',
      noImages: 'keine Bilder',
      sparse: 'zuerst Sparse-Modell ausführen',
      matching: 'zuerst Matching ausführen',
      selfCal: 'Selbstkalibrierung war aus, oder keine Laufzusammenfassung',
      sensors: 'keine registrierten Sensoren',
      gcps: 'braucht triangulierte GCPs oder Checkpoints',
      poses: 'braucht importierte Posen und eine Georeferenzierung',
      dem: 'zuerst ein DEM berechnen und GCPs hinzufügen',
      depth: 'zuerst Tiefenkarten berechnen',
      georef: 'keine Kamerapositionen oder GCPs: das Modell bleibt in seinem eigenen Rahmen',
    },
  },
  sparse: {
    noModel: 'Kein Sparse-Modell.',
    tile: {
      registered: 'Registriert',
      registeredValue: '{n, number} / {total, number}',
      photos: 'Fotos',
      tiePoints: 'Verknüpfungspunkte',
      count: '{n, number}',
      reprojMedian: 'Reprojektionsfehler Median (Bild-px)',
      reprojP95: 'Reprojektionsfehler P95',
      reprojMax: 'Reprojektionsfehler max.',
      observations: 'Beobachtungen',
    },
    summary: {
      title: 'Zusammenfassung des Laufs',
      note: '(aus der letzten Rekonstruktion)',
      tracks3: 'Tracks mit ≥3 Ansichten',
      p95Before: 'P95 vor der Bündelausgleichung',
      medianAfter: 'Median nach der Bündelausgleichung',
      date: 'Datum des Laufs',
    },
    added: {
      title:
        'Fotos hinzugefügt {when}: {added, number} hinzugefügt{notPlaced, plural, =0 {} other {, # nicht platziert}} ({how})',
      refined: 'danach jede Kamera verfeinert',
      fixed: 'die Kameras des Modells fest',
      notPlaced: 'nicht platziert',
      retry: 'Erneut versuchen…',
      retryNote:
        'Öffnet Sparse-Modell, um {n, plural, one {das # Foto} other {die # Fotos}} mit lockereren ' +
        'Registrierungsschwellen erneut hinzuzufügen ({matches, number} Korrespondenzen, {px, number} px).',
    },
    tracks: {
      title: 'Verteilung der Track-Längen',
      foot: 'Fotos je Verknüpfungspunkt (Verknüpfungspunkte in 2 oder mehr Fotos)',
    },
    table: {
      photo: 'Foto',
      keypoints: 'Keypoints',
      pairs: 'Paare',
      observations: 'Beobachtungen',
      rms: 'RMS',
      median: 'Median',
      max: 'Max',
      empty: 'Keine registrierten Fotos.',
      note: 'Ein Klick auf eine Zeile öffnet das Foto mit seinen Reprojektionsfehlern. Nach RMS sortiert, die schlechtesten zuerst.',
    },
    notRegistered: 'Nicht registriert ({n, number})',
    reason: {
      disabled: 'deaktiviert',
      noFeatures: 'keine Features',
      fewFeatures: 'wenige Features ({n, number})',
      noPairs: 'keine akzeptierten Paare',
      otherModel: 'in „{name}“',
      disconnected: 'nicht verbunden (Komponente {n, number})',
      notPlaced: 'nicht platziert ({n, plural, one {# akzeptiertes Paar} other {# akzeptierte Paare}})',
    },
    hintsTitle: 'Was helfen kann',
    hint: {
      noFeatures:
        '{masked, select, yes {Keine Features: Die Maske deckt ab, was das Foto zeigt. Weniger maskieren oder den Hintergrund erst nach dem Sparse-Modell maskieren (siehe Masken).} other {Keine Features: Das Foto ist leer, schwarz oder stark unscharf. Prüfen oder entfernen.}}',
      fewFeatures:
        '{masked, select, yes {Wenige Features: Ein großer Teil des Fotos ist maskiert, der Rest hat wenig Textur. Den Hintergrund für Detect Features drin lassen und erst vor den Tiefenkarten maskieren.} other {Wenige Features: Glatte, glänzende oder unscharfe Flächen geben wenige. Max keypoints in Detect Features erhöhen oder schärfere Fotos aufnehmen.}}',
      noPairs:
        '{masked, select, yes {Keine akzeptierten Paare: Kein anderes Foto teilte genug Matches mit ihm. Seine Maske lässt vielleicht zu wenig übrig; sonst überlappt es zu wenig mit den anderen.} other {Keine akzeptierten Paare: Kein anderes Foto teilte genug Matches mit ihm. Es überlappt zu wenig mit den anderen oder sieht zu anders aus (Licht, Abstand, Winkel). Fotos dazwischen ergänzen.}}',
      otherModel:
        'In einem anderen Sparse-Modell: Die Fotos zerfielen in Gruppen, die nicht gut genug zueinander passten, um ein Modell zu bilden. Fotos ergänzen, die die Gruppen verbinden (bei einem Video die Überlappung erhöhen), dann das Sparse-Modell neu rechnen.',
      disconnected:
        'Nicht verbunden: Seine Matches verbinden es nur mit einer Gruppe von Fotos, die der Hauptblock nie erreichte. Fotos ergänzen, die beide überlappen.',
      notPlaced:
        'Nicht platziert: Es hatte Matches zu anderen Fotos, aber zu wenige davon passten zu den gelösten Kameras. Oft ein sich wiederholendes Muster, Spiegelungen oder ein bewegter Hintergrund hinter dem Objekt (maskieren).',
    },
  },
  // Qualitätsbericht ▸ Abdeckung (EvalCoverageSection.vue).
  coverage: {
    noSparse: 'Keine Sparse-Punktwolke.',
    modePhotos: 'Fotos',
    modeTiePoints: 'Verknüpfungspunkte',
    modeTip: 'Fotos: wie viele Fotos jede Stelle des Geländes sehen. Verknüpfungspunkte: wo die Matches liegen.',
    modeAround: 'Rund um das Objekt',
    modeTopDown: 'Von oben',
    modeTipObject:
      'Rund um das Objekt: jede Seite, von seiner Mitte aus gesehen. Von oben: die Verknüpfungspunkte von oben.',
    aroundShare:
      'Verknüpfungspunkte decken {seen, number, ::percent} der Richtungen um das Objekt ab; in {good, number, ::percent} ist einer in drei oder mehr Fotos zu sehen.',
    noteAround:
      'Jede Richtung von der Mitte des Objekts aus, abgerollt: quer ist der Weg rundherum (die Kameras in der Mitte), hoch ist von unten nach oben, die gestrichelte Linie auf Höhe der Mitte. Jede Zelle ist nach der längsten Spur ihrer Verknüpfungspunkte gefärbt; ein leeres Band ist eine Seite, die kein Foto gut genug für das Matching zeigt, Rot und Gelb sind Seiten, die nur ein oder zwei Fotos teilen. Boden oder ein Sockel unter dem Objekt füllt die untere Hälfte.',
    photos: '{n, plural, one {# Foto} other {# Fotos}}',
    photosPlus: '{n, number}+ Fotos',
    views: '{n, plural, one {# Ansicht} other {# Ansichten}}',
    viewsMinimum: '2 (Minimum)',
    viewsGood: '3+ (gut)',
    camera: 'Kamera',
    notePhotos:
      'Wie viele Fotos jede Stelle des Geländes sehen, auf der Oberfläche der Verknüpfungspunkte. Wo nur zwei Fotos ' +
      'sie sehen, hat die dichte Punktwolke ein weiteres Foto, um jede Tiefe zu bestätigen; wo nur eines, keines.',
    twoPhotoShare:
      'Vom abgedeckten Gelände sehen {one, number, ::percent} ein Foto, {two, number, ::percent} zwei und ' +
      '{more, number, ::percent} drei oder mehr.',
    noteTiePoints:
      'Dichte der Verknüpfungspunkte von oben, jede Zelle gefärbt nach der längsten Spur darin. Dünne (rote, gelbe) ' +
      'Bereiche sind dort, wo das Matching am schwächsten ist.',
  },

  decimal3: '{v, number, ::.000}',
  decimal4: '{v, number, ::.0000}',
  dense: {
    none: 'Keine Tiefenkarten.',
    coverage: 'Abdeckung je Karte',
    maps: '({n, plural, one {# Karte} other {# Karten}})',
    note: 'Geringste Abdeckung zuerst. GSD = mittlere Tiefe ÷ fx; „~“ markiert eine Schätzung aus der Mitte des Tiefenbereichs, für Tiefenkarten, die ohne ihren Median gespeichert wurden.',
    cull: 'Verworfene Pixel der Fusion',
    cullNote: 'Warum die Fusion Pixel verworfen hat.',
    tile: {
      costMedian: 'Median der Kosten',
      kept: 'Behalten',
      mergeCell: 'Zusammenführungszelle',
      noDepth: 'Keine Tiefe',
      highCost: 'Hohe Kosten',
      lowViews: 'Wenige Ansichten',
      lowParallax: 'Geringe Parallaxe',
      grazing: 'Streifend',
    },
    col: {
      image: 'Bild',
      size: 'Größe',
      valid: 'Gültig %',
      depthMedian: 'Mittlere Tiefe',
      min: 'Min',
      max: 'Max',
      gsd: 'GSD',
    },
    percent: '{v, number, ::.0} %',
    approx: '~{v}',
  },
  matching: {
    tile: {
      components: 'Komponenten',
      split: 'Graph ist geteilt',
      connected: 'zusammenhängend',
      largest: 'Größte Komponente',
      ofImages: 'von {n, plural, one {# Bild} other {# Bildern}}',
      isolated: 'Isoliert',
      fragile: 'Schwache Verbindungen',
      bridges: 'Brückenkanten',
      verified: 'Bestätigte Paare',
      weak: 'Schwache Paare',
    },
    col: {
      image: 'Bild',
      degree: 'Akzeptierte Kanten',
      component: 'Komponente',
    },
    components: 'Komponenten ({n, number})',
    rank: 'Nr. {n, number}',
    images: '{n, plural, one {# Bild} other {# Bilder}}',
    fragile: 'Schwache Verbindungen ({n, number})',
    pair: '{a} ↔ {b}',
    inliers: '{n, plural, one {# Inlier} other {# Inlier}}',
    fragileNote: 'Fällt ein Brückenpaar aus, zerfällt der Block — die schwächsten zuerst prüfen.',
    noImages: 'Keine Bilder.',
    note:
      'Eine Zeile oder einen Namen anklicken, um das Bild zu öffnen. Schwächste zuerst. Ein Bild in einer kleinen ' +
      'oder nicht der größten Komponente lässt sich oft nicht orientieren.',
    openList: 'Liste der Paare öffnen →',
  },
  hub: {
    title: 'Qualitätsbericht',
    section: {
      overview: 'Übersicht',
      matching: 'Matching',
      sparse: 'Sparse',
      calibration: 'Kalibrierung',
      accuracy: 'Genauigkeit',
      coverage: 'Abdeckung',
      dense: 'Dense',
      products: 'Produkte',
    },
    needs: {
      matching: 'Zuerst die Bilder matchen (Rekonstruktion ▸ Features matchen)',
      sparse: 'Zuerst ein Sparse-Modell rechnen (Rekonstruktion ▸ Sparse-Modell)',
      accuracy: 'Braucht ein Sparse-Modell und GCPs oder Kamerapositionen zum Vergleich',
      dense: 'Zuerst Tiefenkarten rechnen (Rekonstruktion ▸ Tiefenkarten)',
      products: 'Zuerst ein DEM erstellen (Rekonstruktion ▸ DEM)',
    },
    exporting: 'Wird exportiert…',
    export: 'Bericht exportieren',
  },
}
