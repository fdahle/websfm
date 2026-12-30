// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import {
  parseGeoJson,
  polygonSetToGeoJson,
  posesToGeoJson,
  looksLikeGeoJson,
  guessNameKey,
  geoJsonToGcps,
  geoJsonToFootprints,
  geoJsonToLines,
  classifyFeatures,
} from './geojson.js'

const pointFeature = (coords, props = {}) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: coords },
  properties: props,
})

const polyFeature = (rings, props = {}) => ({
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates: rings },
  properties: props,
})

describe('parseGeoJson', () => {
  it('classifies a FeatureCollection of points', () => {
    const fc = {
      type: 'FeatureCollection',
      features: [pointFeature([1, 2], { name: 'A' }), pointFeature([3, 4], { name: 'B' })],
    }
    const r = parseGeoJson(JSON.stringify(fc))
    expect(r.kind).toBe('points')
    expect(r.features).toHaveLength(2)
    expect(r.propertyKeys).toEqual(['name'])
  })

  it('classifies polygons', () => {
    const fc = {
      type: 'FeatureCollection',
      features: [
        polyFeature([
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
        ]),
      ],
    }
    expect(parseGeoJson(JSON.stringify(fc)).kind).toBe('polygons')
  })

  it('classifies a mixed collection', () => {
    const fc = {
      type: 'FeatureCollection',
      features: [
        pointFeature([1, 2]),
        polyFeature([
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
        ]),
      ],
    }
    expect(parseGeoJson(JSON.stringify(fc)).kind).toBe('mixed')
  })

  it('accepts a single bare Feature', () => {
    const r = parseGeoJson(JSON.stringify(pointFeature([1, 2])))
    expect(r.kind).toBe('points')
    expect(r.features).toHaveLength(1)
  })

  it('accepts a bare geometry', () => {
    const r = parseGeoJson(JSON.stringify({ type: 'Point', coordinates: [1, 2] }))
    expect(r.kind).toBe('points')
    expect(r.features).toHaveLength(1)
  })

  it('returns empty on invalid JSON', () => {
    const r = parseGeoJson('not json {')
    expect(r).toMatchObject({ kind: 'empty', features: [], sourceCrs: 'EPSG:4326' })
  })

  it('reads an EPSG source CRS from the crs member', () => {
    const fc = {
      type: 'FeatureCollection',
      crs: { properties: { name: 'urn:ogc:def:crs:EPSG::32632' } },
      features: [pointFeature([1, 2])],
    }
    expect(parseGeoJson(JSON.stringify(fc)).sourceCrs).toBe('EPSG:32632')
  })

  it('defaults source CRS to EPSG:4326 when none is present', () => {
    expect(parseGeoJson(JSON.stringify(pointFeature([1, 2]))).sourceCrs).toBe('EPSG:4326')
  })
})

describe('looksLikeGeoJson', () => {
  it('accepts .geojson / .json extensions', () => {
    expect(looksLikeGeoJson('points.geojson', '')).toBe(true)
    expect(looksLikeGeoJson('data.json', '')).toBe(true)
  })

  it('sniffs the content for a GeoJSON type token', () => {
    expect(looksLikeGeoJson('data.txt', '{"type":"FeatureCollection","features":[]}')).toBe(true)
  })

  it('rejects plain delimited text', () => {
    expect(looksLikeGeoJson('gcps.csv', 'name,x,y\nA,1,2')).toBe(false)
  })
})

describe('guessNameKey', () => {
  it('prefers "name" over other keys', () => {
    expect(guessNameKey(['id', 'name', 'label'])).toBe('name')
  })

  it('is case-insensitive but returns the original key', () => {
    expect(guessNameKey(['Foo', 'ID'])).toBe('ID')
  })

  it('falls back to the first key when none match', () => {
    expect(guessNameKey(['foo', 'bar'])).toBe('foo')
  })

  it('returns null with no keys', () => {
    expect(guessNameKey([])).toBeNull()
  })
})

describe('geoJsonToGcps', () => {
  it('converts Point features into GCPs with numeric coordinates', () => {
    const gcps = geoJsonToGcps([pointFeature([10, 20, 30], { name: 'P1' })], 'name')
    expect(gcps).toEqual([
      {
        name: 'P1',
        x: 10,
        y: 20,
        z: 30,
        accuracyX: null,
        accuracyY: null,
        accuracyZ: null,
        correlationXY: null,
        correlationXZ: null,
        correlationYZ: null,
        observations: [],
      },
    ])
  })

  it('expands a MultiPoint into one GCP per coordinate', () => {
    const f = {
      type: 'Feature',
      geometry: {
        type: 'MultiPoint',
        coordinates: [
          [1, 2],
          [3, 4],
        ],
      },
      properties: {},
    }
    const gcps = geoJsonToGcps([f], null)
    expect(gcps.map((g) => [g.x, g.y])).toEqual([
      [1, 2],
      [3, 4],
    ])
    expect(gcps[0].name).toBe('GCP 1')
  })

  it('skips non-Point geometries', () => {
    const gcps = geoJsonToGcps(
      [
        polyFeature([
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
        ]),
      ],
      null,
    )
    expect(gcps).toHaveLength(0)
  })

  it('sets z to null when there is no third coordinate', () => {
    const gcps = geoJsonToGcps([pointFeature([1, 2])], null)
    expect(gcps[0].z).toBeNull()
  })
})

describe('geoJsonToGcps reads no value as none', () => {
  it('keeps a null or empty accuracy empty, not 0', () => {
    const [g] = geoJsonToGcps([pointFeature([1, 2, null], { name: 'A', accuracyZ: null, accuracyX: '' })], 'name')
    expect([g.z, g.accuracyZ, g.accuracyX]).toEqual([null, null, null])
  })
})

describe('geoJsonToFootprints', () => {
  it('extracts a polygon ring', () => {
    const fps = geoJsonToFootprints(
      [
        polyFeature(
          [
            [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 0],
            ],
          ],
          { name: 'F1' },
        ),
      ],
      'name',
    )
    expect(fps).toHaveLength(1)
    expect(fps[0]).toMatchObject({ name: 'F1', imageName: 'F1' })
    expect(fps[0].rings[0]).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ])
  })

  it('expands a MultiPolygon into one footprint per part', () => {
    const f = {
      type: 'Feature',
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [
            [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 0],
            ],
          ],
          [
            [
              [5, 5],
              [6, 5],
              [6, 6],
              [5, 5],
            ],
          ],
        ],
      },
      properties: {},
    }
    const fps = geoJsonToFootprints([f], null)
    expect(fps).toHaveLength(2)
  })

  it('drops degenerate rings with fewer than 3 points', () => {
    const fps = geoJsonToFootprints(
      [
        polyFeature([
          [
            [0, 0],
            [1, 1],
          ],
        ]),
      ],
      null,
    )
    expect(fps).toHaveLength(0)
  })

  it('skips non-Polygon geometries', () => {
    const fps = geoJsonToFootprints([pointFeature([1, 2])], null)
    expect(fps).toHaveLength(0)
  })
})

describe('polygonSetToGeoJson', () => {
  it('writes a line layer (contours) as LineStrings with elevation and index', () => {
    const lines = {
      name: 'Contours 5 m',
      kind: 'lines',
      footprints: [
        {
          id: 'c',
          level: 25,
          index: true,
          lines: [
            [
              [0, 0],
              [1, 0],
              [1, 1],
            ],
          ],
        },
        {
          id: 'd',
          level: 20,
          index: false,
          lines: [
            [
              [2, 2],
              [3, 3],
            ],
          ],
        },
      ],
    }
    const fc = polygonSetToGeoJson(lines, { crs: 'EPSG:32632' })
    expect(fc.features.map((f) => f.geometry.type)).toEqual(['LineString', 'LineString'])
    expect(fc.features[0].properties).toEqual({ elevation: 25, index: true })
    expect(fc.features[1].geometry.coordinates).toEqual([
      [2, 2],
      [3, 3],
    ])
  })

  it('writes an imported line with several parts as one MultiLineString, as it came', () => {
    const imported = {
      source: 'imported',
      footprints: [
        {
          id: 'r',
          name: 'Road 7',
          level: null,
          lines: [
            [
              [0, 0],
              [1, 0],
            ],
            [
              [2, 0],
              [3, 1],
            ],
          ],
        },
      ],
    }
    const fc = polygonSetToGeoJson(imported)
    expect(fc.features).toHaveLength(1)
    expect(fc.features[0].geometry.type).toBe('MultiLineString')
    expect(fc.features[0].properties.name).toBe('Road 7')
    // Read back, it is one line again with both parts.
    const back = geoJsonToLines(fc.features, 'name')
    expect(back).toHaveLength(1)
    expect(back[0].paths).toHaveLength(2)
  })

  const set = {
    name: 'Footprints',
    footprints: [
      {
        id: 'a',
        imageName: 'IMG_1.jpg',
        rings: [
          [
            [0, 0],
            [2, 0],
            [2, 2],
            [0, 2],
          ],
        ],
      },
      { id: 'b', imageName: 'IMG_2.jpg', rings: [] },
    ],
  }

  it('writes closed Polygon features named by image, with the project CRS', () => {
    const fc = polygonSetToGeoJson(set, { crs: 'EPSG:32632' })
    expect(fc.crs.properties.name).toBe('EPSG:32632')
    expect(fc.features).toHaveLength(1)
    expect(fc.features[0].properties.name).toBe('IMG_1.jpg')
    expect(fc.features[0].geometry.coordinates[0]).toEqual([
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
      [0, 0],
    ])
  })

  it('round-trips through the importer', () => {
    const parsed = parseGeoJson(JSON.stringify(polygonSetToGeoJson(set, { crs: 'EPSG:32632' })))
    expect(parsed.sourceCrs).toBe('EPSG:32632')
    const fps = geoJsonToFootprints(parsed.features, 'name')
    expect(fps.map((f) => f.imageName)).toEqual(['IMG_1.jpg'])
  })

  it('leaves out a CRS that is not an EPSG code', () => {
    expect(polygonSetToGeoJson(set, { crs: '+proj=utm +zone=32' }).crs).toBeUndefined()
  })

  it('writes WGS 84 with no crs member when reprojected', () => {
    const fc = polygonSetToGeoJson(set, { crs: 'EPSG:32632', reproject: ([x, y]) => [x + 10, y + 50] })
    expect(fc.crs).toBeUndefined()
    expect(fc.features[0].geometry.coordinates[0][2]).toEqual([12, 52])
  })
})

describe('posesToGeoJson', () => {
  const poses = [
    { imageName: 'a.jpg', x: 1, y: 2, z: 3, omega: 4, phi: 5, kappa: 6, accuracyX: 0.1, accXYZ: 5, accAngle: 2 },
  ]

  it('writes one 3D point per camera with its angles and accuracies', () => {
    const fc = posesToGeoJson(poses, { crs: 'EPSG:32632' })
    expect(fc.crs.properties.name).toBe('EPSG:32632')
    expect(fc.features[0].geometry).toEqual({ type: 'Point', coordinates: [1, 2, 3] })
    expect(fc.features[0].properties).toEqual({
      name: 'a.jpg',
      omega: 4,
      phi: 5,
      kappa: 6,
      accuracy_x: 0.1,
      accuracy_y: 5,
      accuracy_z: 5,
      accuracy_omega: 2,
      accuracy_phi: 2,
      accuracy_kappa: 2,
    })
  })

  it('leaves out what is turned off, and keeps the height as a property in WGS 84', () => {
    const fc = posesToGeoJson(poses, { reproject: () => [7, 51], orientation: false, accuracy: false })
    expect(fc.crs).toBeUndefined()
    expect(fc.features[0].geometry.coordinates).toEqual([7, 51])
    expect(fc.features[0].properties).toEqual({ name: 'a.jpg', Z: 3 })
  })

  it('reads back as GCP-style points named by image', () => {
    const parsed = parseGeoJson(JSON.stringify(posesToGeoJson(poses, { crs: 'EPSG:32632' })))
    expect(parsed.sourceCrs).toBe('EPSG:32632')
    expect(guessNameKey(Object.keys(parsed.features[0].properties))).toBe('name')
  })
})

const lineFeature = (coords, props = {}) => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates: coords },
  properties: props,
})

describe('classifyFeatures with lines', () => {
  const poly = polyFeature([
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ],
  ])
  const line = lineFeature([
    [0, 0],
    [5, 5],
  ])

  it('names a file of lines alone "lines"', () => {
    const r = classifyFeatures([line, line], 'EPSG:25832')
    expect(r).toMatchObject({ kind: 'lines', hasLines: true, hasPoints: false, hasPolygons: false })
  })

  it('names lines with points or polygons "mixed", and says which it holds', () => {
    expect(classifyFeatures([line, pointFeature([1, 2])], null)).toMatchObject({
      kind: 'mixed',
      hasPoints: true,
      hasLines: true,
      hasPolygons: false,
    })
    expect(classifyFeatures([line, poly], null)).toMatchObject({ kind: 'mixed', hasPolygons: true, hasLines: true })
  })

  it('finds a GeoJSON of lines by its content', () => {
    expect(looksLikeGeoJson('roads.txt', JSON.stringify(line))).toBe(true)
  })
})

describe('geoJsonToLines', () => {
  it('keeps a MultiLineString as one line with its parts, named by the name field', () => {
    const f = {
      type: 'Feature',
      properties: { name: 'Weg' },
      geometry: {
        type: 'MultiLineString',
        coordinates: [
          [
            [0, 0],
            [1, 1],
          ],
          [
            [2, 2],
            [3, 3],
            [4, 2],
          ],
        ],
      },
    }
    const [l] = geoJsonToLines([f, pointFeature([9, 9])], 'name')
    expect(l.name).toBe('Weg')
    expect(l.paths).toEqual([
      [
        [0, 0],
        [1, 1],
      ],
      [
        [2, 2],
        [3, 3],
        [4, 2],
      ],
    ])
  })

  it('takes the height from a height property, whatever its case', () => {
    const [a, b] = geoJsonToLines(
      [
        lineFeature(
          [
            [0, 0],
            [1, 1],
          ],
          { ELEV: 120 },
        ),
        lineFeature(
          [
            [0, 0],
            [1, 1],
          ],
          { Elevation: '125.5' },
        ),
      ],
      null,
    )
    expect([a.level, b.level]).toEqual([120, 125.5])
  })

  it('takes the height from the Z all vertices share, and none when they differ', () => {
    const [flat, sloped] = geoJsonToLines(
      [
        lineFeature([
          [0, 0, 340],
          [1, 1, 340],
        ]),
        lineFeature([
          [0, 0, 340],
          [1, 1, 341],
        ]),
      ],
      null,
    )
    expect(flat.level).toBe(340)
    expect(sloped.level).toBeNull()
    const [zero] = geoJsonToLines(
      [
        lineFeature([
          [0, 0, 0],
          [1, 1, 0],
        ]),
      ],
      null,
    )
    expect(zero.level).toBeNull() // 2D lines written as 3D
    expect(flat.paths[0]).toEqual([
      [0, 0],
      [1, 1],
    ])
  })

  it('reads an empty height property as no height, not 0', () => {
    const line = (props) =>
      lineFeature(
        [
          [0, 0, 7],
          [1, 1, 7],
        ],
        props,
      )
    const [a, b] = geoJsonToLines([line({ elev: null }), line({ elev: '' })], null)
    expect([a.level, b.level]).toEqual([7, 7])
    const [c] = geoJsonToLines(
      [
        lineFeature(
          [
            [0, 0],
            [1, 1],
          ],
          { elev: null },
        ),
      ],
      null,
    )
    expect(c.level).toBeNull()
  })

  it('drops a part of fewer than two vertices, and a line with no part left', () => {
    const lines = geoJsonToLines(
      [
        lineFeature([[0, 0]]),
        lineFeature([
          [0, 0],
          [null, 1],
          [2, 2],
        ]),
      ],
      null,
    )
    expect(lines).toHaveLength(1)
    expect(lines[0].name).toBe('Line 1')
    expect(lines[0].paths).toEqual([
      [
        [0, 0],
        [2, 2],
      ],
    ])
  })

  it('round-trips an imported line layer through the GeoJSON export', () => {
    const set = {
      name: 'roads',
      source: 'imported',
      kind: 'lines',
      footprints: [
        {
          id: 'a',
          name: 'B 27',
          level: null,
          lines: [
            [
              [0, 0],
              [10, 5],
            ],
          ],
        },
        {
          id: 'b',
          name: 'Contour',
          level: 350,
          lines: [
            [
              [1, 1],
              [2, 2],
            ],
          ],
        },
      ],
    }
    const parsed = parseGeoJson(JSON.stringify(polygonSetToGeoJson(set, { crs: 'EPSG:25832' })))
    expect(parsed).toMatchObject({ kind: 'lines', sourceCrs: 'EPSG:25832' })
    const back = geoJsonToLines(parsed.features, 'name')
    expect(back.map((l) => [l.name, l.level, l.paths])).toEqual(
      set.footprints.map((fp) => [fp.name, fp.level, fp.lines]),
    )
  })
})
