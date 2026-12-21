import { describe, it, expect } from 'vitest'
import { exportedRaster, stacItem, rasterAssetFile, STAC_VERSION } from './stacItem.js'

const corners = [
  [8.5, 47.4],
  [8.51, 47.4],
  [8.51, 47.39],
  [8.5, 47.39],
]
const base = {
  id: 'site-dem-cog',
  kind: 'dem',
  title: 'DEM',
  crs: 'EPSG:32632',
  corners,
  grid: { width: 200, height: 100, originX: 465000, originY: 5250000, gsd: 0.5 },
  gsd: 0.5,
  captured: [1_700_000_000, 1_700_000_600],
  created: '2026-12-21T10:00:00.000Z',
  software: 'WebSfM 1.2.0',
  asset: { href: 'site-dem-cog.tif', type: rasterAssetFile('dem', 'cog').type },
  band: { nodata: -9999, unit: 'm' },
}

describe('stacItem', () => {
  it('is a STAC 1.0 Item with its footprint, grid, CRS and capture span', () => {
    const item = stacItem(base)
    expect(item).toMatchObject({ type: 'Feature', stac_version: STAC_VERSION, id: 'site-dem-cog' })
    expect(item.bbox).toEqual([8.5, 47.39, 8.51, 47.4])
    // A closed ring of the four corners.
    expect(item.geometry.coordinates[0]).toHaveLength(5)
    expect(item.geometry.coordinates[0][4]).toEqual(item.geometry.coordinates[0][0])
    const p = item.properties
    expect(p['proj:code']).toBe('EPSG:32632')
    expect(p['proj:shape']).toEqual([100, 200]) // rows, columns
    expect(p['proj:transform']).toEqual([0.5, 0, 465000, 0, -0.5, 5250000])
    expect(p['proj:bbox']).toEqual([465000, 5249950, 465100, 5250000])
    expect(p.datetime).toBeNull()
    expect(p.start_datetime).toBe(new Date(1_700_000_000_000).toISOString())
    expect(p.end_datetime).toBe(new Date(1_700_000_600_000).toISOString())
    expect(p['processing:software']).toEqual({ WebSfM: '1.2.0' })
    expect(item.assets.data).toMatchObject({ href: 'site-dem-cog.tif', roles: ['data'] })
    expect(item.assets.data['raster:bands']).toEqual([{ nodata: -9999, unit: 'm' }])
    expect(item.stac_extensions.some((e) => e.includes('/raster/'))).toBe(true)
  })

  it('leaves the grid out of a resampled export, and dates it by the export without capture times', () => {
    const item = stacItem({ ...base, kind: 'ortho', grid: null, captured: null, band: null })
    expect('proj:shape' in item.properties).toBe(false)
    expect(item.properties.datetime).toBe(base.created)
    expect(item.assets.data['raster:bands']).toBeUndefined()
    expect(item.stac_extensions.some((e) => e.includes('/raster/'))).toBe(false)
  })

  it('names the file of each single-file format, and none for web tiles', () => {
    expect(rasterAssetFile('ortho', 'jpeg')).toEqual({ ext: 'jpg', type: 'image/jpeg' })
    expect(rasterAssetFile('dem', 'asc').ext).toBe('asc')
    expect(rasterAssetFile('ortho', 'mbtiles')).toBeNull()
  })
})

describe('exportedRaster', () => {
  const ortho = { cog: new Blob(), width: 3000, height: 2000, gsd: 0.05, originX: 0, originY: 0 }
  const dem = { width: 600, height: 400, gsd: 0.5, verticalDatum: 'ellipsoid' }
  const bigDem = { ...dem, cog: new Blob(), fullWidth: 6000, fullHeight: 4000, fullGsd: 0.05 }
  const tif = { format: 'geotiff', nodata: -9999 }

  it("takes an orthophoto's own size: it is its stored COG, with no full-grid fields", () => {
    // fullWidth undefined used to give a footprint of NaN corners.
    expect(exportedRaster('ortho', ortho, tif, { aligned: true })).toMatchObject({
      width: 3000,
      height: 2000,
      gsd: 0.05,
      regridded: false,
      nodata: null,
    })
  })

  it('describes a DEM past one plane by its full grid, in GeoTIFF and in the ASCII grid', () => {
    expect(exportedRaster('dem', bigDem, tif, { aligned: true })).toMatchObject({ width: 6000, nodata: 'nan' })
    expect(exportedRaster('dem', bigDem, { format: 'asc', nodata: -9999 }, { aligned: true })).toMatchObject({
      width: 6000,
      gsd: 0.05,
      nodata: -9999,
    })
    expect(exportedRaster('dem', bigDem, { format: 'png' }, { aligned: true }).width).toBe(600)
  })

  it('names the datum the heights were shifted to, and a regrid by Snap alone', () => {
    const shifted = exportedRaster('dem', dem, { ...tif, heightDatum: 'EGM2008' }, { aligned: true })
    expect(shifted).toMatchObject({ verticalDatum: 'EGM2008', regridded: true, nodata: 'nan' })
    expect(exportedRaster('dem', dem, tif, { aligned: true })).toMatchObject({
      verticalDatum: 'ellipsoid',
      regridded: false,
      nodata: -9999,
    })
    expect(exportedRaster('dem', dem, { ...tif, snapGrid: true }, { aligned: false }).regridded).toBe(true)
    expect(exportedRaster('dem', dem, { ...tif, snapGrid: true }, { aligned: true }).regridded).toBe(false)
  })
})
