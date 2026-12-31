// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Digitize 3D: lines and polygons marked in the photos (components/viewers/
// Digitize3dToolbox.vue, composables/useDigitize3d.js).
export default {
  title: 'Digitize 3D',
  close: 'Stop digitizing',
  newLine: '＋ New line',
  newLineTip: 'An open line: a ridge, a kerb, a crest',
  newPolygon: '＋ New polygon',
  newPolygonTip: 'A closed outline: a roof, a building, a pit',
  // What the next click in the photo does.
  click: {
    notAligned: 'This photo is not in the sparse model. Open an aligned one.',
    newLine: 'Click the first vertex of a new {kind, select, polygon {polygon} other {line}}',
    newVertex: 'Click the next vertex of “{name}”',
    mark: 'Click vertex {n, number} of “{name}” in this photo',
    move: 'Click where vertex {n, number} of “{name}” is, to move its mark',
  },
  lines: 'Lines ({n, number})',
  vertices: 'Vertices of “{name}”',
  pickLine: 'Draw on “{name}”',
  removeLine: 'Remove this line…',
  removeVertex: 'Remove this vertex…',
  selectVertex: 'Mark this vertex in the photo in front',
  noLines: 'No lines yet.',
  vertex: {
    photos: '{n, plural, one {# photo} other {# photos}}',
    solved: '{n, plural, one {# photo} other {# photos}} · {rms, number, ::.0} px',
    here: 'Marked in this photo',
    notHere: 'Not marked in this photo',
  },
  // Why a vertex has no 3D position, or an uncertain one.
  why: {
    none: 'None of its photos is in the sparse model',
    one: 'Mark it in a second photo to give it a 3D position',
    oneAligned: 'Only one of its photos is in the sparse model: mark it in another aligned photo',
    failed: 'The marks do not meet in front of the photos: one of them is on another feature',
    angle:
      'Uncertain: its photos look from nearly the same direction ({deg, number, ::.0}° apart). Mark it in one further away',
    rms: 'Uncertain: its marks disagree by {px, number, ::.0} px. Check that all of them are on the same feature',
  },
  next: 'Next photo',
  nextTip: 'Open {name}, which should show vertex {n, number} from a good angle',
  nextNone: 'No other aligned photo shows this vertex',
  nextNoVertex: 'Click a vertex first',
  length: 'Length',
  perimeter: 'Perimeter',
  lengthValue: '{v, number, ::.00} {unit}',
  modelUnits: 'model units',
  closed: 'Closed',
  closedTip: 'Join the last vertex to the first: a polygon instead of a line',
  showIn3d: 'Show in the 3D view',
  export: 'Export…',
  exportTip: 'The lines as DXF, Shapefile, GeoPackage, GeoJSON or KML, with a height at every vertex',
  exportNone: 'No line has vertices with a 3D position yet: mark them in a second photo',
}
