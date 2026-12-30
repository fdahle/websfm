// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Fiducials kalibrieren (components/modals/images/FiducialCalibrateModal.vue): das
// Fiducial-Layout einer Filmkamera, aus ihrem Kalibrierschein oder aus den Scans geschätzt.
export default {
  title: 'Fiducials kalibrieren',
  noDetections:
    'Es gibt noch keine angenommenen Fiducial-Erkennungen. <detect>Erkennen Sie zuerst die Fiducials</detect>.',
  source: 'Quelle der Kalibrierung',
  method: { label: 'Methode', certificate: 'Kalibrierschein der Kamera', batch: 'Aus den Scans schätzen' },
  transform: {
    label: 'Transformation',
    hint: 'Konform erhält die Form; Affin modelliert auch die Scherung des Scanners; Projektiv braucht mindestens vier Marken.',
    conformal: 'Konform',
    affine: 'Affin',
    projective: 'Projektiv',
  },
  scanPitch: { label: 'Scanauflösung', hint: 'Nötig, um den metrischen Maßstab des geschätzten Layouts festzulegen.' },
  camera: 'Kamerakalibrierung',
  focal: 'Brennweite',
  principal: 'Hauptpunkt',
  marksGroup: 'Marken des Kalibrierscheins und Slot-Zuordnung',
  certificateMark: 'Marke des Kalibrierscheins',
  xMm: 'X (mm)',
  yMm: 'Y (mm)',
  addMark: 'Marke hinzufügen',
  rasterSlot: 'Raster-Slot',
  notMapped: 'Nicht zugeordnet',
  validation: 'Prüfung',
  report:
    '{n, plural, one {# Bild} other {# Bilder}} eingepasst, {failed, number} fehlgeschlagen · RMS {rms} µm · p95 {p95} µm',
  error: {
    batch: 'Braucht Erkennungen in mindestens drei Slots und eine positive Scanauflösung',
    focal: 'Geben Sie eine positive kalibrierte Brennweite ein',
    slots: 'Jeder Raster-Slot muss einer anderen Marke des Kalibrierscheins zugeordnet sein',
    fit: 'Die Kalibrierung ließ sich auf keinem Bild einpassen',
  },
  duplicate: 'IDs der Marken müssen eindeutig sein — {ids} {n, plural, one {wird} other {werden}} doppelt verwendet',
  noDetectionsTitle: 'Noch keine angenommenen Fiducial-Erkennungen: Erkennen Sie zuerst die Fiducials',
  validate: 'Prüfen',
  apply: 'Kalibrierung anwenden',
}
