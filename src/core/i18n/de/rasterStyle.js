// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Bänder darstellen (components/modals/products/RasterStyleModal.vue) und die einzeilige
// Zusammenfassung der Darstellung eines Rasters (core/io/rasterStyle.js styleMessage).
export default {
  title: 'Bänder darstellen',
  aria: 'Rasterbänder darstellen',
  bands: '{n, plural, one {# Band} other {# Bänder}}',
  format: '{float, select, yes {float} other {uint}}{bits}',
  size: '{w, number} × {h, number} px',
  current: 'Aktuell: {style}',
  display: 'Anzeige',
  mode: { gray: 'Graustufen', rgb: 'RGB', index: 'Index' },
  needsThree: 'Braucht mindestens drei Bänder',
  needsTwo: 'Braucht mindestens zwei Bänder',
  band: 'Band',
  bandN: 'Band {n}',
  bandNamed: 'Band {n} · {name}',
  red: 'Rot',
  green: 'Grün',
  blue: 'Blau',
  rgbHint:
    'Nichts in der Datei hält fest, welche Ebene welche Wellenlänge ist — bei einem Sentinel-2-Stapel B2/B3/B4/B8… sind die Echtfarben die Bänder 3, 2, 1.',
  index: 'Index',
  preset: {
    ndvi: 'NDVI — Vegetation',
    ndre: 'NDRE — Chlorophyll der Kronen',
    gndvi: 'GNDVI — grüner NDVI',
    ndwi: 'NDWI — Wasser',
    ndsi: 'NDSI — Schnee / Eis',
    custom: 'Eigener — (A−B) / (A+B)',
  },
  presetName: { ndvi: 'NDVI', ndre: 'NDRE', gndvi: 'GNDVI', ndwi: 'NDWI', ndsi: 'NDSI', custom: 'Eigener' },
  role: { nir: 'NIR', red: 'Rot', rededge: 'Red Edge', green: 'Grün', swir: 'SWIR', a: 'A', b: 'B' },
  ramp: 'Farbverlauf',
  rampHint:
    'Indexwerte werden auf ihrer eigenen festen Skala −1…1 dargestellt, nicht gestreckt — eine Streckung würde den Nulldurchgang verschieben, der dem Index seine Bedeutung gibt.',
  stretch: 'Kontraststreckung',
  stretchMode: { percentile: 'Perzentil', minmax: 'Min–Max', manual: 'Manuell' },
  minmaxHint:
    'Ein einzelnes helles Pixel (Wolke, Sensorartefakt) setzt das obere Ende und verdunkelt alles andere — Perzentil ist meist die bessere Wahl.',
  lowPct: 'Unten %',
  highPct: 'Oben %',
  manualLimits: 'Manuelle Grenzen (je Kanal)',
  lower: '{chan} untere Grenze',
  upper: '{chan} obere Grenze',
  gamma: 'Gamma',
  gammaHint: 'Über 1 hellt die Mitteltöne auf; 1 ist ein gerader linearer Verlauf.',
  willApply: 'Wird angewendet: <strong>{style}</strong>',
  apply: 'Anwenden',
  describe: {
    index: '{name} (Bänder {a, number}, {b, number}), {ramp}',
    rgb: 'RGB ← Bänder {r, number}, {g, number}, {b, number}, {stretch}',
    gray: 'Grau ← Band {band, number}, {stretch}',
    manual: 'manuell',
    minmax: 'Min–Max',
    percent: '{lo, number}–{hi, number} %',
  },
}
