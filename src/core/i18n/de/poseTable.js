// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Prüfen ▸ Kameraposen.
export default {
  title: 'Kameraposen',
  ariaLabel: 'Tabelle der Kameraposen',
  subtitle:
    '{n, plural, one {# Pose} other {# Posen}} · {matched, number} geladenen Bildern zugeordnet' +
    '{crs, select, none {} other { · Positionen in {crs}}}',
  note: 'Nicht zugeordnete Zeilen bleiben erhalten und werden automatisch verknüpft, sobald ein Bild mit demselben Dateinamen hinzukommt.',
  col: {
    imageName: 'Bild',
    match: 'Zuordnung',
    source: 'Quelle',
  },
  matched: 'Zugeordnet',
  unmatched: 'Nicht zugeordnet',
  exif: 'EXIF-GPS',
  imported: 'Importiert',
  empty: 'Keine Kameraposen importiert.',
}
