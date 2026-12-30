// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Vector files read into GeoJSON features, for the same import as a GeoJSON file
// (core/io/geojson.js classifyFeatures): points become GCPs, polygons a polygon layer.
// Written from the specifications: the ESRI Shapefile Technical Description (1998) with
// its dBASE table, and OGC GeoPackage 1.3 (its geometry blob and well-known binary).
// The inverse of core/io/vectorFormats.js. Pure; the GeoPackage reader takes the
// sqlite3 module (@sqlite.org/sqlite-wasm) from the caller, which loads it in a worker.
//
// Coordinates stay in the file's CRS, [x, y] or [x, y, z]; measures (M) are dropped.

import { wktEpsg } from '../lod/tiles3d.js'

const SHP_FILE_CODE = 9994

// ── Shapefile ────────────────────────────────────────────────────────────────────

// Twice the signed area of a ring: positive counter-clockwise (y up).
function signedArea2(ring) {
  let a = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]
  return a
}

function insideRing(ring, x, y) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i],
      [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/**
 * A shapefile polygon's rings grouped into polygons: each clockwise ring is an outer
 * ring, and each counter-clockwise one a hole of the outer ring that holds it. A hole
 * no outer ring holds, or a file whose rings all run one way (some writers ignore the
 * rule), gives polygons of its own. → [[outer, ...holes], ...]
 */
export function groupRings(rings) {
  const outers = [],
    holes = []
  for (const r of rings) (signedArea2(r) < 0 ? outers : holes).push(r)
  if (!outers.length) return rings.map((r) => [r])
  const polys = outers.map((r) => [r])
  for (const h of holes) {
    const [x, y] = h[0]
    const owner = polys.find((p) => insideRing(p[0], x, y))
    if (owner) owner.push(h)
    else polys.push([h])
  }
  return polys
}

// Shape types: the base type (1 point, 3 polyline, 5 polygon, 8 multipoint) and
// whether the record carries z values (the 1x types) or measures only (2x). Any other
// type (31, MultiPatch: 3D surfaces of triangle strips and fans) is refused by name,
// rather than read as the base its last digit happens to give.
const SHAPE_TYPES = new Set([1, 3, 5, 8, 11, 13, 15, 18, 21, 23, 25, 28])
function shapeKind(type) {
  if (type === 0) return null
  if (!SHAPE_TYPES.has(type)) throw new Error(`shape type ${type} is not supported`)
  return { base: type % 10, z: type > 10 && type < 20 }
}

/**
 * The records of a .shp file as GeoJSON geometries, in file order (null for a null
 * shape). → { geometries, shapeType }
 */
export function readShp(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 100 || dv.getInt32(0, false) !== SHP_FILE_CODE) throw new Error('not a shapefile (.shp)')
  const shapeType = dv.getInt32(32, true)
  const end = Math.min(bytes.length, dv.getInt32(24, false) * 2)
  const geometries = []
  let o = 100
  while (o + 8 <= end) {
    const length = dv.getInt32(o + 4, false) * 2
    const c = o + 8
    o = c + length
    if (o > end || length < 4) break
    const kind = shapeKind(dv.getInt32(c, true))
    if (!kind) {
      geometries.push(null)
      continue
    }
    const xy = (p) => [dv.getFloat64(p, true), dv.getFloat64(p + 8, true)]
    if (kind.base === 1) {
      const pt = xy(c + 4)
      if (kind.z) pt.push(dv.getFloat64(c + 20, true))
      geometries.push({ type: 'Point', coordinates: pt })
      continue
    }
    if (kind.base === 8) {
      const n = dv.getInt32(c + 36, true)
      const pts = Array.from({ length: n }, (_, i) => xy(c + 40 + 16 * i))
      if (kind.z) {
        const z0 = c + 40 + 16 * n + 16
        pts.forEach((p, i) => p.push(dv.getFloat64(z0 + 8 * i, true)))
      }
      geometries.push({ type: 'MultiPoint', coordinates: pts })
      continue
    }
    const parts = dv.getInt32(c + 36, true),
      n = dv.getInt32(c + 40, true)
    const starts = Array.from({ length: parts }, (_, i) => dv.getInt32(c + 44 + 4 * i, true))
    const p0 = c + 44 + 4 * parts
    const pts = Array.from({ length: n }, (_, i) => xy(p0 + 16 * i))
    if (kind.z) {
      const z0 = p0 + 16 * n + 16
      pts.forEach((p, i) => p.push(dv.getFloat64(z0 + 8 * i, true)))
    }
    const rings = starts.map((s, i) => pts.slice(s, i + 1 < parts ? starts[i + 1] : n)).filter((r) => r.length)
    if (kind.base === 3)
      geometries.push(
        rings.length === 1
          ? { type: 'LineString', coordinates: rings[0] }
          : { type: 'MultiLineString', coordinates: rings },
      )
    else {
      const polys = groupRings(rings.filter((r) => r.length >= 4))
      geometries.push(
        polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys },
      )
    }
  }
  return { geometries, shapeType }
}

// A .cpg's code page as a TextDecoder label, or null when the browser has no decoder
// for it (IBM 437 and 850 among them).
function cpgLabel(cpg) {
  const s = String(cpg ?? '').trim()
  if (!s) return null
  const label = /^utf-?8$/i.test(s)
    ? 'utf-8'
    : /^\d+$/.test(s)
      ? Number(s) >= 1250 && Number(s) <= 1258
        ? `windows-${s}`
        : `ibm${s}`
      : s.toLowerCase()
  try {
    new TextDecoder(label)
    return label
  } catch {
    return null
  }
}

// The dBASE language driver byte (header byte 29) for the code pages a browser decodes.
const LDID = {
  0x03: 'windows-1252',
  0x57: 'windows-1252',
  0x58: 'windows-1252',
  0x59: 'windows-1252',
  0x65: 'ibm866',
  0xc8: 'windows-1250',
  0xc9: 'windows-1251',
  0xca: 'windows-1254',
  0xcb: 'windows-1253',
}

/**
 * The records of a .dbf table as property objects, in file order (a deleted record
 * gives null). Text and column names are decoded by the .cpg when given, else by the table's language
 * driver byte, else as UTF-8 when it is valid UTF-8, else as Windows-1252. Numbers are numbers (null when blank), logicals booleans.
 * → { fields: [{ name, type }], records }
 */
export function readDbf(bytes, { cpg = null } = {}) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 32) throw new Error('the .dbf table is truncated')
  const count = dv.getUint32(4, true),
    headerLength = dv.getUint16(8, true),
    recordLength = dv.getUint16(10, true)
  const label = cpgLabel(cpg) ?? LDID[bytes[29]] ?? null
  let decode
  if (label) {
    const dec = new TextDecoder(label)
    decode = (b) => dec.decode(b)
  } else {
    const utf8 = new TextDecoder('utf-8', { fatal: true }),
      latin = new TextDecoder('windows-1252')
    decode = (b) => {
      try {
        return utf8.decode(b)
      } catch {
        return latin.decode(b)
      }
    }
  }
  const fields = []
  let at = 1
  for (let f = 32; f + 32 <= headerLength && bytes[f] !== 0x0d; f += 32) {
    let len = 0
    while (len < 11 && bytes[f + len]) len++
    // In the table's own encoding, as its text; a UTF-8 name may be cut inside a letter.
    const name = decode(bytes.subarray(f, f + len)).replace(/\uFFFD$/, '')
    fields.push({ name, type: String.fromCharCode(bytes[f + 11]), offset: at, length: bytes[f + 16] })
    at += bytes[f + 16]
  }
  const records = []
  for (let r = 0; r < count; r++) {
    const base = headerLength + r * recordLength
    if (base + recordLength > bytes.length) break
    if (bytes[base] === 0x2a) {
      records.push(null) // '*': deleted
      continue
    }
    const props = {}
    for (const f of fields) {
      const raw = bytes.subarray(base + f.offset, base + f.offset + f.length)
      if (f.type === 'C') props[f.name] = decode(raw).replace(/[\s\0]+$/, '')
      else if (f.type === 'N' || f.type === 'F') {
        const s = new TextDecoder('latin1').decode(raw).trim()
        const v = s && !/^\*+$/.test(s) ? Number(s) : NaN
        props[f.name] = Number.isFinite(v) ? v : null
      } else if (f.type === 'L') {
        const ch = String.fromCharCode(raw[0]).toUpperCase()
        props[f.name] = 'TY'.includes(ch) ? true : 'FN'.includes(ch) ? false : null
      } else props[f.name] = new TextDecoder('latin1').decode(raw).trim() || null
    }
    records.push(props)
  }
  return { fields: fields.map(({ name, type }) => ({ name, type })), records }
}

/**
 * A shapefile's files ({ shp, dbf?, prj?, cpg? }: bytes, and text for .prj and .cpg)
 * as GeoJSON features. → { features, crs: 'EPSG:n' | null, wkt: string | null }
 */
export function readShapefile({ shp, dbf = null, prj = null, cpg = null }) {
  const { geometries } = readShp(shp)
  const table = dbf ? readDbf(dbf, { cpg }) : null
  const features = []
  geometries.forEach((geometry, i) => {
    const properties = table ? table.records[i] : {}
    if (!geometry || properties === null) return
    features.push({ type: 'Feature', geometry, properties: properties ?? {} })
  })
  const wkt = prj ? String(prj).trim() : null
  return { features, crs: wkt ? prjEpsg(wkt) : null, wkt: wkt || null }
}

/**
 * The shapefile in a set of files (a zip's entries or files dropped together):
 * { name: bytes } → { base, shp, dbf, prj, cpg } for the first .shp, or null. Names
 * match case-insensitively, as an archive from Windows may change the case.
 */
export function shapefileParts(files) {
  const names = Object.keys(files)
  const shpName = names.find((n) => /\.shp$/i.test(n) && !/(^|\/)__MACOSX\//.test(n))
  if (!shpName) return null
  const stem = shpName.slice(0, -4).toLowerCase()
  const part = (ext) => names.find((n) => n.toLowerCase() === `${stem}.${ext}`)
  const text = (n) => (n ? new TextDecoder().decode(files[n]) : null)
  return {
    base: shpName.split('/').pop().slice(0, -4),
    shp: files[shpName],
    dbf: part('dbf') ? files[part('dbf')] : null,
    prj: text(part('prj')),
    cpg: text(part('cpg')),
  }
}

// ESRI's names for the CRSs a .prj most often holds without an EPSG code.
const ESRI_UTM = [
  [/^WGS_1984_UTM_Zone_(\d+)([NS])$/i, (z, h) => (h.toUpperCase() === 'N' ? 32600 : 32700) + z],
  [/^ETRS_1989_UTM_Zone_(\d+)N$/i, (z) => 25800 + z],
  [/^NAD_1983_UTM_Zone_(\d+)N$/i, (z) => 26900 + z],
]
const ESRI_NAMED = {
  GCS_WGS_1984: 4326,
  GCS_ETRS_1989: 4258,
  GCS_North_American_1983: 4269,
  WGS_1984_Web_Mercator_Auxiliary_Sphere: 3857,
  British_National_Grid: 27700,
}

/**
 * The EPSG code of a .prj (or any WKT): its EPSG authority (of the projected CRS, else
 * the geographic one), else a CRS ESRI names without one (UTM on WGS 84, ETRS89 or
 * NAD83; WGS 84; Web Mercator). → 'EPSG:n' or null
 */
export function prjEpsg(wkt) {
  const s = String(wkt ?? '')
  const code = wktEpsg(s)
  if (code) return `EPSG:${code}`
  // The outermost CRS's name: a projected CRS we do not know by name is not its
  // geographic CRS.
  const name = /^\s*\w+\["([^"]+)"/.exec(s)?.[1]
  if (!name) return null
  for (const [re, toCode] of ESRI_UTM) {
    const u = re.exec(name)
    if (u && Number(u[1]) >= 1 && Number(u[1]) <= 60) return `EPSG:${toCode(Number(u[1]), u[2] ?? 'N')}`
  }
  return ESRI_NAMED[name] ? `EPSG:${ESRI_NAMED[name]}` : null
}

// ── GeoPackage ───────────────────────────────────────────────────────────────────

const WKB_TYPES = [
  '',
  'Point',
  'LineString',
  'Polygon',
  'MultiPoint',
  'MultiLineString',
  'MultiPolygon',
  'GeometryCollection',
]

/**
 * A well-known-binary geometry (ISO, with Z, M or ZM; or the extended flags) at byte
 * `at` → { geometry (GeoJSON, null for an empty point), end }.
 */
export function readWkb(bytes, at = 0) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let o = at
  function geom() {
    const le = bytes[o] === 1
    let t = dv.getUint32(o + 1, le)
    o += 5
    let z = false,
      m = false
    if (t & 0x80000000) z = true
    if (t & 0x40000000) m = true
    if (t & 0x20000000) o += 4 // an EWKB SRID
    t &= 0x0fffffff
    const iso = Math.floor(t / 1000)
    if (iso === 1 || iso === 3) z = true
    if (iso === 2 || iso === 3) m = true
    t %= 1000
    const dims = 2 + (z ? 1 : 0) + (m ? 1 : 0)
    const u32 = () => {
      const v = dv.getUint32(o, le)
      o += 4
      return v
    }
    const point = () => {
      const p = [dv.getFloat64(o, le), dv.getFloat64(o + 8, le)]
      if (z) p.push(dv.getFloat64(o + 16, le))
      o += 8 * dims
      return p
    }
    const line = () => Array.from({ length: u32() }, point)
    const type = WKB_TYPES[t]
    if (!type) throw new Error(`WKB geometry type ${t} is not supported`)
    if (type === 'Point') {
      const p = point()
      return Number.isNaN(p[0]) ? null : { type, coordinates: p }
    }
    if (type === 'LineString') return { type, coordinates: line() }
    if (type === 'Polygon') return { type, coordinates: Array.from({ length: u32() }, line) }
    const members = Array.from({ length: u32() }, geom)
    if (type === 'GeometryCollection') return { type, geometries: members.filter(Boolean) }
    return { type, coordinates: members.filter(Boolean).map((g) => g.coordinates) }
  }
  const geometry = geom()
  return { geometry, end: o }
}

// The envelope's size by its flag (GeoPackage 1.3 §2.1.3.1.1): none, xy, xyz, xym, xyzm.
const ENVELOPE_BYTES = [0, 32, 48, 48, 64]

/** A GeoPackage geometry blob → GeoJSON geometry, or null when empty. */
export function readGpkgGeometry(blob) {
  if (!blob || blob.length < 8 || blob[0] !== 0x47 || blob[1] !== 0x50) throw new Error('not a GeoPackage geometry')
  const flags = blob[3]
  if (flags & 0x10) return null // empty
  if (flags & 0x20) throw new Error('an extended GeoPackage geometry is not supported')
  const envelope = ENVELOPE_BYTES[(flags >> 1) & 7]
  if (envelope == null) throw new Error('invalid GeoPackage envelope')
  return readWkb(blob, 8 + envelope).geometry
}

/**
 * The feature tables of a GeoPackage (its bytes), each as GeoJSON features:
 * → [{ table, features, crs: 'EPSG:n' | null, srsName, wkt }]. `sqlite3` is the
 * initialised @sqlite.org/sqlite-wasm module. A geometry collection gives one feature
 * per member; a blob that does not decode is counted in `skipped`.
 */
export function readGeoPackage(sqlite3, bytes) {
  // SQLite takes over a copy in its own memory (the only copy made here). A database
  // left in WAL mode cannot be opened from memory: it is marked there as a rollback one
  // (header bytes 18 and 19), which changes nothing in its pages; the caller's bytes stay
  // as they are.
  if (bytes.length < 100 || new TextDecoder().decode(bytes.subarray(0, 15)) !== 'SQLite format 3')
    throw new Error('not a GeoPackage (no SQLite header)')
  const { capi, wasm, oo1 } = sqlite3
  const db = new oo1.DB()
  const p = wasm.allocFromTypedArray(bytes)
  const heap = wasm.heap8u()
  if (heap[p + 18] === 2) heap[p + 18] = 1
  if (heap[p + 19] === 2) heap[p + 19] = 1
  const rc = capi.sqlite3_deserialize(
    db.pointer,
    'main',
    p,
    bytes.length,
    bytes.length,
    capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_READONLY,
  )
  try {
    db.checkRc(rc)
    const rows = (sql, bind) => db.exec({ sql, bind, rowMode: 'object', returnValue: 'resultRows' })
    const tables = rows(
      `SELECT c.table_name AS t, g.column_name AS col, g.srs_id AS srs
         FROM gpkg_contents c JOIN gpkg_geometry_columns g ON g.table_name = c.table_name
        WHERE c.data_type = 'features' ORDER BY c.table_name`,
    )
    return tables.map(({ t, col, srs }) => {
      const ref = rows(
        'SELECT srs_name, organization, organization_coordsys_id AS code, definition FROM gpkg_spatial_ref_sys WHERE srs_id = ?',
        [srs],
      )[0]
      const wkt = ref?.definition && ref.definition !== 'undefined' ? ref.definition : null
      const crs =
        ref && String(ref.organization).toUpperCase() === 'EPSG' && ref.code > 0
          ? `EPSG:${ref.code}`
          : wkt
            ? prjEpsg(wkt)
            : null
      const quoted = `"${String(t).replaceAll('"', '""')}"`
      // The integer primary key is the row id, not a property.
      const pk = rows(`PRAGMA table_info(${quoted})`).find((c) => c.pk === 1 && /^INTEGER$/i.test(c.type))?.name
      const features = []
      let skipped = 0
      for (const row of rows(`SELECT * FROM ${quoted}`)) {
        const properties = {}
        for (const [k, v] of Object.entries(row))
          if (k !== col && k !== pk && !(v instanceof Uint8Array)) properties[k] = v
        let geometry
        try {
          geometry = readGpkgGeometry(row[col])
        } catch {
          skipped++
          continue
        }
        if (!geometry) continue
        if (geometry.type === 'GeometryCollection')
          for (const g of geometry.geometries) features.push({ type: 'Feature', geometry: g, properties })
        else features.push({ type: 'Feature', geometry, properties })
      }
      return { table: t, features, crs, srsName: ref?.srs_name ?? null, wkt, skipped }
    })
  } finally {
    db.close()
  }
}
