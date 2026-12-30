// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Qualitätsbericht ▸ Produkte (components/modals/eval/EvalProductsSection.vue).
export default {
  title: 'DEM gegen Referenz-DEM',
  noDem: 'Erstellen Sie zuerst ein DEM.',
  noReference: 'Kein Referenz-DEM im Projekt — importieren Sie eines über Import ▸ Referenz-DEM / Ortho.',
  reference: 'Referenz',
  meta: {
    datum: 'Höhenbezug {datum}',
    sigma: ' · σ {sigma}',
    offset: ' · Versatz {offset}',
    converted: ' · umgerechnet in {to} ({range})',
  },
  stable: 'Stabiler Boden',
  allCells: 'Alle Zellen',
  area: 'Gebiet',
  wholeDem: 'Ganzes DEM',
  excluded: '{n, plural, one {# DEM-Zelle} other {# DEM-Zellen}} außerhalb ausgelassen',
  comparing: 'Wird verglichen…',
  noOverlap: 'DEM und Referenz überlappen sich nicht — prüfen Sie, ob beide in dem CRS vorliegen, das sie angeben.',
  coregister: 'DEM ko-registrieren…',
  map: 'Differenzkarte',
  mapAlt: 'DEM minus Referenz, blau darunter und rot darüber',
  mapFoot: 'Blau: DEM unter der Referenz · rot: darüber · grau: keine Referenzhöhe',
  hist: 'Verteilung von ΔZ',
  binTip: '{value} {unit}: {n, plural, one {# Zelle} other {# Zellen}}',
  median: 'Median',
  histFoot: 'Gestrichelt: null · durchgezogen: Median.',
  beyond: '{n, plural, one {# Zelle} other {# Zellen}} außerhalb des dargestellten Bereichs.',
  note: 'ΔZ = DEM − Referenz an jeder DEM-Zelle, die die Referenz abdeckt{step, plural, =1 {} other { (jede {nth} Zelle in jeder Richtung)}}; die Referenz wird bilinear in ihrem eigenen CRS abgetastet. Median und NMAD beschreiben die Masse und ignorieren grobe Fehler (Wasser, Schatten, Vegetationskanten); RMSE nicht. Ein Versatz, der mit der Hangneigung wächst, deutet eher auf eine horizontale Verschiebung zwischen den beiden DEMs hin als auf eine vertikale.',
  nth: '{n, number}.',
}
