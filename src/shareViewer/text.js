// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The words of the shared page (Export ▸ Web Page), in its reader's language. A catalogue of
// its own: the page is a separate small program and carries none of the app's.
const TEXT = {
  en: {
    map: 'Map',
    model: '3D',
    mesh: 'Mesh',
    cloud: 'Point cloud',
    ortho: 'Orthophoto',
    dem: 'Elevation',
    opacity: 'Elevation opacity',
    compare: 'Compare: {v}',
    compareOpacity: 'Comparison opacity',
    swipe: 'Swipe',
    swipeSplit: 'Comparison split',
    dod: 'DEM of difference',
    dodOpacity: 'Difference opacity',
    diff: 'Δ {v}',
    cameras: 'Camera positions',
    distance: 'Distance',
    area: 'Area',
    clear: 'Clear',
    reset: 'Reset view',
    horizontal: 'horizontal',
    height: 'height difference',
    about: 'about',
    modelUnits: 'model units',
    drawLine: 'Click points on the map, double-click to finish.',
    drawArea: 'Click the corners, double-click to finish.',
    pickTwo: 'Click two points on the model.',
    crs: 'CRS',
    orthoCell: 'orthophoto {v}',
    demCell: 'elevation {v}',
    heights: 'heights: {v}',
    ellipsoidal: 'ellipsoidal (WGS 84)',
    downloadOrtho: 'Download orthophoto (GeoTIFF, {v})',
    downloadDem: 'Download elevation model (GeoTIFF, {v})',
    madeWith: 'Made with WebSfM',
    licenses: 'Licenses',
    loading: 'Loading…',
    file: 'This page has to be opened from a web address. Put the folder on a web host, or serve it with a local web server.',
    failed: 'The page could not be opened: {v}',
    noWebgl: 'The 3D view needs WebGL, which this browser does not offer.',
    tilesFailed: 'Part of the 3D model could not be loaded.',
  },
  de: {
    map: 'Karte',
    model: '3D',
    mesh: 'Mesh',
    cloud: 'Punktwolke',
    ortho: 'Orthofoto',
    dem: 'Höhen',
    opacity: 'Deckkraft der Höhen',
    compare: 'Vergleich: {v}',
    compareOpacity: 'Deckkraft des Vergleichs',
    swipe: 'Trennlinie',
    swipeSplit: 'Vergleichstrennlinie',
    dod: 'Höhendifferenz (DoD)',
    dodOpacity: 'Deckkraft der Differenz',
    diff: 'Δ {v}',
    cameras: 'Kamerapositionen',
    distance: 'Strecke',
    area: 'Fläche',
    clear: 'Löschen',
    reset: 'Ansicht zurücksetzen',
    horizontal: 'horizontal',
    height: 'Höhenunterschied',
    about: 'etwa',
    modelUnits: 'Modelleinheiten',
    drawLine: 'Punkte auf der Karte anklicken, mit Doppelklick beenden.',
    drawArea: 'Eckpunkte anklicken, mit Doppelklick beenden.',
    pickTwo: 'Zwei Punkte auf dem Modell anklicken.',
    crs: 'CRS',
    orthoCell: 'Orthofoto {v}',
    demCell: 'Höhen {v}',
    heights: 'Höhenbezug: {v}',
    ellipsoidal: 'ellipsoidisch (WGS 84)',
    downloadOrtho: 'Orthofoto herunterladen (GeoTIFF, {v})',
    downloadDem: 'Höhenmodell herunterladen (GeoTIFF, {v})',
    madeWith: 'Erstellt mit WebSfM',
    licenses: 'Lizenzen',
    loading: 'Wird geladen…',
    file: 'Diese Seite muss über eine Webadresse geöffnet werden. Legen Sie den Ordner auf einen Webserver oder starten Sie einen lokalen Webserver.',
    failed: 'Die Seite konnte nicht geöffnet werden: {v}',
    noWebgl: 'Die 3D-Ansicht benötigt WebGL, das dieser Browser nicht anbietet.',
    tilesFailed: 'Ein Teil des 3D-Modells konnte nicht geladen werden.',
  },
}
export const SHARE_TEXT = TEXT

/** The first of the reader's languages the page speaks, else English. */
export function pickLanguage(languages) {
  for (const l of languages ?? []) {
    const id = String(l).slice(0, 2).toLowerCase()
    if (TEXT[id]) return id
  }
  return 'en'
}

/** The words and number formats of `lang`. */
export function words(lang) {
  const w = TEXT[lang] ?? TEXT.en
  const n = (v, digits = 2) => new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(v)
  // About four significant digits: a length on a page is read, not computed with.
  const tidy = (v) => n(v, Math.abs(v) >= 1000 ? 0 : Math.abs(v) >= 100 ? 1 : Math.abs(v) >= 1 ? 2 : 3)
  return {
    t: (key, v) => (w[key] ?? TEXT.en[key]).replace('{v}', () => v ?? ''),
    n,
    /** A length in metres (`unit` null), or in the model's own units. */
    length: (v, unit = null) =>
      unit ? `${tidy(v)} ${unit}` : Math.abs(v) >= 10_000 ? `${tidy(v / 1000)} km` : `${tidy(v)} m`,
    area: (v) => (v >= 10_000 ? `${n(v)} m² (${tidy(v / 10_000)} ha)` : `${tidy(v)} m²`),
    cell: (m) => (m < 1 ? `${n(m * 100, m < 0.1 ? 2 : 1)}\u00a0cm` : `${n(m)}\u00a0m`),
    bytes: (b) => (b >= 1e9 ? `${n(b / 1e9, 1)} GB` : `${n(b / 1e6, b < 1e7 ? 1 : 0)} MB`),
  }
}
