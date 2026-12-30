// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Der exportierte Qualitätsbericht (Evaluate ▸ Quality Report ▸ Export report), wenn er auf
// Deutsch exportiert wird. Zahlen kommen in deutscher Schreibweise; Namen, Einstellungen
// (`key=value`) und Symbole (ΔX, RMSE₁, σ) bleiben wie im Englischen.
export default {
  title: '{name} — Qualitätsbericht',
  generated: 'Erstellt am {date} · WebSfM',
  untitled: 'Projekt',
  overview: 'Übersicht',
  metric: 'Kennwert',
  value: 'Wert',
  status: 'Status',
  note: 'Hinweis',
  statusLabel: { ok: 'OK', warn: 'Warnung', bad: 'Schlecht', missing: 'k. A.' },
  language: 'Sprache des Berichts',
  languageTitle: 'Die Sprache, in der der exportierte Bericht geschrieben ist',

  flags: {
    title: 'Geänderte Flags',
    flag: 'Flag',
    default: 'Standard',
    note:
      'Interne Abstimmungswerte, die beim Export dieses Berichts unter Weiteres ▸ Debug ▸ Flags geändert waren. ' +
      'Läufe mit ihnen vermerken das im Protokoll, und ihre Ergebnisse können von einem Lauf mit den Standardwerten ' +
      'abweichen.',
  },

  runs: {
    title: 'Läufe',
    stage: 'Schritt',
    settings: 'Einstellungen',
    time: 'Zeit',
    note:
      'Die Einstellungen, mit denen jeder Schritt zuletzt lief, wie sie mit seinem Ergebnis gespeichert sind; ' +
      'eine Zeit ist die Laufzeit dieses Laufs, wo er sie aufgezeichnet hat.',
    detect: 'Features erkennen',
    match: 'Features matchen',
    sparse: 'Sparse-Modell',
    depth: 'Tiefenkarten',
    dense: 'Dense-Modell',
    dem: 'DEM',
    ortho: 'Orthofoto',
    mixed: '(Fotos mit unterschiedlichen Einstellungen erkannt)',
    lastRun: '(letzter Lauf: {n, plural, one {# Foto} other {# Fotos}})',
  },

  sparse: {
    title: 'Sparse-Rekonstruktion',
    registered: 'Registriert',
    points: 'Punkte',
    median: 'Reproj. Median',
    p95: 'Reproj. P95',
    max: 'Reproj. Max.',
    observations: 'Beobachtungen',
    image: 'Bild',
    obs: 'Beob.',
    rms: 'RMS px',
    note:
      'Die 20 Bilder mit dem größten Reprojektions-RMS. Das Diagramm zählt die Verknüpfungspunkte danach, ' +
      'wie viele Fotos sie sehen: längere Spuren binden den Block fester zusammen.',
    chartX: 'Fotos je Verknüpfungspunkt',
    chartY: 'Verknüpfungspunkte',
    chartCaption: 'Verknüpfungspunkte nach Fotos je Verknüpfungspunkt',
  },

  products: {
    title: 'Produkte',
    dem: 'DEM',
    ortho: 'Orthofoto',
    caption: '{kind} „{name}“',
  },

  calibration: {
    title: 'Kalibrierung',
    sensor: 'Sensor',
    cams: 'Kameras',
    refined: 'fx ausgeglichen',
    nominal: 'fx nominell',
    field:
      '{sensor}: mittleres Bildresiduum jeder Zelle aus {n, number} Beobachtungen, {m, number}-fach vergrößert. Ein Muster ist ein Objektiv- oder Rahmenfehler, den das Modell nicht aufgenommen hat.',
  },

  gcp: {
    title: 'Genauigkeit an Pass- und Checkpoints',
    point: 'Punkt',
    role: 'Rolle',
    views: 'Ansichten',
    total: 'Δ gesamt',
    imageRms: 'Bild-RMS px',
    normalized: 'Normiert',
    loo: 'LOO Δ',
    roleLabel: { control: 'Passpunkt', check: 'Checkpoint', marker: 'Marker' },
    datum: {
      unknown: 'in einem nicht angegebenen Höhensystem',
      ellipsoidal: 'ellipsoidisch',
      geoid: 'über dem Geoid {name}',
    },
    note:
      'In {crs} ({unit}), Höhen {datum}; ΔX, ΔY im Gelände (Gitter ÷ Maßstabsfaktor k = {k}). Bild-RMS: die ' +
      'Markierung gegen den triangulierten Punkt, über seine Fotos. Checkpoints sind unabhängig; ' +
      'Leave-one-out (LOO) sagt jeden Passpunkt aus den übrigen vorher. Normierte Residuen teilen durch die ' +
      'eigene Unsicherheit des Residuums ({unit}): bei einem Passpunkt seine angegebene Kovarianz abzüglich ' +
      'dessen, was der Ausgleich aufnimmt, bei einem Checkpoint oder einer LOO-Vorhersage die angegebene ' +
      'Kovarianz zuzüglich der des Ausgleichs.',
  },

  ceLe: {
    title: 'Kreis- und Linearfehler an den Checkpoints (CE90, LE90)',
    titleLoo: 'Kreis- und Linearfehler, Passpunkte einzeln ausgelassen (CE90, LE90)',
    checkpoints: 'Checkpoints',
    controls: 'Passpunkte',
    measure: 'Maß',
    p90: '90 %',
    p95: '95 %',
    observed: 'Beobachtet 90 %',
    ce: 'Kreisfehler (horizontal)',
    le: 'Linearfehler (vertikal)',
    note:
      'CE ist der Radius und LE der Höhenfehler, die 90 % (95 %) der Fehler enthalten, aus dem RMSE jeder ' +
      'Achse unter der Annahme unverzerrter, normalverteilter Fehler (die Vermessungsgenauigkeit der ' +
      'Checkpoints eingerechnet, wie bei ASPRS). Beobachtet 90 % ist das 90. Perzentil der Residuen ' +
      'selbst: ohne Annahme, aber erst bei vielen Punkten stabil.',
    noteLoo:
      'Es gibt keine Checkpoints: Jeder Passpunkt wird von der ohne ihn bestimmten Georeferenzierung ' +
      'vorhergesagt. Das prüft die Anpassung an Punkten, die sie nicht verwendet hat; das Modell haben sie ' +
      'aber mitgeformt, daher ist es nicht so unabhängig wie ein Checkpoint.',
  },
  asprs: {
    title: 'Genauigkeit an den Checkpoints (ASPRS 2023)',
    demTitle: 'DEM-Genauigkeit an den Checkpoints (ASPRS 2023, NVA)',
    checkpoints: 'Checkpoints',
    fewHint: 'Der Standard verlangt mindestens {n, number}',
    component: 'Komponente',
    mean: 'Mittlerer Fehler',
    sd: 'Std.-Abw.',
    fit: 'RMSE₁ (Ausgleich)',
    fitDem: 'RMSE₁ (DEM)',
    survey: 'RMSE₂ (Vermessung)',
    x: 'X (Ost)',
    y: 'Y (Nord)',
    horizontal: 'Lage',
    vertical: 'Höhe',
    verticalNva: 'Höhe (NVA)',
    labelH: 'RMSE_H Lage',
    labelV: 'RMSE_V Höhe',
    labelVNva: 'RMSE_V (NVA) Höhe',
    meets:
      'Dieser Datensatz wurde nach den ASPRS Positional Accuracy Standards for Digital Geospatial Data, ' +
      'Edition 2 (2023), geprüft und erfüllt die Genauigkeitsklasse {label} von {value}.',
    notCompliant: '{label}: {value} an den Checkpoints ({why}), keine konforme ASPRS-Aussage.',
    fewPoints:
      '{n, plural, one {# Checkpoint} other {# Checkpoints}}, weniger als die {min, number}, die der Standard verlangt',
    noSurvey: 'die Checkpoints geben keine Vermessungsgenauigkeit an, daher fehlt RMSE₂',
    residuals:
      'Die Residuen sind die im ausgeglichenen Modell triangulierten Checkpoints minus ihre vermessenen ' +
      'Koordinaten: die Genauigkeit der photogrammetrischen Ausgleichung. RMSE₂ ist die eigene ' +
      'Vermessungsgenauigkeit der Checkpoints, aus ihrem angegebenen 1σ; RMSE = √(RMSE₁² + RMSE₂²).',
    demResiduals:
      'Die Residuen sind die Höhe des DEM an jedem Checkpoint (bilinear) minus seine vermessene Höhe: die ' +
      'Genauigkeit des Höhenprodukts selbst. Der Standard prüft NVA an Checkpoints auf offenem, unbewachsenem ' +
      'Boden; ein Checkpoint unter Vegetation oder auf einem Bauwerk misst etwas anderes.',
    meanShift:
      'Mittlerer Fehler über 25 % des RMSE in {axes}: eine systematische Verschiebung, die der Standard ' +
      'zuerst zu beseitigen verlangt (er empfiehlt unter 25 % des Ziel-RMSE).',
    demMeanShift:
      'Mittlerer Fehler über 25 % des RMSE: eine Höhenverschiebung zwischen DEM und Checkpoints, die der ' +
      'Standard zuerst zu beseitigen verlangt.',
    blunders: 'Über 3 × RMSE der übrigen Kontrollpunkte (grobe Fehler nach dem Standard): {list}.',
    off: '{n, plural, one {# Checkpoint} other {# Checkpoints}} außerhalb des DEM oder in einer Lücke, ausgelassen.',
  },

  scale: {
    title: 'Maßstabsbedingungen',
    source: 'Maßstab aus',
    georef: 'Georeferenz',
    bars: 'Maßstäbe',
    none: 'Keiner',
    metresPerUnit: 'Meter je Modelleinheit',
    count: 'Maßstäbe',
    bar: 'Maßstab',
    inFit: 'Im Ausgleich',
    known: 'Bekannt',
    measured: 'Gemessen',
    residual: 'Residuum',
    yes: 'ja',
    no: 'nein',
    equalWeight: 'gleich gewichtet',
    noteGeoref: 'Die Georeferenz bestimmt den Maßstab; diese Maßstäbe sind unabhängige Kontrollen dagegen.',
    noteBars:
      'Residuen sind gemessen minus eingegeben. Maßstäbe ohne angegebenes 1σ sind gleich gewichtet, nicht vermessen.',
  },

  demRef: {
    title: 'DEM gegen Referenz-DEM ({name})',
    titlePlain: 'DEM gegen Referenz-DEM',
    notCompared: 'Nicht verglichen: {error}',
    base: 'ΔZ = DEM − Referenz an jeder verglichenen DEM-Zelle',
    step: ' (jede {step}. Zelle in jeder Richtung)',
    stable: ', auf dem stabilen Gelände von „{name}“',
    area: ', innerhalb von „{name}“',
    datum: '; Höhensystem der Referenz: {datum}',
    conversion: ', in das {to} des DEM umgerechnet durch Addieren der Geoidundulation ({range})',
    end: '.',
    range: '{min} bis {max} m',
  },

  methods: {
    title: 'Methoden und Literatur',
    step: 'Schritt',
    method: 'Methode',
    after: 'Nach',
    references: 'Literatur',
    reference: 'Quelle',
  },

  step: {
    features: 'Features',
    pairs: 'Paarauswahl',
    matching: 'Matching',
    verification: 'Prüfung',
    sfm: 'Structure from Motion',
    lens: 'Objektivmodell',
    rollingShutter: 'Rolling Shutter',
    demHold: 'Halt am Referenz-DEM',
    georef: 'Georeferenzierung',
    dense: 'Tiefenkarten und Fusion',
    ground: 'Bodenklassifizierung',
    classes: 'Punktklassen',
    mesh: 'Mesh',
    texture: 'Textur',
    dem: 'DEM',
    coreg: 'DEM-Koregistrierung',
    ortho: 'Orthofoto',
  },
  method: {
    sift: 'SIFT-Keypoints, RootSIFT-Deskriptoren',
    retrieval: 'Bildsuche: VLAD mit Intra-Normalisierung, auf einem aus dem Projekt gelernten Codebuch',
    nn: 'Nächste-Nachbarn-Matching mit dem Ratio-Test',
    magsac: 'MAGSAC++ auf der Fundamentalmatrix (normierter Acht-Punkt-Algorithmus)',
    ransac: 'RANSAC auf der Fundamentalmatrix (normierter Acht-Punkt-Algorithmus)',
    sfm:
      'Inkrementelles SfM: Anfangspaar mit dem Fünf-Punkt-Algorithmus, Registrierung mit P3P, Bündelausgleichung ' +
      '(Levenberg–Marquardt, Schur-Komplement, vorkonditionierte konjugierte Gradienten)',
    fisheye: 'Kannala–Brandt-Fisheye',
    brown: 'Radiale und tangentiale Verzeichnung nach Brown–Conrady',
    rollingShutter: 'Auslesezeit je Kameragruppe in der Bündelausgleichung, Kamerabewegung aus den Aufnahmezeiten',
    demHold:
      'Verknüpfungspunkte auf stabilem Gelände in der Bündelausgleichung vertikal an einem Referenz-DEM gehalten',
    georef: 'Ähnlichkeitstransformation aus Passpunkten (Einheitsquaternionen)',
    dense:
      'PatchMatch mit geneigten Ebenen und bilateral gewichteter NCC, {parts}geometrische Filterung über die ' +
      'Ansichten und Fusion',
    acmh: 'adaptive Schachbrett-Abtastung und gemeinsame Ansichtsauswahl über mehrere Hypothesen (ACMH), ',
    checkerboard: 'Schachbrett-Propagation, ',
    planar: 'Ebenen-Priors aus triangulierten Stützpunkten (ACMP), ',
    geomPass: 'ein Durchgang geometrischer Konsistenz, ',
    csf: 'Cloth Simulation Filter',
    classes: 'Gebäude und Vegetation aus Kovarianzmerkmalen der Nachbarschaft und Excess Green',
    poisson: 'Screened-Poisson-Oberflächenrekonstruktion',
    texture: 'Ansichtsauswahl über ein Markov-Zufallsfeld, globaler Nahtausgleich',
    idw: 'Lücken durch inverse Distanzgewichtung gefüllt',
    coreg: 'An ein Referenz-DEM auf stabilem Gelände, verkettet wie in xDEM: {parts}',
    coregH: 'Lageverschiebung (Nuth & Kääb)',
    coregV: 'Höhenverschiebung',
    tiltPlane: 'Neigungsebene',
    tiltQuad: 'quadratische Fläche',
    blend: 'Fotos je Pixel überblendet ({blend})',
    mosaic: 'Mosaik: {parts}',
    mosaicPlain: 'ein Foto je Fläche',
    graphcut: 'Graph-Cut-Nahtlinien',
    seamlines: 'Nahtlinien: {name}',
    gains: 'Belichtungsausgleich je Bild',
    multiband: 'Multiband-Überblendung',
    seams: 'Nähte: {name}',
  },
}
