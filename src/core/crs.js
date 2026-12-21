// Coordinate Reference System helpers.
//
// A project has one "working" CRS. Everything (image GPS, GCPs, cameras) is
// expressed in it, and the 2D map renders in it. Imported data declares its own
// source CRS and is transformed into the project CRS on the way in.
//
// proj4 does the math. The map mirrors each definition into OpenLayers
// (utils/olProjections.js, through onProjectionDefined), so its View and transforms
// understand each code; core itself does not import OpenLayers.

import proj4 from 'proj4'
// crs.js is one of the documented cross-cutting stragglers, not a pure core
// module (it already carries OpenLayers registration and an epsg.io fetch), so
// it reaches the storage layer directly rather than duplicating file I/O.
import { coreIo } from './coreIo.js'
import { findCrsRecord } from './crsRegistry.js'
import { msg } from './i18n/msg.js'
import { clearGrids, gridLoaded, loadDatumGrids, mandatoryGrids, readGrid } from './datumGrids.js'
export { loadDatumGrids, mandatoryGrids }

// ── Catalog ─────────────────────────────────────────────────────────────────
// Curated entries shown in the CRS picker. Any other EPSG code can still be used
// via ensureProjection() (UTM is generated; the rest comes from the bundled EPSG
// index, with epsg.io as the last resort).
//
// axes: labels for the three components, used so the column mapper / readouts
//       say "Lon/Lat" for geographic and "Easting/Northing" for projected.
// basemap: which tile layer the map should draw behind markers.
//   'osm'  → OpenStreetMap (OL reprojects raster tiles to the view CRS)
//   'gibs' → NASA GIBS WMTS in a matching polar projection (see gibs field)
// extent: validity extent in the projection's own units (projected CRS only),
//         used for the map view and the grid.
// worldExtent: geographic area of use [west, south, east, north] in degrees.
//         Required by the grid; derived automatically when omitted.

export const CRS_CATALOG = [
  {
    code: 'EPSG:4326',
    name: 'WGS 84 (lon/lat)',
    def: '+proj=longlat +datum=WGS84 +no_defs',
    geographic: true,
    axes: ['Lon', 'Lat', 'Alt'],
    basemap: 'osm',
  },
  {
    code: 'EPSG:3857',
    name: 'Web Mercator',
    def: '+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +no_defs',
    geographic: false,
    axes: ['Easting', 'Northing', 'Up'],
    basemap: 'osm',
  },
  {
    code: 'EPSG:3031',
    name: 'Antarctic Polar Stereographic',
    def: '+proj=stere +lat_0=-90 +lat_ts=-71 +lon_0=0 +k=1 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs',
    geographic: false,
    axes: ['Easting', 'Northing', 'Up'],
    extent: [-4194304, -4194304, 4194304, 4194304],
    worldExtent: [-180, -90, 180, -50],
    basemap: 'gibs',
    gibs: {
      endpoint: 'https://gibs.earthdata.nasa.gov/wmts/epsg3031/best/wmts.cgi',
      layer: 'SCAR_Land_Water_Map',
      matrixSet: '250m',
      format: 'image/png',
    },
  },
  {
    code: 'EPSG:3413',
    name: 'Arctic Polar Stereographic (NSIDC)',
    def: '+proj=stere +lat_0=90 +lat_ts=70 +lon_0=-45 +k=1 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs',
    geographic: false,
    axes: ['Easting', 'Northing', 'Up'],
    extent: [-4194304, -4194304, 4194304, 4194304],
    worldExtent: [-180, 30, 180, 90],
    basemap: 'gibs',
    gibs: {
      endpoint: 'https://gibs.earthdata.nasa.gov/wmts/epsg3413/best/wmts.cgi',
      layer: 'BlueMarble_ShadedRelief_Bathymetry',
      matrixSet: '500m',
      format: 'image/jpeg',
    },
  },
  {
    code: 'EPSG:32632',
    name: 'UTM zone 32N (WGS 84)',
    def: '+proj=utm +zone=32 +datum=WGS84 +units=m +no_defs',
    geographic: false,
    axes: ['Easting', 'Northing', 'Up'],
    basemap: 'osm',
  },
]

const catalogByCode = new Map(CRS_CATALOG.map((c) => [c.code, c]))
const dynamicInfoByCode = new Map()

export function crsInfo(code) {
  return (
    catalogByCode.get(code) ||
    dynamicInfoByCode.get(code) || { code, name: code, geographic: false, axes: ['X', 'Y', 'Z'], basemap: 'osm' }
  )
}

export function axisLabels(code) {
  return crsInfo(code).axes
}

export function isGeographic(code) {
  const catalog = catalogByCode.get(code)
  if (catalog) return !!catalog.geographic
  // Dynamically fetched/custom definitions are not in the curated picker
  // catalog. Once registered, inspect proj4 as well so another geographic EPSG
  // cannot slip through a metric-only computation merely because it is not a preset.
  const def = proj4.defs(code)
  if (!def) return false
  if (typeof def === 'string') return /\+proj=(longlat|latlong)\b/i.test(def)
  return def.projName === 'longlat' || def.projName === 'latlong'
}

// Linear scale of a projected CRS. Returns metres represented by one CRS unit,
// or null for geographic/unknown definitions. proj4 only exposes `to_meter` for
// non-metre units; `units=m` is the implicit factor 1 case.
export function metresPerCrsUnit(code) {
  if (isGeographic(code)) return null
  let projection
  try {
    projection = new proj4.Proj(code)
  } catch {
    return null
  }
  if (Number.isFinite(projection.to_meter) && projection.to_meter > 0) return projection.to_meter
  if (projection.units === 'm' || projection.units === 'meter' || projection.units === 'metre') return 1
  // proj4's default linear unit for a projected definition is metres, but the
  // constructed Proj object leaves `units` undefined when `+units=m` was omitted.
  if (projection.units == null) return 1
  return null
}

// Native coordinate labels for product settings and georeferenced output.
export function linearCrsUnit(code) {
  const factor = metresPerCrsUnit(code)
  if (factor === 1) return 'm'
  if (factor && Math.abs(factor - 0.3048) < 1e-12) return 'ft'
  if (factor && Math.abs(factor - 1200 / 3937) < 1e-12) return 'US-ft'
  return 'CRS units'
}

// Convert a physical distance in metres into the horizontal working CRS's
// linear units. Geographic CRSs have no single linear scale, so keep metres;
// callers using geographic coordinates must not mix the result into XY math.
export function metresToCrsUnits(value, code) {
  const factor = metresPerCrsUnit(code)
  return Number.isFinite(value) && factor ? value / factor : value
}

// How proj4 goes from one CRS's datum to another's, for the log of an import whose
// source CRS is not the project's (both ensured). proj4 knows a 3- or 7-parameter
// Helmert shift (`+towgs84`, from the EPSG definition, metre-level, no epoch), a grid
// shift (refused at the CRS picker, crsTransformProblem), or nothing: a datum without a
// shift is taken as WGS 84, so two such datums are not shifted at all (GDA94 and
// GDA2020 are 1.8 m apart, ITRF realisations centimetres to decimetres).
// → { kind: 'same' | 'helmert' | 'none', text } | null (same CRS)
export function datumTransformation(fromCrs, toCrs) {
  if (fromCrs === toCrs) return null
  let a, b
  try {
    a = new proj4.Proj(fromCrs).datum
    b = new proj4.Proj(toCrs).datum
  } catch {
    return null
  }
  // A `+towgs84=0,0,0…` (ETRS89, NAD83, GDA94 in many EPSG definitions) shifts nothing.
  const shift = (d) =>
    (d?.datum_type === 1 || d?.datum_type === 2) &&
    (d.datum_params ?? []).some((v, i) => (i === 6 ? Math.abs(v - 1) > 1e-12 : v !== 0))
  const sameParams =
    a?.datum_type === b?.datum_type &&
    JSON.stringify(a?.datum_params ?? null) === JSON.stringify(b?.datum_params ?? null)
  if (sameParams && (a?.datum_type !== 5 || (a?.a === b?.a && a?.es === b?.es)))
    return { kind: 'same', text: 'same datum, no shift' }
  if (shift(a) || shift(b))
    return {
      kind: 'helmert',
      text: 'Helmert datum shift from the EPSG definition (metre-level accuracy, no epoch)',
    }
  return {
    kind: 'none',
    text:
      'no datum shift: the datums are taken as identical (two realisations metres apart, as GDA94 and GDA2020, ' +
      'are not shifted)',
  }
}

// The heights of an imported file in the project's linear unit: `heightUnit` 'crs' (the
// source CRS's linear unit, metres for a geographic one: heightUnitFactor), 'm', 'ft' or
// 'ftUS' (the file says). Both CRS ensured. → the factor to multiply heights by.
export const HEIGHT_UNITS = ['crs', 'm', 'ft', 'ftUS']
export function importHeightFactor(heightUnit, sourceCrs, projectCrs) {
  const metres = { m: 1, ft: 0.3048, ftUS: 1200 / 3937 }[heightUnit]
  if (metres == null) return heightUnitFactor(sourceCrs, projectCrs)
  return metres / (metresPerCrsUnit(projectCrs) ?? 1)
}

// Rows in a geographic CRS whose latitude (y) is beyond ±90°: never a place, and when
// every longitude would be a valid latitude, the columns are most likely swapped.
// rows: [{ x, y }] → { outOfRange, swapped } | null (none out of range)
export function latitudeProblem(rows) {
  const valid = rows.filter((r) => Number.isFinite(r?.x) && Number.isFinite(r?.y))
  const outOfRange = valid.filter((r) => Math.abs(r.y) > 90).length
  if (!outOfRange) return null
  return { outOfRange, swapped: valid.every((r) => Math.abs(r.x) <= 90 && Math.abs(r.y) <= 180) }
}

// The factor that turns a height (or a σ) in `fromCrs`'s linear unit into `toCrs`'s:
// a project in US feet keeps its heights in US feet, as its X and Y. A geographic CRS
// has no linear unit; its heights are metres. Both CRS must already be ensured.
export function heightUnitFactor(fromCrs, toCrs) {
  if (fromCrs === toCrs) return 1
  return (metresPerCrsUnit(fromCrs) ?? 1) / (metresPerCrsUnit(toCrs) ?? 1)
}

// ── Registration ──────────────────────────────────────────────────────────────

// Track what proj4 already knows so we don't re-register or re-fetch.
const registered = new Set(['EPSG:4326', 'EPSG:3857'])
// The proj4 definition string of every registered code, for a worker that runs proj4
// itself (the raster warp): it cannot reach the catalog, the OPFS cache or epsg.io.
const defStrings = new Map([
  ['EPSG:4326', '+proj=longlat +datum=WGS84 +no_defs'],
  [
    'EPSG:3857',
    '+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs',
  ],
])

// Cache for definitions fetched from epsg.io, persisted in OPFS across reloads.
// Definitions fetched from epsg.io, cached in OPFS so a code resolves offline
// on the next run. Persistence goes through the app's JSON store (core/coreIo.js,
// utils/opfs.js in the browser) rather than a local
// createWritable: two unknown codes resolving at once (a project CRS and an
// imported raster's, say) both write this one file, and overlapping writables
// collide on Chromium's swap file — an error this `catch {}` would swallow,
// losing the cache entry with no trace. See opfs.js ▸ Serialized writes.
const DEF_CACHE_FILE = 'crs-defs.json'
let defCache = null
async function loadDefCache() {
  if (defCache) return defCache
  defCache =
    (await coreIo()
      .readAppJson(DEF_CACHE_FILE)
      .catch(() => null)) || {}
  return defCache
}
async function saveDefCache() {
  await coreIo()
    .writeAppJson(DEF_CACHE_FILE, defCache || {})
    .catch(() => {})
}

// A definition that is neither built in nor in the bundled catalog came from epsg.io
// and lives in this browser's cache only. The open project keeps a copy too
// (useProjectsStore: project.json `crsDefs`), so it resolves offline wherever the
// project goes; `rememberCrsDefs` puts a project's copies back.
let onFetchedDef = null
export function setFetchedDefListener(fn) {
  onFetchedDef = fn
}
export async function rememberCrsDefs(defs) {
  if (!defs || typeof defs !== 'object') return
  const cache = await loadDefCache()
  let added = false
  for (const [code, def] of Object.entries(defs)) {
    if (typeof def !== 'string' || !def.startsWith('+') || cache[code]) continue
    cache[code] = def
    added = true
  }
  if (added) await saveDefCache()
}

// Generate a UTM proj4 def from an EPSG code (326xx = north, 327xx = south).
function utmDef(code) {
  const m = /^EPSG:(326|327)(\d{2})$/.exec(code)
  if (!m) return null
  const zone = parseInt(m[2], 10)
  if (zone < 1 || zone > 60) return null
  const south = m[1] === '327' ? ' +south' : ''
  return `+proj=utm +zone=${zone}${south} +datum=WGS84 +units=m +no_defs`
}

// Geographic area of use for a UTM zone, parsed straight from the proj4 string.
// Works for any datum (WGS84, NAD83, …) since only the zone/hemisphere matters.
function utmWorldExtent(def) {
  const zone = Number(/\+zone=(\d+)/.exec(def || '')?.[1])
  if (!zone || zone < 1 || zone > 60) return null
  const south = /\+south\b/.test(def || '')
  const lon0 = zone * 6 - 183
  return south ? [lon0 - 6, -80, lon0 + 6, 0] : [lon0 - 6, 0, lon0 + 6, 84]
}

// Project a geographic [w,s,e,n] box into `code`, returning the projected
// bounding box of its corners (and edge midpoints). Null if nothing transforms
// to finite numbers.
function projectExtent(world, code) {
  const [w, s, e, n] = world
  const samples = [
    [w, s],
    [w, n],
    [e, s],
    [e, n],
    [(w + e) / 2, s],
    [(w + e) / 2, n],
    [w, (s + n) / 2],
    [e, (s + n) / 2],
  ]
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity,
    ok = false
  for (const pt of samples) {
    let x, y
    try {
      ;[x, y] = proj4('EPSG:4326', code, pt)
    } catch {
      continue
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    ok = true
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  return ok ? [minX, minY, maxX, maxY] : null
}

/**
 * A code's geographic world extent and projected extent, for the map's projection (the
 * graticule needs both). Catalog values win; otherwise derived from the proj4 def.
 * @returns {{ world: number[], extent: number[]|null }}
 */
export function projectionExtents(code, def, { extent, worldExtent } = {}) {
  const world = worldExtent || utmWorldExtent(def) || [-180, -85, 180, 85]
  return { world, extent: extent || projectExtent(world, code) }
}

// Who mirrors each definition (the map: utils/olProjections.js), and the options each
// code was defined with, so a listener that comes later is told about every code.
let projectionListener = null
const defOptions = new Map()
/** Call `fn(code, def, opts)` for every code defined so far and each one defined later. */
export function onProjectionDefined(fn) {
  projectionListener = fn
  // The two built in (EPSG:4326, 3857) are OpenLayers' own: only defined ones are told.
  for (const [code, opts] of defOptions) fn(code, defStrings.get(code), opts)
}

// Datum shifts for definitions that need a grid file WebSfM does not have: the EPSG
// dataset's Helmert transformation to WGS 84 for that datum (position vector, metres,
// arc-seconds, ppm), keyed by the grid file the definition names. Metre-level where the
// grid is centimetre-level: crsDatumFallback says so, and the CRS picker warns.
//   OSTN15 → OSGB36 (EPSG:1314), BETA2007 → DHDN (EPSG:1777), nzgd2kgrid → NZGD49
//   (EPSG:1564), National 84 → AGD84 (EPSG:1236), the NAD27 → NAD83 grids → NAD27,
//   conterminous US mean (EPSG:1173).
const HELMERT_FOR_GRID = [
  [/OSTN15/i, 'OSGB36', '446.448,-125.157,542.06,0.15,0.247,0.842,-20.489'],
  [/BETA2007/i, 'DHDN', '598.1,73.7,418.2,0.202,0.045,-2.455,6.7'],
  [/nzgd2kgrid/i, 'NZGD49', '59.47,-5.04,187.44,0.47,-0.1,1.024,-4.5993'],
  [/National_?\s?84/i, 'AGD84', '-117.763,-51.51,139.061,0.292,0.443,0.277,-0.191'],
  [/NTv2_0|CQ77NA83|May76v20|NB7783v2|conus|ntv1_can/i, 'NAD27', '-8,160,176'],
]
const datumFallbacks = new Map() // code → { datum, grid }, where the Helmert shift stands in

// ── Datum grids ──────────────────────────────────────────────────────────────
// Grid shift files the user loaded (core/datumGrids.js reads them into proj4). A
// definition whose grids are all loaded keeps them, so it transforms at the grid's
// centimetre level; otherwise the Helmert stand-in above.
const givenDefs = new Map() // code → its definition as given, before any stand-in

/**
 * A grid file the user chose, for the grid `name` a definition names: read into proj4
 * (it throws when the file is not a grid) and every code that names it defined again,
 * now with it. The caller stores the bytes. → { subgrids, nodes, codes }
 */
export async function addDatumGrid(name, bytes) {
  const info = await readGrid(name, bytes)
  const codes = []
  for (const [code, def] of givenDefs)
    if (mandatoryGrids(def).includes(name)) {
      applyDef(code, def, defOptions.get(code))
      codes.push(code)
    }
  return { ...info, codes }
}

/** Forget the loaded grids (they were removed from storage): back to the stand-ins. */
export function forgetDatumGrids() {
  clearGrids()
  for (const [code, def] of givenDefs) if (mandatoryGrids(def).length) applyDef(code, def, defOptions.get(code))
}

/** The grid files `code` (ensured) transforms with, or []. */
export function crsGridsInUse(code) {
  const def = defStrings.get(code)
  return mandatoryGrids(def).filter(gridLoaded)
}

// A definition with a mandatory grid shift we have a Helmert transformation for: the grid
// replaced by it. → { def, datum } or null.
export function helmertForGridDef(def) {
  const m = /\+nadgrids=("[^"]+"|\S+)/.exec(def ?? '')
  if (!m) return null
  const grids = m[1].replace(/"/g, '').split(',')
  const grid = grids.find((g) => !g.startsWith('@'))
  if (!grid) return null
  const hit = HELMERT_FOR_GRID.find(([re]) => re.test(grid))
  if (!hit) return null
  return { def: def.replace(m[0], `+towgs84=${hit[2]}`), datum: hit[1], grid }
}

/** The datum whose Helmert shift stands in for a grid file in `code`, or null. */
export function crsDatumFallback(code) {
  return datumFallbacks.get(code)?.datum ?? null
}

/** The grid file a Helmert shift stands in for in `code` (crsDatumFallback), or null. */
export function crsFallbackGrid(code) {
  return datumFallbacks.get(code)?.grid ?? null
}

function applyDef(code, def, opts) {
  givenDefs.set(code, def)
  // A grid shift without its file: the EPSG Helmert transformation instead, if known.
  const grids = mandatoryGrids(def)
  const fallback = grids.every(gridLoaded) ? null : helmertForGridDef(def)
  if (fallback) {
    def = fallback.def
    datumFallbacks.set(code, { datum: fallback.datum, grid: fallback.grid })
  } else datumFallbacks.delete(code)
  defStrings.set(code, def)
  proj4.defs(code, def)
  registered.add(code)
  defOptions.set(code, opts)
  projectionListener?.(code, def, opts)
}

// Make sure `code` is usable by proj4 and OpenLayers. Resolves the definition
// from the catalog, a generated UTM def, the OPFS cache, the bundled EPSG index,
// or epsg.io.
export async function ensureProjection(code, supplied = null) {
  if (registered.has(code)) return true

  // Search results from the embedded EPSG index carry their definition and
  // area of use, avoiding a second lookup and making CRS selection work offline.
  if (supplied?.def) {
    dynamicInfoByCode.set(code, {
      code,
      name: supplied.name || code,
      geographic: !!supplied.geographic,
      axes: supplied.geographic ? ['Lon', 'Lat', 'Alt'] : ['Easting', 'Northing', 'Up'],
      basemap: 'osm',
      worldExtent: supplied.worldExtent,
    })
    await loadDatumGrids(supplied.def)
    applyDef(code, supplied.def, { worldExtent: supplied.worldExtent })
    return true
  }

  const cat = catalogByCode.get(code)
  if (cat?.def) {
    await loadDatumGrids(cat.def)
    applyDef(code, cat.def, { extent: cat.extent, worldExtent: cat.worldExtent })
    return true
  }

  const utm = utmDef(code)
  if (utm) {
    applyDef(code, utm)
    return true
  }

  const cache = await loadDefCache()
  if (cache[code]) {
    await loadDatumGrids(cache[code])
    applyDef(code, cache[code])
    onFetchedDef?.(code, cache[code])
    return true
  }

  // The bundled EPSG catalog (the CRS picker's index) covers nearly every code and
  // works offline; it also carries the name and area of use.
  const listed = await findCrsRecord(code).catch(() => null)
  if (listed) return ensureProjection(code, listed)

  // Last resort, for codes newer than the catalog: fetch the proj4 string from
  // epsg.io (one network call, cached).
  const num = /^EPSG:(\d+)$/.exec(code)?.[1]
  if (!num) throw new Error(`Unsupported CRS code: ${code}`)
  let res
  try {
    res = await coreIo().fetch(`https://epsg.io/${num}.proj4`)
  } catch {
    throw new Error(
      `${code} is not in the built-in catalog and could not be looked up on epsg.io. ` +
        'If you are offline, connect once to fetch it; it is remembered afterwards.',
    )
  }
  if (!res.ok) throw new Error(`Could not resolve ${code} (epsg.io ${res.status})`)
  const def = (await res.text()).trim()
  if (!def.startsWith('+')) throw new Error(`Invalid definition for ${code}`)
  cache[code] = def
  await saveDefCache()
  await loadDatumGrids(def)
  applyDef(code, def)
  onFetchedDef?.(code, def)
  return true
}

// Whether `code` (ensured) transforms at all. proj4 cannot use a definition that names
// a mandatory grid-shift file (`+nadgrids=…gsb`: NAD27, OSGB36, DHDN, NZGD49 …): every
// transform returns NaN, with a note on the browser console only. Tried at the centre
// of the CRS's area of use, there and back. → null when it works, else { grid } (the
// grid file it names, or null).
export function crsTransformProblem(code) {
  const def = defStrings.get(code)
  if (!def || code === 'EPSG:4326') return null
  const world = dynamicInfoByCode.get(code)?.worldExtent ?? catalogByCode.get(code)?.worldExtent ?? utmWorldExtent(def)
  const lon = world ? (world[0] + world[2]) / 2 : 0
  const lat = world ? (world[1] + world[3]) / 2 : 0
  try {
    const [x, y] = proj4('EPSG:4326', code, [lon, lat])
    const [a, b] = proj4(code, 'EPSG:4326', [x, y])
    if ([x, y, a, b].every(Number.isFinite)) return null
  } catch {
    // reported below
  }
  const grids = /\+nadgrids=(\S+)/.exec(def)?.[1]?.split(',') ?? []
  return { grid: grids.find((g) => !g.startsWith('@')) ?? null }
}

// Whether `code` (ensured) counts its axes other than east, north, up: the South African
// Lo zones (`+axis=wsu`: westing, southing) and S-JTSK / Krovak (`swu`). proj4 ignores the
// axis order unless asked, so WebSfM computes such a CRS as easting/northing while GIS
// software (GDAL, QGIS) reads the same numbers in the CRS's own axes: every coordinate
// written or read would be mirrored. `swu` is also left-handed, which a georeference
// (a similarity) cannot hold. → null, or { axis, alternative } (an EPSG code in east,
// north order for the same system, or null when there is none).
const ENU_TWIN = { 'EPSG:5513': 'EPSG:5514', 'EPSG:2065': 'EPSG:5221', 'EPSG:8352': 'EPSG:8353' }
export function crsAxisProblem(code) {
  let axis
  try {
    axis = proj4.defs(code)?.axis
  } catch {
    return null
  }
  if (!axis || axis === 'enu') return null
  return { axis, alternative: ENU_TWIN[code] ?? null }
}

// The reason a CRS with another axis order cannot be used, for the place it was chosen
// or read (crsAxisProblem), as a message.
export function crsAxisReason(code) {
  const p = crsAxisProblem(code)
  if (!p) return null
  const order = [...p.axis.slice(0, 2)].map((c) => msg(`crs.dir.${c}`))
  return msg('crs.axis', { code, order, alt: p.alternative ?? 'none' })
}

/** The proj4 definition `ensureProjection(code)` registered, or null. */
export function projDefinition(code) {
  return defStrings.get(code) ?? null
}

// ── Transforms ────────────────────────────────────────────────────────────────

// Transform a single [x, y] (or [x, y, z]) from one CRS to another.
// Both CRS must already be ensured. Returns a new array; z passes through.
export function transform(coord, from, to) {
  if (from === to) return coord.slice()
  const [x, y] = proj4(from, to, [coord[0], coord[1]])
  return coord.length > 2 ? [x, y, coord[2]] : [x, y]
}

// A reusable (x, y) → [x, y] for many points between the same two CRS: proj4
// builds the converter once instead of per call. Both CRS must already be ensured.
export function transformer(from, to) {
  if (from === to) return (x, y) => [x, y]
  const conv = proj4(from, to)
  return (x, y) => conv.forward([x, y])
}

// Ensure both endpoints, then transform. Async convenience wrapper.
export async function transformAsync(coord, from, to) {
  await ensureProjection(from)
  await ensureProjection(to)
  return transform(coord, from, to)
}

// Register a local azimuthal-equidistant *metric* frame centred on (lon, lat)
// (WGS84 degrees) and return its synthetic proj4 code. Used to do metric geometry
// (e.g. footprint ray-casting, which needs 1 unit = 1 metre) when the working CRS
// is geographic: transform into this frame, compute in metres, transform back.
// aeqd is valid everywhere — including the poles, where UTM is undefined. Only
// registered with proj4 (not OpenLayers), since it exists purely for `transform`.
export function localMetricFrame(lon, lat) {
  const code = `LOCAL:aeqd:${lon.toFixed(5)}:${lat.toFixed(5)}`
  if (!proj4.defs(code)) {
    proj4.defs(code, `+proj=aeqd +lat_0=${lat} +lon_0=${lon} +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs`)
  }
  return code
}
