// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

export default {
  aSensor: 'ein Sensor',
  unnamed: 'unbenannt',
  sensorSkip: 'Kalibrierung: {reason}; seine Fotos behalten ihre eigene.',
  skip: {
    noCalibration: '{sensor} hat keine Kalibrierung',
    type: '{sensor} ist eine {type}-Kamera, die WebSfM nicht modelliert',
    film: '{sensor} ist eine Filmkamera, deren Kalibrierung WebSfM nicht liest',
  },
  dropped: 'Kalibrierung von {sensor}: {terms} weggelassen (WebSfM hat keine solchen Terme).',
  droppedPx:
    'Kalibrierung von {sensor}: {terms} weggelassen (WebSfM hat keine solchen Terme), bis zu {px, number, ::.00} px in den Ecken.',
  posesCrs: 'Kameraposen weggelassen: Das Koordinatensystem des Chunks ({crs}) ließ sich nicht verwenden.',
  posesLocal:
    'Kameraposen weggelassen: Der Chunk liegt in einem lokalen System, ohne Koordinatensystem, in das sie passen.',
  scaleBars: '{n, plural, one {# Maßstab} other {# Maßstäbe}} ohne zwei Endpunkte oder ohne Abstand weggelassen.',
  components: 'Der Chunk hat {n, number} Komponenten; jede behält ihr eigenes System, daher passen sie nicht zusammen',
  noTracks: 'Dieses Format enthält Kameras, aber keine Verknüpfungspunkte',
  lens: '{format}: {lenses}-Kameras haben kein WebSfM-Objektiv und werden als Lochkameras importiert',
  nvmPrincipal: 'NVM-Bildhauptpunkte werden aus den Abmessungen der geladenen Bilder abgeleitet',
  nvmDistortion:
    '{n, number} von {total, number} NVM-Kameras haben eine radiale Verzeichnung, für die es kein genaues WebSfM-Objektiv gibt; sie wird nicht importiert. Ihre Verknüpfungspunkte behalten sie; führen Sie nach dem Import Kameras optimieren (ganzes Objektiv) aus',
  openSfmNoObs: 'OpenSfM reconstruction.json speichert keine Punktbeobachtungen; Tracks sind nicht verfügbar',
  noList: 'Keine list.txt: Die Kameras haben keine Bildnamen, daher lässt sich keine einem Foto zuordnen',
  listCount: 'list.txt nennt {names, number} Bilder, bundle.out hat {cams, number} Kameras',
  bundlerDistortion: '{n, number} Kameras haben eine radiale Bundler-Verzeichnung (k1, k2), die der Import weglässt',
  bundlerUnplaced: '{n, number} Kameras, die Bundler nicht platziert hat, werden weggelassen',
  unsupportedLens:
    '{n, plural, one {# Kamera} other {# Kameras}} mit nicht unterstütztem Objektivmodell (FOV, Thin-Prism-Fisheye) werden übersprungen',
  rigs: 'Rig-/Frame-Einträge erkannt, aber Rig-Bedingungen werden nicht importiert',
  posePriors:
    '{n, plural, one {# Pose-Prior} other {# Pose-Priors}} erkannt; ihr Koordinatenbezug ist nicht selbstbeschreibend, daher werden sie übersprungen',
  incomplete: '{name}: {error}',
  incompleteModel: 'unvollständiges Sparse-Modell',
  noModel: 'Eine Datenbank enthält Feature-Daten, aber kein rekonstruiertes Sparse-Modell',
  external: '{n, plural, one {# externes Bild} other {# externe Bilder}} nicht geladen oder mitgeliefert',
  twoFiles: '{name}: Keypoints in zwei Dateien; die spätere Datei wird verwendet',
  fileLeftOut: '{name} weggelassen: {error}',
  notInProject:
    '{n, plural, one {# Bildname} other {# Bildnamen}} nicht in diesem Projekt: {names}{more, plural, =0 {} other { und # weitere}}',
  badIndex:
    '{n, plural, one {# Match} other {# Matches}} mit einem Index jenseits der Keypoints des Bildes weggelassen',
  noKeypoints:
    '{n, plural, one {# Paar} other {# Paare}} weggelassen: Ein Bild hat keine Keypoints, weder in den Dateien noch im Projekt',
  nothingFound: 'Für die Bilder dieses Projekts wurden keine Keypoints oder Matches gefunden',
}
