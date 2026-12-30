// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Deutsch: die Teile, die viele Dialoge teilen (en/dialog.js ist die Referenz).
export default {
  noSource: {
    cloud:
      'Noch keine dichte Punktwolke. Mit <strong>Rekonstruktion ▸ Dense-Modell</strong> erstellen oder eine importieren.',
    mesh: 'Noch kein Mesh. Mit <strong>Rekonstruktion ▸ Mesh</strong> erstellen oder eines importieren.',
  },

  rasterSize: {
    sizeBy: {
      label: 'Rastergröße nach',
      hint: 'Die Zellgröße setzen, oder die Pixel der längeren Seite, und die Zellgröße folgt aus der Ausdehnung.',
      gsd: 'Zellgröße (GSD)',
      px: 'Lange Seite (px)',
    },
    gsd: { label: 'GSD' },
    longSide: { label: 'Lange Seite', hint: 'Pixel auf der längeren Seite des Rasters. 0 = automatisch.' },
    estimating: 'Größe wird geschätzt…',
    unavailable: 'Rastergröße: {reason}.',
    readout:
      '{approx, select, yes {≈ } other {}}{width, number} × {height, number} px bei {gsd} {unit} · {bytes} unkomprimiert',
    cell: '{whole, select, yes {{g, number, ::precision-integer}} other {{g, number, ::@@@}}}',
    capped:
      'Ein Raster hat höchstens {max, number} px je Seite, daher nutzt der Lauf {gsd} statt {requested} {unit}. ' +
      'Für eine feinere Zelle den Bereich begrenzen (Werkzeuge ▸ Modell ▸ Region).',
  },

  output: {
    title: 'Ausgabe',
    label: 'Haupt-{kind, select, dem {DEM} ortho {Orthofoto} mesh {Mesh} other {Punktwolke}} ersetzen',
    hint:
      'Aus: ältere {kind, select, dem {DEMs} ortho {Orthofotos} mesh {Meshes} other {dichte Punktwolken}} bleiben, ' +
      'und das neue Produkt wird zum Hauptprodukt (der Eingabe des nächsten Schritts). An: das neue tritt an die ' +
      'Stelle des Hauptprodukts und übernimmt dessen Namen.',
    effect: {
      first:
        '{kind, select, dem {Das erste DEM} ortho {Das erste Orthofoto} mesh {Das erste Mesh} ' +
        'other {Die erste dichte Punktwolke}}: „{name}“',
      replaces: 'Ersetzt „{main}“; darauf aufbauende Produkte bleiben, als veraltet markiert',
      kept:
        '„{main}“ wurde nicht von der Pipeline erstellt und bleibt daher: fügt „{name}“ als ' +
        '{kind, select, dem {Haupt-DEM} ortho {Haupt-Orthofoto} mesh {Haupt-Mesh} other {Haupt-Punktwolke}} hinzu',
      adds:
        'Fügt „{name}“ als ' +
        '{kind, select, dem {Haupt-DEM} ortho {Haupt-Orthofoto} mesh {Haupt-Mesh} other {Haupt-Punktwolke}} ' +
        'hinzu; „{main}“ bleibt',
    },
    short: { first: 'neu', replaces: 'ersetzt „{main}“', adds: 'fügt „{name}“ hinzu' },
  },

  presets: {
    button: 'Presets ▾',
    buttonLast: 'Presets · letzter Lauf ▾',
    buttonNamed: 'Presets · {name} ▾',
    titleLast: 'Mit den Einstellungen des letzten Laufs in diesem Projekt geöffnet',
    titleNamed: 'Preset {name}',
    title: 'Diese Einstellungen speichern oder gespeicherte zurückholen',
    delete: '{name} löschen',
    none: 'Noch keine gespeicherten Presets für diesen Dialog.',
    namePlaceholder: 'Name für diese Einstellungen',
    save: 'Speichern',
    typeName: 'Zuerst einen Namen eingeben',
    reset: 'Auf Standardwerte zurücksetzen',
  },

  frame: {
    label: 'Bezugsrahmen',
    hintScaled:
      'Lokal nutzt eine aus den Kameras geschätzte Ausrichtung und den derzeit besten Maßstabsnachweis; die ' +
      'Koordinaten sind metrisch, aber ohne CRS.',
    hint:
      'Lokal nutzt eine aus den Kameras geschätzte Hochachse (ohne Maßstab); das Projekt-CRS passt eine ' +
      'Ähnlichkeitstransformation an importierte Posen an, für reale ' +
      '{what, select, heights {Höhen} other {Koordinaten}} und GSD.',
    localScaled: 'Lokal (Meter, kein CRS)',
    local: 'Lokal (Modelleinheiten)',
    project: 'Projekt-CRS',
    blocked: {
      geographic: ' — geografisches CRS',
      evidence: ' — braucht ≥3 Kamerapositionen oder GCPs',
    },
    blockedTitle: {
      geographic: 'Das Projekt-CRS ist geografisch (Grad): ein projiziertes CRS wählen, um Meter zu erhalten',
      evidence: 'Die Georeferenzierung braucht mindestens drei Kamerapositionen oder GCPs',
      other: 'Das Modell ist noch nicht georeferenziert',
    },
  },

  crs: {
    inDegrees: '{crs} ist in Grad, daher kann das Modell nicht darauf eingepasst werden.',
    chooseProjected: 'Wählen Sie ein projiziertes CRS in den Projekteinstellungen.',
    productsNeedProjected: 'DEMs und Orthofotos lassen sich nur in einem projizierten CRS georeferenzieren.',
    use: '{code} · {name} verwenden',
    from:
      'Aus {count, plural, one {# Kameraposition} other {# Kamerapositionen}} um {where}. Ein Wechsel des CRS ' +
      'projiziert vorhandene Positionen und GCPs um.',
  },

  importKind: {
    label: 'Importieren als',
    gcp: 'GCPs',
    pose: 'Kamerapositionen',
    sensor: 'Innere Orientierung',
    fiducialObs: 'Fiducials (Bild)',
    fiducialMarks: 'Fiducials (Kamera)',
    cloud: 'Punktwolke',
    title: 'Was enthält diese Datei?',
    chooserLabel: 'Importart wählen',
    intro: 'Der Inhalt ließ sich nicht automatisch erkennen. Wählen Sie, wie er gelesen werden soll:',
    desc: {
      gcp: 'Benannte Vermessungspunkte mit absoluten Koordinaten.',
      pose: 'Äußere Orientierung je Bild (Position, wahlweise Winkel).',
      sensor: 'Gemeinsame Sensorparameter (Brennweite, Verzeichnung…).',
      fiducialObs: 'Pixelpositionen der Fiducials je Bild (Filmscans).',
      fiducialMarks: 'Kalibrierte Positionen der Fiducials in mm (Kalibrierschein).',
      cloud: 'Reine X/Y/Z-Punkte (wahlweise RGB) zum Ansehen oder Vermaschen.',
    },
    declared:
      'Import als <strong>{kind}</strong>. Nicht richtig? Als <first>{firstKind}</first> oder <second>{secondKind}</second> importieren.',
  },

  fileName: {
    label: 'Dateiname',
    savedAs: 'Gespeichert als {name}; die Endung wird ergänzt.',
    hint: 'Optional. Die Endung wird ergänzt; eine World-Datei oder andere Begleitdatei daneben erhält denselben Namen.',
  },
  sensorTable: { title: 'Sensoren', label: 'Sensortabelle' },
  removeImages: { title: '{n, plural, one {Bild entfernen?} other {Bilder entfernen?}}', ok: 'Entfernen' },
  folderReconnect: {
    titleReconnect: 'Projektordner wieder verbinden',
    titleFind: 'Projektordner suchen',
    thisProject: 'dieses Projekt',
    keeps: '<strong>{project}</strong> speichert seine Dateien in einem Ordner auf diesem Computer.',
    keepsNamed:
      '<strong>{project}</strong> speichert seine Dateien in einem Ordner auf diesem Computer (<code>{folder}</code>).',
    gone: 'WebSfM erreicht ihn nicht mehr: Der Ordner wurde vielleicht verschoben, umbenannt oder gelöscht.',
    permission: 'Ihr Browser braucht Ihre Erlaubnis, bevor WebSfM ihn wieder lesen kann.',
    choose: 'Ordner wählen…',
    connect: 'Verbinden',
  },
  sampleMesh: {
    title: 'Mesh in Punkte abtasten',
    effect:
      '{n, plural, one {# Punkt} other {# Punkte}}, nach Fläche über {triangles, plural, one {# Dreieck} other {# Dreiecke}} verteilt, jeder mit der Flächennormale und der Oberflächenfarbe; dieselbe Anzahl ergibt immer dieselben Punkte.',
    mesh: 'Mesh',
    step: 'Die Oberfläche abtasten',
    count: 'Anzahl der Punkte',
    countRange: 'Zwischen {min, number} und {max, number} Punkten wählen',
    run: 'Abtasten',
    name: 'Punktwolke (aus {name})',
  },
  mergeClouds: {
    title: 'Punktwolken zusammenführen',
    needsTwo:
      'Zum Zusammenführen braucht es mindestens zwei dichte Punktwolken. Zuerst eine weitere erstellen oder importieren; ' +
      'Sparse-Punktwolken werden hier nicht zusammengeführt, da ihre Verknüpfungspunkte zu einer Rekonstruktion gehören.',
    stepJoin: 'Die Punktwolken verbinden',
    sameFrame: 'Die Punktwolken müssen schon im selben Bezugsrahmen liegen: Nichts wird umprojiziert.',
    cloudItem: '{name} — {n, plural, one {# Punkt} other {# Punkte}}',
    stepOverlap: 'Die Überlappung entfernen',
    cell: 'Zelle für Duplikate',
    cellHint: '0 = einfach aneinanderhängen.',
    losesNormals:
      'Einige der gewählten Punktwolken haben Normalen, andere nicht, daher hat die zusammengeführte keine: Sie lässt ' +
      'sich erst vermaschen, wenn die Normalen geschätzt sind (<strong>Werkzeuge ▸ Punktwolke ▾ ▸ Normalen schätzen…</strong>).',
    selectTwo: 'Mindestens zwei Punktwolken wählen',
    run: 'Zusammenführen',
    name: 'Zusammengeführt ({n, plural, one {# Punktwolke} other {# Punktwolken}})',
  },
  meshMeasure: {
    title: 'Mesh-Fläche und -Volumen',
    measuring: 'Das Mesh wird vermessen…',
    failed: 'Das Mesh konnte nicht vermessen werden: {error}',
    mesh: 'Mesh',
    area: 'Oberfläche',
    volume: 'Volumen',
    notClosed: 'nicht geschlossen',
    triangles: 'Dreiecke',
    pieces: 'Teile',
    number: '{n, number}',
    holes: '{n, plural, one {# offene Kante (Löcher)} other {# offene Kanten (Löcher)}}',
    nonManifold: '{n, plural, one {# nicht-mannigfaltige Kante} other {# nicht-mannigfaltige Kanten}}',
    inconsistent: '{n, plural, one {# uneinheitlich orientierte Kante} other {# uneinheitlich orientierte Kanten}}',
    noVolume:
      'Kein Volumen: die Oberfläche ist nicht geschlossen — {why}. <strong>Werkzeuge ▸ Mesh ▾ ▸ Mesh bereinigen…</strong> mit „Alle Löcher schließen“ macht sie wasserdicht.',
    welded:
      '{n, plural, one {# doppelter Stützpunkt wurde} other {# doppelte Stützpunkte wurden}} zusammengeführt, um die Topologie zu lesen (jedes Dreieck hatte eigene Ecken). <strong>Werkzeuge ▸ Mesh ▾ ▸ Mesh bereinigen…</strong> verschweißt sie in einem neuen Mesh.',
    modelUnits:
      'In Modelleinheiten: das Projekt hat noch keine Georeferenz und keine Maßstäbe, das sind also keine Meter.',
    fileUnits: 'In den Einheiten der importierten Datei.',
  },
  importProject: {
    title: 'Projekt importieren',
    none: 'Es gibt kein anderes Projekt zum Importieren. Öffnen Sie zuerst seine Projektdatei (Vorhandenes öffnen, dann Projektdatei…); dann steht es hier zur Wahl.',
    project: 'Projekt',
    option: '{name}',
    optionFolder: '{name} · Ordner {folder}',
    sourceHint: 'Bleibt unverändert; seine Fotos werden in dieses Projekt kopiert.',
    what: 'Seine Fotos kommen mit ihren Features und den Matches zwischen ihnen, seine Sensoren (einer mit derselben Kalibrierung wie einer hier wird mit ihm vereint), GCP- und Marker-Markierungen (nach Namen vereint; Positionen hier bleiben) und importierte Kamerapositionen. Ein Foto, das beide Projekte haben, wird einmal behalten. Seine Tiefenkarten und Produkte bleiben zurück.',
    model: 'Modell',
    itsModel: 'Sein Modell',
    merge: 'Mit diesem Modell vereinen',
    bringIn: 'Als dieses Modell übernehmen',
    leave: 'Zurücklassen',
    placeBy: 'Platzieren über',
    align: { auto: 'Auto', photos: 'Fotos in beiden', gcps: 'GCPs und Marker', georef: 'Georeferenz' },
    alignLeft: 'Sein Modell bleibt zurück',
    alignNoModel: 'Dieses Projekt hat noch kein Modell: das andere kommt so, wie es ist',
    leaveHint:
      'Um die Fotos mit diesem Modell zu verbinden: Features matchen mit <strong>Match only new pairs</strong>, dann Sparse-Modell mit <strong>Zum Modell hinzufügen</strong>. Die beiden Blöcke müssen sich dafür überlappen.',
    choose: 'Ein Projekt zum Importieren wählen',
    run: 'Importieren',
  },
  saveProject: {
    title: 'Projektdatei exportieren',
    intro:
      'Schreibt das ganze Projekt in eine <code>.websfm</code>-Datei: Quellbilder, Features, Matches, die Rekonstruktion, Punktwolken und Meshes, GCPs und Messungen. Öffnen Sie sie auf jedem Rechner, in jedem Browser, mit Vorhandenes öffnen, dann Projektdatei. Das Projekt selbst bleibt, wo es ist, und speichert weiter dort.',
    derivedHint:
      'Ohne sie ist die Datei viel kleiner. Bildvorschauen werden bei Bedarf neu erzeugt; Tiefenkarten, DEMs und Orthofotos nicht, sie müssen neu berechnet werden.',
    derived: 'Tiefenkarten, DEMs, Orthofotos und Bildvorschauen mitschreiben',
    measuring: 'Projektgröße wird gemessen…',
    size: 'Unkomprimierte Größe: <strong>{size}</strong>',
    derivedSize: '(Tiefenkarten, DEMs, Orthofotos und Vorschauen: {size})',
    buffered:
      'Dieser Browser hat keinen Speichern-Dialog, daher wird die Datei vor dem Download zusammengesetzt und braucht dabei so viel Platz. Für ein so großes Projekt die Tiefenkarten und Produkte weglassen, oder Chrome oder Edge nutzen, die die Datei direkt auf die Festplatte schreiben.',
    stillMeasuring: 'Das Projekt wird noch gemessen',
    run: 'Exportieren…',
  },

  gcpTable: {
    title: 'Passpunkte & Marker',
    label: 'Tabelle der Passpunkte und Marker',
    residualsCsv: 'Residuen als CSV',
    residualsTip: 'Jeden Passpunkt und Checkpoint mit seinen Residuen als CSV speichern',
    noResiduals: 'Noch keine Residuen: zuerst das Modell mit GCPs georeferenzieren',
    refresh: 'Genauigkeitsbericht aktualisieren',
  },
  debugSummary: {
    title: 'Projektübersicht',
    label: 'Projektübersicht',
    lede: 'Eine kompakte, eingestufte Zusammenfassung des Zustands dieser Rekonstruktion: kopieren Sie sie, um das Ergebnis eines Laufs ohne das ganze Protokoll weiterzugeben. Dieselben Zahlen wie im Qualitätsbericht.',
    format: { markdown: 'Markdown', json: 'JSON' },
    computing: 'Übersicht wird berechnet…',
    failed: 'Die Übersicht ließ sich nicht erstellen: {error}',
    copy: 'Kopieren',
    copied: '{format}-Übersicht',
    stillCollecting: 'Die Übersicht wird noch zusammengestellt',
    notCollected: 'Die Übersicht ließ sich nicht zusammenstellen',
  },
  importCloud: {
    titleMesh: 'Mesh importieren',
    titleCloud: 'Punktwolke importieren',
    vertices: '{n, plural, one {# Eckpunkt} other {# Eckpunkte}}',
    points: '{n, plural, one {# Punkt} other {# Punkte}}',
    triangles: '{n, plural, one {# Dreieck} other {# Dreiecke}}',
    color: 'Farbe',
    noColor: 'keine Farbe',
    normals: 'Normalen',
    noNormals: 'keine Normalen',
    extent: 'Ausdehnung {x, number, ::@@@@} × {y, number, ::@@@@} × {z, number, ::@@@@}',
    units: 'Einheit der Datei',
    unit: { m: 'Meter (×1)', cm: 'Zentimeter (×0,01)', mm: 'Millimeter (×0,001)' },
    swapYZ: 'Y oben in der Datei → Z oben (Drehung um X)',
    subsample: 'Voxel-Zelle zum Ausdünnen',
    subsampleHint: 'In Einheiten nach der Skalierung; 0 = jeden Punkt behalten.',
    asIs: 'Die Koordinaten werden unverändert in den Rahmen des Projekts übernommen, ohne Umprojektion.',
    run: 'Importieren',
  },
  shortcuts: {
    title: 'Tastenkürzel',
    filter: 'Nach Aktion oder Taste filtern…',
    filterLabel: 'Tastenkürzel filtern',
    macNote: '⌘ ist Befehl, ⌥ Wahl, ⇧ Umschalt.',
    or: 'oder',
    none: 'Kein Tastenkürzel passt zu „{query}“.',
  },
  splitSensor: {
    title: 'Kameragruppe aufteilen',
    intro:
      'Die Fotos von <strong>{name}</strong> teilen eine Brennweite, einen Bildhauptpunkt{kind, select, film {, eine Objektivverzeichnung und eine Fiducial-Anordnung} other { und eine Objektivverzeichnung}}. Fotos einer anderen Kamera darin verbiegen das Modell; eine Gruppe je Kamera hält es richtig.',
    formats: '{kind, select, film {Scanformate} other {Bildgrößen}}: {list}.',
    format: '{format} ({n, plural, one {# Foto} other {# Fotos}})',
    misfit:
      '{roll}: {n, plural, one {# Foto passt} other {# Fotos passen}} zur Fiducial-Anordnung bei {fit, number, ::.} µm, die übrigen bei {others, number, ::.} µm.',
    nothing:
      'Nichts hier deutet auf eine andere Kamera hin; Sie können trotzdem nach {kind, select, film {Scanformat} other {Bildgröße}} oder Film aufteilen.',
    splitBy: 'Aufteilen nach',
    option: {
      suggested: 'Vorschlag',
      format: '{kind, select, film {Scanformat} other {Bildgröße}}',
      roll: 'Film',
    },
    col: { group: 'Gruppe', photos: 'Fotos', examples: 'Zum Beispiel' },
    fewerTerms: 'Weniger Terme der Selbstkalibrierung',
    oneGroup: 'So bleiben alle Fotos in einer Gruppe: es gibt nichts aufzuteilen.',
    small:
      'Eine Gruppe mit weniger als {n, number} Fotos bekommt weniger Terme der Selbstkalibrierung: der Bildhauptpunkt bleibt, wo er ist.',
    oneGroupTip: 'Diese Aufteilung ergibt nur eine Gruppe: eine andere Art wählen',
    run: 'In {n, number} Gruppen aufteilen',
  },
  imageQuality: {
    title: 'Bildqualität',
    noImages: 'Zuerst Bilder importieren.',
    score: 'Bewerten',
    unscored: '{n, number} von {total, plural, one {# Bild} other {# Bildern}} noch nicht bewertet.',
    allScored: 'Alle Bilder bewertet. Nach dem Ändern von Masken neu bewerten.',
    rescore: 'Alle Bilder neu bewerten',
    scoreAll: 'Alle Bilder bewerten',
    minRelative: {
      label: 'Unscharf unter',
      unit: '× mittlere Schärfe',
      hint: 'Relativ zu diesen Bildern: 0,5 markiert Bilder, die halb so scharf sind wie ein typisches.',
    },
    col: { image: 'Bild', relative: 'Schärfe zum Median', exposure: 'Dunkel / überbelichtet', verdict: 'Urteil' },
    relative: '{v, number, ::.00}',
    exposure: '{dark, number, ::percent} / {blown, number, ::percent}',
    ok: 'ok',
    notScored: 'nicht bewertet',
    flagged: '{n, number} von {total, plural, one {# bewerteten Bild} other {# bewerteten Bildern}} markiert.',
    blurryBelow: 'Unscharf unter: {error}',
    noneFlagged: 'Kein Bild ist markiert',
    groupedTip: 'Die markierten Bilder sind in der Bildgruppe „Geringe Bildqualität“',
    groupTip: 'Die markierten Bilder in die Bildgruppe „Geringe Bildqualität“ legen (nur Anzeige)',
    grouped: 'Gruppiert ✓',
    group: 'Markierte gruppieren',
    remove: 'Markierte entfernen',
    flag: {
      blurry: 'unscharf',
      overexposed: 'überbelichtet',
      underexposed: 'unterbelichtet',
      duplicateOf: 'fast gleich wie {name}',
    },
    duplicates:
      '{n, plural, one {# Bild wiederholt} other {# Bilder wiederholen}} die Ansicht eines kurz davor oder danach aufgenommenen Fotos; das schärfste jeder Folge bleibt.',
    oldScores:
      '{n, plural, one {# Bild wurde} other {# Bilder wurden}} bewertet, bevor nach fast gleichen Bildern gesucht wurde: neu bewerten, um sie einzubeziehen.',
  },
  imageInfo: {
    decoding: 'Bild wird dekodiert…',
    keypoints: '{n, plural, one {# Keypoint} other {# Keypoints}} · {ms, number} ms',
    detecting: 'Features werden erkannt…',
    failed: 'Feature-Erkennung fehlgeschlagen',
    none: 'Noch keine Features erkannt',
    reading: 'Metadaten werden gelesen…',
    missing: 'fehlt',
    openMap: 'Ort in der Karte öffnen ↗',
    field: {
      dimensions: 'Abmessungen',
      fileSize: 'Dateigröße',
      make: 'Hersteller',
      model: 'Kamera',
      lens: 'Objektiv',
      focalLength: 'Brennweite',
      focalLength35: 'Brennweite (KB-äquiv.)',
      fNumber: 'Blende',
      exposureTime: 'Belichtung',
      iso: 'ISO',
      orientation: 'Ausrichtung',
      dateTime: 'Aufgenommen',
      scan: 'Gescannt mit',
      video: 'Videobild',
      gps: 'GPS',
    },
    value: {
      dims: '{w, number, ::group-off} × {h, number, ::group-off}',
      bytes: '{n, number} B',
      kb: '{n, number, ::.#} KB',
      mb: '{n, number, ::.#} MB',
      mm: '{n, number, ::.#} mm',
      date: '{d, date, medium}, {d, time, medium}',
      scan: '{device}, {date}',
      video: '{source} bei {t, number, ::.000} s',
    },
  },
}
