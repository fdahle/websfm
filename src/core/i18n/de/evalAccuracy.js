// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Qualitätsbericht ▸ Genauigkeit (components/modals/eval/EvalAccuracySection.vue).
export default {
  demOffer: {
    text:
      'Nur die Kamerapositionen platzieren dieses Modell, und ohne RTK können ihre Höhen alle zusammen um Meter zu ' +
      'hoch oder zu tief liegen, was hier keine Zahl zeigt. Ohne GCPs gibt ein freies Referenz-DEM eine bessere Höhe, ' +
      'wo sich das Gelände nicht stark verändert hat.',
    button: 'An ein Referenz-DEM binden…',
    title: 'Georeferenzieren öffnen: ein freies DEM herunterladen und das Sparse-Modell daran neu erstellen',
  },
  tab: {
    gcps: 'GCP-Genauigkeit',
    poses: 'Posenresiduen',
    scale: 'Maßstäbe',
    dem: 'DEM gegen GCPs',
    hold: 'Halt am Referenz-DEM',
    precision: 'Präzision',
  },
  tile: {
    rmse: '{basis, select, check {Checkpoint-RMSE} loo {Leave-one-out-RMSE} other {RMSE der Passpunkt-Einpassung}}',
    rmseHint:
      '{basis, select, check {Unabhängige Genauigkeit} loo {Jeder Passpunkt aus einer Einpassung ohne ihn vorhergesagt} other {Keine gültigen Checkpoints — nicht unabhängig}}',
    rmseAxis: 'RMSE {axis}',
    asprs: 'ASPRS RMSE_H / RMSE_V',
    asprsHint:
      '{n, plural, one {# Checkpoint} other {# Checkpoints}} (der Standard verlangt 30), ihre Vermessungsgenauigkeit eingerechnet',
    ceLe: 'CE90 / LE90',
    ceLeHint:
      '{basis, select, check {An den Checkpoints} other {Aus den einzeln ausgelassenen Passpunkten}}: Radius und Höhenfehler, die 90 % der Fehler enthalten, aus dem RMSE jeder Achse',
    controlsChecks: 'Passpunkte / Checks',
    pointsTotal: '{n, plural, one {# Punkt} other {# Punkte}} insgesamt',
    normalizedRms: 'Normiertes RMS',
    normalizedHint: '≈1 heißt, die Residuen passen zur angegebenen Unsicherheit',
    overSigma: 'Eine Achse >2σ / >3σ',
    source: 'Georeferenz-Quelle',
    sourceValue: '{m, select, gcps {GCPs} demHold {Referenz-DEM} other {Posen}}',
    sourcePoses: 'Posen-Einpassung — weniger als 3 GCPs',
    sourceDem: 'Höhen aus dem Referenz-DEM, über die Kamerapositionen platziert',
    rmseTotal: 'RMSE gesamt',
    warnAbove: 'Warnung > {v, number} {unit}',
    rmseH: 'RMSE horizontal',
    rmseV: 'RMSE vertikal',
    posesCompared: 'Verglichene Posen',
    scaleSource: 'Maßstabsquelle',
    scaleSourceValue: '{src, select, georef {Georeferenz} scalebars {Maßstäbe} other {Keine}}',
    scaleChecks: 'Maßstäbe sind unabhängige Checks',
    scaleNone: 'Längen nur bis auf den Maßstab — Modelleinheiten',
    metresPerUnit: 'Meter je Modelleinheit',
    weightedRms: 'Gewichtetes Residuen-RMS',
    worst: 'Größtes Residuum',
    barsReported: 'Berichtete Maßstäbe',
    unmeasurable: 'Nicht messbar',
    unmeasurableHint: 'Endpunkt fehlt oder ist nicht registriert',
    dzRmse: 'ΔZ-RMSE',
    bias: 'Mittlerer Versatz',
    biasHint: 'systematischer Versatz',
    sampled: 'Abgetastet',
    outside: 'Außerhalb des DEM',
    held: 'Gehaltene Verknüpfungspunkte',
    heldHint: 'von {n, number} über stabilem Boden',
    leftOut: 'Ausgelassen',
    leftOutHint: 'zu weit vom DEM entfernt',
    nmadBefore: 'NMAD vorher',
    nmadAfter: 'NMAD nachher',
    vsDem: 'Höhe gegen DEM',
    medianAfter: 'Median nachher',
    minusDem: 'Höhe − DEM',
    sigma0: 'σ0',
    sigma0Hint: '≈1: die Beobachtungen sind so genau wie angegeben',
    camSigma: 'Kamera-σ E / N / Höhe',
    camSigmaHint: 'Median über die Kameras',
    oriSigma: 'Orientierungs-σ Neigung / Kantung',
    oriSigmaHint: 'Median über die Kameras',
    tieSigma: 'Verknüpfungspunkt-σ Lage / Höhe',
    tieSigmaHint: 'Median von {n, number}; 95 % innerhalb {h} / {v} m',
    controlCheck: 'Kontrolle verworfen / weggelassen',
    controlCheckHint: '{n, plural, one {# geprüft} other {# geprüft}}',
  },
  pairOf: '{a} / {b}',
  col: {
    on: 'An',
    name: 'Name',
    role: 'Rolle',
    views: 'Ansichten',
    total: 'Δ gesamt',
    normalized: 'Normiert',
    image: 'Bild',
    source: 'Quelle',
    bar: 'Maßstab',
    inFit: 'In der Einpassung',
    known: 'Bekannt',
    model: 'Modell',
    measured: 'Gemessen',
    residual: 'Residuum',
    when: 'Wann',
    held: 'Gehalten',
    leftOut: 'Ausgelassen',
    medianDh: 'Median Δh',
    gcp: 'GCP',
    demZ: 'DEM-Z',
    gcpZ: 'GCP-Z',
    kind: 'Art',
    count: 'Anzahl',
    redundancy: 'Redundanz',
    testRatio: 'Test / Grenze',
    verdict: 'Ergebnis',
    sigmaAboutX: 'σ um x (°)',
    sigmaAboutY: 'σ um y (°)',
    sigmaSwing: 'σ Verdrehung (°)',
  },
  group: {
    ties: 'Verknüpfungspunkte',
    marks: 'GCP-Markierungen',
    gcps: 'GCP-Koordinaten',
    dem: 'Höhen des Referenz-DEM',
    positions: 'Kamerapositionen',
    orientations: 'Kameraorientierungen',
  },
  controlKind: { position: 'Kameraposition', gcp: 'GCP' },
  verdict: { pass: 'besteht', fail: 'verworfen', excluded: 'weggelassen', unchecked: 'nicht geprüft' },
  exif: 'EXIF-GPS',
  imported: 'Importiert',
  yes: 'ja',
  no: 'nein',
  equalWeight: 'gleich gewichtet',
  outside: 'außerhalb',
  round: 'Runde {n, number}, vorher',
  after: 'Nachher',
  px: '{v, number, ::.00} px',
  computing: 'Residuen werden berechnet…',
  refitting: 'Wird neu eingepasst…',
  noObs: 'Keine triangulierbaren Beobachtungen.',
  noGcps: 'Keine GCPs.',
  gcpNote:
    'Der Checkpoint-RMSE ist unabhängig: Checkpoints gehen nie in die Ausgleichung ein. Ohne Checkpoints nutzen vier oder mehr Passpunkte eine Leave-one-out-Vorhersage; mit weniger Passpunkten ist das angezeigte Residuum nur ein Einpassungsresiduum. Normierte Werte vergleichen die Residuen mit der angegebenen Kovarianz.',
  georefFirst: 'Georeferenzieren Sie zuerst das Modell.',
  noPoses: 'Keine importierten Posen passen zu registrierten Bildern.',
  poseNote: 'Registriertes Kamerazentrum (über die Georeferenz) gegen die importierte Pose, die größten zuerst.',
  measuring: 'Maßstäbe werden gemessen…',
  noBars: 'Keine Maßstäbe — fügen Sie sie über Rekonstruktion ▸ Georeferenzierung ▸ Maßstäbe hinzu.',
  scaleNote:
    'Jeder Maßstab wird berichtet, ob er den Maßstab festgelegt hat oder nicht — die Maßstäbe eines georeferenzierten Projekts sind unabhängige Checks gegen die CRS-Einpassung, und ein aus der Einpassung ausgeschlossener Maßstab zeigt weiterhin sein Residuum. Maßstäbe ohne angegebenes 1σ sind gleich gewichtet, nicht vermessen.',
  holdNote:
    'Verknüpfungspunkte über stabilem Boden, an „{reference}“ gehalten (± {sigma} {unit}), im Rahmen der {frame, select, gcps {GCPs} other {Kamerapositionen}}: ihre Höhe minus die des DEM, wie die Lösung sie sah. Ein fallendes NMAD ist die herausgenommene Verbiegung; der Median ist, worin DEM und Passpunkte voneinander abweichen.',
  precisionNone:
    'Keine Präzision für diesen Lauf: {why, select, tooLarge {das Modell ist zu groß, um es im Speicherbudget zu invertieren} singular {die gehaltene Ausgleichung ist nicht bestimmt, ein schwaches Netz} other {nichts legt Lage, Drehung und Maßstab fest}}.',
  noControl: 'Keine Kamerapositionen oder GCPs haben die Ausgleichung gehalten.',
  precisionApprox:
    'Dieses Modell ist zu groß, um es im Speicherbudget zu invertieren: Die σ seiner Kameras und Verknüpfungspunkte fehlen, und jede Kameraposition und jeder GCP wird gegen den Rest des Blocks geprüft, so wie er ist. Dieser Test kann einen knappen Fehler übersehen, verwirft aber keinen richtigen Wert.',
  precisionNote:
    'Die Präzision der letzten Ausgleichung, gehalten von {stage, select, gcps {GCPs} dem {dem Referenz-DEM} other {Kamerapositionen}}, skaliert mit ihrem σ0. σ0 je Art vergleicht die Residuen dieser Art mit ihrer angegebenen Genauigkeit: deutlich über 1 ist sie ungenauer als angegeben. Jede Kameraposition und jeder GCP wird dagegen geprüft, wo der Rest der Ausgleichung sie hinlegt (Δ, in Metern); über 1 weicht sie mehr ab, als ihre Genauigkeit erlaubt. Verworfene Kamerapositionen werden weggelassen und das Modell neu ausgeglichen; GCPs bleiben, prüfen Sie ihre Koordinaten und Markierungen.',
  noDem: 'Erstellen Sie zuerst ein DEM.',
  noDemGcps: 'Keine aktivierten GCPs mit Koordinaten.',
  demNote:
    'DEM-Höhe an jedem GCP minus seine vermessene Höhe, die größten zuerst. Ein mittlerer Versatz ungleich null ist ein systematischer vertikaler Versatz.',
  datumMix: {
    title: 'Höhen mischen womöglich zwei Höhenbezüge',
    finding:
      '{kind, select, poses {Kamerapositionen gegenüber den berechneten Kameras} checkpoints {Checkpoints ' +
      'gegenüber dem Modell} other {Das DEM gegenüber den GCPs}}: {n, plural, one {# Punkt liegt} other ' +
      '{# Punkte liegen}} im Mittel {mean} auseinander, etwa die Geoidundulation hier ({geoid}). {kind, ' +
      'select, poses {Die Höhen des Modells (aus den GCPs)} checkpoints {Die Höhen der GCPs} other {Die Höhen ' +
      'des DEM}} wirken {sense, select, ellipsoidal {ellipsoidisch und die {kind, select, poses ' +
      '{der Kamerapositionen} checkpoints {der Checkpoints} other {der GCPs}} orthometrisch (über dem Geoid)} ' +
      'other {orthometrisch (über dem Geoid) und die {kind, select, poses {der Kamerapositionen} checkpoints ' +
      '{der Checkpoints} other {der GCPs}} ellipsoidisch}}. Prüfen Sie, mit welchem Höhenbezug jeweils ' +
      'importiert wurde.',
  },
}
