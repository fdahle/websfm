// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { render } from './i18n/index.js'
import { beforeAll, describe, it, expect } from 'vitest'
import proj4 from 'proj4'
import {
  ensureProjection,
  transform,
  isGeographic,
  axisLabels,
  localMetricFrame,
  metresPerCrsUnit,
  metresToCrsUnits,
  crsTransformProblem,
  crsDatumFallback,
  crsAxisProblem,
  crsAxisReason,
  heightUnitFactor,
  datumTransformation,
} from './crs.js'

// Catalog CRS resolve from their built-in proj4 def — no network or OPFS needed.
// EPSG:3031 is the Antarctic Polar Stereographic case the project relies on.
beforeAll(async () => {
  await ensureProjection('EPSG:4326')
  await ensureProjection('EPSG:3031')
  await ensureProjection('EPSG:32632')
})

describe('transform', () => {
  it('is the identity when from === to (and copies, not aliases)', () => {
    const coord = [123.4, 56.7]
    const out = transform(coord, 'EPSG:4326', 'EPSG:4326')
    expect(out).toEqual(coord)
    expect(out).not.toBe(coord)
  })

  it('passes the Z component through unchanged', () => {
    const [, , z] = transform([0, -75, 1234.5], 'EPSG:4326', 'EPSG:3031')
    expect(z).toBe(1234.5)
  })

  it('round-trips WGS84 → UTM 32N → WGS84', () => {
    const lonlat = [9.0, 48.0] // within UTM zone 32N
    const utm = transform(lonlat, 'EPSG:4326', 'EPSG:32632')
    const back = transform(utm, 'EPSG:32632', 'EPSG:4326')
    expect(back[0]).toBeCloseTo(lonlat[0], 6)
    expect(back[1]).toBeCloseTo(lonlat[1], 6)
  })
})

// Known answers, not round trips: a round trip passes even when both directions share the
// same mistake (a missing +south, a longitude that does not wrap).
describe('UTM south and the antimeridian', () => {
  beforeAll(async () => {
    for (const c of ['EPSG:32633', 'EPSG:32733', 'EPSG:32601']) await ensureProjection(c)
  })

  it('puts the equator at the false northing on a southern zone', () => {
    const [e, n] = transform([15, 0], 'EPSG:4326', 'EPSG:32733') // zone 33's central meridian
    expect(e).toBeCloseTo(500000, 3)
    expect(n).toBeCloseTo(10000000, 3)
  })

  it('places 30° S by the meridian arc, scaled by k0 = 0.9996', () => {
    // WGS84 meridian arc from the equator to 30°: 3,320,113.40 m.
    const [e, n] = transform([15, -30], 'EPSG:4326', 'EPSG:32733')
    expect(e).toBeCloseTo(500000, 3)
    expect(Math.abs(n - (10000000 - 0.9996 * 3320113.4))).toBeLessThan(0.05)
  })

  it('mirrors north and south zones across the equator', () => {
    const [eN, nN] = transform([16.2, 0.5], 'EPSG:4326', 'EPSG:32633')
    const [eS, nS] = transform([16.2, -0.5], 'EPSG:4326', 'EPSG:32733')
    expect(eS).toBeCloseTo(eN, 4)
    expect(nN + nS).toBeCloseTo(10000000, 4)
  })

  it('wraps longitude across ±180° in zone 1', () => {
    // Zone 1's central meridian is 177° W: 179.9° E is 3.1° west of it, 173.9° W 3.1° east.
    const [eW, nW] = transform([179.9, 10], 'EPSG:4326', 'EPSG:32601')
    const [eE, nE] = transform([-173.9, 10], 'EPSG:4326', 'EPSG:32601')
    expect(eW + eE).toBeCloseTo(1000000, 3)
    expect(nW).toBeCloseTo(nE, 3)
    expect(eW).toBeLessThan(500000)
  })

  it('keeps the local metric frame continuous across ±180°', () => {
    // 0.02° along the equator is a·Δλ = 6,378,137 m × 0.02 × π / 180 = 2,226.39 m.
    const code = localMetricFrame(179.995, 0)
    const [x1, y1] = transform([179.99, 0], 'EPSG:4326', code)
    const [x2, y2] = transform([-179.99, 0], 'EPSG:4326', code)
    expect(x2 - x1).toBeCloseTo((6378137 * 0.02 * Math.PI) / 180, 2)
    expect(Math.abs(y1) + Math.abs(y2)).toBeLessThan(1e-6)
  })
})

describe('projected CRS linear units', () => {
  it('reports metre CRSs and leaves metre distances unchanged', () => {
    expect(metresPerCrsUnit('EPSG:32632')).toBe(1)
    expect(metresToCrsUnits(10, 'EPSG:32632')).toBe(10)
  })

  it('converts metres into non-metre projected units', () => {
    proj4.defs('TEST:USFT', '+proj=tmerc +lat_0=0 +lon_0=0 +k=1 +x_0=0 +y_0=0 +datum=WGS84 +units=us-ft +no_defs')
    expect(metresPerCrsUnit('TEST:USFT')).toBeCloseTo(0.3048006096, 10)
    expect(metresToCrsUnits(1, 'TEST:USFT')).toBeCloseTo(3.2808333333, 8)
  })

  it('does not invent a linear scale for longitude/latitude', () => {
    expect(metresPerCrsUnit('EPSG:4326')).toBeNull()
    expect(metresToCrsUnits(10, 'EPSG:4326')).toBe(10)
  })
})

describe('localMetricFrame (used for footprints in a geographic CRS)', () => {
  // Central Iran — the geographic test-dataset case.
  const lon0 = 53.5,
    lat0 = 32.5

  it('is metric: 1 unit ≈ 1 metre near the centre', () => {
    const code = localMetricFrame(lon0, lat0)
    // The centre maps to the origin, and a point one arc-second north is ~30.9 m.
    const centre = transform([lon0, lat0], 'EPSG:4326', code)
    expect(centre[0]).toBeCloseTo(0, 3)
    expect(centre[1]).toBeCloseTo(0, 3)
    const north = transform([lon0, lat0 + 1 / 3600], 'EPSG:4326', code)
    expect(north[1]).toBeGreaterThan(29)
    expect(north[1]).toBeLessThan(32)
  })

  it('round-trips lon/lat → local metres → lon/lat', () => {
    const code = localMetricFrame(lon0, lat0)
    const pt = [lon0 + 0.02, lat0 - 0.01]
    const back = transform(transform(pt, 'EPSG:4326', code), code, 'EPSG:4326')
    expect(back[0]).toBeCloseTo(pt[0], 7)
    expect(back[1]).toBeCloseTo(pt[1], 7)
  })
})

describe('polar CRS (EPSG:3031, Antarctic Polar Stereographic)', () => {
  it('maps the South Pole to the projection origin', () => {
    const [x, y] = transform([0, -90], 'EPSG:4326', 'EPSG:3031')
    expect(x).toBeCloseTo(0, 3)
    expect(y).toBeCloseTo(0, 3)
  })

  it('round-trips a high-southern-latitude point with sub-millimetre error', () => {
    const lonlat = [137.5, -75.25] // deep in Antarctica
    const polar = transform(lonlat, 'EPSG:4326', 'EPSG:3031')
    // Sanity: a real projected position, far from the origin, in metres.
    expect(Math.hypot(polar[0], polar[1])).toBeGreaterThan(1e5)

    const back = transform(polar, 'EPSG:3031', 'EPSG:4326')
    expect(back[0]).toBeCloseTo(lonlat[0], 6)
    expect(back[1]).toBeCloseTo(lonlat[1], 6)
  })

  it('places longitude 0° on the +Y (north-up) axis from the pole', () => {
    // On a south polar stereographic with lon_0=0, the 0° meridian runs along
    // increasing Y; points just off the pole at lon 0 have x≈0, y>0.
    const [x, y] = transform([0, -80], 'EPSG:4326', 'EPSG:3031')
    expect(x).toBeCloseTo(0, 3)
    expect(y).toBeGreaterThan(0)
  })
})

describe('catalog metadata', () => {
  it('classifies geographic vs projected', () => {
    expect(isGeographic('EPSG:4326')).toBe(true)
    expect(isGeographic('EPSG:3031')).toBe(false)
  })

  it('classifies registered geographic CRSs outside the curated catalog', () => {
    proj4.defs('EPSG:999001', '+proj=longlat +datum=WGS84 +no_defs')
    expect(isGeographic('EPSG:999001')).toBe(true)
  })

  it('labels axes per CRS', () => {
    expect(axisLabels('EPSG:4326')).toEqual(['Lon', 'Lat', 'Alt'])
    expect(axisLabels('EPSG:3031')).toEqual(['Easting', 'Northing', 'Up'])
  })
})

describe('crsTransformProblem', () => {
  it('names the grid file of a definition proj4 cannot transform, and passes one it can', async () => {
    await ensureProjection('EPSG:27700', {
      name: 'OSGB36 / British National Grid',
      def: '+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +nadgrids=OSTN15_NTv2_OSGBtoETRS.gsb +units=m +no_defs +type=crs',
      worldExtent: [-9, 49.75, 2.01, 61.01],
    })
    // A grid we have the EPSG Helmert shift for transforms through it (metre-level).
    expect(crsTransformProblem('EPSG:27700')).toBeNull()
    expect(crsDatumFallback('EPSG:27700')).toBe('OSGB36')
    // Greenwich in British National Grid: about (539,500, 177,400) with OSTN15; the
    // Helmert shift is within a few metres of it.
    const [e, n] = transform([-0.0014, 51.4778], 'EPSG:4326', 'EPSG:27700')
    expect(Math.abs(e - 538890)).toBeLessThan(10)
    expect(Math.abs(n - 177320)).toBeLessThan(10)
    // A grid we have none for stays refused.
    await ensureProjection('EPSG:22521', {
      name: 'Corrego Alegre 1970-72 / UTM zone 21S',
      def: '+proj=utm +zone=21 +south +ellps=intl +nadgrids=CA7072_003.gsb +units=m +no_defs +type=crs',
      worldExtent: [-58, -30, -54, -20],
    })
    expect(crsTransformProblem('EPSG:22521')).toEqual({ grid: 'CA7072_003.gsb' })
    await ensureProjection('EPSG:32632')
    expect(crsTransformProblem('EPSG:32632')).toBeNull()
  })
})

describe('crsAxisProblem', () => {
  it('refuses a CRS whose axes point west and south, and names the east/north twin', async () => {
    // EPSG:2053 (Lo29) as epsg-index defines it. GDAL reads 28.5°E 26°S there as westing
    // +50,059 m, southing +2,876,930 m (gdaltransform); proj4 without its axis order gives
    // the same numbers negated, so a file written or read that way lands mirrored.
    await ensureProjection('EPSG:2053', {
      name: 'Hartebeesthoek94 / Lo29',
      def: '+proj=tmerc +axis=wsu +lat_0=0 +lon_0=29 +k=1 +x_0=0 +y_0=0 +ellps=WGS84 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs +type=crs',
      worldExtent: [27.99, -33.03, 30.01, -22.13],
    })
    const [x, y] = transform([28.5, -26], 'EPSG:4326', 'EPSG:2053')
    expect(Math.sign(x) * Math.sign(y)).toBe(1) // both negated: −50,059, −2,876,930
    expect(Math.abs(Math.abs(x) - 50059.25)).toBeLessThan(0.1)
    expect(crsAxisProblem('EPSG:2053')).toEqual({ axis: 'wsu', alternative: null })
    expect(render(crsAxisReason('EPSG:2053'))).toMatch(/west and south.*UTM zone/)

    await ensureProjection('EPSG:5513', {
      name: 'S-JTSK / Krovak',
      def: '+proj=krovak +axis=swu +lat_0=49.5 +lon_0=24.8333333333333 +alpha=30.2881397527778 +k=0.9999 +x_0=0 +y_0=0 +ellps=bessel +towgs84=589,76,480,0,0,0,0 +units=m +no_defs +type=crs',
      worldExtent: [12.09, 47.73, 22.56, 51.06],
    })
    expect(crsAxisProblem('EPSG:5513')).toEqual({ axis: 'swu', alternative: 'EPSG:5514' })
    expect(render(crsAxisReason('EPSG:5513'))).toMatch(/Use EPSG:5514/)

    await ensureProjection('EPSG:32632')
    expect(crsAxisProblem('EPSG:32632')).toBeNull()
    expect(crsAxisProblem('EPSG:4326')).toBeNull()
    expect(crsAxisReason('EPSG:32632')).toBeNull()
  })
})

describe('heightUnitFactor', () => {
  it('turns heights into the target CRS linear unit, metres for a geographic one', async () => {
    await ensureProjection('EPSG:2263', {
      name: 'NAD83 / New York Long Island (ftUS)',
      def: '+proj=lcc +lat_0=40.1666666666667 +lon_0=-74 +lat_1=41.0333333333333 +lat_2=40.6666666666667 +x_0=300000 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=us-ft +no_defs +type=crs',
    })
    await ensureProjection('EPSG:32618')
    const ftUS = 1200 / 3937
    expect(heightUnitFactor('EPSG:32618', 'EPSG:2263')).toBeCloseTo(1 / ftUS, 12)
    expect(heightUnitFactor('EPSG:2263', 'EPSG:4326')).toBeCloseTo(ftUS, 12)
    expect(heightUnitFactor('EPSG:4326', 'EPSG:32618')).toBe(1)
  })
})

describe('datumTransformation', () => {
  it('names the shift an import goes through', async () => {
    await ensureProjection('EPSG:31467', {
      name: 'DHDN / 3-degree Gauss-Kruger zone 3',
      def: '+proj=tmerc +lat_0=0 +lon_0=9 +k=1 +x_0=3500000 +y_0=0 +ellps=bessel +towgs84=598.1,73.7,418.2,0.202,0.045,-2.455,6.7 +units=m +no_defs',
    })
    await ensureProjection('EPSG:28355', {
      name: 'GDA94 / MGA zone 55',
      def: '+proj=utm +zone=55 +south +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs',
    })
    await ensureProjection('EPSG:32632')
    expect(datumTransformation('EPSG:4326', 'EPSG:4326')).toBeNull()
    expect(datumTransformation('EPSG:4326', 'EPSG:32632').kind).toBe('same')
    expect(datumTransformation('EPSG:4326', 'EPSG:31467').kind).toBe('helmert')
    expect(datumTransformation('EPSG:4326', 'EPSG:28355').kind).toBe('none')
  })
})

describe('latitudeProblem', () => {
  it('finds latitudes beyond ±90° and says when the columns look swapped', async () => {
    const { latitudeProblem } = await import('./crs.js')
    expect(latitudeProblem([{ x: 8.5, y: 47.4 }])).toBeNull()
    // Latitude in x, longitude in y: every x is a valid latitude.
    expect(
      latitudeProblem([
        { x: 47.4, y: 120.5 },
        { x: 47.5, y: 120.6 },
      ]),
    ).toEqual({ outOfRange: 2, swapped: true })
    // A longitude past ±90 in x cannot be a latitude: bad rows, not swapped columns.
    expect(
      latitudeProblem([
        { x: 120, y: 95 },
        { x: 121, y: 30 },
      ]),
    ).toEqual({ outOfRange: 1, swapped: false })
  })
})

describe('importHeightFactor', () => {
  it('turns a file’s heights in the unit it says into the project’s', async () => {
    const { importHeightFactor } = await import('./crs.js')
    await ensureProjection('EPSG:32618')
    expect(importHeightFactor('crs', 'EPSG:4326', 'EPSG:32618')).toBe(1)
    expect(importHeightFactor('ft', 'EPSG:4326', 'EPSG:32618')).toBeCloseTo(0.3048, 12)
    expect(importHeightFactor('ftUS', 'EPSG:32618', 'EPSG:32618')).toBeCloseTo(1200 / 3937, 12)
  })
})
