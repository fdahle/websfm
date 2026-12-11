// Werkzeuge ▸ Punktwolke ▾ ▸ Transformieren.
export default {
  title: 'Punktwolke transformieren',
  source: 'Punktwolke',
  sourceHint: 'Erzeugt eine transformierte Kopie; diese bleibt unverändert.',
  resultName: '{name} (transformiert)',
  defineBy: 'Festlegen durch',
  mode: { params: 'Verschieben / Drehen / Skalieren', matrix: '4×4-Matrix' },
  step: { rotate: 'Drehen und skalieren', move: 'Verschieben', matrix: 'Matrix anwenden' },
  field: {
    rotate: 'Drehen (X, Y, Z)',
    rotateHint: 'Um feste Weltachsen, erst X, dann Y, dann Z.',
    rotateX: 'Drehen X',
    rotateY: 'Drehen Y',
    rotateZ: 'Drehen Z',
    scale: 'Maßstab',
    pivot: 'Um',
    pivotCentre: 'Die Mitte der Punktwolke',
    pivotOrigin: 'Den Koordinatenursprung',
    move: 'Verschieben (X, Y, Z)',
    moveHint: 'In den eigenen Koordinaten der Punktwolke.',
    moveX: 'Verschieben X',
    moveY: 'Verschieben Y',
    moveZ: 'Verschieben Z',
    matrix: 'Zeilenweise 4×4 (oder 3×4)',
    matrixHint:
      '16 oder 12 Zahlen, getrennt durch Leerzeichen, Kommas oder Zeilenumbrüche, z. B. aus CloudCompare eingefügt.',
  },
  run: 'Transformieren',
  noCloud:
    'Noch keine Dense-Punktwolke: Erstellen Sie eine mit Rekonstruktion ▸ Dense-Modell oder importieren Sie eine',
  matrixError: {
    notNumber: '„{tok}“ ist keine lesbare Zahl.',
    count: '16 Zahlen (4×4) oder 12 Zahlen (3×4) erwartet, {n, number} gefunden.',
    perspective:
      'Die letzte Zeile der 4×4-Matrix muss 0 0 0 1 sein: perspektivische Transformationen werden nicht unterstützt.',
    cornerZero: 'Die 4×4-Matrix hat unten rechts eine 0.',
    singular: 'Die Matrix ist singulär (sie plättet den Raum): keine verwendbare Transformation.',
  },
  effect: {
    notApplied: 'Noch nicht angewendet: {reason}',
    asGiven: 'Jeder Punkt wird mit der Matrix multipliziert, wie angegeben.',
    notSimilarity:
      'Keine reine Verschiebung, Drehung und Skalierung: Scherung oder ungleichmäßige Skalierung wird wie angegeben angewendet.',
    unchanged: 'Keine Drehung und Maßstab 1: Die Form bleibt unverändert.',
    rotated:
      'Gedreht um {rx, number, ::.######}°, {ry, number, ::.######}°, {rz, number, ::.######}° um X, dann Y, dann Z, um {pivot, select, origin {den Koordinatenursprung} other {die Mitte der Punktwolke}}.',
    rotatedScaled:
      'Gedreht um {rx, number, ::.######}°, {ry, number, ::.######}°, {rz, number, ::.######}° um X, dann Y, dann Z und mit {scale, number, ::.######}× skaliert, um {pivot, select, origin {den Koordinatenursprung} other {die Mitte der Punktwolke}}.',
    scaled:
      'Nicht gedreht, mit {scale, number, ::.######}× skaliert, um {pivot, select, origin {den Koordinatenursprung} other {die Mitte der Punktwolke}}.',
    notMoved: 'Nicht verschoben.',
    moved: 'Verschoben um {tx, number, ::.######}, {ty, number, ::.######}, {tz, number, ::.######} entlang X, Y, Z.',
  },
}
