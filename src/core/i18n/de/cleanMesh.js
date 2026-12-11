// Werkzeuge ▸ Mesh ▾ ▸ Bereinigen.
export default {
  title: 'Mesh bereinigen',
  source: 'Mesh',
  sourceHint: 'Das Ergebnis ist ein neues Mesh; dieses bleibt unverändert.',
  resultName: '{name} (bereinigt)',
  step: {
    weld: 'Doppelte Vertices verschweißen',
    pieces: 'Kleine Teile entfernen',
    bridges: 'Brücken aus langen Kanten entfernen',
    holes: 'Löcher füllen',
    compact: 'Unbenutzte Vertices und flache Dreiecke verwerfen',
  },
  field: {
    minFraction: 'Kleiner als',
    minFractionUnit: '× größtes Teil',
    minTriangles: 'Oder weniger als',
    minTrianglesUnit: 'Dreiecke',
    maxEdgeFactor: 'Länger als',
    maxEdgeFactorUnit: '× Median-Kante',
    maxEdgeFactorHint:
      'Poisson spannt lange, dünne Dreiecke über Lücken in den Daten. Ein kleinerer Wert entfernt mehr.',
    fillAll: 'Alle Löcher schließen (wasserdicht)',
    fillAllHint:
      'Schließt jede Öffnung, auch den äußeren Rand einer offenen Fläche: für Objekte zum 3D-Druck oder zur Volumenmessung, nicht für Gelände.',
    maxHoleEdges: 'Bis zu',
    maxHoleEdgesUnit: 'Kanten um das Loch',
  },
  run: 'Bereinigen',
  disabled: {
    noMesh: 'Noch kein Mesh: Erstellen Sie eines mit Rekonstruktion ▸ Mesh oder importieren Sie eines',
    noStep: 'Schalten Sie mindestens einen Bereinigungsschritt ein',
  },
  effect: {
    weld: 'Ecken an derselben Stelle werden zu einem Vertex vereint, sodass die Dreiecke zusammenhängen; ein Mesh, das sie schon teilt, bleibt unverändert.',
    weldOff:
      'Aus: Die Vertices bleiben, wie sie sind. Ein Import im STL-Stil, jedes Dreieck für sich, hat dann keine Teile, Kanten oder Löcher zu finden.',
    pieces:
      'Teile mit weniger als {fraction, number, ::.######} × den Dreiecken des größten Teils oder weniger als {n, number} werden entfernt.',
    piecesOff: 'Aus: Jedes unverbundene Teil bleibt.',
    bridges:
      'Dreiecke mit einer Kante länger als {factor, number} × die Median-Kante, über Lücken gespannt, werden entfernt.',
    bridgesOff: 'Aus: Lange Brückendreiecke bleiben.',
    holes:
      'Löcher mit bis zu {n, number} Randkanten werden geschlossen{textured, select, true {; das Ergebnis hat keine Textur, da kein Foto die Flicken zeigt} other {}}.',
    holesAll:
      'Jede Öffnung wird geschlossen, auch der äußere Rand: Das Ergebnis ist wasserdicht{textured, select, true {; das Ergebnis hat keine Textur, da kein Foto die Flicken zeigt} other {}}.',
    holesOff: 'Aus: Löcher bleiben offen.',
    compact: 'Vertices, die kein Dreieck nutzt, und Dreiecke ohne Fläche werden verworfen.',
    compactOff: 'Aus: Unbenutzte Vertices und flache Dreiecke bleiben.',
  },
  short: {
    weld: 'verschweißen',
    pieces: '< {fraction, number, ::.######} × größtes',
    bridges: '> {factor, number} × Median-Kante',
    holes: '≤ {n, number} Kanten',
    holesAll: 'wasserdicht',
    compact: 'kompakt',
  },
}
