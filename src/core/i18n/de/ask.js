// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

export default {
  removeImages: {
    one: '„{name}“ entfernen? Damit werden auch seine Keypoints, Maske, Tiefenkarte und Matches gelöscht. Das lässt sich nicht rückgängig machen.',
    many: '{n, number} Bilder entfernen? Damit werden auch ihre Keypoints, Masken, Tiefenkarten und Matches gelöscht. Das lässt sich nicht rückgängig machen.',
    thisImage: 'dieses Bild',
  },
  removeSensor: {
    title: 'Sensor entfernen?',
    message: 'Sensor „{name}“ entfernen? Die ihm zugeordneten Bilder haben danach keinen Sensor.',
  },
  removeCloud: {
    title: 'Punktwolke entfernen?',
    message: '„{name}“ entfernen? Das lässt sich nicht rückgängig machen.',
    fallback: 'diese Punktwolke',
  },
  removeRaster: {
    title: 'Referenzraster entfernen?',
    message:
      '„{name}“ entfernen? Die importierte Datei wird aus dem Projekt gelöscht. Das lässt sich nicht rückgängig machen.',
    fallback: 'dieses Raster',
  },
  removeGcp: {
    title: 'GCP entfernen?',
    message: 'GCP „{name}“ mit allen Bildbeobachtungen entfernen? Das lässt sich nicht rückgängig machen.',
  },
  removeLine3d: {
    title: '3D-Linie entfernen?',
    message:
      '„{name}“ mit {n, plural, one {# Punkt} other {# Punkten}} und allen Markierungen entfernen? Das lässt sich nicht rückgängig machen.',
  },
  removeVertex3d: {
    title: 'Punkt entfernen?',
    message:
      'Punkt {n, number} von „{name}“ mit seinen Markierungen in {photos, plural, one {# Foto} other {# Fotos}} entfernen? Das lässt sich nicht rückgängig machen.',
  },
  removeMark: { title: 'Markierung entfernen?', message: 'Die Markierung von „{gcp}“ in „{image}“ entfernen?' },
  removeLayer: {
    title: 'Ebene entfernen?',
    lines:
      '„{name}“ mit {n, plural, one {# Linie} other {# Linien}} entfernen? Das lässt sich nicht rückgängig machen.',
    polygons:
      '„{name}“ mit {n, plural, one {# Polygon} other {# Polygonen}} entfernen? Das lässt sich nicht rückgängig machen.',
    fallback: 'diese Ebene',
  },
  removeFootprints: {
    title: 'Footprints entfernen?',
    message:
      '{n, plural, one {# Bild-Footprint} other {# Bild-Footprints}} entfernen? Werkzeuge ▸ Modell ▸ Footprints aus Posen berechnet sie neu.',
  },
  clearKeypoints: {
    title: 'Keypoints löschen?',
    one: 'Keypoints von „{name}“ löschen? Seine Matches entfallen ebenfalls, und es muss vor dem Matching neu erkannt werden.',
    many: 'Keypoints von {n, number} Bildern löschen? Ihre Matches entfallen ebenfalls, und sie müssen vor dem Matching neu erkannt werden.',
    confirm: 'Löschen',
  },
  removeMatches: {
    title: 'Matches entfernen?',
    message:
      'Alle {n, plural, one {# Bildpaar} other {# Bildpaare}} mit Matches entfernen? Vorhandene Sparse-Punktwolken bleiben, aber das Sparse-Modell kann erst wieder laufen, wenn die Bilder neu gematcht sind. Das lässt sich nicht rückgängig machen.',
    confirm: 'Entfernen',
  },
  removeProduct: {
    titleOrtho: 'Orthofoto entfernen?',
    titleDem: 'DEM entfernen?',
    message: '„{name}“ entfernen? Das Produkt lässt sich neu erstellen, aber das Entfernen nicht rückgängig machen.',
  },
  rasterToImage: {
    title: 'In ein Quellbild umwandeln?',
    message:
      '„{name}“ erneut als Quellbild importieren, als Foto, das die Rekonstruktion nutzt? Es wird aus den Referenzdaten entfernt. Nur für ein Foto, das beim Import für ein georeferenziertes Raster gehalten wurde.',
    confirm: 'Umwandeln',
  },
  imageToRaster: {
    title: 'In Referenzdaten umwandeln?',
    message:
      '„{name}“ erneut als importiertes DEM oder Orthofoto importieren? Es wird aus den Quellbildern entfernt, samt Keypoints, Maske, Tiefenkarte und Matches.',
    confirm: 'Umwandeln',
  },
  duplicates: {
    more: '{list} und {n, number} weitere',
    title: 'Doppelte Bilder',
    some: '{dups, number} von {n, number} Bildern sind schon im Projekt (gleicher Dateiname und gleiche Größe): {shown}. Überspringen oder trotzdem als eigene Bilder hinzufügen?',
    one: 'Dieses Bild ist schon im Projekt (gleicher Dateiname und gleiche Größe): {shown}. Überspringen oder trotzdem als eigenes Bild hinzufügen?',
    all: 'Alle {n, number} Bilder sind schon im Projekt (gleicher Dateiname und gleiche Größe): {shown}. Überspringen oder trotzdem als eigene Bilder hinzufügen?',
    confirm: 'Trotzdem hinzufügen',
    cancel: 'Doppelte überspringen',
  },
  unsaved: {
    title: 'Einige Änderungen wurden nicht gespeichert',
    message:
      '{why}. Trotzdem fortfahren ({action})? Die nicht gespeicherten Änderungen gehen verloren; Abbrechen lässt dieses Projekt offen, sodass Sie es zuerst exportieren können (Weiteres ▸ Projekt exportieren).',
    confirm: 'Fortfahren',
  },
  openElsewhere: {
    title: 'Projekt in anderem Tab geöffnet',
    message:
      '„{name}“ ist in einem anderen Tab dieses Browsers geöffnet, und nur ein Tab kann an einem Projekt arbeiten. Schließen Sie es dort und versuchen Sie es dann erneut. Es wurde nichts geändert.',
    confirm: 'Erneut versuchen',
  },
  meshMemory: {
    title: 'Das Mesh passt nicht in den Speicher',
    quality: 'Dieser Browser kann ein so feines Mesh nicht berechnen. Als {quality} neu erstellen?',
    depth:
      'Dieser Browser kann ein so feines Mesh nicht berechnen. Mit um eins verringerter Octree-Tiefe neu erstellen?',
    confirm: 'Neu erstellen',
  },
  folderNotEmpty: {
    title: 'Ordner nicht leer',
    create: '„{name}“ ist nicht leer. Das Projekt trotzdem darin anlegen?',
    move: '„{name}“ ist nicht leer. Das Projekt trotzdem dorthin verschieben?',
    duplicate: '„{name}“ ist nicht leer. Die Kopie trotzdem dort ablegen?',
    unpack: '„{name}“ ist nicht leer. Das Projekt trotzdem dorthin entpacken?',
    confirmCreate: 'Anlegen',
    confirmMove: 'Verschieben',
    confirmDuplicate: 'Duplizieren',
    confirmUnpack: 'Entpacken',
  },
  bigImport: {
    title: 'Dieses Projekt in einem Ordner speichern?',
    message:
      'Mit {n, plural, one {diesem # Foto} other {diesen # Fotos}} enthält das Projekt {size} an Fotos, und seine Keypoints, Tiefenkarten und Produkte brauchen ein Mehrfaches davon. Der Browserspeicher kann begrenzt sein oder vom Browser geleert werden; ein Ordner auf Ihrer Festplatte fasst so viel wie die Festplatte. Das Projekt zuerst in einen Ordner verschieben? Die Fotos werden dann dort hinzugefügt.',
    confirm: 'Ordner wählen…',
    cancel: 'Im Browser behalten',
  },
  runStorage: {
    title: 'Nicht genug Browserspeicher?',
    message:
      '{step} schreibt etwa {need}, und der Browser meldet {free} frei für WebSfM. Das Projekt zuerst in einen Ordner auf Ihrer Festplatte verschieben, wo es so viel Platz hat wie die Festplatte? Die Berechnung startet dann dort.',
    messageNoFolder:
      '{step} schreibt etwa {need}, und der Browser meldet {free} frei für WebSfM. Die Berechnung kann abbrechen, wenn der Speicher voll ist; zuerst Platz schaffen (ein Projekt löschen oder abgeleitete Daten in den Projekteinstellungen löschen) oder trotzdem starten.',
    move: 'Ordner wählen…',
    runAnyway: 'Trotzdem starten',
    step: {
      detect: 'Features erkennen',
      depth: 'Tiefenkarten',
      dense: 'Dense-Modell',
      dem: 'DEM',
      ortho: 'Orthophoto',
    },
  },
  storageFull: {
    title: 'Der Browserspeicher ist voll',
    running:
      'Der Browser hat keinen Platz mehr für dieses Projekt. Verschieben Sie es in einen Ordner auf Ihrer Festplatte, dann läuft die Berechnung dort weiter. Wenn Sie abbrechen, endet die Berechnung und muss neu starten.',
    idle: 'Der Browser hat keinen Platz mehr für dieses Projekt, daher konnten die letzten Änderungen nicht gespeichert werden. Verschieben Sie es in einen Ordner auf Ihrer Festplatte, dann werden sie dort gespeichert.',
    confirm: 'Ordner wählen…',
    stopRun: 'Berechnung abbrechen',
    notNow: 'Nicht jetzt',
  },
  toBrowser: {
    title: 'In den Browserspeicher verschieben?',
    message:
      'Dieses Projekt in den Browserspeicher kopieren? Der Ordner auf der Festplatte bleibt bestehen, und WebSfM schreibt nicht mehr hinein.',
    confirm: 'Kopieren',
  },
  openFile: {
    title: 'Projektdatei öffnen',
    message:
      '„{name}“ ({size}) wird in ein neues Projekt entpackt, in das WebSfM beim Arbeiten speichert. Im Browser oder in einem Ordner auf Ihrer Festplatte speichern?',
    confirm: 'In einem Ordner…',
    alt: 'In diesem Browser',
  },
  crs: {
    title: 'Projekt-CRS ändern?',
    switch: 'Wechsel von {from} zu {to}.',
    named: '{code} ({name})',
    gcps: '{n, plural, one {# GCP} other {# GCPs}}',
    poses: '{n, plural, one {# Kameraposition} other {# Kamerapositionen}}',
    polygons: '{n, plural, one {# Footprint-Polygon} other {# Footprint-Polygone}}',
    reprojected: 'In das neue CRS umprojiziert werden: {what}.',
    nothing: 'Nichts im Projekt muss umprojiziert werden.',
    georef: 'Die aktuelle Georeferenzierung wird gelöscht; führen Sie danach Georeferenzieren erneut aus.',
    rasters: 'Importierte Raster, DEMs und Orthofotos behalten das CRS, in dem sie erstellt wurden.',
    confirm: 'CRS ändern',
  },
}
