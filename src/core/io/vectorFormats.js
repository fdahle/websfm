// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A vector layer (polygons such as image footprints, or lines such as contours) as DXF,
// ESRI Shapefile and OGC GeoPackage. Pure: each writer takes the layer's GeoJSON
// FeatureCollection (core/io/geojson.js polygonSetToGeoJson, already in the CRS the file
// is written in) and returns bytes or text; the GeoPackage writer is handed the SQLite
// module (@sqlite.org/sqlite-wasm) by its caller.
//
// Polygons keep their `name`; lines their `elevation` and `index` (an index contour).
// A layer holding both is written as two: a Shapefile holds one geometry type, so the
// lines get their own (`<base>_lines`), as they get their own table in a GeoPackage.

import { writeDxf, dxfLayerName, MAX_LAYER_NAME } from '../products/dxf.js'

/** A line feature's parts (a LineString has one), each of two points or more. */
export function lineParts(f) {
  const g = f.geometry
  const parts = g?.type === 'LineString' ? [g.coordinates] : g?.type === 'MultiLineString' ? g.coordinates : []
  return parts.filter((p) => p?.length > 1)
}

/** A polygon feature's polygons, each its rings (a Polygon has one, a MultiPolygon several). */
const polygonParts = (f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)

/** The FeatureCollection's polygons (Polygon or MultiPolygon) and lines (LineString or MultiLineString). */
export function splitFeatures(fc) {
  const polygons = [],
    lines = []
  for (const f of fc?.features ?? []) {
    if (['Polygon', 'MultiPolygon'].includes(f.geometry?.type) && f.geometry.coordinates.length) polygons.push(f)
    else if (lineParts(f).length) lines.push(f)
  }
  return { polygons, lines }
}

// ── DXF ────────────────────────────────────────────────────────────────────────────
/**
 * DXF (AutoCAD R12): each polygon ring a closed polyline, each line a polyline at its
 * elevation (a contour), on a layer named after the vector layer; index contours on
 * `<layer>_INDEX`.
 */
export function vectorsToDxf(fc, { layer: name = 'VECTORS' } = {}) {
  const layer = dxfLayerName(name)
  const { polygons, lines } = splitFeatures(fc)
  const polylines = []
  for (const f of polygons)
    for (const ring of polygonParts(f).flat()) {
      const open = sameXY(ring[0], ring.at(-1)) ? ring.slice(0, -1) : ring
      polylines.push({ layer, points: open, closed: true })
    }
  // The base name is cut so the suffix survives R12's name length (dxf.js), else the
  // index lines would land on the main layer under its colour.
  const indexLayer = `${layer.slice(0, MAX_LAYER_NAME - '_INDEX'.length)}_INDEX`
  for (const f of lines) {
    const elevation = Number.isFinite(f.properties?.elevation) ? f.properties.elevation : undefined
    for (const points of lineParts(f))
      polylines.push({ layer: f.properties?.index ? indexLayer : layer, points, elevation })
  }
  const layers = [
    { name: layer, color: 7 },
    ...(lines.some((f) => f.properties?.index) ? [{ name: indexLayer, color: 1 }] : []),
  ]
  return writeDxf({ layers, polylines })
}

const sameXY = (a, b) => a && b && a[0] === b[0] && a[1] === b[1]
const closed = (ring) => (sameXY(ring[0], ring.at(-1)) ? ring : [...ring, ring[0]])
// Twice the signed area: positive when the ring runs counter-clockwise.
function signedArea2(ring) {
  let s = 0
  for (let i = 0, n = ring.length; i < n; i++) {
    const a = ring[i],
      b = ring[(i + 1) % n]
    s += a[0] * b[1] - b[0] * a[1]
  }
  return s
}

// ── ESRI Shapefile ───────────────────────────────────────────────────────────────────
const SHP_POLYLINE = 3
const SHP_POLYGON = 5

// One Shapefile's .shp and .shx: `parts(f)` gives a feature's point lists.
function shpFiles(features, shapeType, parts) {
  const shapes = features.map((f) => {
    const ps = parts(f)
    const points = ps.flat()
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity
    for (const [x, y] of points) {
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
    return { ps, points, box: [minX, minY, maxX, maxY], bytes: 44 + 4 * ps.length + 16 * points.length }
  })
  const box = shapes.reduce(
    (b, s) => [Math.min(b[0], s.box[0]), Math.min(b[1], s.box[1]), Math.max(b[2], s.box[2]), Math.max(b[3], s.box[3])],
    [Infinity, Infinity, -Infinity, -Infinity],
  )
  if (!shapes.length) box.fill(0)
  const shpLength = 100 + shapes.reduce((a, s) => a + 8 + s.bytes, 0)
  const shxLength = 100 + 8 * shapes.length
  const header = (dv, length) => {
    dv.setInt32(0, 9994, false) // file code
    dv.setInt32(24, length / 2, false) // length in 16-bit words
    dv.setInt32(28, 1000, true) // version
    dv.setInt32(32, shapeType, true)
    box.forEach((v, i) => dv.setFloat64(36 + 8 * i, v, true))
  }
  const shp = new Uint8Array(shpLength),
    shx = new Uint8Array(shxLength)
  const sv = new DataView(shp.buffer),
    xv = new DataView(shx.buffer)
  header(sv, shpLength)
  header(xv, shxLength)
  let o = 100
  shapes.forEach((s, i) => {
    xv.setInt32(100 + 8 * i, o / 2, false)
    xv.setInt32(104 + 8 * i, s.bytes / 2, false)
    sv.setInt32(o, i + 1, false) // record number
    sv.setInt32(o + 4, s.bytes / 2, false)
    o += 8
    sv.setInt32(o, shapeType, true)
    s.box.forEach((v, k) => sv.setFloat64(o + 4 + 8 * k, v, true))
    sv.setInt32(o + 36, s.ps.length, true)
    sv.setInt32(o + 40, s.points.length, true)
    let at = 0
    s.ps.forEach((p, k) => {
      sv.setInt32(o + 44 + 4 * k, at, true)
      at += p.length
    })
    let q = o + 44 + 4 * s.ps.length
    for (const [x, y] of s.points) {
      sv.setFloat64(q, x, true)
      sv.setFloat64(q + 8, y, true)
      q += 16
    }
    o += s.bytes
  })
  return { shp, shx }
}

// A dBASE III table. fields: [{ name (≤ 10 chars), type 'C' | 'N' | 'L', length,
// decimals?, value(f) }]. Text is UTF-8 (the .cpg says so), cut on a character boundary.
function dbfFile(features, fields) {
  const enc = new TextEncoder()
  const recordLength = 1 + fields.reduce((a, f) => a + f.length, 0)
  const headerLength = 32 + 32 * fields.length + 1
  const out = new Uint8Array(headerLength + recordLength * features.length + 1)
  const dv = new DataView(out.buffer)
  const now = new Date()
  out[0] = 0x03
  out[1] = now.getUTCFullYear() - 1900
  out[2] = now.getUTCMonth() + 1
  out[3] = now.getUTCDate()
  dv.setUint32(4, features.length, true)
  dv.setUint16(8, headerLength, true)
  dv.setUint16(10, recordLength, true)
  fields.forEach((f, i) => {
    const at = 32 + 32 * i
    out.set(enc.encode(f.name.slice(0, 10)), at)
    out[at + 11] = f.type.charCodeAt(0)
    out[at + 16] = f.length
    out[at + 17] = f.decimals ?? 0
  })
  out[headerLength - 1] = 0x0d
  let o = headerLength
  for (const feature of features) {
    out[o++] = 0x20 // not deleted
    for (const f of fields) {
      const v = f.value(feature)
      let bytes
      if (f.type === 'C') {
        bytes = enc.encode(v == null ? '' : String(v))
        if (bytes.length > f.length) {
          let cut = f.length
          while (cut > 0 && (bytes[cut] & 0xc0) === 0x80) cut-- // not inside a UTF-8 character
          bytes = bytes.subarray(0, cut)
        }
        out.fill(0x20, o, o + f.length)
        out.set(bytes, o)
      } else {
        const s =
          f.type === 'L' ? (v == null ? '?' : v ? 'T' : 'F') : Number.isFinite(v) ? v.toFixed(f.decimals ?? 0) : ''
        out.set(enc.encode(s.slice(0, f.length).padStart(f.length)), o)
      }
      o += f.length
    }
  }
  out[o] = 0x1a
  return out
}

/**
 * ESRI Shapefile as its files ({ name, data }, for a zip): `<base>.shp/.shx/.dbf/.cpg`
 * and, with `prj` (the CRS's WKT), `.prj`. Polygons keep the Shapefile winding (outer
 * rings clockwise, holes counter-clockwise, each closed); lines are polylines with
 * their elevation and index.
 */
export function vectorsToShapefiles(fc, { base = 'vectors', prj = null } = {}) {
  const { polygons, lines } = splitFeatures(fc)
  const files = []
  const add = (name, { shp, shx }, dbf) => {
    files.push(
      { name: `${name}.shp`, data: shp },
      { name: `${name}.shx`, data: shx },
      { name: `${name}.dbf`, data: dbf },
    )
    files.push({ name: `${name}.cpg`, data: new TextEncoder().encode('UTF-8') })
    if (prj) files.push({ name: `${name}.prj`, data: new TextEncoder().encode(prj) })
  }
  if (polygons.length || !lines.length) {
    const rings = (f) =>
      polygonParts(f).flatMap((part) =>
        part.map((ring, i) => {
          const r = closed(ring.map((c) => [c[0], c[1]]))
          const ccw = signedArea2(r) > 0
          return (i === 0) === ccw ? r.reverse() : r // outer clockwise, holes counter-clockwise
        }),
      )
    add(
      base,
      shpFiles(polygons, SHP_POLYGON, rings),
      dbfFile(polygons, [{ name: 'name', type: 'C', length: 254, value: (f) => f.properties?.name ?? null }]),
    )
  }
  if (lines.length) {
    const path = (f) => lineParts(f).map((part) => part.map((c) => [c[0], c[1]]))
    // Imported lines carry a name; contours have none, and get no name column.
    const named = lines.some((f) => f.properties?.name != null)
    add(
      polygons.length ? `${base}_lines` : base,
      shpFiles(lines, SHP_POLYLINE, path),
      dbfFile(lines, [
        ...(named ? [{ name: 'name', type: 'C', length: 254, value: (f) => f.properties?.name ?? null }] : []),
        { name: 'elevation', type: 'N', length: 20, decimals: 6, value: (f) => f.properties?.elevation ?? null },
        { name: 'index', type: 'L', length: 1, value: (f) => f.properties?.index ?? null },
      ]),
    )
  }
  return files
}

// ── OGC GeoPackage ───────────────────────────────────────────────────────────────────
const GPKG_APPLICATION_ID = 0x47504b47 // 'GPKG'
const GPKG_USER_VERSION = 10300 // 1.3

const WGS84_WKT =
  'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563,AUTHORITY["EPSG","7030"]],' +
  'AUTHORITY["EPSG","6326"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,' +
  'AUTHORITY["EPSG","9122"]],AXIS["Latitude",NORTH],AXIS["Longitude",EAST],AUTHORITY["EPSG","4326"]]'

// A GeoPackage geometry: the 'GP' header with its SRS and envelope [minx, maxx, miny,
// maxy], then little-endian WKB (2 LineString, 3 Polygon; 5 MultiLineString and 6
// MultiPolygon: a count, then each part with its own byte order and type).
const WKB_TYPE = { LineString: 2, Polygon: 3, MultiLineString: 5, MultiPolygon: 6 }
export function gpkgGeometry(geometry, srsId) {
  const { type, coordinates } = geometry
  const multi = type.startsWith('Multi')
  const polygon = type.endsWith('Polygon')
  // Per part its point lists; a WKB ring is closed: its last point repeats its first.
  const parts = (multi ? coordinates : [coordinates]).map((c) => (polygon ? c.map(closed) : [c]))
  const lists = parts.flat()
  const n = lists.reduce((a, p) => a + p.length, 0)
  // Each part: byte order and type, a polygon's ring count, a point count per list.
  const wkb = (multi ? 9 : 0) + parts.length * (polygon ? 9 : 5) + lists.length * 4 + n * 16
  const out = new Uint8Array(40 + wkb)
  const dv = new DataView(out.buffer)
  out[0] = 0x47 // G
  out[1] = 0x50 // P
  out[2] = 0 // version 1
  out[3] = 0b011 // little-endian, envelope [minx, maxx, miny, maxy]
  dv.setInt32(4, srsId, true)
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity
  for (const p of lists)
    for (const [x, y] of p) {
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  ;[minX, maxX, minY, maxY].forEach((v, i) => dv.setFloat64(8 + 8 * i, v, true))
  let o = 40
  const uint = (v) => {
    dv.setUint32(o, v, true)
    o += 4
  }
  const head = (code) => {
    out[o++] = 1 // little-endian WKB
    uint(code)
  }
  if (multi) {
    head(WKB_TYPE[type])
    uint(parts.length)
  }
  for (const part of parts) {
    head(polygon ? WKB_TYPE.Polygon : WKB_TYPE.LineString)
    if (polygon) uint(part.length)
    for (const p of part) {
      uint(p.length)
      for (const [x, y] of p) {
        dv.setFloat64(o, x, true)
        dv.setFloat64(o + 8, y, true)
        o += 16
      }
    }
  }
  return { bytes: out, box: [minX, minY, maxX, maxY] }
}

// A table name a GeoPackage reader takes without quoting: letters, digits and _. The
// standard keeps names that start with gpkg_ or sqlite_ for its own tables (a layer
// called "GPKG contents" would collide with gpkg_contents), so such a name gets a prefix.
export const gpkgTableName = (name) => {
  const t =
    String(name ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .replace(/^(\d)/, '_$1') || 'vectors'
  return /^(gpkg|sqlite|rtree)_/.test(t) ? `layer_${t}` : t
}

/**
 * An OGC GeoPackage 1.3 of the layer, as bytes: a `<table>` of polygons (fid, geom,
 * name) and/or `<table>_lines` (fid, geom, elevation, index), each in gpkg_contents and
 * gpkg_geometry_columns. `srs`: { id, organization, orgId, name, wkt } for the CRS the
 * coordinates are in, or null for a local frame (the standard's undefined Cartesian
 * system, -1). WGS 84 (4326) is always listed, as the standard asks.
 * @param {any} sqlite3 the initialised @sqlite.org/sqlite-wasm module
 */
export function writeGeoPackage(sqlite3, fc, { table = 'vectors', srs = null, description = '' } = {}) {
  const { polygons, lines } = splitFeatures(fc)
  const db = new sqlite3.oo1.DB(':memory:', 'c')
  try {
    db.exec(`PRAGMA application_id = ${GPKG_APPLICATION_ID}; PRAGMA user_version = ${GPKG_USER_VERSION};`)
    db.exec(
      'CREATE TABLE gpkg_spatial_ref_sys (srs_name TEXT NOT NULL, srs_id INTEGER PRIMARY KEY, ' +
        'organization TEXT NOT NULL, organization_coordsys_id INTEGER NOT NULL, definition TEXT NOT NULL, ' +
        'description TEXT);' +
        "CREATE TABLE gpkg_contents (table_name TEXT NOT NULL PRIMARY KEY, data_type TEXT NOT NULL, identifier TEXT UNIQUE, description TEXT DEFAULT '', " +
        "last_change DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), min_x DOUBLE, min_y DOUBLE, " +
        'max_x DOUBLE, max_y DOUBLE, srs_id INTEGER, CONSTRAINT fk_gc_r_srs_id FOREIGN KEY (srs_id) ' +
        'REFERENCES gpkg_spatial_ref_sys(srs_id));' +
        'CREATE TABLE gpkg_geometry_columns (table_name TEXT NOT NULL, column_name TEXT NOT NULL, ' +
        'geometry_type_name TEXT NOT NULL, srs_id INTEGER NOT NULL, z TINYINT NOT NULL, m TINYINT NOT NULL, ' +
        'CONSTRAINT pk_geom_cols PRIMARY KEY (table_name, column_name), CONSTRAINT uk_gc_table_name UNIQUE (table_name), ' +
        'CONSTRAINT fk_gc_tn FOREIGN KEY (table_name) REFERENCES gpkg_contents(table_name), ' +
        'CONSTRAINT fk_gc_srs FOREIGN KEY (srs_id) REFERENCES gpkg_spatial_ref_sys (srs_id));',
    )
    const srsRows = [
      ['Undefined Cartesian SRS', -1, 'NONE', -1, 'undefined', 'undefined Cartesian coordinate reference system'],
      ['Undefined geographic SRS', 0, 'NONE', 0, 'undefined', 'undefined geographic coordinate reference system'],
      [
        'WGS 84 geodetic',
        4326,
        'EPSG',
        4326,
        WGS84_WKT,
        'longitude/latitude coordinates in decimal degrees on the WGS 84 spheroid',
      ],
    ]
    if (srs && ![-1, 0, 4326].includes(srs.id))
      srsRows.push([
        srs.name ?? `EPSG:${srs.id}`,
        srs.id,
        srs.organization ?? 'EPSG',
        srs.orgId ?? srs.id,
        srs.wkt ?? 'undefined',
        null,
      ])
    for (const row of srsRows) db.exec({ sql: 'INSERT INTO gpkg_spatial_ref_sys VALUES (?, ?, ?, ?, ?, ?)', bind: row })
    const srsId = srs?.id ?? -1

    const layer = (name, type, features, columns, values) => {
      db.exec(
        `CREATE TABLE "${name}" (fid INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, geom ${type}` +
          columns.map((c) => `, "${c[0]}" ${c[1]}`).join('') +
          ')',
      )
      const box = [Infinity, Infinity, -Infinity, -Infinity]
      db.exec('BEGIN')
      const insert = db.prepare(
        `INSERT INTO "${name}" (geom${columns.map((c) => `, "${c[0]}"`).join('')}) VALUES (?${', ?'.repeat(columns.length)})`,
      )
      try {
        for (const f of features) {
          const g = gpkgGeometry(f.geometry, srsId)
          box[0] = Math.min(box[0], g.box[0])
          box[1] = Math.min(box[1], g.box[1])
          box[2] = Math.max(box[2], g.box[2])
          box[3] = Math.max(box[3], g.box[3])
          insert.bind([g.bytes, ...values(f)]).stepReset()
        }
      } finally {
        insert.finalize()
      }
      db.exec('COMMIT')
      if (!features.length) box.fill(null)
      db.exec({
        sql: 'INSERT INTO gpkg_contents (table_name, data_type, identifier, description, min_x, min_y, max_x, max_y, srs_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        bind: [name, 'features', name, description, ...box, srsId],
      })
      db.exec({
        sql: 'INSERT INTO gpkg_geometry_columns VALUES (?, ?, ?, ?, 0, 0)',
        bind: [name, 'geom', type, srsId],
      })
    }
    // A column holds one geometry type: all MultiPolygon once any polygon has parts.
    const parted = polygons.some((f) => f.geometry.type === 'MultiPolygon')
    if (polygons.length || !lines.length)
      layer(
        table,
        parted ? 'MULTIPOLYGON' : 'POLYGON',
        parted
          ? polygons.map((f) => ({ ...f, geometry: { type: 'MultiPolygon', coordinates: polygonParts(f) } }))
          : polygons,
        [['name', 'TEXT']],
        (f) => [f.properties?.name ?? null],
      )
    // Imported lines carry a name; contours have none, and get no name column.
    const named = lines.some((f) => f.properties?.name != null)
    if (lines.length)
      layer(
        polygons.length ? `${table}_lines` : table,
        // A column holds one geometry type: MULTILINESTRING once any line has parts.
        lines.some((f) => f.geometry.type === 'MultiLineString') ? 'MULTILINESTRING' : 'LINESTRING',
        lines,
        [...(named ? [['name', 'TEXT']] : []), ['elevation', 'DOUBLE'], ['index', 'BOOLEAN']],
        (f) => [
          ...(named ? [f.properties?.name ?? null] : []),
          Number.isFinite(f.properties?.elevation) ? f.properties.elevation : null,
          f.properties?.index == null ? null : f.properties.index ? 1 : 0,
        ],
      )
    return sqlite3.capi.sqlite3_js_db_export(db)
  } finally {
    db.close()
  }
}
