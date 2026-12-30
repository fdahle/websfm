// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Features erkennen (components/modals/pipeline/DetectFeaturesModal.vue) und die
// Wirkung seiner Schritte.
export default {
  title: 'Features erkennen',
  preset: {
    label: 'Qualitäts-Preset',
    low: { label: 'Schnell', blurb: 'Geringere Auflösung, weniger Keypoints' },
    medium: { label: 'Ausgewogen', blurb: 'Standardauflösung und -limit' },
    high: { label: 'Detailliert', blurb: 'Höhere Auflösung, mehr Keypoints — langsamer' },
  },
  detector: {
    label: 'Detektor',
    hint: 'SIFT funktioniert mit jedem Bild; die gelernten Detektoren (ALIKED, DISK, SuperPoint) gehören zum Matching mit LightGlue.',
    learned: '{name} (gelernt)',
    learnedNc: '{name} (gelernt, nicht kommerziell)',
  },
  mode: {
    label: 'Modus',
    append: 'Ergänzen',
    overwrite: 'Überschreiben',
    appendHint: 'Bilder überspringen, die schon Keypoints haben.',
    overwriteHint: 'Alle Bilder neu detektieren und vorhandene Keypoints ersetzen.',
  },
  selection: {
    only: 'Nur {n, plural, one {das # ausgewählte Bild wird} other {die # ausgewählten Bilder werden}} neu detektiert: Ihre Keypoints und die Matches darauf werden ersetzt.',
    mix: 'Die anderen Bilder wurden mit <strong>{other}</strong> detektiert: Mit <strong>{current}</strong> würden diese nicht zu ihnen passen (Deskriptoren verschiedener Art). Wählen Sie {other}, oder detektieren Sie alle Bilder neu.',
    inModel:
      '{n, plural, one {# davon ist} other {# davon sind}} im Sparse-Modell. Neue Features passen nicht mehr zu dem, was das Modell aufgezeichnet hat, daher hält Zum Modell hinzufügen an, bis das Modell neu gerechnet ist.',
  },
  warn: {
    mix: '{n, plural, one {# Bild, das schon mit einem anderen Detektor detektiert wurde, wird} other {# Bilder, die schon mit einem anderen Detektor detektiert wurden, werden}} im Modus Ergänzen <strong>übersprungen</strong>, sodass verschiedene Deskriptorarten gemischt bleiben. Das Matching mit LightGlue braucht für alle Bilder denselben gelernten Detektor — wechseln Sie zu <strong>Überschreiben</strong>, um sie einheitlich zu machen.',
    nothing:
      'Jedes Bild hat schon Keypoints, also hat <strong>Ergänzen</strong> nichts zu detektieren. Wählen Sie <strong>Überschreiben</strong>, um sie neu zu detektieren.',
    nothingWith:
      'Jedes Bild hat schon Keypoints, also hat <strong>Ergänzen</strong> nichts zu detektieren. Wählen Sie <strong>Überschreiben</strong>, um sie mit {detector} neu zu detektieren.',
    license:
      'Die vortrainierten Gewichte von {name} sind nur für <strong>nicht kommerzielle Forschung</strong> lizenziert (<link>Lizenz</link>), daher liefert WebSfM sie nicht mit — Sie stellen die Datei beim ersten Lauf einmal bereit. ALIKED und DISK sind frei lizenzierte Alternativen.',
    cpu: 'Dieser Browser kann {name} nicht auf der GPU ausführen — WebGPU-Inferenz gibt es vorerst nur in Chromium, daher läuft es auf der <strong>CPU</strong> (viel langsamer). Nutzen Sie <strong>Chrome oder Edge</strong> für GPU-Tempo.',
    photos:
      '{count, plural, one {Ein Foto ({w, number}×{h, number} px, {mp, number} MP) ist} other {# Fotos (bis {w, number}×{h, number} px, {mp, number} MP) sind}}',
    tooLarge:
      '{photos} bei dieser Auflösung zu groß: Ein Bild fasst höchstens {side, number} px je Seite und {area, number} MP, also {count, plural, one {schlägt es fehl} other {schlagen sie fehl}}. Senken Sie die Auflösung.',
    onePass:
      '{photos} größer, als ein Detektionsdurchgang am Stück fasst (etwa {mp, number} MP), und würden den Speicher sprengen. Stellen Sie <strong>Kacheln</strong> in Schritt 2 auf Auto, oder senken Sie die Auflösung.',
    oversized:
      '{n, plural, one {# Bild überschreitet} other {# Bilder überschreiten}} bei dieser Auflösung die Größengrenze von {name} für einen Durchgang und {n, plural, one {schlägt} other {schlagen}} <strong>fehl</strong>. Stellen Sie <strong>Kacheln</strong> auf Auto, oder senken Sie die Detektionsauflösung.',
  },
  plan: {
    caption:
      'Die Schritte zeigen, was mit dem größten von {n, plural, one {# Bild} other {# Bildern}} geschieht, {w, number}×{h, number}{unknown}.',
    unknown: ' ({n, number} noch ohne bekannte Größe)',
    nothing:
      'Jedes Bild hat schon Keypoints — der Modus Ergänzen hat nichts zu tun. Wechseln Sie zu Überschreiben, um neu zu detektieren.',
    reading: 'Bildgrößen werden noch gelesen…',
  },
  step: {
    resize: 'Auf Detektionsauflösung verkleinern',
    tile: 'In Kacheln teilen',
    detect: 'Detektieren ({name})',
    keep: 'Die stärksten behalten',
  },
  field: {
    maxDimMode: {
      label: 'Auflösungsregel',
      scene: 'Nach Projekttyp',
      absolute: 'Fest für alle Bilder',
      auto: 'Mit der Bildgröße skalieren',
      hintScene:
        'Mit der Bildgröße skalieren in einem Objektprojekt, fest für alle Bilder in einem Luftbildprojekt. {applied, select, auto {Dieses Projekt: skaliert.} other {Dieses Projekt: fest.}}',
      hintAuto:
        'Jedes Bild wird mit einem Bruchteil seiner eigenen Größe detektiert, nie unter dem Wert unten. Am besten für Nahbereichsfotos, gemischte Größen und sehr große Bilder wie Filmscans.',
      hintAbsolute:
        'Jedes Bild wird auf dieselbe lange Seite verkleinert, unabhängig von seiner Originalgröße. Kleinere Bilder werden nie vergrößert.',
    },
    maxDim: {
      label: 'Detektionsauflösung',
      hint: 'Die lange Seite, mit der der Detektor arbeitet. Keypoints werden danach auf Originalpixel zurückgerechnet.',
      minLabel: 'Mindestauflösung',
      minHint:
        'Untergrenze der skalierten Auflösung — größere Bilder bekommen anteilig mehr, bis zu einer Obergrenze je Preset.',
    },
    tiling: {
      label: 'Kacheln',
      hintLearned:
        'Verarbeitet das verkleinerte Bild in überlappenden Stücken, die in den GPU-Speicher passen, und fügt sie zusammen.',
      hintSift:
        'Verarbeitet das verkleinerte Bild in überlappenden Stücken und fügt sie zusammen. Dieselben Keypoints, weniger Speicher.',
      off: 'Aus',
      autoGpu: 'Auto (passend zum GPU-Speicher)',
      autoTile: 'Auto (passend zur Kachelgröße)',
      manual: 'Manuell',
    },
    tileSize: { label: 'Max. Kachelgröße', hint: 'Obergrenze; WebSfM nutzt die wenigsten Kacheln, die passen.' },
    overlap: {
      label: 'Kachelüberlappung',
      hint: 'Jede Kachel behält nur Features, die mindestens halb so weit von einem Schnitt entfernt liegen.',
    },
    contrastThreshold: { label: 'Kontrastschwelle', hint: 'Höher = weniger, aber markantere Keypoints.' },
    faintRetry: {
      label: 'Kontrastarme Bilder wiederholen',
      hint: 'Mehr Features auf glatten Wänden, in Innenräumen und auf einheitlichen Feldern; mehr Matching-Zeit, wo es greift.',
    },
    maxKeypoints: {
      label: 'Max. Keypoints',
      siftCost:
        'Das Matching eines Paars wächst mit den Keypoints beider Fotos: {n, number} ist etwa das {x, number}-Fache der Arbeit von {base, number}.',
      learnedCost: 'Die Matching-Zeit von LightGlue wächst mit dem Quadrat dieses Werts.',
      learnedMore:
        'Die Matching-Zeit von LightGlue wächst mit dem Quadrat dieses Werts. {n, number} ist etwa das {x, number}-Fache der Arbeit von {base, number}.',
    },
  },
  effect: {
    bandObject:
      ' Nach Projekttyp: eine Größe für jedes Bild bei diesem Preset (die Nahbereichsregel gilt nur für Ausgewogen).',
    bandOther: ' Nach Projekttyp: eine Größe für jedes Bild außerhalb eines Objektprojekts.',
    share: '{pct, number} % der langen Seite jedes Bildes, {lo, number}–{hi, number} px',
    bandClose: ' Nahbereichsprojekt: {share}.',
    bandScaled: ' Skaliert: {share}.',
    range: '{px, number} px',
    rangeSpan: '{lo, number}–{hi, number} px',
    native: 'Alle {n, number} Bilder laufen in Originalgröße ({range} lange Seite) — nichts wird verkleinert.',
    reduced:
      '{k, number} von {n, number} Bildern werden vor der Detektion verkleinert, auf {range} an der langen Seite. ' +
      'Größtes: {nw, number}×{nh, number} → {w, number}×{h, number} ({pct, number} %).',
    resize: '{sizes}{band}',
    tileOff: 'Aus — jedes Detektionsbild wird in einem Durchgang verarbeitet.',
    tileNoPlan: 'Detektionsbilder größer als {limit} werden in überlappende Kacheln geteilt.',
    tileIdle:
      'Keine Wirkung bei dieser Auflösung: Das größte Detektionsbild ({px, number} px) passt schon in eine Kachel von {limit}. Kacheln werden aus dem verkleinerten Bild geschnitten, also erhöhen Sie die Detektionsauflösung, damit Kacheln etwas bewirken.',
    tiled:
      '{k, number} von {n, number} Bildern werden in Kacheln von {limit} geteilt{largest}. Kacheln werden aus dem verkleinerten Bild geschnitten: Sie sparen Speicher, aber bringen keine Auflösung.',
    tiledLargest: ' — das größte in {x, number}×{y, number}',
    limitExact: '{px, number} px',
    limitFit: '{px, number} px oder weniger (passend zum GPU-Speicher)',
    learned: '{name} nutzt seine gelernte Bewertungsschwelle — hier gibt es nichts einzustellen.',
    siftRetry:
      'SIFT behält Blobs, deren Kontrast die Schwelle übersteigt; ein Bild mit weniger als der Hälfte des Keypoint-Limits wird mit halber Schwelle erneut detektiert.',
    sift: 'SIFT behält Blobs, deren Kontrast die Schwelle übersteigt, einmal je Bild.',
    keepLearned: 'Die {k, number} am höchsten bewerteten Keypoints je Bild werden behalten{where}.',
    keepSift: 'Höchstens {k, number} Keypoints je Bild werden behalten, die größten Features zuerst{where}.',
    where: ', gereiht über das ganze Bild und alle Kacheln',
  },
  short: {
    resize: 'verkleinern',
    resized: '{w, number}×{h, number} verkleinert',
    notResized: 'nicht verkleinert',
    tiles: '{x, number}×{y, number} Kacheln',
    onePass: 'ein Durchgang',
    keep: '≤ {k, number} Keypoints',
  },
  run: {
    selected: 'Für {n, plural, one {# ausgewähltes Bild} other {# ausgewählte Bilder}} ausführen',
    without: 'Für {n, plural, one {# Bild} other {# Bilder}} ohne Keypoints ausführen',
    all: 'Für alle Bilder ausführen',
  },
  nothingReason: 'Jedes Bild hat schon Keypoints — wählen Sie Überschreiben',
  oversize: {
    title: 'Große Bilder können fehlschlagen',
    text: '{n, plural, one {# Bild überschreitet} other {# Bilder überschreiten}} bei dieser Auflösung die Größengrenze von {name} für einen Durchgang und {n, plural, one {schlägt} other {schlagen}} wahrscheinlich <strong>fehl</strong> (ONNX Runtime überschreitet bei sehr großen Eingaben seine 32-Bit-Tensorgrenze).',
    advice:
      'Gehen Sie zurück, um <strong>Kacheln</strong> einzuschalten (teilt jedes Bild in kleine Durchgänge und umgeht die Grenze) oder die <strong>Detektionsauflösung</strong> zu senken — oder führen Sie es trotzdem aus.',
    back: 'Zurück',
    run: 'Trotzdem ausführen',
  },
}
