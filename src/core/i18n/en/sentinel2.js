// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Find GCPs ▸ Sentinel-2… (components/modals/georef/Sentinel2Modal.vue).
export default {
  title: 'Sentinel-2 Reference',
  intro:
    'Fetch a Sentinel-2 image of the search area as a reference orthophoto: 10 m true colour from the Copernicus ' +
    'programme, free and open, read straight from AWS Open Data.',
  noArea:
    'Nothing says where the photos are: no GPS positions, footprints, georeferenced orthophoto or search area. ' +
    'Mark the area on a map, choose a Search area in Find GCPs, or compute the photos’ footprints first.',
  area: {
    group: 'Area',
    finding: 'Finding the search area…',
    mark: 'Mark on a map…',
    change: 'Mark another area on a map…',
    line:
      'Around {kind, select, manual {the polygons of “{name}”} ortho {the georeferenced orthophoto} footprints ' +
      '{the photos’ footprints} other {the photos’ GPS positions}}: {width, number, ::.#} × {height, number, ::.#} km, ' +
      'centred on {lat, number, ::.0000}° {ns, select, s {S} other {N}}, {lon, number, ::.0000}° ' +
      '{ew, select, w {W} other {E}}, with a margin of a quarter.',
    tooWide:
      'With its margin the area is {across, number, integer} km across, and a fetch reads at most ' +
      '{max, number, integer} km. Mark a smaller area on a map, or choose a smaller Search area in Find GCPs.',
  },
  scenes: {
    group: 'Scenes',
    asking: 'Asking the catalogue…',
    found:
      '{n, plural, one {# scene} other {# scenes}}, best first: covering the whole area, then the least cloud. ' +
      'Click one to choose it.',
    noneFiltered:
      'No scene with less than {maxCloud, number} % cloud{dated, select, yes { between these dates} other {}}. ' +
      'The area has scenes with more cloud or from other dates: raise Max cloud or widen the dates.',
    noneAnywhere:
      'The catalogue holds no Sentinel-2 scene of this area at any date. Sentinel-2 images land and coastal ' +
      'waters, not the open sea: check that the area above is where the photos are, or mark it on a map.',
    partial: 'This scene covers {share} of the area: the rest of the window will be empty.',
  },
  field: { maxCloud: 'Max cloud', from: 'From', to: 'To' },
  percent: '{v, number} %',
  column: { date: 'Date', tile: 'Tile', cloud: 'Cloud', snow: 'Snow & ice', covers: 'Covers area' },
  preview: {
    alt: 'Sentinel-2 tile {tile} on {date}',
    none: 'No preview',
    caption: 'Tile {tile}, {date}. The box is what will be read.',
  },
  reading: 'Reading the red, green and blue bands of {date} over the area…',
  note:
    'The image is stretched from its own reflectances, so snow and ice keep their texture, and its σ XY is set to ' +
    '{sigma, number} m. Contains modified Copernicus Sentinel data.',
  search: '{again, select, yes {Search again} other {Search scenes}}',
  fetch: 'Fetch {date}',
  disabled: {
    noArea: 'Nothing says where the photos are: see the note above',
    tooWide: 'The area is wider than a fetch can read: mark a smaller one on a map',
    busy: 'Wait for the search or download to finish',
    finding: 'Wait until the search area is found',
    choose: 'Choose a scene in the list first',
  },
}
