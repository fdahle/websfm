// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Digitize 3D: lines and polygons drawn in two photos side by side (components/viewers/
// Digitize3dView.vue, composables/useDigitize3d.js).
export default {
  title: 'Digitize 3D',
  loading: 'Loading the photos…',
  noPhotos: 'No photo of this project is in the sparse model',
  kind: { line: 'Line', polygon: 'Polygon' },
  kindTip: {
    line: 'An open line: a ridge, a kerb, a crest',
    polygon: 'A closed outline: a roof, a building, a pit',
  },
  // What the next click does.
  do: {
    first: 'Click the first point of a new {kind, select, polygon {polygon} other {line}} in the left photo',
    next: 'Click the next point of “{name}” in the left photo',
    find: 'Now click point {n, number} in the right photo: it lies on the dashed line',
    nowhere: 'No other photo of the sparse model shows point {n, number}',
  },
  progress: '{n, number} of {all, plural, one {# point} other {# points}} in 3D',
  finish: 'Finish {kind, select, polygon {polygon} other {line}}',
  finishTip: 'Finish it: the next click in the left photo starts a new one',
  finishNone: 'Click the first point in the left photo first',
  left: 'Draw here',
  right: 'Find the same point',
  prev: 'Previous photo',
  nextPhoto: 'Next photo',
  pickPhoto: 'The photo to draw in',
  turn: 'Turn both photos by 90°',
  whole: 'Show the whole photo',
  // The point being found, magnified in a corner of the left photo.
  closeUp: 'Point {n, number} close up',
  closeUpTip: 'Click here to correct the point in the left photo',
  angle: '{deg, number, ::.}° apart',
  angleTip: 'How far apart the two photos look at this point: 10° to 40° fixes its depth well',
  other: 'Other photo',
  otherTip: 'Show the next of the {n, number} photos that see this point. A third photo makes it more accurate',
  otherNone: 'No other photo of the sparse model shows this point',
  otherNoPoint: 'Click a point in the left photo first',
  // Along the dashed line in the right photo.
  aim: 'Point {n, number} is on this line',
  nowhere:
    'No other photo of the sparse model shows this point, so it cannot get a 3D position. Click it in the left photo to remove it.',
  // In the right half, before the first click.
  how: {
    lead: 'Draw lines and outlines in 3D, straight from the photos',
    one: 'Click a point in the left photo, such as the end of a roof ridge.',
    two: 'A second photo opens here, turned the same way and zoomed to the place. Click the same point in it.',
    three: 'The point turns green: it now has a 3D position. Go on with the next one.',
  },
  point: {
    name: 'Point {n, number}',
    good: 'in 3D from {photos, plural, one {# photo} other {# photos}}, {rms, number, ::.0} px off. Drag it to correct it',
    show: 'Show it',
    remove: 'Remove point…',
  },
  // Why a point has no 3D position, or an uncertain one.
  why: {
    none: 'none of its photos is in the sparse model',
    one: 'not in 3D yet: click it in a second photo',
    oneAligned: 'only one of its photos is in the sparse model: click it in another one',
    failed: 'its marks do not meet: one of them is on something else. Drag it to the right place',
    angle:
      'uncertain, as its photos look from nearly the same direction ({deg, number, ::.0}° apart). Click it in another photo too',
    rms: 'uncertain, as its marks disagree by {px, number, ::.0} px. Zoom in and drag them onto the same spot',
  },
  lines: 'Lines',
  noLines: 'No lines yet',
  pickLine: 'Go on with “{name}”',
  removeLine: 'Remove this line…',
  lengthValue: '{v, number, ::.00} {unit}',
  modelUnits: 'model units',
  showIn3d: 'Show in the 3D view',
  export: 'Export…',
  exportTip: 'The lines as DXF, Shapefile, GeoPackage, GeoJSON or KML, with a height at every point',
  exportNone: 'No line has enough points in 3D yet: click each one in both photos',
}
