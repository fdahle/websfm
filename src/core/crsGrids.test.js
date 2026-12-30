// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { afterEach, describe, expect, it } from 'vitest'
import {
  addDatumGrid,
  crsDatumFallback,
  crsFallbackGrid,
  crsGridsInUse,
  crsTransformProblem,
  ensureProjection,
  forgetDatumGrids,
  loadDatumGrids,
  mandatoryGrids,
  projDefinition,
  transform,
  transformer,
} from './crs.js'
import { gridEdgeDef } from './datumGrids.js'
import { installCoreIo, resetCoreIo } from './coreIo.js'

// An NTv2 file (the format proj4 reads; longitudes positive west, angles in seconds)
// over [w, e] × [s, n] degrees east/north at `step` degrees, every node shifted by
// `dLat`, `dLon` arc-seconds (dLon positive west, as NTv2 stores it).
function ntv2({ w, e, s, n, step = 1, dLat = 0, dLon = 0 }) {
  const cols = Math.round((e - w) / step) + 1,
    rows = Math.round((n - s) / step) + 1
  const count = cols * rows
  const buf = new ArrayBuffer(176 + 176 + count * 16 + 16)
  const dv = new DataView(buf)
  const key = (off, k) => [...k.padEnd(8)].forEach((c, i) => dv.setUint8(off + i, c.charCodeAt(0)))
  const str = (off, k, v) => (key(off, k), key(off + 8, v))
  const int = (off, k, v) => (key(off, k), dv.setInt32(off + 8, v, true))
  const dbl = (off, k, v) => (key(off, k), dv.setFloat64(off + 8, v, true))
  int(0, 'NUM_OREC', 11)
  int(16, 'NUM_SREC', 11)
  int(32, 'NUM_FILE', 1)
  str(48, 'GS_TYPE', 'SECONDS')
  str(64, 'VERSION', 'TEST')
  str(80, 'SYSTEM_F', 'FROM')
  str(96, 'SYSTEM_T', 'TO')
  dbl(112, 'MAJOR_F', 6378137)
  dbl(128, 'MINOR_F', 6356752.314245)
  dbl(144, 'MAJOR_T', 6378137)
  dbl(160, 'MINOR_T', 6356752.314245)
  const g = 176
  str(g, 'SUB_NAME', 'TEST')
  str(g + 16, 'PARENT', 'NONE')
  str(g + 32, 'CREATED', '')
  str(g + 48, 'UPDATED', '')
  dbl(g + 64, 'S_LAT', s * 3600)
  dbl(g + 80, 'N_LAT', n * 3600)
  dbl(g + 96, 'E_LONG', -e * 3600)
  dbl(g + 112, 'W_LONG', -w * 3600)
  dbl(g + 128, 'LAT_INC', step * 3600)
  dbl(g + 144, 'LONG_INC', step * 3600)
  int(g + 160, 'GS_COUNT', count)
  for (let i = 0; i < count; i++) {
    const o = g + 176 + 16 * i
    dv.setFloat32(o, dLat, true)
    dv.setFloat32(o + 4, dLon, true)
  }
  key(g + 176 + count * 16, 'END')
  return buf
}

afterEach(() => {
  resetCoreIo()
  forgetDatumGrids()
})

describe('datum grids', () => {
  it('names only the grids a definition cannot do without', () => {
    expect(mandatoryGrids('+proj=longlat +nadgrids=@conus,@alaska,ntv2_0.gsb,@null')).toEqual(['ntv2_0.gsb'])
    expect(mandatoryGrids('+proj=merc +nadgrids=@null')).toEqual([])
    expect(mandatoryGrids('+proj=utm +zone=32 +datum=WGS84')).toEqual([])
  })

  it('makes a CRS that needed a grid transform, shifted by the grid', async () => {
    const def = '+proj=longlat +ellps=WGS84 +nadgrids=test_shift.gsb +no_defs'
    await ensureProjection('TEST:shift', { def, name: 'test', geographic: true, worldExtent: [0, 49, 4, 53] })
    // No grid and no Helmert stand-in for it: refused.
    expect(crsTransformProblem('TEST:shift')).toEqual({ grid: 'test_shift.gsb' })
    const res = await addDatumGrid('test_shift.gsb', ntv2({ w: 0, e: 4, s: 49, n: 53, dLat: 1.5, dLon: -2 }))
    expect(res).toMatchObject({ subgrids: 1, nodes: 25, codes: ['TEST:shift'] })
    expect(crsTransformProblem('TEST:shift')).toBeNull()
    expect(crsGridsInUse('TEST:shift')).toEqual(['test_shift.gsb'])
    // The grid gives the shift into WGS 84: 1.5" north, and 2" east (−2 positive west).
    const [lon, lat] = transform([2, 51], 'TEST:shift', 'EPSG:4326')
    expect((lat - 51) * 3600).toBeCloseTo(1.5, 4)
    expect((lon - 2) * 3600).toBeCloseTo(2, 4)
    // And back.
    const [lon0, lat0] = transform([lon, lat], 'EPSG:4326', 'TEST:shift')
    expect(lon0).toBeCloseTo(2, 9)
    expect(lat0).toBeCloseTo(51, 9)
  })

  it('takes the grid in place of a Helmert stand-in, and gives it back when forgotten', async () => {
    const def =
      '+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy ' +
      '+nadgrids=OSTN15_NTv2_OSGBtoETRS.gsb +units=m +no_defs'
    await ensureProjection('TEST:osgb', { def, name: 'British National Grid (test)' })
    expect(crsDatumFallback('TEST:osgb')).toBe('OSGB36')
    expect(crsFallbackGrid('TEST:osgb')).toBe('OSTN15_NTv2_OSGBtoETRS.gsb')
    const helmert = transform([400000, 300000], 'TEST:osgb', 'EPSG:4326')
    expect(projDefinition('TEST:osgb')).toContain('+towgs84=')

    // A grid of no shift: Airy coordinates read as if on WGS 84's datum, which the
    // Helmert shift (about 100 m here) does not do.
    await addDatumGrid('OSTN15_NTv2_OSGBtoETRS.gsb', ntv2({ w: -8, e: 2, s: 49, n: 61 }))
    expect(crsDatumFallback('TEST:osgb')).toBeNull()
    expect(projDefinition('TEST:osgb')).toContain('+nadgrids=OSTN15_NTv2_OSGBtoETRS.gsb')
    const gridded = transform([400000, 300000], 'TEST:osgb', 'EPSG:4326')
    const metres = Math.hypot((gridded[0] - helmert[0]) * 70000, (gridded[1] - helmert[1]) * 111000)
    expect(metres).toBeGreaterThan(50)

    forgetDatumGrids()
    expect(crsDatumFallback('TEST:osgb')).toBe('OSGB36')
    const again = transform([400000, 300000], 'TEST:osgb', 'EPSG:4326')
    expect(again[0]).toBeCloseTo(helmert[0], 9)
    expect(again[1]).toBeCloseTo(helmert[1], 9)
  })

  it('places a point outside a loaded grid by the Helmert stand-in, not as NaN', async () => {
    const def =
      '+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy ' +
      '+nadgrids=OSTN15_NTv2_OSGBtoETRS.gsb +units=m +no_defs'
    await ensureProjection('TEST:osgbedge', { def, name: 'British National Grid (edge test)' })
    // Before the grid: the Helmert shift everywhere.
    const inside = transform([400000, 300000], 'TEST:osgbedge', 'EPSG:4326')
    const outside = transform([400000, 1300000], 'TEST:osgbedge', 'EPSG:4326') // ~60.7° N
    // A grid that covers 49–55° N only.
    await addDatumGrid('OSTN15_NTv2_OSGBtoETRS.gsb', ntv2({ w: -8, e: 2, s: 49, n: 55 }))
    const gridIn = transform([400000, 300000], 'TEST:osgbedge', 'EPSG:4326')
    expect(Math.abs(gridIn[1] - inside[1]) * 111000).toBeGreaterThan(1) // the grid, not Helmert
    const edge = transform([400000, 1300000], 'TEST:osgbedge', 'EPSG:4326')
    expect(edge[0]).toBeCloseTo(outside[0], 9)
    expect(edge[1]).toBeCloseTo(outside[1], 9)
    const f = transformer('TEST:osgbedge', 'EPSG:4326')
    expect(f(400000, 1300000)[1]).toBeCloseTo(outside[1], 9)
    expect(f(400000, 300000)[1]).toBeCloseTo(gridIn[1], 9)
    // And back: a WGS 84 point north of the grid.
    const back = transform(outside, 'EPSG:4326', 'TEST:osgbedge')
    expect(back[0]).toBeCloseTo(400000, 2)
    expect(back[1]).toBeCloseTo(1300000, 2)
    expect(gridEdgeDef(def)).toContain('+towgs84=446.448')
    expect(gridEdgeDef('+proj=utm +zone=32 +datum=WGS84')).toBeNull()
  })

  it('reads a stored grid when a CRS that names it is defined (as a worker does)', async () => {
    const stored = ntv2({ w: 10, e: 12, s: 40, n: 42, dLat: 1 })
    const asked = []
    installCoreIo({ readDatumGrid: async (name) => (asked.push(name), name === 'stored.gsb' ? stored : null) })
    const def = '+proj=longlat +ellps=WGS84 +nadgrids=stored.gsb +no_defs'
    await ensureProjection('TEST:stored', { def, name: 'stored', geographic: true, worldExtent: [10, 40, 12, 42] })
    expect(crsTransformProblem('TEST:stored')).toBeNull()
    expect((transform([11, 41], 'TEST:stored', 'EPSG:4326')[1] - 41) * 3600).toBeCloseTo(1, 4)
    // Looked up once: a definition naming it again does not read storage again.
    await loadDatumGrids(def)
    expect(asked).toEqual(['stored.gsb'])
  })

  it('refuses a file that is not a grid', async () => {
    await expect(addDatumGrid('junk.gsb', new TextEncoder().encode('not a grid at all').buffer)).rejects.toThrow()
    await expect(addDatumGrid('empty.gsb', ntv2({ w: 0, e: 0, s: 0, n: 0 }).slice(0, 352))).rejects.toThrow()
  })
})
