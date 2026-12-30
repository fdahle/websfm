// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Find GCPs ▸ Mark on a map… (components/modals/georef/SearchAreaMapModal.vue).
export default {
  open: 'Mark on a map…',
  title: 'Mark the Search Area',
  intro:
    'Show where the photos are: find the place, then click two opposite corners of the area on the map. The box ' +
    'becomes a polygon layer in Reference Data, the search area of Find GCPs and Sentinel-2.',
  find: {
    label: 'Place or coordinates',
    placeholder: 'A place, or latitude, longitude (52.0116, 4.3571)',
    go: 'Find',
    asking: 'Searching OpenStreetMap…',
    none: 'No place called “{query}” found. Try a nearby town, or type coordinates.',
    failed: 'The place search failed: {why}. Type coordinates instead, or move the map by hand.',
    busy: 'Wait for the search to finish',
    empty: 'Type a place or coordinates first',
  },
  basemap: { satellite: 'Satellite', map: 'Map' },
  box:
    'Box: {width, number, ::.#} × {height, number, ::.#} km, centred on {lat, number, ::.0000}° ' +
    '{ns, select, s {S} other {N}}, {lon, number, ::.0000}° {ew, select, w {W} other {E}}. Click two corners to ' +
    'draw it again.',
  drawHint: 'Click one corner of the area, then the opposite one. Drag to move the map.',
  note:
    'Coordinates go straight to a box around them. A place name is looked up only when you press Find, and is sent ' +
    'to OpenStreetMap: {attribution}.',
  use: 'Use this area',
  disabled: { noBox: 'Draw a box on the map first' },
}
