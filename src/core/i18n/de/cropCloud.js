// Werkzeuge ▸ Punktwolke ▾ ▸ Zuschneiden und Werkzeuge ▸ Mesh ▾ ▸ Zuschneiden.
export default {
  title: { cloud: 'Punktwolke zuschneiden', mesh: 'Mesh zuschneiden' },
  noCloud:
    'Keine bearbeitbare Punktwolke. Erstellen Sie zuerst eine (<strong>Rekonstruktion ▸ Dense-Modell</strong>) oder importieren Sie eine: Zuschneiden gilt für Dense-Punktwolken; eine Sparse-Punktwolke trägt die Ansichtsspuren, die spätere Schritte lesen, und bleibt bewusst unverändert.',
  source: { cloud: 'Punktwolke', mesh: 'Mesh' },
  sourceHint: {
    cloud: 'Der Zuschnitt erzeugt eine neue Punktwolke; diese bleibt unverändert.',
    mesh: 'Der Zuschnitt erzeugt ein neues Mesh; dieses bleibt unverändert.',
  },
  resultName: '{name} (zugeschnitten)',
  step: { box: 'Box festlegen', keep: 'Behalten' },
  field: {
    axisHint: 'Ein leeres Feld lässt diese Seite offen.',
    min: 'min',
    max: 'max',
    fullExtentHint: 'Setzt die Box auf die ganze Ausdehnung der Quelle zurück.',
    fullExtent: 'Ganze Ausdehnung',
    invert: 'Stattdessen außerhalb der Box behalten',
  },
  run: 'Zuschneiden',
  disabled: {
    noMesh: 'Noch kein Mesh: Erstellen Sie eines mit Rekonstruktion ▸ Mesh, oder importieren Sie eines',
    noCloud:
      'Noch keine Dense-Punktwolke: Erstellen Sie eine mit Rekonstruktion ▸ Dense-Modell, oder importieren Sie eine',
    allInside:
      'Die Box enthält alle {mesh, select, true {Vertices} other {Punkte}}: Verkleinern Sie sie, oder schalten Sie „Stattdessen außerhalb der Box behalten“ aus',
    noneKept:
      'Der Zuschnitt behält keine {mesh, select, true {Vertices} other {Punkte}}: Verschieben oder verkleinern Sie den Bereich',
  },
  effect: {
    box: 'X {x} · Y {y} · Z {z}.',
    side: {
      both: '{lo, number} – {hi, number}',
      from: 'ab {lo, number}',
      upTo: 'bis {hi, number}',
      open: 'offen',
    },
    streamedOutside: 'Die Punkte außerhalb der Box kommen in eine neue gestreamte Punktwolke, in voller Dichte.',
    streamedInside:
      'Die Punkte innerhalb der Box werden aus dem Octree in eine neue Punktwolke kopiert; über 25 Millionen Punkte wird die Kopie gleichmäßig ausgedünnt.',
    kept: 'Behält {kept, number} von {total, plural, one {# {mesh, select, true {Vertex} other {Punkt}}} other {# {mesh, select, true {Vertices} other {Punkten}}}}, {invert, select, true {außerhalb} other {innerhalb}} der Box{mesh, select, true {; ein Dreieck bleibt, wenn alle drei Ecken bleiben} other {}}.',
    uncounted:
      '{total, number} {mesh, select, true {Vertices} other {Punkte}}: zu viele, um sie live zu zählen. Die {mesh, select, true {Vertices} other {Punkte}} {invert, select, true {außerhalb} other {innerhalb}} der Box werden behalten.',
  },
}
