// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

export default {
  title: '3D digitalisieren',
  loading: 'Fotos werden geladen…',
  noPhotos: 'Kein Foto dieses Projekts ist im Sparse-Modell',
  kind: { line: 'Linie', polygon: 'Polygon' },
  kindTip: {
    line: 'Eine offene Linie: ein First, ein Bordstein, eine Böschungskante',
    polygon: 'Ein geschlossener Umriss: ein Dach, ein Gebäude, eine Grube',
  },
  do: {
    first:
      'Klicken Sie im linken Foto auf den ersten Punkt {kind, select, polygon {eines neuen Polygons} other {einer neuen Linie}}',
    next: 'Klicken Sie im linken Foto auf den nächsten Punkt von „{name}“',
    find: 'Klicken Sie nun im rechten Foto auf Punkt {n, number}: Er liegt auf der gestrichelten Linie',
    nowhere: 'Kein anderes Foto des Sparse-Modells zeigt Punkt {n, number}',
  },
  progress: '{n, number} von {all, plural, one {# Punkt} other {# Punkten}} in 3D',
  finish: '{kind, select, polygon {Polygon} other {Linie}} beenden',
  finishTip: 'Beenden: Der nächste Klick im linken Foto beginnt etwas Neues',
  finishNone: 'Klicken Sie zuerst im linken Foto auf den ersten Punkt',
  left: 'Hier zeichnen',
  right: 'Denselben Punkt finden',
  prev: 'Vorheriges Foto',
  nextPhoto: 'Nächstes Foto',
  pickPhoto: 'Das Foto, in dem gezeichnet wird',
  turn: 'Beide Fotos um 90° drehen',
  whole: 'Das ganze Foto zeigen',
  closeUp: 'Punkt {n, number} vergrößert',
  closeUpTip: 'Hier klicken, um den Punkt im linken Foto zu korrigieren',
  angle: '{deg, number, ::.}° Abstand',
  angleTip: 'Der Winkel, unter dem die beiden Fotos diesen Punkt sehen: 10° bis 40° legen seine Tiefe gut fest',
  other: 'Anderes Foto',
  otherTip: 'Das nächste der {n, number} Fotos zeigen, die diesen Punkt sehen. Ein drittes Foto macht ihn genauer',
  otherNone: 'Kein anderes Foto des Sparse-Modells zeigt diesen Punkt',
  otherNoPoint: 'Klicken Sie zuerst im linken Foto auf einen Punkt',
  aim: 'Punkt {n, number} liegt auf dieser Linie',
  nowhere:
    'Kein anderes Foto des Sparse-Modells zeigt diesen Punkt, er kann also keine 3D-Position bekommen. Klicken Sie ihn im linken Foto an, um ihn zu entfernen.',
  how: {
    lead: 'Linien und Umrisse in 3D zeichnen, direkt aus den Fotos',
    one: 'Klicken Sie im linken Foto auf einen Punkt, etwa das Ende eines Dachfirsts.',
    two: 'Hier öffnet sich ein zweites Foto, gleich gedreht und an die Stelle gezoomt. Klicken Sie darin auf denselben Punkt.',
    three: 'Der Punkt wird grün: Er hat jetzt eine 3D-Position. Weiter geht es mit dem nächsten.',
  },
  point: {
    name: 'Punkt {n, number}',
    good: 'in 3D aus {photos, plural, one {# Foto} other {# Fotos}}, {rms, number, ::.0} px Abweichung. Zum Korrigieren ziehen',
    show: 'Zeigen',
    remove: 'Punkt entfernen…',
  },
  why: {
    none: 'keines seiner Fotos ist im Sparse-Modell',
    one: 'noch nicht in 3D: Klicken Sie ihn in einem zweiten Foto an',
    oneAligned: 'nur eines seiner Fotos ist im Sparse-Modell: Klicken Sie ihn in einem weiteren an',
    failed:
      'seine Markierungen treffen sich nicht: Eine liegt auf etwas anderem. Ziehen Sie sie an die richtige Stelle',
    angle:
      'unsicher, weil seine Fotos aus fast derselben Richtung blicken ({deg, number, ::.0}° Abstand). Klicken Sie ihn auch in einem anderen Foto an',
    rms: 'unsicher, weil seine Markierungen um {px, number, ::.0} px voneinander abweichen. Zoomen Sie hinein und ziehen Sie sie auf dieselbe Stelle',
  },
  lines: 'Linien',
  noLines: 'Noch keine Linien',
  pickLine: 'An „{name}“ weiterzeichnen',
  removeLine: 'Diese Linie entfernen…',
  lengthValue: '{v, number, ::.00} {unit}',
  modelUnits: 'Modelleinheiten',
  showIn3d: 'In der 3D-Ansicht zeigen',
  export: 'Exportieren…',
  exportTip: 'Die Linien als DXF, Shapefile, GeoPackage, GeoJSON oder KML, mit einer Höhe an jedem Punkt',
  exportNone: 'Noch hat keine Linie genug Punkte in 3D: Klicken Sie jeden in beiden Fotos an',
}
