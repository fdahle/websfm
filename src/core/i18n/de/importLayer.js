// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Der Layer-Import (components/modals/import/FootprintImportModal.vue).
export default {
  title:
    '{what, select, lines {Linien-Layer importieren} both {Polygone und Linien importieren} other {Polygon-Layer importieren}}',
  nameField: '{what, select, lines {Namensfeld} other {Namens- / Bildfeld}}',
  crs: 'Quell-CRS dieser Koordinaten',
  preview: 'Vorschau',
  col: { name: 'Name', type: 'Art', vertices: 'Stützpunkte', matched: 'Zugeordnetes Bild', height: 'Höhe' },
  type: { polygon: 'Polygon', line: 'Linie' },
  noMatch: 'keine Zuordnung',
  number: '{n, number}',
  more: '… und {n, number} weitere',
  summary: {
    polygons:
      '{n, plural, one {# Polygon} other {# Polygone}}, {matched, plural, one {# einem Bild zugeordnet} other {# Bildern zugeordnet}}',
    lines: '{n, plural, one {# Linie} other {# Linien}}, {heights, plural, =0 {keine mit Höhe} other {# mit Höhe}}',
  },
  none: 'Keine Polygone oder Linien gefunden.',
  noneReason: 'Die Datei enthält keine Polygone oder Linien zum Importieren',
  import: 'Importieren',
}
