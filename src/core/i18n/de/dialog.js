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
    mesh: 'Mesh',
    step: 'Die Oberfläche abtasten',
    count: 'Anzahl der Punkte',
    countRange: 'Zwischen {min, number} und {max, number} Punkten wählen',
    run: 'Abtasten',
    name: '{name} (abgetastet)',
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
}
