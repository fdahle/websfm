// Deutsch: Mesh glätten (en/smoothMesh.js ist die Referenz).
export default {
  title: 'Mesh glätten',
  mesh: 'Mesh',
  sourceHint: 'Das Ergebnis ist ein neues Mesh; dieses bleibt unverändert.',
  resultName: '{name} (geglättet)',
  step: { smooth: 'Glätten' },
  field: {
    iterations: {
      label: 'Durchgänge',
      hint: 'Jeder Durchgang entfernt feineres Rauschen; mehr Durchgänge glätten auch echte Kanten.',
    },
    fixBoundary: {
      label: 'Rand festhalten',
      hint: 'Hält den Umriss einer offenen Fläche (einen Geländerand) an seinem Ort.',
    },
    lambda: { label: 'λ (glätten)' },
    mu: { label: 'μ (aufblähen)', hint: 'Muss negativer als −λ sein, sonst schrumpft das Mesh.' },
  },
  run: 'Glätten',
  disabled: {
    noSource: 'Noch kein Mesh: Erstellen Sie eines mit Rekonstruktion ▸ Mesh, oder importieren Sie eines',
    invalid:
      'Braucht mindestens 1 Durchgang, ein Glättungsgewicht über 0 und einen Schrumpfausgleich unter minus diesem Gewicht',
  },
  effect: {
    invalid: 'μ muss negativer als −λ sein, sonst schrumpft jeder Durchgang das Mesh.',
    smooth:
      '{passes, plural, one {# Durchgang} other {# Durchgänge}} über die {n, plural, one {# Dreieck} other {# Dreiecke}}, jeder glättet (λ {lambda, number}) und bläht dann wieder auf (μ {mu, number}), damit die Fläche nicht schrumpft{boundary}.',
    boundary: '; der Rand bleibt, wo er ist',
  },
  short: { smooth: '{passes, plural, one {# Durchgang} other {# Durchgänge}} · λ {lambda, number} · μ {mu, number}' },
}
