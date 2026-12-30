// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Deutsch: Profilschnitt (en/cloudSection.js ist die Referenz).
export default {
  title: 'Profilschnitt',
  group: { line: 'Schnittlinie', download: 'Profil herunterladen' },
  axes: { grid: 'E, N', local: 'X, Y' },
  frame: {
    georef: 'Im Koordinatensystem des Projekts ({crs}): Rechtswert und Hochwert; Höhen sind seine Höhen.',
    local: 'Im lokalen Modellsystem: X und Y waagerecht, Z nach oben.',
    own: 'In den eigenen Koordinaten der Punktwolke; Höhen sind ihr Z.',
    imported: 'In den eigenen Koordinaten der Datei; Höhen sind ihr Z.',
  },
  unit: { model: 'Modelleinheiten', file: 'Dateieinheiten' },
  field: {
    a: 'Start A ({axes})',
    b: 'Ende B ({axes})',
    lengthHint: 'Linienlänge {v, number, ::@###} {unit}.',
    middle: 'Quer durch die Mitte',
    thickness: 'Schnittdicke',
    thicknessHint: '0 = automatisch ({v, number, ::@##} {unit}, etwa drei Punktabstände).',
    extend: 'Über die Enden hinaus',
    extendHint: 'Auch Punkte jenseits von A und B auf derselben Linie behalten.',
    format: 'Format',
    formatHint: 'Station (Abstand von A) und Höhe, dazu {axes} im CSV.',
  },
  aria: { ax: 'A erste Koordinate', ay: 'A zweite Koordinate', bx: 'B erste Koordinate', by: 'B zweite Koordinate' },
  format: { csv: 'CSV', dxf: 'DXF (Punkte)', none: 'Kein Download — nur den Schnitt hinzufügen' },
  run: 'Schnitt erstellen',
  resultName: '{name} (Schnitt)',
  disabled: {
    frame: 'Einen Moment: das Koordinatensystem des Projekts wird ermittelt',
    sameEnds: 'Zwei verschiedene Endpunkte für die Schnittlinie setzen',
  },
}
