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
