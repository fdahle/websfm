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
    '{code} cannot be used: its datum shift needs {grid, select, none {a grid file} other {the grid file {grid}}}, which WebSfM does not have, so every coordinate would be lost. Choose the same area in a modern datum (ETRS89, NAD83, GDA2020, NZGD2000) or UTM.',
  fallback: '{code}: {datum} datum shift approximated',
  fallbackDetail:
    'Its grid-shift file is not available, so the EPSG Helmert transformation stands in: positions converted from or to other datums are good to a few metres. Within this CRS nothing is lost.',
  axis: '{code} counts its coordinates {order}; WebSfM works in east and north only, so every coordinate would come out mirrored. {alt, select, none {Choose a CRS in east and north for the same area, such as its UTM zone.} other {Use {alt}, the same system in east and north.}}',
  dir: { e: 'east', w: 'west', n: 'north', s: 'south', u: 'up', d: 'down' },
}
