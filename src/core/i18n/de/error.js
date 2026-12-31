// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Fehler, die der Nutzer beheben kann (userError, core/i18n/msg.js).
export default {
  chooseFilmSensor: 'Wählen Sie einen Filmsensor',
  setScanPitch: 'Sensor {sensor}: Legen Sie zuerst die Scan-Pixelgröße (mm/px) fest',
  setFocalMm: 'Sensor {sensor}: Legen Sie zuerst die Brennweite in mm fest',
  rasterUnavailable: 'Die Pixeldaten von „{name}“ sind nicht verfügbar: Importieren Sie das Raster erneut',
  rawRasterUnavailable: 'Die Rohpixel dieses Rasters sind nicht verfügbar: Importieren Sie das Originalraster erneut',
  demNoGrid: '{label}: Die Punktwolke ließ sich nicht rastern (dichtere Punktwolke oder kleinere GSD nötig)',
  orthoNoPlane: 'Orthofoto: Keine Ebene einpassbar (mindestens drei verteilte Punkte nötig)',
  findGcps: {
    needsWeights: '{detector} und seine LightGlue-Gewichte werden für die Grobsuche gebraucht',
    needsOrthoRaster: 'Erstellen Sie zuerst ein Orthofoto und wählen Sie ein Referenzraster',
    needsOrthoDem: 'Erstellen Sie zuerst ein Orthofoto und wählen Sie ein Referenz-DEM',
    refUnavailable: 'Das originale Referenzraster ist nicht verfügbar: Importieren Sie es erneut',
    terrainProjected: 'Der Geländeabgleich braucht ein Referenz-DEM in einem projizierten (metrischen) CRS',
  },
  demLayerCrs: 'Um den Vergleich auf eine Ebene zu beschränken, braucht das DEM ein CRS',
  coreg: {
    needsDems: 'DEM ko-registrieren braucht ein DEM und ein Referenz-DEM',
    rebuild:
      '{label}: Das DEM wurde vor der letzten Änderung der Georeferenzierung erstellt; erstellen Sie es zuerst neu',
  },
  metashape: {
    zipMissing: '{base}project.zip fehlt: Wählen Sie den Ordner mit der .psx-Datei und ihrem .files-Ordner',
    pickPsz: 'Wählen Sie eine .psz-Datei oder den Ordner mit einer .psx-Datei und ihrem .files-Ordner',
  },
  terrain: {
    noCrs: 'Das DEM hat kein Koordinatensystem, um das Gelände darunter zu finden',
    noLonLat: 'Das DEM lässt sich nicht in Länge und Breite verorten',
    pastLat: 'Das Hintergrundgelände endet bei 85° Breite, vor diesem DEM',
    unread: 'Das Hintergrundgelände konnte nicht gelesen werden',
    unreadWhy: 'Das Hintergrundgelände konnte nicht gelesen werden: {why}',
  },
  texture: {
    noCameras: 'Keine registrierten Kameras zum Texturieren',
    unseen: 'Kein registriertes Foto sieht dieses Mesh: Liegt es im Modellrahmen der Kameras?',
  },
  selection: {
    fewObs: 'Die Auswahl würde eine Kamera mit weniger als sechs Beobachtungen zurücklassen',
    disconnect: 'Die Auswahl würde das Kameranetz auftrennen',
    none: 'Keine Punkte ausgewählt',
    sixPoints: 'Die Auswahl muss mindestens sechs Punkte übrig lassen',
  },
  model: {
    fewObs: 'Das Modell würde eine Kamera mit weniger als sechs Beobachtungen zurücklassen',
    disconnect: 'Das Modell würde das Kameranetz auftrennen',
    sixPoints: 'Das Modell braucht mindestens sechs Punkte mit zwei oder mehr Beobachtungen',
    noAnchor:
      'Keine GCPs oder Kamerapositionen, an denen das Modell gehalten werden kann; das ursprüngliche Modell bleibt unverändert',
  },
  lasLimit:
    'Der LAS/LAZ-Import überschreitet die Arbeitsspeichergrenze von 1 GiB; teilen oder verdünnen Sie die Punktwolke zuerst',
  copernicus: {
    noCrs:
      'Das DEM hat kein Koordinatensystem: Georeferenzieren Sie das Modell und erstellen Sie das DEM im Projekt-CRS',
    noArea: 'Das Projekt hat keine Kamerapositionen oder GCPs, um die ein Referenz-DEM geladen werden könnte',
    pole: 'Das Gebiet reicht um einen Pol herum, wo das Copernicus-DEM nicht zu einer Referenz zusammengesetzt werden kann; importieren Sie stattdessen ein Referenz-DEM des Gebiets',
    noTile: 'Das Copernicus-DEM hat über diesem Gebiet keine Kachel (auf offener See gibt es keine)',
    offline: 'Copernicus DEM: keine Verbindung zum Planetary Computer',
  },
  gem15: {
    noCell:
      'GEM-15 hat über diesem Gebiet keine Höhen (es deckt nicht jedes Land ab, auch Wasser und Schnee nicht); nehmen Sie das Copernicus-DEM',
    tooWide:
      'Das Gebiet ist mit seinem Rand etwa {km, number} km breit; GEM-15 wird bis {max, number} km gelesen. Nehmen Sie das Copernicus-DEM',
    offline: 'GEM-15: keine Verbindung zu Google Cloud Storage',
  },
  clipTooLarge:
    'Der Zuschnitt umfasst {w, number}×{h, number} px des Orthofotos; ein Zuschnitt fasst höchstens {max, number} px. Schneiden Sie einen kleineren Bereich zu oder exportieren Sie das COG und schneiden Sie es in einem GIS zu',
  colmapMissing: 'Keine COLMAP-Datenbank und kein vollständiges Sparse-Modell gefunden',
  projectOpenElsewhere:
    'Dieses Projekt ist bereits in einem anderen Tab geöffnet. Schließen Sie es dort, bevor Sie es hier öffnen.',
  findGcpsLocal:
    'Die Polygone von „{name}“ liegen in lokalen Koordinaten, die nicht sagen, wo im Gelände sie liegen. Legen Sie zuerst das Projekt-CRS fest oder wählen Sie Auto als Suchgebiet.',
  findGcpsNoPrior:
    'Der Geländeabgleich braucht eine Startposition: Footprints nahezu senkrechter Fotos, GPS oder ein georeferenziertes Orthofoto',
  exportNoPoints:
    'Nach den Punktfiltern bleibt kein Punkt übrig: mehr Klassen ankreuzen oder „Nur innerhalb der Region“ abwählen',
  folder: {
    linkLost: 'die Verbindung zum Ordner ging verloren — den Ordner erneut wählen',
    noPermission: 'die Berechtigung, den Ordner zu lesen, wurde nicht erteilt',
    gone: 'den Ordner gibt es nicht mehr — ihn erneut wählen',
    projectNotFound: 'Projekt nicht gefunden',
    alreadyInFolder: 'dieses Projekt liegt bereits in einem Ordner',
    alreadyInBrowser: 'dieses Projekt liegt bereits im Browser-Speicher',
    connectFirst: 'zuerst mit dem Ordner verbinden',
    copyUnverified: 'die Kopie ließ sich nicht bestätigen ({copied, number}/{total, number} Dateien)',
    copyUnverifiedBrowser:
      'die Kopie ließ sich nicht bestätigen ({copied, number}/{total, number} Dateien) — das Projekt bleibt im Browser-Speicher',
    copyUnverifiedFolder:
      'die Kopie ließ sich nicht bestätigen ({copied, number}/{total, number} Dateien) — das Projekt bleibt in seinem Ordner',
    empty: 'dieser Ordner ist leer — stattdessen darin ein neues Projekt anlegen',
    foreign: 'dieser Ordner enthält kein WebSfM-Projekt (keine project.json)',
    hasProject: 'dieser Ordner enthält bereits ein WebSfM-Projekt — es öffnen, statt ein neues anzulegen',
    notEmpty: 'dieser Ordner ist nicht leer',
  },
}
