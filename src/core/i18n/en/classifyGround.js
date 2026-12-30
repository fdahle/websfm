// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Classify Points (components/modals/cloud/ClassifyGroundModal.vue) and the effects of
// its steps (core/stepEffects/classifyGround.js).
export default {
  title: 'Classify Points',
  run: 'Classify',
  name: '{name} ({classified, select, yes {classified} other {ground}})',
  source: {
    hint: 'Adds a new cloud with every point classified; this one is left untouched.',
    option: '{label}{classified, select, yes { · classified} other {}}{streamed, select, yes { · streamed} other {}}',
  },
  warn: {
    noScale:
      'This model has no real-world scale, so lengths in metres mean nothing yet. Georeference it or add scale bars first.',
    classified: 'This cloud is already classified. The new cloud replaces those classes.',
    imported:
      'An imported cloud is classified in its own coordinates: its z must point up, and its units are taken as metres.',
  },
  noScaleTitle: 'Needs a georeference or scale bars',
  step: { cloth: 'Drop the cloth', label: 'Label the points', buildings: 'Buildings', vegetation: 'Vegetation' },
  field: {
    rigidness: {
      label: 'Terrain',
      hint: 'How stiff the cloth is: steep ground needs a soft cloth.',
      steep: 'Steep slopes (soft cloth)',
      rolling: 'Rolling relief',
      flat: 'Flat (stiff cloth)',
    },
    clothResolution: { label: 'Cloth resolution', hint: 'Coarser spans wider roofs; finer follows steeper ground.' },
    slopeSmoothing: {
      label: 'Slope smoothing',
      hint: 'Spread the cloth onto continuous steep ground it settled below.',
    },
    classThreshold: { label: 'Ground tolerance', hint: 'Points this close to the cloth are ground.' },
    extent: {
      label: 'Extent',
      hint: 'The same area a DEM covers by default.',
      core: 'Dense core of the cloud',
      all: 'All points',
    },
    buildings: { label: 'Find buildings', hint: 'Roofs and walls large and high enough to be a building.' },
    minBuildingHeight: { label: 'Minimum height', hint: "Above the cloth, at the surface's highest point." },
    minBuildingArea: { label: 'Minimum area', hint: 'The surface of one roof or wall plane.' },
    vegetation: { label: 'Find vegetation', hint: 'Trees, shrubs and low plants, by their height above the cloth.' },
    lowVegetationMax: { label: 'Low up to', hint: 'Low vegetation reaches at most this far above the cloth.' },
    mediumVegetationMax: { label: 'Medium up to', hint: 'Medium vegetation up to this; higher is high vegetation.' },
  },
  effect: {
    noScale: 'Needs real-world scale: georeference the model or add scale bars first.',
    cloth:
      'A cloth of {res, number} m cells, {terrain, select, 1 {soft for steep slopes} 3 {stiff for flat ground} other {medium for rolling relief}}, ' +
      'settles onto the cloud seen from below{smooth, select, yes {; slope smoothing spreads it onto continuous steep ground} other {}}.{size}',
    sizeFits:
      " Over the cloud's {w, number} m × {h, number} m: about {cells, number} cloth cells" +
      '{tiles, select, yes {, in tiles; a tile that needs more than {cap, number} uses a coarser cloth.} other {.}}',
    sizeCoarse:
      " Over the cloud's {w, number} m × {h, number} m it would need {cells, number} cells, more than one cloth holds ({cap, number}): it is coarsened to {used, number} m.",
    label:
      'Points within {t, number} m of the cloth are ground, the rest above ground' +
      '{core, select, yes {; outside the dense core points stay unclassified} other {, over the whole cloud}}.',
    buildingsOff: 'Off: roofs and walls stay above ground, unclassified.',
    buildings:
      'Flat surfaces, roofs and walls, that reach {h, number} m above the cloth and cover {a, number} m² are buildings, ' +
      'with their edges{colour, select, yes {, unless they are green} other {}}; smaller ones (a car, a low wall) stay unclassified.',
    vegetationOff: 'Off: trees and shrubs stay above ground, unclassified.',
    vegetation:
      '{colour, select, yes {What is green, or } other {This cloud has no colour, so vegetation is found by its shape alone: }}' +
      'what scatters rather than forming a surface, is vegetation: low up to {low, number} m above the cloth, medium up to {medium, number} m, high above.',
  },
  short: {
    needsScale: 'needs scale',
    cloth: '{res, number} m cloth · {terrain, select, 1 {steep} 3 {flat} other {rolling}}',
    label: 'ground within {t, number} m',
    buildings: '≥ {h, number} m · ≥ {a, number} m²',
    vegetation: 'low ≤ {low, number} m · medium ≤ {medium, number} m',
  },
}
