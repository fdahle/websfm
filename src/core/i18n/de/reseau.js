// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Réseau erkennen (components/modals/images/ReseauModal.vue).
export default {
  title: 'Réseau erkennen',
  noSensor:
    'Kein Sensor hat eine Scan-Pixelgröße. Setzen Sie zuerst die <strong>px-Größe</strong> (mm je Pixel) des Filmsensors in der Sensortabelle.',
  busy: 'Warten Sie, bis die Réseau-Erkennung fertig ist',
  sensor: 'Sensor',
  sensorOption: '{label} — {pitch, number, ::.######} mm/px',
  mode: 'Scans',
  whole: 'Ganze Bilder',
  halves: 'Halbbilder ({n, plural, one {# Paar} other {# Paare}})',
  noPairs: 'Keine Paare von Scans namens …_a und …_b unter den Scans dieser Kameragruppe',
  spacing: 'Kreuzabstand',
  filmSize: 'Filmformat',
  filmSizeValue: '{w, number} × {h, number} mm',
  filmWidth: 'Filmbreite',
  filmHeight: 'Filmhöhe',
  arm: 'Kreuzarm',
  lineWidth: 'Linienbreite',
  hintWhole:
    '{crosses, plural, one {# Kreuz} other {# Kreuze}} je Bild, gesucht auf {scans, plural, one {# Scan} other {# Scans}}.',
  hintHalves:
    'Jedes Paar wird auf dem Filmraster zu einem Bild zusammengesetzt; die Größe des Gitters ergibt sich aus den Hälften selbst.',
  removeHalves: 'Die Hälften nach dem Zusammensetzen entfernen',
  status:
    '{kind, select, frame {Bild} other {Scan}} {i, number} von {n, number}{hasName, select, yes { — {name}} other {}}',
  col: {
    frame: 'Bild',
    scan: 'Scan',
    crosses: 'Kreuze',
    lattice: 'Gitter',
    shared: 'Gemeinsam',
    sharedTip: 'Spalten, die beide Hälften zeigen',
    deformation: 'Verzug',
    deformationPairTip: 'Filmverzug über die Lage jeder Hälfte hinaus',
    deformationTip: 'Filmverzug über die Lage des Scans hinaus',
    left: 'Rest',
    leftTip: 'Was nach der Korrektur bleibt (das Messrauschen der Kreuze)',
    outliers: 'Outlier',
  },
  sum: '{a, number} + {b, number}',
  grid: '{columns, number} × {rows, number}',
  found: '{found, number} / {of, number}',
  pairOf: '{a} / {b}',
  um: '{v, number, ::.0} µm',
  correlation: 'Szenenkorrelation {ncc, number, ::.00}',
  toast: {
    applied: 'Réseau-Kalibrierung angewendet',
    appliedDetail: '{usable, number} von {n, plural, one {# Scan} other {# Scans}} — Sparse-Modell erneut ausführen',
    none: 'Kein Réseau gefunden',
    noneDetail: 'Prüfen Sie den Abstand, die Scan-Pixelgröße und die Kreuzgröße',
    failed: 'Réseau-Erkennung fehlgeschlagen',
    stitched: '{n, plural, one {# Bild zusammengesetzt} other {# Bilder zusammengesetzt}}',
    stitchedDetail: 'Erkennen Sie Features und rekonstruieren Sie die zusammengesetzten Bilder',
    noneStitched: 'Kein Bild zusammengesetzt',
    seeLog: 'Siehe Protokoll',
    stitchFailed: 'Zusammensetzen fehlgeschlagen',
  },
  reason: {
    sensor: 'Wählen Sie zuerst eine Kameragruppe',
    noImages: 'Diese Kameragruppe hat keine Bilder',
    noCrosses: 'Die Rastereinstellungen ergeben keine Kreuze: Prüfen Sie Abstand und Größe',
  },
  stitch: 'Zusammensetzen',
  detect: 'Erkennen',
}
