// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Footprints aus Posen (components/modals/model/FootprintFromPosesModal.vue) und die
// Wirkung seiner Schritte (core/stepEffects/footprintsFromPoses.js).
export default {
  title: 'Footprints aus Posen',
  intro:
    'Die Ecken jedes Bildes über Kameraposition, Orientierung und Sensorparameter auf den Boden projizieren. Die Footprints werden auf der Karte gezeichnet (Ansicht ▸ Karte ▸ Footprints blendet sie ein und aus); ein neuer Lauf ersetzt sie.',
  geographic:
    'Das Arbeits-CRS {crs} ist geographisch — Footprints werden in einem lokalen metrischen Rahmen berechnet und in Lat/Lon zurückgespeichert.',
  step: { ground: 'Boden', cameras: 'Kameras' },
  ground: { label: 'Boden', dem: 'Geländemodell', absolute: 'Feste Höhe', agl: 'Höhe über Grund' },
  terrain: 'Geländemodell',
  globalTerrain: 'Globales Gelände (online, ~30 m)',
  cameraHeights: 'Kamerahöhen',
  elevation: 'Bodenhöhe',
  elevationUnit: '{unit} (Projekt-CRS)',
  flyingHeight: 'Flughöhe',
  aglUnit: '{unit} unter jeder Kamera',
  assumeNadir: 'Nadir annehmen',
  assumeNadirFor: 'Für Bilder ohne Orientierungswinkel',
  intrinsics: 'Manuelle Sensorparameter',
  intrinsicsFor: 'Für Posen ohne kalibrierten Sensor',
  focal: 'Brennweite',
  unit: 'Einheit',
  pixels: 'Pixel',
  pixelSize: 'Pixelgröße (mm)',
  width: 'Bildbreite (px)',
  height: 'Bildhöhe (px)',
  mmNeedsPitch: 'Eine Brennweite in mm braucht eine Pixelgröße, um in Pixel umgerechnet zu werden.',
  noPose: 'Noch lässt sich keine Pose platzieren: Schritt 2 sagt, warum.',
  noPoseTitle: 'Noch lässt sich keine Pose platzieren: Schritt 2 sagt, warum',
  field: {
    groundElev: 'Bodenhöhe',
    agl: 'Höhe über Grund',
    focal: 'Brennweite',
    pixelSize: 'Pixelgröße',
    width: 'Breite',
    height: 'Höhe',
  },
  run: 'Footprints berechnen',
  effect: {
    theTerrain: 'das Geländemodell',
    absolute: 'Jede Ecke landet auf einer horizontalen Ebene in {elev, number} {unit}.',
    agl: 'Die Ecken jedes Fotos landen auf einer horizontalen Ebene {agl, number} {unit} unter seiner Kamera.',
    dem: 'Jede Ecke landet, wo ihr Strahl auf {dem} trifft; {datum, select, assumed {die Kamerahöhen gelten als in dessen Höhenbezug ({demDatum}).} same {die Kamerahöhen sind in dessen Höhenbezug ({demDatum}).} other {die Kamerahöhen sind {poseDatum}, und das Gelände ({demDatum}) wird darauf umgerechnet.}}',
    noPoses: 'Es gibt keine Kameraposen: Importieren Sie sie oder Fotos mit GPS.',
    cameras:
      '{ok, number} von {total, plural, one {# Pose} other {# Posen}} {ok, plural, one {erhält} other {erhalten}} einen Footprint{skipped}{fill, select, yes { Füllen Sie die manuellen Sensorparameter aus, um die ohne Sensor zu platzieren.} other {}}',
    skipped: '; übersprungen: {list}.',
    none: '.',
    reason:
      '{n, number} {why, select, noPose {ohne X/Y-Position} noElevation {ohne Höhe (Z)} noAngles {ohne Orientierungswinkel (Nadir annehmen ist aus)} noSensor {ohne kalibrierten Sensor oder Sensorparameter} other {mit der Kamera auf oder unter dem Boden}}',
  },
}
