// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Werkzeuge ▸ Produkte ▾ ▸ Auf Polygon zuschneiden.
export default {
  title: 'Auf Polygon zuschneiden',
  noProduct: 'Erstellen Sie zuerst ein DEM oder ein Orthofoto.',
  noOverlap:
    'Das Polygon überlappt das Raster nicht: Prüfen Sie, ob es im CRS des Rasters vorliegt, oder geben Sie sein CRS an.',
  product: 'Produkt',
  dem: 'DEM',
  ortho: 'Orthofoto',
  step: { polygon: 'Polygon', save: 'Speichern' },
  field: {
    polygon: 'Polygon',
    fromMeasurement: 'Eine gespeicherte Flächenmessung auf {ortho, select, true {diesem Orthofoto} other {diesem DEM}}',
    fromFile: 'Eine GeoJSON-Datei',
    measurement: 'Messung',
    measurementHint: 'Zeichnen Sie eine mit dem Flächenwerkzeug des Rasters und speichern Sie sie.',
    fileHint: 'Polygon / MultiPolygon in den eigenen Koordinaten des Produkts (Löcher werden unterstützt).',
    compression: 'Kompression',
    deflate: 'DEFLATE',
    none: 'Keine',
  },
  file: {
    read: '{name}: {n, plural, one {# Polygon} other {# Polygone}}{ignored, plural, =0 {} one {, # anderes Objekt ignoriert} other {, # andere Objekte ignoriert}}{crs, select, none {, im CRS des Rasters} other {, in {crs} (in das CRS des Rasters umprojiziert)}}',
    empty: '{name}: keine Polygone gefunden',
    unreadable: '{name}: kein lesbares GeoJSON ({error})',
  },
  crs: 'Koordinaten in {crs}.',
  run: 'Zugeschnitten exportieren',
  disabled: {
    noOrtho: 'Zuerst ein Orthofoto erstellen (Rekonstruktion ▸ Orthofoto)',
    noProduct: 'Zuerst ein DEM oder ein Orthofoto erstellen',
    noMeasurement:
      'Keine gespeicherten Flächenmessungen zum Zuschneiden: Messen Sie zuerst eine Fläche auf dem Produkt',
    noPolygon: 'Wählen oder zeichnen Sie zuerst ein Polygon',
  },
  effect: {
    chooseFile: 'Wählen Sie eine GeoJSON-Datei mit einem Polygon in den Koordinaten des Produkts.',
    noMeasurement:
      'Noch keine gespeicherte Flächenmessung auf diesem Produkt: Zeichnen Sie eine mit dem Flächenwerkzeug und speichern Sie sie.',
    fromFile: '{n, plural, one {# Polygon} other {# Polygone}} aus der Datei.',
    fromMeasurement: 'Die Fläche der Messung „{name}“.',
    save: 'Ein GeoTIFF, auf das Polygon zugeschnitten, jedes Pixel außerhalb {ortho, select, true {transparent} other {NoData}}, {compressed, select, true {DEFLATE-komprimiert} other {unkomprimiert}}.',
  },
}
