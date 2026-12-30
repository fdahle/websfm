// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

export default {
  title: 'SfM-Projekt importieren',
  format: { colmap: 'COLMAP', metashape: 'Metashape', other: 'Andere SfM' },
  colmap: {
    hint: 'Ein Projekt-ZIP oder einzelne Dateien wählen, oder einen ganzen COLMAP-Workspace-Ordner.',
    filesTitle: 'Dateien oder ZIP',
    files: 'database.db, cameras / images / points3D (.txt oder .bin), oder ein ZIP davon',
    folderTitle: 'Ordner',
    folder: 'database, images/ und sparse/ zusammen',
  },
  metashape: {
    hint:
      'Ein Projekt bringt auch seine Verknüpfungspunkte (Keypoints, Matches, das Sparse-Modell) und sein Mesh mit; ' +
      'zuerst die Fotos laden.',
    xmlTitle: 'Kameras- oder Marker-XML',
    xml: 'Export Cameras oder Export Markers aus Metashape (sein Menü File)',
    pszTitle: 'Projektdatei',
    psz: 'eine .psz, das Projekt in einer Datei',
    folderTitle: 'Projektordner',
    folder: 'der Ordner mit der .psx und ihrem .files-Ordner',
  },
  other: {
    hint: 'Bundler braucht seine bundle.out und die list.txt, die die Bilder nennt: beide wählen, oder ihren Ordner.',
    filesTitle: 'Dateien oder ZIP',
    files:
      'Bundler bundle.out + list.txt, VisualSFM .nvm, OpenMVG sfm_data.json, OpenSfM reconstruction.json, transforms.json',
    folderTitle: 'Ordner',
    folder: 'ein Bundler-Ausgabeordner (bundle/bundle.out und list.txt)',
  },
  interop: {
    title: 'Aus {format} importieren',
    titleAny: 'SfM-Daten importieren',
    inspecting: '{name} wird untersucht…',
    databaseSize: 'Datenbank, {mb, number, ::.0} MB',
    stat: {
      databaseImages: 'Bilder in der Datenbank',
      sourceCameras: 'Kameras der Quelle',
      matched: 'bereits gematcht',
      bundled: 'Bilder im Bundle',
      models: 'Sparse-Modelle',
    },
    noModels:
      'Eine COLMAP-Datenbank speichert Kameras und Feature-Beziehungen, aber keine Bildpixel und keine rekonstruierten 3D-Punkte.',
    database: 'Inhalt der Datenbank',
    calibration: 'Kamerakalibrierung ({n, plural, one {# Gruppe} other {# Gruppen}})',
    keypoints: 'Keypoints ({n, plural, one {# Bild} other {# Bilder}})',
    descriptors: 'Kompatible Deskriptoren',
    descriptorsNeedKeypoints: 'Auch die Keypoints importieren: die Deskriptoren gehören zu ihnen',
    noDescriptors: 'Die Datei enthält keine Deskriptoren, die WebSfM nutzen kann',
    matches: 'Matches (brauchen die importierten Keypoint-Indizes)',
    matchesNeedKeypoints: 'Auch die Keypoints importieren: die Matches beziehen sich auf sie',
    verified: 'Geprüfte Inlier',
    noVerified: 'Die Datei enthält keine geprüften Matches',
    raw: 'Rohe Matches',
    noRaw: 'Die Datei enthält keine rohen Matches',
    replace: 'Widersprechende Paare ersetzen',
    images: 'Bilder',
    importImages:
      '{n, plural, one {# Bild aus dem Bundle} other {# Bilder aus dem Bundle}} importieren, die diesem Projekt fehlen',
    models: 'Sparse-Rekonstruktionen',
    model: '{name} — {cameras, number} Kameras, {points, number} Punkte',
    incomplete: ' (unvollständig)',
    incompleteTip: 'Dieses Modell ist in der Datei unvollständig',
    stillReading: 'Die Datei wird noch gelesen',
    chooseSomething: 'Wählen Sie etwas zum Importieren',
    importing: 'Wird importiert…',
    run: 'Auswahl importieren',
  },
}
