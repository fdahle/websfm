// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Werkzeuge ▸ Punktwolke ▾ ▸ Über Punktpaare ausrichten.
export default {
  title: 'Über Punktpaare ausrichten',
  close: 'Ausrichten über Punktpaare abbrechen',
  move: 'Bewegen',
  onto: 'Auf',
  isSource: 'Das ist die Wolke, die ausgerichtet wird',
  clickIn: 'Klicken Sie Punkt {n, number} in <name>{cloud}</name>',
  pair: 'Paar {n, number}',
  needed: '{n, plural, one {Noch # Paar} other {Noch # Paare}} nötig. Wählen Sie gut verteilte, scharfe Merkmale.',
  summary:
    'RMS {rms, number, ::@@@} · Drehung {deg, number, ::.00}°{scaled, select, true { · Maßstab {scale, number, ::.00000}} other {}}',
  allowScale: 'Auch den Maßstab schätzen',
  undo: 'Rückgängig',
  undoTitle: 'Den letzten Klick entfernen',
  clear: 'Leeren',
  noPairs: 'Noch keine Punktpaare gewählt',
  apply: 'Anwenden',
  needThree: 'Wählen Sie zuerst mindestens drei Punktpaare',
  error: {
    few: 'Das Ausrichten über Punktpaare braucht mindestens 3 Paare ({n, number} vorhanden).',
    notFinite: 'Paar {i, number} hat eine fehlende oder ungültige Koordinate.',
    degenerate:
      'Die Punktpaare sind entartet: wählen Sie mindestens 3 Punkte, die nicht auf einer Linie liegen, in beiden Wolken.',
  },
}
