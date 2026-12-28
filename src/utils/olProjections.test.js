import { expect, it } from 'vitest'
import { get as getOlProjection, transform as olTransform } from 'ol/proj'
import { ensureProjection } from '../core/crs.js'

it('mirrors codes defined before and after it loads into OpenLayers, with their extents', async () => {
  // Defined while nothing listens: core/crs.js no longer touches OpenLayers itself, so
  // the projection (OpenLayers knows UTM codes by itself) has no world extent yet.
  await ensureProjection('EPSG:32633')
  expect(getOlProjection('EPSG:32633')?.getWorldExtent() ?? null).toBeNull()

  await import('./olProjections.js')
  const before = getOlProjection('EPSG:32633')
  expect(before).not.toBeNull()
  // UTM 33N's area of use, and a projected extent for the graticule.
  expect(before.getWorldExtent()).toEqual([9, 0, 21, 84])
  expect(before.getExtent().every(Number.isFinite)).toBe(true)

  await ensureProjection('EPSG:32632')
  const after = getOlProjection('EPSG:32632')
  expect(after.getWorldExtent()).toEqual([3, 0, 15, 84])
  // OpenLayers transforms through proj4: 9° E on the equator is UTM 32's central meridian.
  const [x, y] = olTransform([9, 0], 'EPSG:4326', 'EPSG:32632')
  expect(x).toBeCloseTo(500000, 3)
  expect(y).toBeCloseTo(0, 3)
})

it('draws a raster over the 180° meridian around its own centre, whatever the map is in', async () => {
  const { rasterProjection } = await import('./olProjections.js')
  await ensureProjection('EPSG:32760')
  // Within ±180 it is the plain CRS, and so it is where x does not repeat.
  expect(rasterProjection('EPSG:4326', [179, -17, 180, -16])).toBe(getOlProjection('EPSG:4326'))
  expect(rasterProjection('EPSG:32760', [8e5, 8e6, 9e5, 8.1e6])).toBe(getOlProjection('EPSG:32760'))
  const beside = rasterProjection('EPSG:4326', [179.9, -17, 180.1, -16])
  expect(beside).not.toBe(getOlProjection('EPSG:4326'))
  await ensureProjection('EPSG:32701') // a map's projection defined after it
  for (const code of ['EPSG:32760', 'EPSG:32701', 'EPSG:3857', 'EPSG:4326'])
    for (const lon of [179.95, -179.95]) {
      const onMap = olTransform([lon, -16.5], 'EPSG:4326', code)
      const [x, y] = olTransform(onMap, code, beside)
      expect(x, `${code} ${lon}`).toBeCloseTo(lon < 0 ? lon + 360 : lon, 6)
      expect(y).toBeCloseTo(-16.5, 6)
    }
  const [e, n] = olTransform([180.05, -16.5], beside, 'EPSG:32760')
  const there = olTransform([-179.95, -16.5], 'EPSG:4326', 'EPSG:32760')
  expect(e).toBeCloseTo(there[0], 3)
  expect(n).toBeCloseTo(there[1], 3)
})
