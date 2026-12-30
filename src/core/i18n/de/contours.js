// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Werkzeuge ▸ Produkte ▾ ▸ Höhenlinien.
export default {
  title: 'Höhenlinien',
  noDem: 'Erstellen Sie zuerst ein DEM (<strong>Rekonstruktion ▸ DEM</strong>).',
  unit: { model: 'Modelleinheiten' },
  step: { levels: 'Höhenstufen wählen', shape: 'Verfolgen und formen', result: 'Ablegen und speichern' },
  field: {
    interval: 'Abstand',
    intervalHint: '0 = automatisch ({v, number, ::.######} {unit}).',
    indexEvery: 'Zähllinie alle',
    indexEveryUnit: 'Linien',
    indexEveryHint: 'Zähllinien kommen auf eine eigene Ebene (in GIS/CAD kräftiger gezeichnet).',
    generalize: 'DEM zuerst glätten',
    generalizeUnit: 'Zellen',
    generalizeHint:
      'Gauß-σ. Entfernt die Rauschringe eines photogrammetrischen DEM; 0 verfolgt die Höhen, wie sie sind.',
    smooth: 'Glättung',
    smoothUnit: 'Durchgänge',
    smoothHint: '0 behält die genauen Rasterschnittpunkte.',
    minCells: 'Linien verwerfen kürzer als',
    minCellsUnit: 'Zellen',
    minCellsHint: '0 behält jede Linie.',
    format: 'Herunterladen',
    formatNone: 'Nicht herunterladen',
    formatGeojson: 'GeoJSON (GIS)',
    formatDxf: 'DXF R12 (CAD)',
  },
  run: 'Höhenlinien erstellen',
  disabled: {
    tooMany: 'Dieser Abstand ergibt zu viele Höhenstufen: Wählen Sie einen größeren',
    none: 'Keine Höhenstufe liegt in den Höhen des DEM: Wählen Sie einen kleineren Abstand',
  },
  effect: {
    tooMany: 'Dieser Abstand ergibt zu viele Höhenstufen (mehr als {max, number}): Wählen Sie einen größeren.',
    levels:
      '{n, plural, one {# Höhenstufe} other {# Höhenstufen}} alle {interval, number, ::.######} {unit}, zwischen {zMin, number, ::@####} und {zMax, number, ::@####} {unit}{index, plural, =1 {; jede Linie ist eine Zähllinie} other {; jede #. Linie ist eine Zähllinie}}.',
    shape: '{heights}; {lines}; {drop}.',
    heightsSmoothed: 'Höhen zuerst über etwa {n, number} Zellen geglättet, sodass Rauschen keine Ringe erzeugt',
    heightsRaw: 'Höhen verfolgt, wie sie sind, mit Rauschen',
    linesSmoothed: 'Linien mit {n, plural, one {# Durchgang} other {# Durchgängen}} geglättet',
    linesExact: 'genaue Rasterschnittpunkte',
    drop: 'Linien kürzer als {n, plural, one {# Zelle} other {# Zellen}}{len} werden verworfen',
    dropLength: ' ({d})',
    dropNone: 'keine Linie wird wegen ihrer Länge verworfen',
    onMap:
      '{fmt, select, none {Die Linien kommen als Ebene unter Produkte auf die 2D-Karte.} other {Die Linien kommen als Ebene unter Produkte auf die 2D-Karte und werden als {fmt} heruntergeladen.}}',
    noCrs:
      'Dieses DEM hat kein Koordinatensystem, daher können die Linien nicht auf die Karte: Sie werden als {fmt} heruntergeladen.',
  },
  short: {
    tooMany: 'zu viele Höhenstufen',
    levels: '{n, plural, one {# Stufe} other {# Stufen}} · alle {interval, number, ::.######} {unit}',
    shapeSmoothed: 'σ {g, number} · {n, plural, one {# Durchgang} other {# Durchgänge}}',
    shapeRaw: 'roh · {n, plural, one {# Durchgang} other {# Durchgänge}}',
    mapLayer: '{fmt, select, none {Kartenebene} other {Kartenebene + {fmt}}}',
  },
}
