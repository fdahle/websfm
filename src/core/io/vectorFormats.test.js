// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import sqlite3InitModule from '@sqlite.org/sqlite-wasm'
import { readWkb } from './vectorRead.js'
import { gpkgGeometry, gpkgTableName, vectorsToDxf, vectorsToShapefiles, writeGeoPackage } from './vectorFormats.js'
import { geoJsonToLines, polygonSetToGeoJson } from './geojson.js'
import { readGeoPackage, readShapefile } from './vectorRead.js'

// The files read back by their specifications: the Shapefile's records and index, its
// dBASE table, the GeoPackage's tables and geometry blobs, the DXF's entities.

const X = 500000,
  Y = 5400000
// Counter-clockwise squares, closed.
const square = (x, y, s) => [
  [x, y],
  [x + s, y],
  [x + s, y + s],
  [x, y + s],
  [x, y],
]
const polygon = (name, rings) => ({
  type: 'Feature',
  properties: { name },
  geometry: { type: 'Polygon', coordinates: rings },
})
const line = (elevation, index, coordinates) => ({
  type: 'Feature',
  properties: { elevation, index },
  geometry: { type: 'LineString', coordinates },
})
const fc = (...features) => ({ type: 'FeatureCollection', features })

const signedArea2 = (pts) =>
  pts.reduce((s, a, i) => s + a[0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * a[1], 0)

// .shp records → [{ type, parts: [[x, y], …][] }]
function readShp(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  expect(dv.getInt32(0, false)).toBe(9994)
  expect(dv.getInt32(24, false) * 2).toBe(bytes.length)
  expect(dv.getInt32(28, true)).toBe(1000)
  const out = []
  let o = 100
  while (o < bytes.length) {
    expect(dv.getInt32(o, false)).toBe(out.length + 1)
    const len = dv.getInt32(o + 4, false) * 2
    const c = o + 8
    const nParts = dv.getInt32(c + 36, true),
      nPoints = dv.getInt32(c + 40, true)
    const starts = Array.from({ length: nParts }, (_, k) => dv.getInt32(c + 44 + 4 * k, true))
    const pts = Array.from({ length: nPoints }, (_, k) => {
      const q = c + 44 + 4 * nParts + 16 * k
      return [dv.getFloat64(q, true), dv.getFloat64(q + 8, true)]
    })
    out.push({
      type: dv.getInt32(c, true),
      offset: o,
      length: len,
      parts: starts.map((s, k) => pts.slice(s, starts[k + 1] ?? nPoints)),
    })
    o = c + len
  }
  return out
}

// .dbf → { fields: [{ name, type, length }], rows: string[][] } (values trimmed, UTF-8)
function readDbf(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const n = dv.getUint32(4, true),
    headerLength = dv.getUint16(8, true),
    recordLength = dv.getUint16(10, true)
  const fields = []
  for (let at = 32; bytes[at] !== 0x0d; at += 32) {
    const raw = bytes.subarray(at, at + 11)
    fields.push({
      name: new TextDecoder().decode(raw.subarray(0, raw.indexOf(0) < 0 ? 11 : raw.indexOf(0))),
      type: String.fromCharCode(bytes[at + 11]),
      length: bytes[at + 16],
    })
  }
  expect(bytes.at(-1)).toBe(0x1a)
  expect(bytes.length).toBe(headerLength + n * recordLength + 1)
  const rows = []
  for (let r = 0; r < n; r++) {
    let o = headerLength + r * recordLength + 1
    rows.push(
      fields.map((f) => {
        const v = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(o, o + f.length)).trim()
        o += f.length
        return v
      }),
    )
  }
  return { fields, rows }
}

describe('vectorsToShapefiles', () => {
  it('writes polygons with outer rings clockwise, holes counter-clockwise, each closed', () => {
    const hole = square(X + 40, Y + 40, 20).reverse() // clockwise in the input
    const files = vectorsToShapefiles(
      fc(polygon('IMG_1.JPG', [square(X, Y, 100), hole]), polygon('open ring', [square(X + 200, Y, 10).slice(0, 4)])),
      { base: 'fp', prj: 'PROJCS["x"]' },
    )
    expect(files.map((f) => f.name)).toEqual(['fp.shp', 'fp.shx', 'fp.dbf', 'fp.cpg', 'fp.prj'])
    const shp = readShp(files[0].data)
    expect(shp.map((r) => r.type)).toEqual([5, 5])
    const [outer, inner] = shp[0].parts
    expect(signedArea2(outer)).toBeLessThan(0) // clockwise
    expect(signedArea2(inner)).toBeGreaterThan(0)
    expect(Math.abs(signedArea2(outer)) / 2).toBe(100 * 100)
    for (const ring of [outer, inner, shp[1].parts[0]]) expect(ring[0]).toEqual(ring.at(-1))
    expect(shp[1].parts[0]).toHaveLength(5) // the open ring closed
    // The index points at each record.
    const shx = new DataView(files[1].data.buffer)
    shp.forEach((r, i) => {
      expect(shx.getInt32(100 + 8 * i, false) * 2).toBe(r.offset)
      expect(shx.getInt32(104 + 8 * i, false) * 2).toBe(r.length)
    })
    expect(new TextDecoder().decode(files[4].data)).toBe('PROJCS["x"]')
    expect(new TextDecoder().decode(files[3].data)).toBe('UTF-8')
  })

  it('keeps names in UTF-8, cut at a whole character', () => {
    const long = '€'.repeat(100) // 300 bytes, 3 per character
    const files = vectorsToShapefiles(fc(polygon('Bild_ö.jpg', [square(0, 0, 1)]), polygon(long, [square(2, 0, 1)])))
    const dbf = readDbf(files.find((f) => f.name.endsWith('.dbf')).data)
    expect(dbf.fields).toEqual([{ name: 'name', type: 'C', length: 254 }])
    expect(dbf.rows[0][0]).toBe('Bild_ö.jpg')
    expect(dbf.rows[1][0]).toBe('€'.repeat(84)) // 252 of 254 bytes; the decoder would throw on part of one
  })

  it('writes lines as polylines with elevation and index, in their own Shapefile beside polygons', () => {
    const files = vectorsToShapefiles(
      fc(
        polygon('a', [square(0, 0, 1)]),
        line(105.5, true, [
          [0, 10],
          [5, 11],
          [10, 10],
        ]),
        line(106, false, [
          [0, 20],
          [10, 20],
        ]),
      ),
      { base: 'v' },
    )
    expect(files.map((f) => f.name)).toEqual([
      'v.shp',
      'v.shx',
      'v.dbf',
      'v.cpg',
      'v_lines.shp',
      'v_lines.shx',
      'v_lines.dbf',
      'v_lines.cpg',
    ])
    const shp = readShp(files[4].data)
    expect(shp.map((r) => r.type)).toEqual([3, 3])
    expect(shp[0].parts).toEqual([
      [
        [0, 10],
        [5, 11],
        [10, 10],
      ],
    ])
    expect(readDbf(files[6].data).rows).toEqual([
      ['105.500000', 'T'],
      ['106.000000', 'F'],
    ])
  })
})

describe('vectorsToDxf', () => {
  it('writes rings as closed polylines and contours at their elevation, index contours on their own layer', () => {
    const dxf = vectorsToDxf(
      fc(
        polygon('a', [square(X, Y, 10)]),
        line(105.5, true, [
          [X, Y],
          [X + 1, Y],
        ]),
        line(106, false, [
          [X, Y + 1],
          [X + 1, Y + 1],
        ]),
      ),
      { layer: 'Footprints 1' },
    )
    const lines = dxf.split('\n').map((s) => s.trim())
    const polylines = lines.flatMap((v, i) => (v === 'POLYLINE' && lines[i - 1] === '0' ? [i] : []))
    expect(polylines).toHaveLength(3)
    const groupAfter = (start, code) => {
      for (let i = start + 1; i < lines.length - 1; i += 2) {
        if (lines[i] === '0') return null
        if (lines[i] === String(code)) return lines[i + 1]
      }
      return null
    }
    expect(polylines.map((i) => groupAfter(i, 8))).toEqual(['FOOTPRINTS_1', 'FOOTPRINTS_1_INDEX', 'FOOTPRINTS_1'])
    expect(Number(groupAfter(polylines[0], 70)) & 1).toBe(1) // closed
    expect(polylines.slice(1).map((i) => Number(groupAfter(i, 30)))).toEqual([105.5, 106])
    // The closed ring is written without its repeated last point: 4 vertices.
    const vertices = lines.slice(polylines[0], polylines[1]).filter((v, i, a) => v === 'VERTEX' && a[i - 1] === '0')
    expect(vertices).toHaveLength(4)
  })

  it('keeps the index layer apart when the layer name fills the 31 characters a layer may have', () => {
    const long = 'Contours of the north quarry 2m' // 31 characters
    const dxf = vectorsToDxf(
      fc(
        line(100, true, [
          [X, Y],
          [X + 1, Y],
        ]),
        line(101, false, [
          [X, Y + 1],
          [X + 1, Y + 1],
        ]),
      ),
      { layer: long },
    )
    const names = new Set(
      dxf
        .split('\n')
        .map((s) => s.trim())
        .filter((v) => /^CONTOURS_OF/.test(v)),
    )
    expect([...names].sort()).toEqual(['CONTOURS_OF_THE_NORTH_QUARRY_2M', 'CONTOURS_OF_THE_NORTH_QUA_INDEX'])
  })
})

describe('GeoPackage', () => {
  it('names tables as a reader takes them unquoted', () => {
    expect(gpkgTableName('Footprints (2)')).toBe('footprints_2')
    expect(gpkgTableName('3 m contours')).toBe('_3_m_contours')
    // The standard's own prefixes are not a layer's.
    expect(gpkgTableName('GPKG contents')).toBe('layer_gpkg_contents')
    expect(gpkgTableName('sqlite_master')).toBe('layer_sqlite_master')
    expect(gpkgTableName('***')).toBe('vectors')
  })

  it('encodes a MultiLineString as WKB a reader takes back part by part', () => {
    const coordinates = [
      [
        [0, 0],
        [1, 2],
      ],
      [
        [5, 5],
        [6, 7],
        [8, 9],
      ],
    ]
    const { bytes, box } = gpkgGeometry({ type: 'MultiLineString', coordinates }, 25832)
    expect(box).toEqual([0, 0, 8, 9])
    expect(readWkb(bytes, 40)).toEqual({ geometry: { type: 'MultiLineString', coordinates }, end: bytes.length })
  })

  it('encodes a geometry as the GP header, its envelope and little-endian WKB', () => {
    const { bytes } = gpkgGeometry({ type: 'Polygon', coordinates: [square(1, 2, 3).slice(0, 4)] }, 25832)
    const dv = new DataView(bytes.buffer)
    expect([bytes[0], bytes[1], bytes[2], bytes[3]]).toEqual([0x47, 0x50, 0, 0b011])
    expect(dv.getInt32(4, true)).toBe(25832)
    expect([8, 16, 24, 32].map((o) => dv.getFloat64(o, true))).toEqual([1, 4, 2, 5]) // minx maxx miny maxy
    expect(bytes[40]).toBe(1)
    expect(dv.getUint32(41, true)).toBe(3) // Polygon
    expect(dv.getUint32(45, true)).toBe(1) // one ring
    expect(dv.getUint32(49, true)).toBe(5) // closed: 4 points + the first again
    expect([dv.getFloat64(53 + 4 * 16, true), dv.getFloat64(61 + 4 * 16, true)]).toEqual([1, 2])
  })

  it('writes a GeoPackage 1.3 with its CRS, a polygon table and a line table', async () => {
    const sqlite3 = await sqlite3InitModule({ print: () => {}, printErr: () => {} })
    const bytes = writeGeoPackage(
      sqlite3,
      fc(
        polygon('IMG_1.JPG', [square(X, Y, 100)]),
        line(105.5, true, [
          [X, Y + 200],
          [X + 100, Y + 200],
        ]),
      ),
      {
        table: 'footprints',
        srs: { id: 25832, organization: 'EPSG', orgId: 25832, name: 'EPSG:25832', wkt: 'PROJCS["x"]' },
      },
    )
    // SQLite's header, then the application id 'GPKG' and user version 10300 (1.3).
    expect(new TextDecoder().decode(bytes.subarray(0, 15))).toBe('SQLite format 3')
    const dv = new DataView(bytes.buffer, bytes.byteOffset)
    expect(dv.getUint32(68, false)).toBe(0x47504b47)
    expect(dv.getUint32(60, false)).toBe(10300)
    const db = new sqlite3.oo1.DB()
    const p = sqlite3.wasm.allocFromTypedArray(bytes)
    db.checkRc(
      sqlite3.capi.sqlite3_deserialize(
        db.pointer,
        'main',
        p,
        bytes.length,
        bytes.length,
        sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE,
      ),
    )
    const rows = (sql) => db.exec({ sql, rowMode: 'object', returnValue: 'resultRows' })
    try {
      expect(rows('SELECT srs_id FROM gpkg_spatial_ref_sys ORDER BY srs_id').map((r) => r.srs_id)).toEqual([
        -1, 0, 4326, 25832,
      ])
      expect(rows('SELECT definition FROM gpkg_spatial_ref_sys WHERE srs_id = 25832')[0].definition).toBe('PROJCS["x"]')
      expect(rows('SELECT table_name, data_type, srs_id, min_x, max_y FROM gpkg_contents ORDER BY table_name')).toEqual(
        [
          { table_name: 'footprints', data_type: 'features', srs_id: 25832, min_x: X, max_y: Y + 100 },
          { table_name: 'footprints_lines', data_type: 'features', srs_id: 25832, min_x: X, max_y: Y + 200 },
        ],
      )
      expect(rows('SELECT table_name, geometry_type_name FROM gpkg_geometry_columns ORDER BY table_name')).toEqual([
        { table_name: 'footprints', geometry_type_name: 'POLYGON' },
        { table_name: 'footprints_lines', geometry_type_name: 'LINESTRING' },
      ])
      expect(rows('SELECT name FROM footprints')).toEqual([{ name: 'IMG_1.JPG' }])
      expect(rows('SELECT elevation, "index" FROM footprints_lines')).toEqual([{ elevation: 105.5, index: 1 }])
      const geom = rows('SELECT geom FROM footprints')[0].geom
      expect(new DataView(geom.buffer, geom.byteOffset).getInt32(4, true)).toBe(25832)
    } finally {
      db.close()
    }
  })

  it('uses the undefined Cartesian system for a layer without a CRS', async () => {
    const sqlite3 = await sqlite3InitModule({ print: () => {}, printErr: () => {} })
    const bytes = writeGeoPackage(sqlite3, fc(polygon('a', [square(0, 0, 1)])), { table: 'local' })
    const db = new sqlite3.oo1.DB()
    const p = sqlite3.wasm.allocFromTypedArray(bytes)
    db.checkRc(
      sqlite3.capi.sqlite3_deserialize(
        db.pointer,
        'main',
        p,
        bytes.length,
        bytes.length,
        sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE,
      ),
    )
    try {
      expect(
        db.exec({ sql: 'SELECT srs_id FROM gpkg_geometry_columns', rowMode: 0, returnValue: 'resultRows' }),
      ).toEqual([-1])
    } finally {
      db.close()
    }
  })
})

describe('an imported line layer', () => {
  // Written as the export writes it, read back by the import (core/io/vectorRead.js):
  // the names, heights and vertices of the lines come back as they went out.
  const set = {
    name: 'roads',
    source: 'imported',
    kind: 'lines',
    footprints: [
      {
        name: 'B 27',
        level: null,
        lines: [
          [
            [X, Y],
            [X + 50, Y + 20],
            [X + 80, Y + 60],
          ],
        ],
      },
      {
        name: 'Höhenweg',
        level: 412.5,
        lines: [
          [
            [X + 10, Y + 10],
            [X + 20, Y + 30],
          ],
        ],
      },
    ],
  }
  const want = set.footprints.map((fp) => [fp.name, fp.level, fp.lines])
  const got = (features) => geoJsonToLines(features, 'name').map((l) => [l.name, l.level, l.paths])

  it('comes back from a Shapefile with its names and heights', () => {
    const files = vectorsToShapefiles(polygonSetToGeoJson(set), { base: 'roads' })
    const part = (ext) => files.find((f) => f.name === `roads.${ext}`).data
    const { features } = readShapefile({ shp: part('shp'), dbf: part('dbf'), cpg: 'UTF-8' })
    expect(got(features)).toEqual(want)
  })

  it('comes back from a GeoPackage with its names and heights', async () => {
    const sqlite3 = await sqlite3InitModule({ print: () => {}, printErr: () => {} })
    const bytes = writeGeoPackage(sqlite3, polygonSetToGeoJson(set), { table: 'roads' })
    const [layer] = readGeoPackage(sqlite3, bytes)
    expect(got(layer.features)).toEqual(want)
  })

  it('leaves contours without a name column', () => {
    const contours = { ...set, source: 'computed', footprints: set.footprints.map((fp) => ({ ...fp, level: 400 })) }
    const files = vectorsToShapefiles(polygonSetToGeoJson(contours), { base: 'c' })
    expect(readDbf(files.find((f) => f.name === 'c.dbf').data).fields.map((f) => f.name)).toEqual([
      'elevation',
      'index',
    ])
  })
})

describe('a polygon cut at the 180° meridian', () => {
  // A MultiPolygon, one part with a hole, beside a plain one.
  const hole = [...square(181 - 360, 1, 0.5)].reverse()
  const parts = [[square(179, 0, 1)], [square(-180, 0, 2), hole]]
  const layer = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { name: 'a' }, geometry: { type: 'MultiPolygon', coordinates: parts } },
      { type: 'Feature', properties: { name: 'b' }, geometry: { type: 'Polygon', coordinates: [square(170, 0, 1)] } },
    ],
  }
  const shape = (f) =>
    (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).map((rings) =>
      rings.map((r) => new Set(r.map(String))),
    )

  it('keeps its parts and holes in a Shapefile, as one record', () => {
    const files = vectorsToShapefiles(layer, { base: 'p' })
    const data = (ext) => files.find((f) => f.name === `p.${ext}`).data
    const { features } = readShapefile({ shp: data('shp'), dbf: data('dbf'), cpg: 'UTF-8' })
    expect(features.map((f) => f.properties.name)).toEqual(['a', 'b'])
    expect(features.map(shape)).toEqual(layer.features.map(shape))
  })

  it('keeps them in a GeoPackage, whose column then holds only MultiPolygons', async () => {
    const sqlite3 = await sqlite3InitModule({ print: () => {}, printErr: () => {} })
    const [read] = readGeoPackage(sqlite3, writeGeoPackage(sqlite3, layer, { table: 'p' }))
    expect(read.features.map((f) => f.geometry.type)).toEqual(['MultiPolygon', 'MultiPolygon'])
    expect(read.features.map(shape)).toEqual(layer.features.map(shape))
  })

  it('draws every ring in a DXF', () => {
    expect(vectorsToDxf(layer).match(/^POLYLINE$/gm)).toHaveLength(4)
  })
})

describe('features with a height at every point', () => {
  const ridge = [
    [X, Y, 412.25],
    [X + 10, Y + 2, 413.5],
    [X + 20, Y, 412],
  ]
  // A wall seen from the side: two corners over each other, twice.
  const wall = [
    [X, Y, 400],
    [X + 8, Y + 1, 400],
    [X + 8, Y + 1, 406],
    [X, Y, 406],
    [X, Y, 400],
  ]
  const measured = { vertices: 3, rms_px: 0.42, min_angle_deg: 12.5 }
  const layer3d = fc(
    { ...polygon('Wall', [wall]), properties: { name: 'Wall', ...measured, vertices: 4 } },
    {
      type: 'Feature',
      properties: { name: 'Ridge', ...measured },
      geometry: { type: 'LineString', coordinates: ridge },
    },
  )
  const sorted = (ring) => ring.map((p) => p.join()).sort()

  it('keep them in a Shapefile: PolygonZ and PolyLineZ, with their columns', () => {
    const files = vectorsToShapefiles(layer3d, { base: 'v' })
    const part = (name) => files.find((f) => f.name === name).data
    for (const [base, type] of [
      ['v', 15],
      ['v_lines', 13],
    ]) {
      const dv = new DataView(part(`${base}.shp`).buffer)
      expect(dv.getInt32(32, true)).toBe(type)
      expect(dv.getInt32(24, false) * 2).toBe(part(`${base}.shp`).length)
    }
    const dv = new DataView(part('v_lines.shp').buffer)
    expect([dv.getFloat64(68, true), dv.getFloat64(76, true)]).toEqual([412, 413.5]) // the file's Z range
    const lines = readShapefile({ shp: part('v_lines.shp'), dbf: part('v_lines.dbf') }).features
    expect(lines[0].geometry.coordinates).toEqual(ridge)
    expect(lines[0].properties).toMatchObject({ name: 'Ridge', vertices: 3, rms_px: 0.42, min_angle: 12.5 })
    const [poly] = readShapefile({ shp: part('v.shp'), dbf: part('v.dbf') }).features
    expect(sorted(poly.geometry.coordinates[0])).toEqual(sorted(wall))
  })

  it('keep them in a GeoPackage, whose column says so', async () => {
    const sqlite3 = await sqlite3InitModule({ print: () => {}, printErr: () => {} })
    const layers = readGeoPackage(sqlite3, writeGeoPackage(sqlite3, layer3d, { table: 'v' }))
    const of = (type) => layers.flatMap((l) => l.features).find((f) => f.geometry.type === type)
    expect(of('LineString').geometry.coordinates).toEqual(ridge)
    expect(of('Polygon').geometry.coordinates).toEqual([wall])
    expect(of('LineString').properties).toMatchObject({ name: 'Ridge', rms_px: 0.42 })
    const { bytes } = gpkgGeometry(layer3d.features[1].geometry, 25832, { z: true })
    expect(new DataView(bytes.buffer).getUint32(41, true)).toBe(1002) // LineString Z
  })

  it('keep them in DXF as 3D polylines, a wall with its four corners', () => {
    const lines = vectorsToDxf(layer3d)
      .split('\n')
      .map((s) => s.trim())
    const at = lines.flatMap((v, i) => (v === 'POLYLINE' ? [i] : []))
    const flag = (i) => Number(lines[lines.indexOf('70', i) + 1])
    expect(at.map(flag)).toEqual([8 | 1, 8]) // 3D and closed; 3D
    const vertices = lines.slice(at[0], at[1]).filter((v, i, a) => v === 'VERTEX' && a[i - 1] === '0')
    expect(vertices).toHaveLength(4)
    expect(lines).toContain('413.5')
  })

  it('are 2D again when any point has none', () => {
    const mixed = fc(layer3d.features[1], line(400, false, [[X, Y], [X + 1, Y]])) // prettier-ignore
    const dv = new DataView(vectorsToShapefiles(mixed)[0].data.buffer)
    expect(dv.getInt32(32, true)).toBe(3)
  })
})
