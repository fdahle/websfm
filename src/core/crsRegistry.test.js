// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it, vi } from 'vitest'
import { loadCrsRegistry, normaliseCrsRecord, searchCrsRecords } from './crsRegistry.js'
import { axisLabels, crsInfo, ensureProjection } from './crs.js'
import { installCoreIo, resetCoreIo } from './coreIo.js'

const records = [
  { code: 'EPSG:4326', name: 'WGS 84', area: 'World', unit: 'degree' },
  { code: 'EPSG:28992', name: 'Amersfoort / RD New', area: 'Netherlands - onshore', unit: 'metre' },
  { code: 'EPSG:32632', name: 'WGS 84 / UTM zone 32N', area: 'Europe', unit: 'metre' },
]

describe('searchCrsRecords', () => {
  it('searches by numeric EPSG code with or without the authority prefix', () => {
    expect(searchCrsRecords(records, '28992')[0].code).toBe('EPSG:28992')
    expect(searchCrsRecords(records, 'EPSG:4326')[0].code).toBe('EPSG:4326')
  })

  it('searches names and areas using all query tokens', () => {
    expect(searchCrsRecords(records, 'rd netherlands')[0].code).toBe('EPSG:28992')
    expect(searchCrsRecords(records, 'wgs europe')[0].code).toBe('EPSG:32632')
  })

  it('ranks an exact code above other matches', () => {
    expect(searchCrsRecords(records, '4326').map((r) => r.code)).toEqual(['EPSG:4326'])
  })
})

describe('normaliseCrsRecord', () => {
  it('normalises codes and converts the EPSG index bbox to a world extent', () => {
    expect(
      normaliseCrsRecord({
        code: '28992',
        name: 'Amersfoort / RD New',
        kind: 'CRS-PROJCRS',
        proj4: '+proj=sterea',
        bbox: [53.7, 3.2, 50.7, 7.3],
      }),
    ).toMatchObject({
      code: 'EPSG:28992',
      geographic: false,
      worldExtent: [3.2, 50.7, 7.3, 53.7],
    })
  })

  it('passes registry metadata into the shared CRS helpers', async () => {
    const record = normaliseCrsRecord({
      code: '999002',
      name: 'Test geographic CRS',
      kind: 'CRS-GEOGCRS',
      proj4: '+proj=longlat +datum=WGS84 +no_defs',
      bbox: [90, -180, -90, 180],
    })
    await ensureProjection(record.code, record)
    expect(crsInfo(record.code).name).toBe('Test geographic CRS')
    expect(axisLabels(record.code)).toEqual(['Lon', 'Lat', 'Alt'])
  })
})

describe('loadCrsRegistry', () => {
  it('fetches and filters the emitted catalog asset on demand', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        1: { code: '1', name: 'Projected', kind: 'CRS-PROJCRS', proj4: '+proj=utm' },
        2: { code: '2', name: 'Vertical', kind: 'CRS-VERTCRS', wkt: 'VERT_CS[]' },
      }),
    }))
    installCoreIo({ fetch: fetchMock })
    const loaded = await loadCrsRegistry()
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(loaded.map((record) => record.code)).toEqual(['EPSG:1'])
    resetCoreIo()
  })
})

describe('catalog fallback in ensureProjection', () => {
  // Fresh modules per test: the registry promise and the projection registry are
  // module-level singletons. The fresh core I/O gets `fetch`.
  async function freshModules(fetch) {
    vi.resetModules()
    ;(await import('./coreIo.js')).installCoreIo({ fetch })
    return { registry: await import('./crsRegistry.js'), crs: await import('./crs.js') }
  }
  const catalog = {
    999003: {
      code: '999003',
      name: 'Catalog-only CRS',
      kind: 'CRS-PROJCRS',
      proj4: '+proj=tmerc +lat_0=0 +lon_0=9 +k=1 +x_0=500000 +y_0=0 +datum=WGS84 +units=m +no_defs',
    },
  }
  const respond = (url) => {
    if (String(url).includes('epsg.io')) throw new TypeError('Failed to fetch')
    return { ok: true, json: async () => catalog }
  }

  it('resolves a code from the bundled catalog without calling epsg.io', async () => {
    const fetchMock = vi.fn(async (url) => respond(url))
    const { crs } = await freshModules(fetchMock)
    await crs.ensureProjection('EPSG:999003')
    expect(crs.crsInfo('EPSG:999003').name).toBe('Catalog-only CRS')
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('epsg.io'))).toBe(false)
  })

  it('says a code outside the catalog needs a connection when epsg.io is unreachable', async () => {
    const { crs } = await freshModules(vi.fn(async (url) => respond(url)))
    await expect(crs.ensureProjection('EPSG:999004')).rejects.toThrow(/not in the built-in catalog/)
  })

  it('retries the catalog after a failed load instead of memoising the failure', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockImplementation(async (url) => respond(url))
    const { registry } = await freshModules(fetchMock)
    await expect(registry.findCrsRecord('EPSG:999003')).rejects.toThrow()
    expect((await registry.findCrsRecord('EPSG:999003'))?.name).toBe('Catalog-only CRS')
  })
})

describe('crsWkt', () => {
  it("writes a built template where one exists, else the catalog's own WKT", async () => {
    vi.resetModules()
    const catalog = {
      3031: {
        code: '3031',
        name: 'WGS 84 / Antarctic Polar Stereographic',
        kind: 'CRS-PROJCRS',
        proj4: '+proj=stere +lat_0=-90 +lat_ts=-71 +lon_0=0 +datum=WGS84 +units=m +no_defs',
        wkt: 'PROJCS["WGS 84 / Antarctic Polar Stereographic",AUTHORITY["EPSG","3031"]]',
      },
    }
    ;(await import('./coreIo.js')).installCoreIo({
      fetch: vi.fn(async () => ({ ok: true, json: async () => catalog })),
    })
    const { crsWkt } = await import('./crsRegistry.js')
    expect(await crsWkt('EPSG:32633')).toMatch(/UTM zone 33N/)
    expect(await crsWkt(3031)).toBe(catalog[3031].wkt)
    expect(await crsWkt('EPSG:999999')).toBeNull()
    expect(await crsWkt('local')).toBeNull()
  })

  it('leaves out the grid file a datum shift names, which GDAL would need to read the CRS', async () => {
    vi.resetModules()
    // EPSG's OSGB36 / British National Grid as epsg-index ships it (shortened).
    const wkt =
      'PROJCS["OSGB36 / British National Grid",GEOGCS["OSGB36",DATUM["Ordnance_Survey_of_Great_Britain_1936",' +
      'SPHEROID["Airy 1830",6377563.396,299.3249646],EXTENSION["PROJ4_GRIDS","OSTN15_NTv2_OSGBtoETRS.gsb"]],' +
      'PRIMEM["Greenwich",0]],AUTHORITY["EPSG","27700"]]'
    const catalog = {
      27700: { code: '27700', name: 'OSGB36 / British National Grid', kind: 'CRS-PROJCRS', proj4: '+proj=tmerc', wkt },
    }
    ;(await import('./coreIo.js')).installCoreIo({
      fetch: vi.fn(async () => ({ ok: true, json: async () => catalog })),
    })
    const { crsWkt } = await import('./crsRegistry.js')
    const out = await crsWkt(27700)
    expect(out).not.toMatch(/EXTENSION|gsb/)
    // Only the extension goes: the datum, its spheroid and the rest stay as they were.
    expect(out).toBe(wkt.replace(',EXTENSION["PROJ4_GRIDS","OSTN15_NTv2_OSGBtoETRS.gsb"]', ''))
    expect(out).toMatch(/SPHEROID\["Airy 1830",6377563.396,299.3249646\]\],PRIMEM/)
  })
})
