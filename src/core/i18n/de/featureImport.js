// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Import ▸ Keypoints oder Matches.
export default {
  title: 'Keypoints & Matches importieren',
  reading: '{name} wird gelesen…',
  stat: { keypointImages: 'Bilder mit Keypoints', keypoints: 'Keypoints', pairs: 'Bildpaare', matches: 'Matches' },
  // A count in one of the four boxes, in the user's number format.
  count: '{n, number}',
  legend: 'Importieren',
  keypoints: 'Keypoints ({n, plural, one {# Bild} other {# Bilder}})',
  replaced:
    '{n, plural, one {# Bild hat bereits Keypoints: sie werden ersetzt, und die Matches dieses Bildes werden entfernt.} other {# Bilder haben bereits Keypoints: sie werden ersetzt, und die Matches dieser Bilder werden entfernt.}}',
  noDescriptors:
    'Die Dateien enthalten keine Deskriptoren, daher kann Features matchen diese Bilder nicht matchen: importieren Sie auch ihre Matches.',
  matches: 'Matches ({n, plural, one {# Paar} other {# Paare}})',
  onExisting:
    '{n, plural, one {# Paar bezieht} other {# Paare beziehen}} sich auf Keypoints, die schon im Projekt sind.',
  verify: 'Geometrisch prüfen, wie Features matchen es tut',
  verifyTitle: 'F-RANSAC und die Annahmeregeln von Features matchen, mit ihren Standardwerten',
  replace: 'Bereits gematchte Paare ersetzen',
  replaceTitle: 'Ein Paar, das das Projekt schon hat, behält seine Matches, außer dies ist an',
  unverified:
    'Jeder Match wird als korrekt angenommen: nutzen Sie das nur für Matches, die ein anderes Werkzeug schon geprüft hat.',
  progress: 'Paar {done, number} von {total, number} wird geprüft…',
  importing: 'Wird importiert…',
  run: 'Auswahl importieren',
  reason: {
    noMatches: 'Die Dateien enthalten keine Matches für Bilder dieses Projekts',
    needKeypoints: 'Importieren Sie auch die Keypoints: diese Matches beziehen sich auf sie',
    noKeypoints: 'Die Dateien enthalten keine Keypoints für Bilder dieses Projekts',
    busy: 'Warten Sie, bis der Import fertig ist',
    reading: 'Die Dateien werden noch gelesen',
    nothing: 'Wählen Sie etwas zum Importieren',
  },
}
