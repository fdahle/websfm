// Deutsch: Abstand zur Referenz (en/cloudDistance.js ist die Referenz).
export default {
  title: 'Abstand zur Referenz',
  noSource: 'Braucht eine Dense-Punktwolke und eine weitere Wolke oder ein Mesh, gegen die gemessen wird.',
  resultName: '{name} (Abstand)',
  source: {
    measure: 'Messen',
    measureHint: 'Jeder Punkt dieser Wolke erhält einen Abstand.',
    to: 'Zu',
    toHint: 'Ein Mesh gibt exakte Abstände zur Oberfläche; eine Wolke den Abstand zu ihrem nächsten Punkt.',
  },
  unit: { file: 'Dateieinheiten', model: 'Modelleinheiten' },
  step: { nearest: 'Nächsten finden', sign: 'Vorzeichen' },
  field: {
    maxDistance: { label: 'Ignorieren ab', hint: '0 = keine Grenze.' },
    signed: {
      label: 'Mit Vorzeichen (darüber / darunter)',
      disabled:
        'Braucht eine Referenz mit Normalen: ein Mesh oder eine Wolke mit Normalen (Werkzeuge ▸ Punktwolke ▾ ▸ Normalen schätzen…)',
    },
  },
  run: 'Berechnen',
  disabled: {
    noSource:
      'Noch keine Dense-Punktwolke: Erstellen Sie eine mit Rekonstruktion ▸ Dense-Modell, oder importieren Sie eine',
    noReference: 'Wählen Sie eine Referenz, gegen die gemessen wird',
  },
  effect: {
    nearest: {
      mesh: '{n, plural, one {Der eine Punkt erhält} other {Jeder der # Punkte erhält}} seinen Abstand zum nächsten Dreieck des Mesh{limit}.',
      cloud:
        '{n, plural, one {Der eine Punkt erhält} other {Jeder der # Punkte erhält}} seinen Abstand zum nächsten Referenzpunkt{limit}.',
    },
    limit: '; weiter als {d} erhält er keinen (grau)',
    unsignable:
      'Ohne Vorzeichen: Die Referenzwolke hat keine Normalen. Schätzen Sie Normalen für sie, oder nehmen Sie ein Mesh, um ein Vorzeichen zu erhalten.',
    signed: 'Positiv über der Referenzfläche, negativ darunter.',
    unsigned: 'Aus: Die Abstände haben kein Vorzeichen.',
  },
}
