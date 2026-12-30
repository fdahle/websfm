// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Deutsch: GCPs finden ▸ Auf der Karte markieren… (en/areaMap.js ist die Referenz).
export default {
  open: 'Auf der Karte markieren…',
  title: 'Suchbereich markieren',
  intro:
    'Zeigen Sie, wo die Fotos liegen: Suchen Sie den Ort und klicken Sie dann zwei gegenüberliegende Ecken des ' +
    'Bereichs auf der Karte an. Der Rahmen wird eine Polygonebene unter Referenzdaten, der Suchbereich von ' +
    'GCPs finden und Sentinel-2.',
  find: {
    label: 'Ort oder Koordinaten',
    placeholder: 'Ein Ort, oder Breite, Länge (52.0116, 4.3571)',
    go: 'Suchen',
    asking: 'OpenStreetMap wird durchsucht…',
    none: 'Kein Ort namens „{query}“ gefunden. Versuchen Sie einen Nachbarort, oder geben Sie Koordinaten ein.',
    failed:
      'Die Ortssuche ist fehlgeschlagen: {why}. Geben Sie stattdessen Koordinaten ein, oder verschieben Sie die ' +
      'Karte von Hand.',
    busy: 'Warten Sie, bis die Suche fertig ist',
    empty: 'Geben Sie zuerst einen Ort oder Koordinaten ein',
  },
  basemap: { satellite: 'Satellit', map: 'Karte' },
  box:
    'Rahmen: {width, number, ::.#} × {height, number, ::.#} km, Mitte bei {lat, number, ::.0000}° ' +
    '{ns, select, s {S} other {N}}, {lon, number, ::.0000}° {ew, select, w {W} other {O}}. Klicken Sie zwei ' +
    'Ecken an, um ihn neu zu zeichnen.',
  drawHint: 'Klicken Sie eine Ecke des Bereichs an, dann die gegenüberliegende. Ziehen verschiebt die Karte.',
  note:
    'Koordinaten ergeben direkt einen Rahmen um sie. Ein Ortsname wird erst beim Klick auf Suchen nachgeschlagen ' +
    'und dafür an OpenStreetMap geschickt: {attribution}.',
  use: 'Diesen Bereich verwenden',
  disabled: { noBox: 'Zeichnen Sie zuerst einen Rahmen auf die Karte' },
}
