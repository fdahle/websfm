// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Dichte Punktwolke erstellen (components/modals/pipeline/DenseModal.vue) und die Wirkung
// ihrer Schritte (core/stepEffects/dense.js).
export default {
  title: 'Dichte Punktwolke erstellen',
  run: 'Dichte Punktwolke erstellen',
  preset: {
    low: { label: 'Leicht', blurb: 'Jedes 4. Pixel · ~1/16 der Punkte, schnell' },
    medium: { label: 'Mittel', blurb: 'Jedes 2. Pixel · ~¼ der Punkte' },
    high: { label: 'Voll', blurb: 'Jedes Pixel · am dichtesten · Standard' },
  },
  step: {
    sample: 'Tiefenkarten abtasten',
    agree: 'Übereinstimmung der Tiefenkarten',
    gates: 'Geometrische Schranken',
    isolated: 'Isolierte Punkte entfernen',
  },
  field: {
    step: {
      label: 'Punktdichte (Abtastschritt)',
      short: 'Punktdichte',
      hint: 'Ein Punkt alle N Pixel. 1 = am dichtesten (größte Wolke); höher = ausgedünnt.',
    },
    auto: {
      label: 'Automatische Schwellen',
      recommended: '(empfohlen)',
      hint: 'Mindestansichten aus der Bildzahl, die Standard-Kostenschranke. Ausschalten, um sie von Hand zu setzen.',
    },
    minViews: {
      label: 'Min. übereinstimmende Ansichten',
      hint: 'Ein Punkt bleibt nur, wenn so viele andere Tiefenkarten ihn bestätigen. Höher = sauberer, dünner.',
    },
    depthTolPct: {
      label: 'Toleranz der Tiefenübereinstimmung',
      hint: 'Wie genau eine reprojizierte Tiefe passen muss, um als Übereinstimmung zu zählen.',
    },
    maxCost: {
      label: 'Max. Matching-Kosten',
      hint: 'Pixel verwerfen, deren PatchMatch-Kosten darüber liegen (0 = perfekt … 2 = keine). Niedriger = strenger.',
    },
    position: {
      label: 'Punktposition',
      hint: 'Wo ein behaltener Punkt auf seinem Sehstrahl liegt.',
      auto: 'Auto (nach Szenentyp)',
      mean: 'Mittel der übereinstimmenden Ansichten',
      own: 'Eigene Tiefenkarte',
    },
    minTriAngleDeg: {
      label: 'Min. Schnittwinkel',
      hint: 'Punkte verwerfen, deren übereinstimmende Ansichten fast parallel sind (Himmel, ferner Dunst). 0 schaltet ab.',
    },
    maxIncidenceDeg: {
      label: 'Max. Einfallswinkel zur Fläche',
      hint: 'Streifend gesehene Punkte verwerfen (dünne Vegetation, Silhouetten). 0 oder 90 schaltet ab.',
    },
    removeIsolated: {
      label: 'Isolierte Punkte entfernen',
      hint: 'Einzelne, schwach gestützte Zellen mit zu wenigen Nachbarn verwerfen (Outlier der Fusion).',
    },
  },
  effect: {
    sample: {
      noMaps: 'Erst Tiefenkarten berechnen: die dichte Punktwolke wird aus ihnen fusioniert.',
      every:
        'Jedes Pixel {maps, plural, one {der # Tiefenkarte} other {der # Tiefenkarten}} ist ein Kandidatenpunkt: die dichteste Wolke.',
      step:
        'Jedes {step, number}. Pixel {maps, plural, one {der # Tiefenkarte} other {der # Tiefenkarten}}, ' +
        'quer und längs, ist ein Kandidatenpunkt (etwa 1 von {area, number}).',
    },
    views: '{n, plural, one {# andere Tiefenkarte} other {# andere Tiefenkarten}}',
    viewsAutoNoMaps: '2 andere Tiefenkarten (1, wenn es nur zwei gibt)',
    agree:
      'Ein Punkt bleibt, wo mindestens {views} dieselbe Fläche innerhalb von {tol, number} % seiner Tiefe zeigen, ' +
      'aus Pixeln mit Matching-Kosten von höchstens {cost, number}{auto, select, yes { (Auto)} other {}}. {position}',
    position: {
      mean: 'Jeder Punkt liegt in der mittleren Tiefe seiner eigenen und der übereinstimmenden Karten, was ihr Rauschen ausgleicht{why}.',
      own: 'Jeder Punkt behält die Tiefe seiner eigenen Tiefenkarte{why}.',
      why: ' (Auto, {scene, select, object {Objektaufnahme} other {Luftbild- / Kartierungsprojekt}})',
    },
    tri: 'Punkte, deren übereinstimmende Ansichten weniger als {deg, number}° auseinanderliegen, werden verworfen',
    inc: 'Punkte, die mehr als {deg, number}° schräg zur Flächennormale gesehen werden',
    gates: {
      both: '{tri}, ebenso {inc}.',
      tri: '{tri}; keine Schranke für den Einfallswinkel.',
      inc: 'Keine Schranke für den Schnittwinkel; {inc} werden verworfen.',
      off: 'Aus: weder Schnitt- noch Einfallswinkel verwirft einen Punkt.',
    },
    isolated: {
      on: 'Einzelne Punkte mit zu wenigen Nachbarn, Reste der Fusion, werden entfernt.',
      off: 'Aus: einzelne Punkte bleiben in der Wolke.',
    },
  },
  short: {
    noMaps: 'keine Tiefenkarten',
    every: 'jedes Pixel',
    step: 'jedes {step, number}. Pixel',
    agree:
      '≥ {n, plural, one {# Ansicht} other {# Ansichten}} · {tol, number} % · {mean, select, yes {Mittel} other {eigene Tiefe}}',
    tri: '≥ {deg, number}° auseinander',
    inc: '≤ {deg, number}° Einfall',
    isolated: 'Einzelpunkte raus',
  },
}
