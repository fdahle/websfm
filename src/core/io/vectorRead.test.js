// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { readFileSync } from 'node:fs'
import sqlite3InitModule from '@sqlite.org/sqlite-wasm'
import { beforeAll, describe, expect, it } from 'vitest'
import { groupRings, prjEpsg, readDbf, readGeoPackage, readShapefile, readWkb, shapefileParts } from './vectorRead.js'
import { vectorsToShapefiles, writeGeoPackage } from './vectorFormats.js'
import { classifyFeatures, geoJsonToLines } from './geojson.js'

// fixtures/: written by GDAL 3.13 (ogr2ogr, ghcr.io/osgeo/gdal:ubuntu-small-3.13.0) from
// two small GeoJSON files made for these tests, in EPSG:25832:
//   site.gpkg   layers `areas` (a polygon with a hole, "Hof Süd", area 12.5, ok true; a
//               two-part multipolygon "Two parts") and `gcps` (two 3D points, "GCP 1"
//               at 500010.5 5400020.25 101.75 and "Größe" at 500030 5400040 99.5);
//   areas.*     the same polygons as a shapefile: ESRI WKT .prj without an EPSG code,
//               a Latin-1 table named only by its language driver byte (no .cpg);
//   gcps.*      the points as a PointZ shapefile, its table ISO-8859-1 by its .cpg;
//   roads.*     lines as a PolyLineZ shapefile, UTF-8 by its .cpg, fields `name` and
//               `ELEV`: "Hauptstraße" (3 vertices, Z 0, no ELEV), "Höhenlinie 412" (two
//               parts, Z and ELEV 412.5), "Bruchkante" (Z 98.25, no ELEV).
const fixture = (name) => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)))
const text = (name) => new TextDecoder().decode(fixture(name))

let sqlite3
beforeAll(async () => {
  sqlite3 = await sqlite3InitModule({ print: () => {}, printErr: () => {} })
})

const X = 500000,
  Y = 5400000

describe('readGeoPackage', () => {
  it('reads every feature table of a GDAL GeoPackage, its CRS, holes, heights and names', () => {
    const layers = readGeoPackage(sqlite3, fixture('site.gpkg'))
    expect(layers.map((l) => [l.table, l.crs, l.features.length])).toEqual([
      ['areas', 'EPSG:25832', 2],
      ['gcps', 'EPSG:25832', 2],
    ])
    const [hof, two] = layers[0].features
    expect(hof.properties).toEqual({ name: 'Hof Süd', area: 12.5, ok: 1 }) // no fid: the row id
    expect(hof.geometry.type).toBe('Polygon')
    expect(hof.geometry.coordinates).toHaveLength(2)
    expect(hof.geometry.coordinates[1][0]).toEqual([X + 20, Y + 20])
    expect(two.geometry.type).toBe('MultiPolygon')
    expect(two.geometry.coordinates).toHaveLength(2)
    const gcps = layers[1].features
    expect(gcps.map((f) => [f.properties.name, f.geometry.coordinates])).toEqual([
      ['GCP 1', [X + 10.5, Y + 20.25, 101.75]],
      ['Größe', [X + 30, Y + 40, 99.5]],
    ])
  })

  it('opens a GeoPackage left in WAL mode', () => {
    const bytes = fixture('site.gpkg')
    bytes[18] = bytes[19] = 2
    expect(readGeoPackage(sqlite3, bytes).map((l) => l.features.length)).toEqual([2, 2])
    // Marked as a rollback database in SQLite's copy only.
    expect([bytes[18], bytes[19]]).toEqual([2, 2])
  })

  it('reads back what the GeoPackage export writes', () => {
    const fc = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'IMG_1.JPG' },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [X, Y],
                [X + 9, Y],
                [X + 9, Y + 9],
                [X, Y + 9],
                [X, Y],
              ],
            ],
          },
        },
      ],
    }
    const bytes = writeGeoPackage(sqlite3, fc, {
      table: 'footprints',
      srs: { id: 25832, organization: 'EPSG', orgId: 25832, name: 'EPSG:25832', wkt: 'PROJCS["x"]' },
    })
    const [layer] = readGeoPackage(sqlite3, bytes)
    expect(layer.crs).toBe('EPSG:25832')
    expect(layer.features[0].properties.name).toBe('IMG_1.JPG')
    expect(layer.features[0].geometry).toEqual(fc.features[0].geometry)
  })

  it('refuses a file that is not SQLite', () => {
    expect(() => readGeoPackage(sqlite3, new Uint8Array(200))).toThrow(/not a GeoPackage/)
  })
})

describe('readShapefile', () => {
  it('reads a GDAL polygon shapefile: rings into polygons and holes, ESRI .prj, Latin-1 names', () => {
    const r = readShapefile({ shp: fixture('areas.shp'), dbf: fixture('areas.dbf'), prj: text('areas.prj') })
    expect(r.crs).toBe('EPSG:25832') // ETRS_1989_UTM_Zone_32N
    expect(r.features.map((f) => [f.properties.name, f.geometry.type])).toEqual([
      ['Hof Süd', 'Polygon'],
      ['Two parts', 'MultiPolygon'],
    ])
    expect(r.features[0].properties.area).toBe(12.5)
    const [outer, hole] = r.features[0].geometry.coordinates
    expect(outer).toHaveLength(5)
    expect(hole).toHaveLength(5)
    expect(hole.every(([x, y]) => x >= X + 20 && x <= X + 40 && y >= Y + 20 && y <= Y + 40)).toBe(true)
  })

  it('reads PointZ heights and a table its .cpg calls ISO-8859-1', () => {
    const r = readShapefile({
      shp: fixture('gcps.shp'),
      dbf: fixture('gcps.dbf'),
      prj: text('gcps.prj'),
      cpg: text('gcps.cpg'),
    })
    expect(r.features.map((f) => [f.properties.name, f.geometry])).toEqual([
      ['GCP 1', { type: 'Point', coordinates: [X + 10.5, Y + 20.25, 101.75] }],
      ['Größe', { type: 'Point', coordinates: [X + 30, Y + 40, 99.5] }],
    ])
  })

  it('reads back what the Shapefile export writes, found among a zip’s entries', () => {
    const fc = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Bäume €' },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [X, Y],
                [X + 9, Y],
                [X + 9, Y + 9],
                [X, Y + 9],
                [X, Y],
              ],
            ],
          },
        },
      ],
    }
    const files = vectorsToShapefiles(fc, { base: 'Area', prj: 'PROJCS["x",AUTHORITY["EPSG","25833"]]' })
    // Another case for the stem, as an archive from Windows may have.
    const entries = Object.fromEntries(files.map((f) => [`dir/${f.name.replace('Area.shp', 'AREA.SHP')}`, f.data]))
    const parts = shapefileParts(entries)
    expect(parts.base).toBe('AREA')
    const r = readShapefile(parts)
    expect(r.crs).toBe('EPSG:25833')
    expect(r.features[0].properties.name).toBe('Bäume €')
    // The writer turns the outer ring clockwise; the reader keeps the file's order.
    expect(new Set(r.features[0].geometry.coordinates[0].map(String))).toEqual(
      new Set(fc.features[0].geometry.coordinates[0].map(String)),
    )
  })

  it('leaves out deleted records and null shapes', () => {
    const shp = fixture('gcps.shp'),
      dbf = fixture('gcps.dbf')
    const headerLength = new DataView(dbf.buffer).getUint16(8, true)
    dbf[headerLength] = 0x2a // the first record deleted
    const r = readShapefile({ shp, dbf, cpg: 'ISO-8859-1' })
    expect(r.features.map((f) => f.properties.name)).toEqual(['Größe'])
    expect(r.crs).toBe(null)
  })

  it('refuses a MultiPatch record rather than read it as a point', () => {
    // A 100-byte header and one type-31 record (its box and an empty patch list).
    const record = 4 + 32 + 8
    const bytes = new Uint8Array(100 + 8 + record)
    const dv = new DataView(bytes.buffer)
    dv.setInt32(0, 9994, false)
    dv.setInt32(24, bytes.length / 2, false)
    dv.setInt32(28, 1000, true)
    dv.setInt32(32, 31, true)
    dv.setInt32(100, 1, false)
    dv.setInt32(104, record / 2, false)
    dv.setInt32(108, 31, true)
    dv.setFloat64(112, 10, true)
    dv.setFloat64(120, 20, true)
    expect(() => readShapefile({ shp: bytes })).toThrow(/shape type 31 is not supported/)
  })

  it('finds no shapefile among other files', () => {
    expect(shapefileParts({ 'a.dbf': new Uint8Array(1), 'a.txt': new Uint8Array(1) })).toBe(null)
  })
})

describe('readDbf', () => {
  it('decodes by the language driver byte when there is no .cpg', () => {
    const dbf = fixture('gcps.dbf')
    dbf[29] = 0xc9 // Windows-1251: the Latin-1 bytes of "ö" and "ß" read as Cyrillic
    expect(readDbf(dbf).records.map((r) => r.name)).toEqual(['GCP 1', 'Grцяe'.replace('я', 'Я')])
  })
  // The fixture's "name" column renamed to `bytes` (at most 11, NUL-padded).
  const renamed = (bytes) => {
    const dbf = fixture('gcps.dbf')
    dbf.fill(0, 32, 43)
    dbf.set(bytes, 32)
    return dbf
  }
  it("decodes column names as it does the table's text", () => {
    const utf8 = new TextEncoder().encode('Höhe')
    expect(readDbf(renamed(utf8), { cpg: 'UTF-8' }).fields[0].name).toBe('Höhe')
    expect(readDbf(renamed([0x48, 0xf6, 0x68, 0x65]), { cpg: '1252' }).fields[0].name).toBe('Höhe')
    // Ten bytes of "Übergröße" in UTF-8 end inside the ß: the half letter goes.
    const cut = new TextEncoder().encode('Übergrößen').subarray(0, 10)
    expect(readDbf(renamed(cut), { cpg: 'UTF-8' }).fields[0].name).toBe('Übergrö')
  })
  it('falls back to UTF-8, then Windows-1252, for a code page the browser cannot decode', () => {
    const dbf = fixture('gcps.dbf')
    dbf[29] = 0 // no language driver
    expect(readDbf(dbf, { cpg: '437' }).records.map((r) => r.name)).toEqual(['GCP 1', 'Größe'])
  })
})

describe('groupRings', () => {
  const sq = (x, y, s, ccw) => {
    const r = [
      [x, y],
      [x, y + s],
      [x + s, y + s],
      [x + s, y],
      [x, y],
    ] // clockwise (y up)
    return ccw ? r.reverse() : r
  }
  it('puts each hole in the outer ring that holds it', () => {
    const polys = groupRings([sq(0, 0, 10), sq(20, 0, 10), sq(22, 2, 2, true), sq(2, 2, 2, true)])
    expect(polys.map((p) => p.length)).toEqual([2, 2])
    expect(polys[1][1][0]).toEqual(sq(22, 2, 2, true)[0])
  })
  it('makes a polygon of each ring when no ring runs clockwise, and of a stray hole', () => {
    expect(groupRings([sq(0, 0, 1, true), sq(5, 5, 1, true)]).map((p) => p.length)).toEqual([1, 1])
    expect(groupRings([sq(0, 0, 1), sq(5, 5, 1, true)]).map((p) => p.length)).toEqual([1, 1])
  })
})

describe('readWkb', () => {
  function wkb(le, type, coords) {
    const b = new Uint8Array(5 + 8 * coords.length)
    const dv = new DataView(b.buffer)
    b[0] = le ? 1 : 0
    dv.setUint32(1, type >>> 0, le)
    coords.forEach((v, i) => dv.setFloat64(5 + 8 * i, v, le))
    return b
  }
  it('reads ISO Z, ZM and M points and the extended Z flag, in either byte order', () => {
    expect(readWkb(wkb(true, 1001, [1, 2, 3])).geometry.coordinates).toEqual([1, 2, 3])
    expect(readWkb(wkb(false, 3001, [1, 2, 3, 4])).geometry.coordinates).toEqual([1, 2, 3])
    expect(readWkb(wkb(true, 2001, [1, 2, 9])).geometry.coordinates).toEqual([1, 2])
    expect(readWkb(wkb(true, 0x80000001, [1, 2, 3])).geometry.coordinates).toEqual([1, 2, 3])
    expect(readWkb(wkb(true, 1001, [1, 2, 3])).end).toBe(29)
  })
  it('gives no geometry for an empty point', () => {
    expect(readWkb(wkb(true, 1, [NaN, NaN])).geometry).toBe(null)
  })
})

describe('prjEpsg', () => {
  it('reads the EPSG authority of the projected CRS, else ESRI’s names', () => {
    expect(
      prjEpsg(
        'PROJCS["WGS 84 / UTM zone 32N",GEOGCS["WGS 84",AUTHORITY["EPSG","4326"]],UNIT["metre",1],AUTHORITY["EPSG","32632"]]',
      ),
    ).toBe('EPSG:32632')
    expect(prjEpsg('PROJCS["WGS_1984_UTM_Zone_33S",GEOGCS["GCS_WGS_1984"]]')).toBe('EPSG:32733')
    expect(prjEpsg('PROJCS["NAD_1983_UTM_Zone_17N",GEOGCS["GCS_North_American_1983"]]')).toBe('EPSG:26917')
    expect(prjEpsg('GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984"]]')).toBe('EPSG:4326')
  })
  it('names no CRS for a projection it does not know, not even its geographic one', () => {
    expect(prjEpsg('PROJCS["Local_Grid",GEOGCS["GCS_WGS_1984"],PROJECTION["Transverse_Mercator"]]')).toBe(null)
    expect(prjEpsg('')).toBe(null)
  })
})

describe('a line shapefile from GDAL', () => {
  it('imports as lines with their names, parts and heights', () => {
    const read = readShapefile({
      shp: fixture('roads.shp'),
      dbf: fixture('roads.dbf'),
      prj: text('roads.prj'),
      cpg: text('roads.cpg'),
    })
    expect(read.crs).toBe('EPSG:25832')
    const parsed = classifyFeatures(read.features, read.crs)
    expect(parsed).toMatchObject({ kind: 'lines', hasLines: true })
    const lines = geoJsonToLines(parsed.features, 'name')
    expect(lines.map((l) => [l.name, l.level, l.paths.map((p) => p.length)])).toEqual([
      ['Hauptstraße', null, [3]],
      ['Höhenlinie 412', 412.5, [2, 3]],
      ['Bruchkante', 98.25, [2]],
    ])
    expect(lines[0].paths[0]).toEqual([
      [X, Y],
      [X + 50.5, Y + 20],
      [X + 80, Y + 60.25],
    ])
  })
})
