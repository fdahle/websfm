// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Panoramastreifen teilen (components/modals/images/PanoramicModal.vue) und die Wirkung
// seiner Schritte (core/stepEffects/panoramic.js).
export default {
  title: 'Panoramastreifen teilen',
  noSensor:
    'Kein Sensor hat sowohl eine Scan-Pixelgröße als auch eine Brennweite in mm. Setzen Sie beides zuerst für die Panoramakamera in der Sensortabelle.',
  sensor: 'Sensor',
  sensorOption: '{label} — f {focal, number} mm, {pitch, number, ::.######} mm/px',
  wait: 'Warten Sie, bis die Streifen geteilt sind',
  step: { split: 'In Segmente teilen', remove: 'Die Streifen entfernen' },
  segments: 'Segmente je Streifen',
  autoUnit: '0 = Auto',
  overlap: 'Überlappung',
  removeStrips: 'Die Streifen nach dem Teilen entfernen',
  progress: 'Streifen {done, number} von {total, number}{name, select, none {} other { — {name}}}',
  column: { strip: 'Streifen', scan: 'Scan', segments: 'Segmente', marks: 'GCP-Markierungen' },
  scanDeg: '{deg, number, ::.0}°',
  segmentsOf: '{n, number} zu {w, number} × {h, number}',
  chooseGroup: 'Wählen Sie zuerst eine Kameragruppe',
  noImages: 'Diese Kameragruppe hat keine Bilder',
  run: 'Teilen',
  toast: {
    split: 'In {n, plural, one {# Segment} other {# Segmente}} geteilt',
    next: 'Erkennen Sie Features und rekonstruieren Sie die Segmente',
    none: 'Kein Streifen geteilt',
    seeLog: 'Siehe Protokoll',
    failed: 'Teilen fehlgeschlagen',
  },
  effect: {
    wait: 'Das Layout erscheint, sobald die Kameragruppe einen Scan bekannter Größe hat.',
    split:
      '{strips, plural, one {# Streifen} other {# Streifen}} mit je {scan, number}° Scan → {n, plural, one {# Segment} other {# Segmente}} zu {w, number} × {h, number} px (je {seg, number, ::.0}°), mit {overlap, number} % Überlappung.{short, select, yes { Diese Scans sind kaum länger als hoch: Sind sie Panoramen?} other {}}',
    removeOn: 'An: Die Streifen werden nach dem Teilen entfernt; ihre Segmente behalten die GCP-Markierungen.',
    removeOff: 'Aus: Die Streifen bleiben neben ihren Segmenten (lassen Sie sie aus der Rekonstruktion heraus).',
  },
}
