// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Werkzeuge ▸ Punktwolke ▾ ▸ An Referenz ausrichten (ICP).
export default {
  title: 'An Referenz ausrichten (ICP)',
  noInputs:
    'ICP braucht eine dichte Punktwolke, die bewegt wird, und eine weitere Punktwolke oder ein Mesh, an dem sie ausgerichtet wird.',
  unit: { file: 'Dateieinheiten', model: 'Modelleinheiten' },
  source: {
    move: 'Bewegen',
    moveHint: 'Diese Punktwolke wird ausgerichtet; eine ausgerichtete Kopie wird hinzugefügt.',
    onto: 'An',
    ontoHint: 'Die Referenz bleibt, wo sie ist.',
  },
  resultName: '{name} (ausgerichtet)',
  step: { pair: 'Punkte paaren', solve: 'Bewegung lösen' },
  field: {
    radius: 'Suchradius',
    radiusHint: '0 = automatisch ({r, number, ::@##}, zehn Punktabstände). Muss größer sein als der jetzige Versatz.',
    sample: 'Stichprobenpunkte',
    sampleHint: 'Punkte der bewegten Punktwolke je Iteration.',
    scale: 'Auch Maßstab schätzen',
    scaleHint:
      'Für Punktwolken aus verschiedenen Sensoren oder Rekonstruktionen mit abweichendem Maßstab. Punkt-zu-Punkt bestimmt den Maßstab in flachen Szenen besser.',
    iterations: 'Iterationen',
    pointToPlane: 'Punkt-zu-Ebene (wenn die Referenz Normalen hat)',
  },
  run: 'Ausrichten',
  disabled: {
    noCloud:
      'Keine dichte Punktwolke zum Bewegen: Erstellen Sie eine mit Rekonstruktion ▸ Dense-Modell oder importieren Sie eine',
    noReference: 'Wählen Sie eine Punktwolke oder ein Mesh als Referenz',
  },
  effect: {
    pair: '{n, number} Punkte von „{name}“ werden mit dem nächsten Referenzpunkt innerhalb von {r}{auto, select, true { (automatisch)} other {}} gepaart; weiter entfernte Paare werden ignoriert.{streamed}',
    tenSpacings: 'zehn Punktabständen',
    streamed:
      ' Die Punktwolke wird gestreamt: Die Punkte stammen aus einer Stichprobe von bis zu {sample, number} ihrer Punkte, und alle {n, number} wandern in eine neue gestreamte Punktwolke.',
    solve:
      '{scale, select, true {Drehung, Verschiebung und Maßstab} other {Drehung und Verschiebung}} werden {how, select, point {Punkt-zu-Punkt} plane {Punkt-zu-Ebene} other {Punkt-zu-Ebene (die Normalen der Referenz werden dort geschätzt, wo sie getroffen wird)}} gelöst, mit bis zu {it, number} Iterationen; ein konvergierter Lauf endet früher.',
  },
  short: {
    pair: '{n, number} Pkt',
    pairWithin: '{n, number} Pkt · ≤ {r}',
    solve:
      '{plane, select, true {Punkt-zu-Ebene} other {Punkt-zu-Punkt}}{scale, select, true { + Maßstab} other {}} · ≤ {it, number} Iter',
  },
}
