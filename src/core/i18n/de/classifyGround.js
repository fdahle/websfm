// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Punkte klassifizieren (components/modals/cloud/ClassifyGroundModal.vue) und die Wirkung
// seiner Schritte (core/stepEffects/classifyGround.js).
export default {
  title: 'Punkte klassifizieren',
  run: 'Klassifizieren',
  name: '{name} ({classified, select, yes {klassifiziert} other {Boden}})',
  source: {
    hint: 'Fügt eine neue Punktwolke mit klassifizierten Punkten hinzu; diese bleibt unverändert.',
    option:
      '{label}{classified, select, yes { · klassifiziert} other {}}{streamed, select, yes { · gestreamt} other {}}',
  },
  warn: {
    noScale:
      'Dieses Modell hat keinen realen Maßstab, Längen in Metern bedeuten also noch nichts. Georeferenzieren Sie es oder fügen Sie zuerst Maßstäbe hinzu.',
    classified: 'Diese Punktwolke ist schon klassifiziert. Die neue Punktwolke ersetzt diese Klassen.',
    imported:
      'Eine importierte Punktwolke wird in ihren eigenen Koordinaten klassifiziert: Ihre z-Achse muss nach oben zeigen, und ihre Einheiten gelten als Meter.',
  },
  noScaleTitle: 'Braucht eine Georeferenz oder Maßstäbe',
  step: {
    cloth: 'Das Tuch absenken',
    label: 'Die Punkte beschriften',
    buildings: 'Gebäude',
    vegetation: 'Vegetation',
  },
  field: {
    rigidness: {
      label: 'Gelände',
      hint: 'Wie steif das Tuch ist: Steiles Gelände braucht ein weiches Tuch.',
      steep: 'Steile Hänge (weiches Tuch)',
      rolling: 'Hügelig',
      flat: 'Flach (steifes Tuch)',
    },
    clothResolution: {
      label: 'Tuchauflösung',
      hint: 'Gröber überspannt breitere Dächer; feiner folgt steilerem Gelände.',
    },
    slopeSmoothing: {
      label: 'Hangglättung',
      hint: 'Das Tuch auf zusammenhängendes steiles Gelände ausbreiten, unter dem es sich gesetzt hat.',
    },
    classThreshold: { label: 'Bodentoleranz', hint: 'So nahe am Tuch liegende Punkte sind Boden.' },
    extent: {
      label: 'Ausdehnung',
      hint: 'Dieselbe Fläche, die ein DEM standardmäßig abdeckt.',
      core: 'Dichter Kern der Punktwolke',
      all: 'Alle Punkte',
    },
    buildings: { label: 'Gebäude finden', hint: 'Dächer und Wände, groß und hoch genug für ein Gebäude.' },
    minBuildingHeight: { label: 'Mindesthöhe', hint: 'Über dem Tuch, am höchsten Punkt der Fläche.' },
    minBuildingArea: { label: 'Mindestfläche', hint: 'Die Fläche einer Dach- oder Wandebene.' },
    vegetation: {
      label: 'Vegetation finden',
      hint: 'Bäume, Sträucher und niedrige Pflanzen, nach ihrer Höhe über dem Tuch.',
    },
    lowVegetationMax: { label: 'Niedrig bis', hint: 'Niedrige Vegetation reicht höchstens so weit über das Tuch.' },
    mediumVegetationMax: {
      label: 'Mittel bis',
      hint: 'Mittlere Vegetation bis hierhin; höher ist hohe Vegetation.',
    },
  },
  effect: {
    noScale: 'Braucht einen realen Maßstab: Georeferenzieren Sie das Modell oder fügen Sie zuerst Maßstäbe hinzu.',
    cloth:
      'Ein Tuch mit {res, number} m großen Zellen, {terrain, select, 1 {weich für steile Hänge} 3 {steif für flaches Gelände} other {mittel für hügeliges Gelände}}, ' +
      'legt sich von unten gesehen auf die Punktwolke{smooth, select, yes {; die Hangglättung breitet es auf zusammenhängendes steiles Gelände aus} other {}}.{size}',
    sizeFits:
      ' Über {w, number} m × {h, number} m der Punktwolke: etwa {cells, number} Tuchzellen' +
      '{tiles, select, yes {, in Kacheln; eine Kachel, die mehr als {cap, number} braucht, nutzt ein gröberes Tuch.} other {.}}',
    sizeCoarse:
      ' Über {w, number} m × {h, number} m der Punktwolke bräuchte es {cells, number} Zellen, mehr als ein Tuch fasst ({cap, number}): Es wird auf {used, number} m vergröbert.',
    label:
      'Punkte bis {t, number} m vom Tuch sind Boden, der Rest liegt über dem Boden' +
      '{core, select, yes {; außerhalb des dichten Kerns bleiben Punkte unklassifiziert} other {, über die ganze Punktwolke}}.',
    buildingsOff: 'Aus: Dächer und Wände bleiben über dem Boden, unklassifiziert.',
    buildings:
      'Ebene Flächen, Dächer und Wände, die {h, number} m über das Tuch reichen und {a, number} m² bedecken, sind Gebäude, ' +
      'samt ihren Kanten{colour, select, yes {, außer sie sind grün} other {}}; kleinere (ein Auto, eine niedrige Mauer) bleiben unklassifiziert.',
    vegetationOff: 'Aus: Bäume und Sträucher bleiben über dem Boden, unklassifiziert.',
    vegetation:
      '{colour, select, yes {Was grün ist oder} other {Diese Punktwolke hat keine Farben, daher wird Vegetation allein an ihrer Form erkannt: Was}}' +
      ' streut, statt eine Fläche zu bilden, ist Vegetation: niedrig bis {low, number} m über dem Tuch, mittel bis {medium, number} m, hoch darüber.',
  },
  short: {
    needsScale: 'braucht Maßstab',
    cloth: '{res, number}-m-Tuch · {terrain, select, 1 {steil} 3 {flach} other {hügelig}}',
    label: 'Boden bis {t, number} m',
    buildings: '≥ {h, number} m · ≥ {a, number} m²',
    vegetation: 'niedrig ≤ {low, number} m · mittel ≤ {medium, number} m',
  },
}
