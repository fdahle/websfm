// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Export ▸ Webseite (components/modals/products/WebPageModal.vue).
export default {
  title: 'Webseite exportieren',
  intro:
    'Eine .zip-Datei mit einem kleinen Viewer. Auf einem beliebigen Webserver entpacken und den Link verschicken: Wer den Link hat, kann die Seite sehen. WebSfM lädt nichts hoch.',
  step: { contents: 'Inhalt', detail: 'Detailgrad', text: 'Text', extras: 'Außerdem auf der Seite' },
  field: {
    ortho: 'Orthofoto',
    dem: 'DEM',
    compare: 'Vergleichen mit',
    dod: 'Höhendifferenz (DEM of Difference) einschließen',
    mesh: 'Mesh',
    cloud: 'Punktwolke',
    none: 'Keine Auswahl',
    zooms: 'Detailgrad der Karte',
    full: 'Volle Auflösung',
    half: 'Halbe',
    quarter: 'Viertel',
    texture: 'Texturgröße',
    textureSide: 'Bis {n, number} px',
    textureFull: 'Wie erstellt',
    pageTitle: 'Titel',
    note: 'Notiz',
    notePlaceholder: 'Was die Seite zeigt und für wen',
    date: 'Datum',
    credit: 'Quellen',
    creditPlaceholder: 'Fotos, Datenquellen',
    vectors: 'Sichtbare Vektorebenen zeigen (Höhenlinien, Linien und Polygone)',
    downloads: 'Orthofoto und DEM zum Herunterladen anbieten (GeoTIFF)',
    cameras: 'Zeigen, wo die Fotos aufgenommen wurden',
    background: 'Straßenkarte im Hintergrund (OpenStreetMap)',
    madeWith: '„Erstellt mit WebSfM“ in der Fußzeile',
  },
  disabled: {
    none: 'Im Projekt noch nicht vorhanden',
    noCompare:
      'Ein Referenz-DEM oder -Orthofoto importieren oder ein zweites DEM erstellen, um auf der Karte zu vergleichen',
    noDod: 'Sowohl ein DEM als auch ein zweites DEM unter Vergleichen mit auswählen',
    noVectors: 'Keine sichtbaren Höhenlinien-, Linien- oder Polygonebenen im Projekt',
    local: 'Hat kein CRS und damit keinen Platz auf einer Karte',
    noTexture: 'Nur für ein Mesh mit Textur',
    noMap: 'Braucht ein Orthofoto oder ein DEM auf der Seite',
    noGeoref: 'Zuerst das Sparse-Modell georeferenzieren',
    nothing: 'Zuerst etwas zum Zeigen auswählen',
  },
  effect: {
    contents:
      '{map, select, both {Eine Karte mit dem Orthofoto und den Höhen des DEM} ortho {Eine Karte mit dem Orthofoto} dem {Eine Karte mit den Höhen des DEM} compareOnly {Eine Karte mit der Vergleichsebene} other {Keine Karte}}{compare, select, dod { (mit Trennlinien-Vergleich und Höhendifferenz)} swipe { (mit Trennlinien-Vergleich)} other {}}{model, select, both {, dazu eine 3D-Ansicht mit Mesh und Punktwolke} mesh {, dazu eine 3D-Ansicht mit dem Mesh} cloud {, dazu eine 3D-Ansicht mit der Punktwolke} other {, keine 3D-Ansicht}}.',
    empty: 'Noch nichts ausgewählt.',
    detail: 'Etwa {files, number} Dateien, {size}.',
    detailMap: 'Die Karte bis {cell} pro Pixel. Etwa {files, number} Dateien, {size}.',
    measuring: 'Größe wird ermittelt…',
    text: 'Titel und Notiz sieht jeder Besucher. Der Projektname ist nur ein Vorschlag.',
    extras:
      'Die Fotos selbst sind nie auf der Seite. {cameras, select, true {Sie zeigt, wo sie aufgenommen wurden.} other {Sie verrät nicht, wo sie aufgenommen wurden.}} {background, select, true {Die Server von OpenStreetMap sehen, wer die Karte öffnet.} other {Sie lädt nichts von anderen Seiten.}}',
  },
  host: 'Der kostenlose Tarif von {name} nimmt {why, select, files {{limit, number} Dateien} bytes {insgesamt {size}} other {Dateien bis {size}}}: weniger Details oder einen anderen Anbieter wählen.',
  cm: '{n, number} cm',
  m: '{n, number} m',
  run: 'Seite exportieren',
  error: {
    viewer: 'Der Viewer der Seite konnte nicht geladen werden (HTTP {status}): Verbindung prüfen und erneut versuchen',
    cloud: '„{name}“ konnte nicht als 3D-Kacheln geschrieben werden: Das Protokoll nennt den Grund',
    compare: '„{name}“ konnte für den Vergleich nicht gelesen werden: Raster erneut importieren',
    nothing: 'Nichts von der Auswahl hat einen Platz auf der Seite',
  },
}
