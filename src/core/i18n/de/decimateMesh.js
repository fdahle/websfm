// Deutsch: Mesh dezimieren (en/decimateMesh.js ist die Referenz).
export default {
  title: 'Mesh dezimieren',
  mesh: 'Mesh',
  sourceHint: 'Das Ergebnis ist ein neues Mesh; dieses bleibt unverändert.',
  resultName: '{name} (dezimiert)',
  step: { collapse: 'Kanten zusammenlegen' },
  field: {
    targetMode: { label: 'Reduzieren auf', option: { ratio: 'Anteil', count: 'Anzahl Dreiecke' } },
    targetRatio: { label: 'Anteil der Dreiecke', unit: '× Quelle' },
    targetTriangles: { label: 'Dreiecke' },
    preserveBoundary: {
      label: 'Rand erhalten',
      hint: 'Verhindert, dass der Umriss einer offenen Fläche (ein Geländerand, ein Schnitt) abgetragen wird.',
    },
  },
  textured: 'Dieses Mesh ist texturiert, die dezimierte Kopie nicht. Erst dezimieren, dann texturieren.',
  run: 'Dezimieren',
  disabled: {
    noSource: 'Noch kein Mesh: Erstellen Sie eines mit Rekonstruktion ▸ Mesh, oder importieren Sie eines',
    target: 'Wählen Sie ein Ziel von mindestens 4 Dreiecken, unter der jetzigen Anzahl des Mesh',
  },
  effect: {
    tooHigh: 'Das Ziel muss unter den {n, number} Dreiecken des Mesh liegen.',
    collapse:
      '{n, number} → etwa {target, number} Dreiecke ({pct, number} %); Kanten werden zuerst dort zusammengelegt, wo die Fläche am flachsten ist{boundary}.',
    boundary: '; der Rand bleibt erhalten',
  },
}
