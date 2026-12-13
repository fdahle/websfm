// Die CRS-Auswahl (components/controls/CrsPicker.vue) und warum ein CRS nicht
// verwendbar ist (core/crs.js).
export default {
  aria: 'Koordinatenreferenzsystem',
  placeholder: 'Nach EPSG-Code, Name oder Gebiet suchen…',
  hint: 'Nach Code, CRS-Name, Land oder Region suchen.',
  common: 'Gängiges Koordinatenreferenzsystem',
  resolve: { name: 'EPSG-Code auflösen', area: 'Die Definition wird bei der Auswahl nachgeschlagen' },
  noMatch: 'Kein passendes horizontales CRS. Sie können auch direkt einen EPSG-Code eingeben.',
  loading: 'EPSG-Koordinatensysteme werden geladen…',
  registryFailed: 'Das EPSG-Verzeichnis konnte nicht geladen werden',
  validating: 'Koordinatensystem wird geprüft…',
  applying: 'Das Koordinatensystem wird angewendet…',
  unresolved: '{code} konnte nicht aufgelöst werden',
  gridShift:
    '{code} ist nicht verwendbar: Seine Datumsverschiebung braucht {grid, select, none {eine Gitterdatei} other {die Gitterdatei {grid}}}, die WebSfM nicht hat, sodass jede Koordinate verloren ginge. Wählen Sie dasselbe Gebiet in einem modernen Datum (ETRS89, NAD83, GDA2020, NZGD2000) oder UTM.',
  fallback: '{code}: Datumsverschiebung {datum} angenähert',
  fallbackDetail:
    'Seine Gitterdatei ist nicht verfügbar, daher springt die EPSG-Helmert-Transformation ein: Aus oder in andere Datumsangaben umgerechnete Positionen sind auf wenige Meter genau. Innerhalb dieses CRS geht nichts verloren.',
  axis: '{code} zählt seine Koordinaten nach {order}; WebSfM arbeitet nur nach Osten und Norden, sodass jede Koordinate gespiegelt herauskäme. {alt, select, none {Wählen Sie ein CRS nach Osten und Norden für dasselbe Gebiet, etwa seine UTM-Zone.} other {Verwenden Sie {alt}, dasselbe System nach Osten und Norden.}}',
  dir: { e: 'Osten', w: 'Westen', n: 'Norden', s: 'Süden', u: 'oben', d: 'unten' },
}
