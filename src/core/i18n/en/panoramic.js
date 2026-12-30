// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Split Panoramic Strips (components/modals/images/PanoramicModal.vue) and the effects of
// its steps (core/stepEffects/panoramic.js).
export default {
  title: 'Split Panoramic Strips',
  noSensor:
    'No sensor has both a scan pixel size and a focal length in mm. Set them for the panoramic camera in the sensor table first.',
  sensor: 'Sensor',
  sensorOption: '{label} — f {focal, number} mm, {pitch, number, ::.######} mm/px',
  wait: 'Wait for the strips to be split',
  step: { split: 'Split into segments', remove: 'Remove the strips' },
  segments: 'Segments per strip',
  autoUnit: '0 = Auto',
  overlap: 'Overlap',
  removeStrips: 'Remove the strips after splitting',
  progress: 'Strip {done, number} of {total, number}{name, select, none {} other { — {name}}}',
  column: { strip: 'Strip', scan: 'Scan', segments: 'Segments', marks: 'GCP marks' },
  scanDeg: '{deg, number, ::.0}°',
  segmentsOf: '{n, number} of {w, number} × {h, number}',
  chooseGroup: 'Choose a camera group first',
  noImages: 'This camera group has no images',
  run: 'Split',
  toast: {
    split: 'Split into {n, plural, one {# segment} other {# segments}}',
    next: 'Detect features and reconstruct the segments',
    none: 'No strip split',
    seeLog: 'See the log',
    failed: 'Split failed',
  },
  effect: {
    wait: 'The layout appears once the camera group has a scan with a known size.',
    split:
      '{strips, plural, one {# strip} other {# strips}} of {scan, number}° scan each → {n, plural, one {# segment} other {# segments}} of {w, number} × {h, number} px ({seg, number, ::.0}° each), overlapping {overlap, number} %.{short, select, yes { These scans are not much longer than high: are they panoramic?} other {}}',
    removeOn: 'On: the strips are removed once split; their segments keep the GCP marks.',
    removeOff: 'Off: the strips stay beside their segments (leave them out of the reconstruction).',
  },
}
