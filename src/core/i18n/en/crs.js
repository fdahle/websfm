// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The coordinate system picker (components/controls/CrsPicker.vue) and why a CRS
// cannot be used (core/crs.js).
export default {
  aria: 'Coordinate reference system',
  placeholder: 'Search by EPSG code, name, or area…',
  hint: 'Search by code, CRS name, country, or region.',
  common: 'Common coordinate reference system',
  resolve: { name: 'Resolve EPSG code', area: 'Definition will be looked up when selected' },
  noMatch: 'No matching horizontal CRS. You can also enter an EPSG code directly.',
  loading: 'Loading EPSG coordinate systems…',
  registryFailed: 'Could not load the EPSG registry',
  validating: 'Validating coordinate system…',
  applying: 'Applying the coordinate system…',
  unresolved: 'Could not resolve {code}',
  gridShift:
    '{code} cannot be used: its datum shift needs {grid, select, none {a grid file, which WebSfM does not have, so every coordinate would be lost. Choose the same area in a modern datum (ETRS89, NAD83, GDA2020, NZGD2000) or UTM.} other {the grid file {grid}, which is not loaded, so every coordinate would be lost. Load the grid file below, or choose the same area in a modern datum (ETRS89, NAD83, GDA2020, NZGD2000) or UTM.}}',
  fallback: '{code}: {datum} datum shift approximated',
  fallbackDetail:
    'Its grid-shift file is not available, so the EPSG Helmert transformation stands in: positions converted from or to other datums are good to a few metres. Within this CRS nothing is lost. Load grid file… under the field makes it centimetre-level.',
  axis: '{code} counts its coordinates {order}; WebSfM works in east and north only, so every coordinate would come out mirrored. {alt, select, none {Choose a CRS in east and north for the same area, such as its UTM zone.} other {Use {alt}, the same system in east and north.}}',
  grid: {
    load: 'Load grid file…',
    loadTip:
      'The datum grid as an NTv2 (.gsb) or PROJ GeoTIFF (.tif) file, from your survey agency or cdn.proj.org. It is kept in this browser for every project.',
    reading: 'Reading the grid file…',
    standIn: 'Helmert shift in place of the grid {grid}: metre-level.',
    inUse: 'Datum grid {grid} in use.',
    loaded: 'Datum grid {grid} loaded{codes, select, none {} other {: {codes} now uses it}}.',
    unreadable: '{name}: the file is not an NTv2 or GeoTIFF datum grid.',
  },
  dir: { e: 'east', w: 'west', n: 'north', s: 'south', u: 'up', d: 'down' },
}
