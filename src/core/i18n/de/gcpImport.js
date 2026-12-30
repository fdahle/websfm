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
