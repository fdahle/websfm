// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Import ▸ GCP-Datei (components/modals/import/GcpImportModal.vue): Passpunkte aus einer
// Textdatei mit Trennzeichen oder aus GeoJSON-Punkten.
export default {
  title: 'Passpunkte importieren',
  aria: 'GCPs importieren',
  uncertainty: 'Unsicherheit der Bodenkoordinaten',
  preset: 'Methode / Preset',
  accuracy: 'Genauigkeit {axis}',
  represent: 'Werte bedeuten',
  convention: {
    '1sigma': '1σ',
    '2sigma': '2σ',
    '95': '95 % je Achse',
    'hrms': 'HRMS / VRMS',
    'cep95': 'CEP95 / 95 % Z',
  },
  accuracyUnit: 'Einheit der Genauigkeit',
  unit: { metres: 'Meter', project: 'Einheiten des Projekt-CRS', source: 'Einheiten des Quell-CRS' },
  heightUnit: 'Höheneinheit',
  height: { crs: 'Wie X und Y des CRS', m: 'Meter', ft: 'Fuß', ftUS: 'US Survey Feet' },
  datum: 'Höhenbezug',
  imageSigma: 'Standard-σ im Bild X/Y (px)',
  help: 'Gilt, wenn eine Zeile keinen zugeordneten Genauigkeitswert hat. „Nicht gesetzt“ importiert die Punkte für den Bericht, lässt sie die Lösung aber nicht stützen.',
  sourceCrs: 'Quell-CRS dieser Koordinaten',
  preview: 'Vorschau',
  name: 'Name',
  role: {
    name: 'Name / ID',
    image: 'Bildname',
    px: 'Pixel X',
    py: 'Pixel Y',
    role: 'Passpunkt / Checkpoint',
    accuracy: 'Genauigkeit {axis} (σ)',
    accuracyXY: 'Lagegenauigkeit',
    accuracyImg: 'Bildgenauigkeit {axis} (px)',
    correlation: 'Korrelation {axes} (ρ)',
  },
  reason: {
    accuracies: 'Genauigkeiten müssen Zahlen über 0 sein (Bodengenauigkeit: alle drei, oder alle drei leer lassen)',
    name: 'Wählen Sie die Spalte mit den Punktnamen',
    xy: 'Wählen Sie die Spalten X und Y, oder die Bild- und Pixelspalten für reine Markierungen',
    none: 'In der Datei wurden keine Punkte gefunden',
    accuracyChoice: 'Geben Sie an, wie genau die Koordinaten sind (Methode / Preset)',
    crs: 'Wählen Sie das Quell-CRS der Koordinaten',
  },
  choose: 'Auswählen…',
  pending:
    '{n, plural, one {# Markierung hat noch kein Bild. Auswählen…} other {# Markierungen haben noch kein Bild. Auswählen…}}',
  list: {
    askAccuracy:
      'Eine GCP-Liste enthält keine Genauigkeiten. Geben Sie an, wie die Punkte gemessen wurden: Punkte ohne Genauigkeit haben keinen Einfluss auf die Lösung.',
    marks: 'Markierungen',
    control: 'Passpunkt',
    check: 'Checkpoint',
    errors: '{n, plural, one {# Zeile wurde nicht gelesen:} other {# Zeilen wurden nicht gelesen:}}',
    line: 'Zeile {line}: {reason}',
    error: {
      projection: 'kein Koordinatensystem (EPSG:Code, ein PROJ-String oder WGS84 UTM Zone)',
      fields: 'weniger als sechs Spalten (x, y, z, Pixel x, Pixel y, Bildname)',
      number: 'Koordinaten und Pixel müssen Zahlen sein',
      quote: 'ein Anführungszeichen ohne Ende',
      conflict: 'andere Koordinaten als in einer früheren Zeile dieses Punktnamens',
    },
    extra: 'Spalten nach dem Punktnamen wurden nicht gelesen (Zeilen {lines}).',
    crsUnusable: 'Das Koordinatensystem der Datei lässt sich nicht transformieren. Wählen Sie ein anderes.',
  },
  marksDialog: {
    title: 'GCP-Markierungen ohne Bild',
    intro:
      'Der Bildname jeder Markierung passt zu mehr als einem Bild, daher wurde sie keinem zugeordnet. Wählen Sie das Bild. Bis dahin wird die Markierung nicht genutzt.',
    point: 'Punkt',
    photo: 'Name in der Markierung',
    pixel: 'Pixel',
    choose: 'Bild',
    none: 'Kein Bild dieses Namens ist im Projekt',
    taken: 'Dieser Punkt hat auf diesem Bild schon eine Markierung',
    discard: 'Markierung verwerfen',
  },
  summary: {
    name: 'Ordnen Sie eine Spalte <strong>Name / ID</strong> zu.',
    xy: 'Ordnen Sie die Spalten <strong>Abs {x}</strong> und <strong>Abs {y}</strong> zu, oder Bildname- und Pixelspalten.',
    accuracy: 'Genauigkeitswerte müssen größer als null sein.',
    marks:
      '{obs, plural, one {# Bildbeobachtung} other {# Bildbeobachtungen}} von {n, plural, one {# Punkt} other {# Punkten}}, ohne Bodenkoordinaten: {parts}',
    joining: '{n, number} zu Punkten hinzugefügt, die schon im Projekt sind',
    markers: '{n, number} neu als Marker (nicht als Passpunkte genutzt, bis Koordinaten hinzukommen)',
    gcps: '{n, plural, one {# GCP} other {# GCPs}}{obs, plural, =0 {} one {, # Bildbeobachtung} other {, # Bildbeobachtungen}}{skipped, plural, =0 {} one { · # Zeile übersprungen} other { · # Zeilen übersprungen}}',
  },
  run: 'GCPs importieren',
}
