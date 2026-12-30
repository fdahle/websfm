// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Aus Metashape importieren (components/modals/import/MetashapeImportModal.vue).
export default {
  title: 'Aus Metashape importieren',
  kind: { project: 'Metashape-Projekt', xml: 'Metashape-XML' },
  crs: { local: 'Lokaler Rahmen', unnamed: 'Unbenanntes CRS' },
  chunk: 'Chunk',
  chunkOption: '{label} — {n, plural, one {# Kamera} other {# Kameras}}',
  reading: '{name} wird gelesen…',
  stat: {
    aligned: 'von {n, plural, one {# Kamera} other {# Kameras}} ausgerichtet',
    sensors: '{n, plural, one {kalibrierte Kamera} other {kalibrierte Kameras}}',
    markers: '{n, plural, one {Marker} other {Marker}}, {marks, plural, one {# Markierung} other {# Markierungen}}',
  },
  importLegend: 'Importieren',
  calibration: 'Kalibrierung',
  updates: 'aktualisiert {n, plural, one {# Kameragruppe} other {# Kameragruppen}}',
  created: '{n, number} neu',
  poses: 'Kamerapositionen und -orientierungen',
  posesDetail: '— {n, plural, one {# Foto} other {# Fotos}} dieses Projekts in {crs}, als Vorwissen',
  posesNone: '— keines seiner Fotos ist in diesem Projekt',
  gcps: 'GCPs und Marker mit ihren Markierungen',
  gcpsDetail:
    '— {n, plural, one {# Punkt} other {# Punkte}}{joining, plural, =0 {} other {, # davon zu einem gleichnamigen GCP}}{hasDatum, select, yes {, Höhen {datum}} other {}}',
  scaleBars: 'Maßstäbe',
  scaleBarsDetail: '— {n, plural, one {# Maßstab} other {# Maßstäbe}}, {checks, number} als Checks',
  scaleBarsNone: '— ihre Fotos sind nicht in diesem Projekt',
  fromProject: 'Aus dem Projekt',
  features: 'Keypoints und Matches',
  featuresDetail:
    '— die Verknüpfungspunkte von {photos, plural, one {# Foto} other {# Fotos}}, {pairs, plural, one {# Paar} other {# Paaren}}',
  verify: 'Die Matches erneut geometrisch prüfen, wie Match Features es tut',
  model: 'Sparse-Modell',
  modelDetail:
    '— {cameras, plural, one {# ausgerichtete Kamera} other {# ausgerichtete Kameras}}, {points, number} Verknüpfungspunkte',
  mesh: 'Mesh',
  meshDetail: '— {n, plural, one {# Dreieck} other {# Dreiecke}}, im Rahmen des Sparse-Modells',
  notRead: 'Nicht gelesen: {items}.',
  unread: {
    dense: 'die dichte Punktwolke (File › Export › Export Point Cloud als LAS/LAZ, dann Import ▸ Punktwolke / Mesh)',
    dem: 'das DEM (Export DEM als GeoTIFF, dann Import ▸ Referenz-DEM / Ortho)',
    ortho: 'das Orthomosaik (Export Orthomosaic als GeoTIFF, dann Import ▸ Referenz-DEM / Ortho)',
    depth: 'die Tiefenkarten (stattdessen hier Tiefenkarten erstellen)',
  },
  xmlHint: 'Export Cameras enthält die Kalibrierung und die Kameras; Export Markers enthält diese und dazu die Marker.',
  sizeNote: {
    cropped:
      'Kalibrierung von {label}: für Fotos mit {w0, number} × {h0, number} erstellt, diese haben {w, number} × {h, number} (beschnitten?); ausgelassen.',
    scaled:
      'Kalibrierung von {label}: für Fotos mit {w0, number} × {h0, number} erstellt, auf diese {w, number} × {h, number} skaliert.',
  },
  reason: {
    calibration: 'Die Datei hat keine Kalibrierung für Fotos in diesem Projekt',
    poses: 'Keines ihrer ausgerichteten Fotos ist in diesem Projekt',
    gcps: 'Die Datei hat keine GCPs oder Marker',
    scaleBars: 'Keiner ihrer Maßstäbe endet an einem Marker oder Foto in diesem Projekt',
    features: 'Das Projekt hat keine Verknüpfungspunkte auf Fotos in diesem Projekt',
    model: 'Weniger als zwei ihrer ausgerichteten Fotos sind in diesem Projekt',
    mesh: 'Das Projekt hat kein Mesh',
    reading: 'Die Datei wird noch gelesen',
    choose: 'Wählen Sie etwas zum Importieren',
  },
  import: 'Importieren',
}
