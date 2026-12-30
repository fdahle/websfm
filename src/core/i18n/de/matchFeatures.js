// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Features matchen (components/modals/pipeline/MatchFeaturesModal.vue), die Wirkung
// seiner Schritte (core/stepEffects/match.js) und die Gründe des Teilmengen-Filters
// (core/features/matchPlan.js).
export default {
  title: 'Features matchen',
  run: 'Matching ausführen',
  preset: {
    low: { label: 'Großzügig', blurb: 'Mehr Matches, lockerere Prüfung' },
    medium: { label: 'Ausgewogen', blurb: 'Standard-Ratio und -Inlier-Schwellen' },
    high: { label: 'Streng', blurb: 'Weniger Matches mit hoher Sicherheit' },
  },
  selection:
    'Nur Paare mit {n, plural, one {dem # ausgewählten Bild} other {einem der # ausgewählten Bilder}}, gematcht mit jedem anderen Bild, das die Paarbildung unten zulässt.',
  step: {
    pairs: 'Bildpaare wählen',
    descriptors: 'Deskriptoren matchen',
    verify: 'Geometrie prüfen',
    accept: 'Paar annehmen',
    repair: 'Geteilten Graphen reparieren',
  },
  strategy: {
    label: 'Paarbildung',
    hint: 'Vollständig matcht alle Paare. Sequenziell nutzt ein Nachbarfenster in Aufnahmereihenfolge und braucht kein GPS. Ähnliche Bilder paart jedes Bild mit den Bildern, die ihm am ähnlichsten sehen, für große Sätze ohne Positionen. Vorauswahl dünnt Paare nach Kameraposition oder Footprint-Überlappung aus (EXIF-GPS, importierte Posen oder Footprints).',
    exhaustive: 'Vollständig',
    sequential: 'Sequenziell',
    retrieval: 'Ähnliche Bilder',
    preselect: 'Vorauswahl',
    preselectReason:
      'Braucht Kamerapositionen (EXIF-GPS oder importierte Posen) oder Footprints auf mindestens zwei Bildern',
    useRecommended: 'Empfehlung nutzen: {label}',
    recommended: '✓ Für diesen Datensatz empfohlen',
  },
  preselect: {
    label: 'Vorauswahl nach',
    hint: 'Kameraposition behält die nächsten Kameras jedes Bildes (EXIF-GPS oder importierte Posen). Footprint-Überlappung behält Paare, deren Footprints Boden teilen (braucht Footprints) — besser, wenn Ansichten zusammenlaufen oder in verschiedene Richtungen zeigen.',
    position: 'Kameraposition',
    positionReason: 'Braucht Kamerapositionen: EXIF-GPS oder importierte Posen',
    footprint: 'Footprint-Überlappung',
    footprintReason: 'Braucht Footprints (Werkzeuge ▸ Modell ▸ Footprints aus Posen)',
  },
  field: {
    sequentialOverlap: {
      label: 'Folgende Bilder',
      hint: 'Jedes Bild mit so vielen folgenden Bildern in Aufnahmereihenfolge matchen. Zehn ist ein guter Start für einen Umlauf und viel dichter als nur benachbarte Bilder.',
    },
    sequentialLoopClosure: {
      label: 'Aufnahmeschleife schließen',
      hint: 'Bei einem vollständigen Umlauf auch die letzten Bilder mit den ersten matchen, damit sich der Match-Graph um das Objekt schließt.',
    },
    sequentialRevisits: {
      label: 'Wiederholte Überflüge finden',
      hint: 'Jedes Bild auch mit den wenigen Bildern matchen, die ihm am ähnlichsten sehen, wo immer sie in der Folge liegen, damit ein zweiter Durchgang über dieselbe Stelle an den ersten anschließt.',
    },
    retrievalNeighbors: {
      label: 'Ähnliche Bilder je Bild',
      hint: 'Jedes Bild mit so vielen der Bilder matchen, die ihm am ähnlichsten sehen. Erhöhen bei viel Überlappung zwischen den Fotos, senken, um weniger Paare zu matchen.',
    },
    maxNeighbors: {
      label: 'Nachbarn je Bild',
      hint: 'Jedes Bild mit seinen N nächsten nach Kameraposition matchen. Braucht EXIF-GPS oder importierte Posen.',
    },
    minOverlap: {
      label: 'Mindestüberlappung %',
      hint: 'Ein Paar behalten, wenn der kleinere Footprint mindestens so viel seiner Fläche mit dem anderen teilt. Braucht Bild-Footprints.',
    },
    onlyNewPairs: {
      label: 'Nur neue Paare matchen',
      hint: 'Paare, die schon ein Ergebnis haben, behalten es, und nur die übrigen werden gematcht: für Fotos, die seit dem letzten Lauf hinzukamen. Aus matcht jedes Paar neu, wie die Einstellungen oben sagen.',
    },
    matcher: {
      label: 'Matcher',
      hintLightglue:
        'Gelernter gemeinsamer Matcher für Bilder, die alle mit einem Detektor detektiert sind (SIFT, ALIKED, DISK oder SuperPoint). Er matcht die stärksten Keypoints jedes Bildes und liefert daher bei einem Block, den Brute-Force ausrichtet, weniger Verknüpfungspunkte: für Paare, die Brute-Force nicht verbindet.',
      hintBruteforce:
        'Deskriptor-Matching nach nächstem Nachbarn mit dem Ratio-Test nach Lowe. Funktioniert mit jedem Detektor.',
      bruteforce: 'Brute-Force + RANSAC',
      lightglue: 'LightGlue (gelernt)',
      hintFlexglue:
        'Gelernter Matcher, der neben den Keypoints die ganzen Fotos vergleicht: findet bei schwierigen Paaren (sich wiederholende Strukturen, starke Blickwechsel) mehr Matches, mit jedem Detektor, bei etwa einer Sekunde je Paar auf der GPU. Für Blöcke, die die anderen in Stücke zerfallen lassen.',
      flexglue: 'FlexGlue (gelernt)',
      noWebgpu: 'FlexGlue läuft nur mit WebGPU: Nutzen Sie Chrome oder Edge auf einem Rechner mit GPU',
    },
    fgDepth: {
      label: 'FlexGlue-Tiefe',
      full: 'Voll',
      fast: 'Schnell',
      hint: 'Voll rechnet alle neun Schichten des Matchers, Schnell fünf: ein Drittel schneller, mit einigen Prozent weniger richtigen Matches.',
    },
    ratioThreshold: {
      label: 'Ratio-Schwelle',
      hint: 'Ratio-Test nach Lowe. Kleiner = weniger, aber verlässlichere Matches.',
    },
    density: {
      label: 'Matching-Dichte',
      hintFull:
        'Matcht jeden detektierten Keypoint in Homographie-geführten Kacheln. Langsamer — am besten mit GPU und Detektion in Kacheln.',
      hintFast: 'Matcht nur die stärksten Keypoints je Bild (die Attention von LightGlue ist O(N²)).',
      fast: 'Schnell (stärkste {n, number})',
      fastAll: 'Schnell (alle — ohne Limit)',
      full: 'Voll (in Kacheln — alle Keypoints)',
    },
    lgTileBudget: {
      label: 'Keypoints je Kachel',
      hint: 'Attention-Budget je Kachel. Höher = dichtere Matches je Kachel, langsamer.',
    },
    lgMaxKeypoints: {
      label: 'Keypoints je Bild',
      hint: 'Die stärksten Keypoints je Bild werden gematcht. Die Laufzeit wächst mit dem Quadrat dieses Werts; 0 = kein Limit.',
      fallbackLabel: 'Ersatz-Keypoints je Bild',
      fallbackHint:
        'Nur genutzt, wenn die grobe Ausrichtung für ein Paar scheitert: Es wird dann ungeführt mit so vielen stärksten Keypoints gematcht.',
    },
    crossCheck: {
      label: 'Kreuzprüfung (gegenseitige NN)',
      hint: 'Behält nur gegenseitige nächste Nachbarn. Langsamer, aber genauer.',
    },
    filterStationary: {
      label: 'Ortsfeste Punkte ignorieren',
      hint: 'Verwirft Matches, die in beiden Bildern am selben Pixel bleiben — Fiducials, Bildränder, Datenstreifen, Réseaukreuze, Scannerstaub. Für Film- und Satellitenscans; ein echter Szenenpunkt bewegt sich mit der Basis.',
    },
    subsetGate: {
      label: 'Teilmengen-Filter (schneller Vortest)',
      hint: 'Zuerst eine kleine, räumlich gleichmäßige Teilmenge matchen; das volle Matching für Paare überspringen, die sich klar nicht überlappen.',
      notUsed: 'In diesem Lauf nicht genutzt',
    },
    subsetGateSize: { label: 'Teilmengengröße' },
    subsetGateThreshold: { label: 'Min. Teilmengen-Matches' },
    geometricVerification: {
      label: 'RANSAC-Prüfung',
      hint: 'Outlier mit der Fundamentalmatrix filtern. Dringend empfohlen.',
    },
    verifier: {
      ransac: 'RANSAC',
      magsac: 'MAGSAC++',
      label: 'Schätzer',
      hintMagsac:
        'Bewertet jedes Modell mit einem über Rauschniveaus gemittelten Verlust und verfeinert es mit gewichteten kleinsten Quadraten.',
      hintRansac: 'Bewertet jedes Modell nach seiner Inlier-Zahl und passt es neu an die Inlier an.',
    },
    ransacThreshPx: {
      label: 'RANSAC-Schwelle',
      unit: 'Detektions-px',
      hint: 'Schwelle der Sampson-Distanz für die Inlier-Einstufung. In der Detektionsauflösung gemessen, skaliert also bei verkleinerten Bildern von selbst.',
    },
    maxIters: { label: 'RANSAC-Iterationen' },
    minMatches: {
      label: 'Min. Matches je Paar',
      hintVerify: 'Annahmeschwelle: Paare, deren geprüfte Matches darunter liegen, werden nicht angenommen.',
      hintRaw: 'Senkt ohne Prüfung nur die Überspringschwelle; über {floor, number} hinaus wirkt eine Erhöhung nicht.',
    },
    minInlierRatio: {
      label: 'Min. Inlier-Anteil',
      hint: 'Paare verwerfen, deren Anteil geprüfter an vorläufigen Matches darunter liegt — beseitigt falsche Matches auf sich wiederholenden Strukturen.',
    },
    repairSplits: {
      label: 'Geteilten Graphen reparieren',
      hint: 'Die vielversprechendsten Paare zwischen den Teilen erneut matchen, mit lockereren Schwellen.',
    },
    gapRedetect: {
      label: 'Lücken in voller Größe neu detektieren',
      hint: 'Die Bilder noch getrennter Teile in voller Größe neu detektieren, mit ihren Partnern, und ihre Paare erneut matchen.',
    },
    turnSearch: {
      label: 'Gedrehte Fotos finden',
      hint: 'Fotos noch getrennter Teile finden, die gegenüber dem Hauptblock gedreht sind, und sie gedreht neu detektieren (nur gelernte Features).',
    },
  },
  warn: {
    capBites:
      'Die Detektion hat bis zu {max, number} Keypoints gespeichert — nur die stärksten {cap, number} werden gematcht. Wechseln Sie zur Dichte <strong>Voll</strong>, um alle zu nutzen.',
    minMatches:
      'Eine hohe Mindestzahl an Matches kann den Match-Graphen bei Datensätzen mit wenig Überlappung zerreißen. Paare über der Schwelle für schwache Paare bleiben als <strong>PnP-Registrierungsbrücken</strong>, aber 15 wird empfohlen, wenn Sie keinen besonderen Grund für mehr haben.',
  },
  gate: {
    lightglue: 'LightGlue matcht jedes Paar vollständig.',
    flexglue:
      'FlexGlue matcht jedes Paar vollständig: Es ist für die schwierigen Paare gemacht, die ein schneller Blick abweisen würde.',
    sequential:
      'Nicht genutzt mit sequenzieller Paarbildung: Die Aufnahmereihenfolge hat überlappende Paare schon gewählt, und ein falsches Veto würde die Kette brechen.',
    preselect: 'Nicht genutzt mit Vorauswahl: Kamerapositionen oder Footprints haben überlappende Paare schon gewählt.',
    retrieval:
      'Nicht genutzt mit Ähnliche Bilder: Die Bildähnlichkeit hat die wahrscheinlich überlappenden Paare schon gewählt.',
    few: 'Nicht genutzt für {n, plural, one {# Paar} other {# Paare}} (weniger als {min, number}): Sie vollständig zu matchen ist günstig.',
  },
  effect: {
    needTwo: 'Braucht mindestens 2 Bilder mit Keypoints.',
    footprint: '{n, number} Bilder: Paare, deren Footprints sich genug überlappen, von {all, number} möglichen.',
    pairs: '{n, number} Bilder → {exact, select, yes {} other {höchstens }}{count, number} Paare{share}.{kept}',
    share: ' ({pct, number} % aller {all, number})',
    kept: ' {line}',
    selection: {
      none: 'Keines der ausgewählten Bilder hat Keypoints: Detektieren Sie sie zuerst.',
      all: '{k, plural, one {# ausgewähltes Bild} other {# ausgewählte Bilder}} mit jedem anderen Bild: {pairs, plural, one {# Paar} other {# Paare}}.',
      chosen:
        '{k, plural, one {# ausgewähltes Bild} other {# ausgewählte Bilder}}: von den Paaren, die {chooser, select, sequential {die Aufnahmereihenfolge} retrieval {die Bildähnlichkeit} other {die Vorauswahl}} wählt, die mit einem davon.',
    },
    onlyNew: {
      keep: '{n, plural, one {Das # schon gematchte Paar behält sein} other {Die # schon gematchten Paare behalten ihr}} Ergebnis; nur die übrigen werden gematcht{added}.',
      again:
        '{n, plural, one {Das # schon gematchte Paar wird} other {Die # schon gematchten Paare werden}} erneut gematcht{added}.',
      added: ' ({n, plural, one {# Bild} other {# Bilder}} noch in keinem Paar)',
    },
    bruteforce:
      'Jeder Keypoint wird mit seinem nächsten Deskriptor im anderen Bild gepaart, wenn dieser klar näher liegt als der zweitbeste (Ratio {ratio, number}){mutual, select, yes {, und nur, wenn die Wahl gegenseitig ist} other {}}.',
    lgFull:
      'LightGlue matcht zuerst eine grobe Stichprobe, um die Bilder auszurichten, und dann jeden Keypoint in ausgerichteten Kacheln.',
    lgFast: 'LightGlue matcht die stärksten {n, number} je Bild in einem Durchgang.',
    lgFastAll: 'LightGlue matcht die stärksten Keypoints (alle) je Bild in einem Durchgang.',
    flexglue:
      'FlexGlue ({depth, select, fast {Schnell, 5 Schichten} other {Voll, 9 Schichten}}) vergleicht jedes Fotopaar als Ganzes und matcht bis zu {n, number} über das Bild verteilte Keypoints je Foto{known, select, yes {: {unit, select, min {etwa {v, number} min} h {etwa {v, number} h} other {unter einer Minute}} auf einer GPU der Mittelklasse} other {}}.',
    verify: {
      on: 'Matches, die nicht zu einer Epipolargeometrie passen (auf {px, number} px in der Detektionsauflösung), werden verworfen.',
      off: 'Aus — jeder vorläufige Match bleibt, auch die falschen.',
    },
    accept: {
      on: 'Ein Paar bleibt mit mindestens {min, number} geprüften Matches und mindestens {pct, number} % seiner vorläufigen Matches ({override, number}+ geprüfte Matches genügen unabhängig vom Anteil).',
      off: 'Ohne Prüfung bleibt ein Paar mit mindestens {floor, number} vorläufigen Matches.',
    },
    repair: {
      off: 'Aus: Ein Block, den das Matching in Teilen lässt, bleibt in Teilen, und SfM kann sie nur getrennt platzieren.',
      on:
        'Lässt das Matching den Block in Teilen, oder hängt ein Teil nur an wenigen schwachen Paaren, werden bis zu {per, number} Paare zwischen jedem Teil ' +
        'und dem Hauptblock ({max, number} insgesamt) mit lockereren Schwellen erneut gematcht; F-RANSAC prüft sie weiterhin. {gap}{turn}',
      gapOff: 'Noch getrennte Teile behalten dann die Features, mit denen sie detektiert wurden.',
      gapLightglue:
        'Mit LightGlue behalten noch getrennte Teile ihre Features: Nur das Brute-Force-Matching detektiert sie neu.',
      gapSelection:
        'Ein Lauf auf einer Auswahl detektiert seine Bilder nie neu: Noch getrennte Teile behalten ihre Features.',
      gapNone:
        'Jedes Bild wurde in voller Größe oder mit einem gelernten Detektor detektiert: Nichts neu zu detektieren.',
      gap:
        'Noch getrennte Teile werden dann in voller Größe neu detektiert ({n, plural, one {# Bild wurde} other {# Bilder wurden}} mit ' +
        '{scale, number, ::.00}× von bis zu {native, number} px detektiert), mit etwa {pct, number} % so vielen Bildern des Hauptblocks, und ihre Paare erneut gematcht.',
      turnOff: ' Fotos, die gegenüber dem Hauptblock gedreht sind (Flüge in Gegenrichtung), bleiben getrennt.',
      turnOn:
        ' Teile mit Fotos, die gegenüber dem Hauptblock gedreht sind (Flüge in Gegenrichtung), werden mit einem kleinen SIFT-Blick gefunden, und diese Fotos gedreht neu detektiert und erneut gematcht.',
    },
  },
  short: {
    needTwo: '2 Bilder nötig',
    selection: 'Auswahl',
    footprint: 'Footprint-Paare',
    pairs: '{exact, select, yes {} other {≤ }}{count, number} Paare',
    bruteforce: 'Ratio {ratio, number}{mutual, select, yes { · gegenseitig} other {}}',
    lgTiled: 'LightGlue · Kacheln',
    lgCap: 'LightGlue · ≤ {n, number}',
    lgAll: 'LightGlue · alle',
    flexglue:
      'FlexGlue · {depth, select, fast {Schnell} other {Voll}}{known, select, yes { · {unit, select, min {~{v, number} min} h {~{v, number} h} other {< 1 min}}} other {}}',
    ransac: 'RANSAC {px, number} px',
    bridge: 'Brückenpaare',
    bridgeTurned: 'Brücken · gedrehte Fotos',
    bridgeRedetect: 'Brücken · neu detektiert',
    accept: '≥ {min, number} · {pct, number} %',
    acceptRaw: '≥ {floor, number} vorläufige',
  },
}
