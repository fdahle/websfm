// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import { besideRaster, createRasterSampling } from './rasterSampling.js'
import { createFlatRasterSource } from '../../core/io/rasterSource.js'

// A DEM of 40 × 20 cells of 0.01° whose height is its column.
function dem(originX, crs = 'EPSG:4326', scale = 0.01) {
  const width = 40,
    height = 20
  return {
    id: 'r',
    name: 'ref',
    kind: 'dem',
    crs,
    width,
    height,
    geoTransform: { originX, originY: -16 * (scale / 0.01), scaleX: scale, scaleY: -scale },
    data: Float32Array.from({ length: width * height }, (_, i) => i % width),
  }
}
function sampling(meta, currentCrs = 'EPSG:4326') {
  return createRasterSampling({
    currentCrs: ref(currentCrs),
    defaultDem: ref(meta),
    ensureRasterLoaded: async () => createFlatRasterSource(meta, meta.data),
    mapRasters: ref([meta]),
    rasterById: () => meta,
    resolveRasterCrs: async () => true,
    sources: ref(new Map()),
  })
}

describe('a reference DEM over the 180° meridian', () => {
  // The cell of longitude -179.945: 0.255° east of 179.8.
  it.each([
    ['counted past 180°', 179.8],
    ['counted past -180°', -180.2],
  ])('%s is read on both sides', async (_what, originX) => {
    const s = sampling(dem(originX))
    expect((await s.sampleReferenceDem(-179.945, -16.105)).z).toBeCloseTo(25, 4)
    expect((await s.sampleReferenceDem(179.845, -16.105)).z).toBeCloseTo(4, 4)
    const { sample } = await s.referenceDemSampler('r', 'EPSG:4326')
    expect(sample(-179.945, -16.105)).toBeCloseTo(25, 4)
    expect(s.probeRasterAt(-179.945, -16.105)).toMatchObject({ id: 'r' })
    expect(s.probeRasterAt(0, -16.105)).toBeNull()
  })

  it('moves x only where it repeats around the globe', () => {
    const utm = dem(819000, 'EPSG:32760', 10)
    expect(besideRaster(utm)([5, 6])).toEqual([5, 6])
    expect(besideRaster(dem(10))([10.1, -16])).toEqual([10.1, -16])
    expect(besideRaster({ ...dem(179.8), crs: null }, 'EPSG:4326')([-179.9, 1])[0]).toBeCloseTo(180.1, 9)
  })
})
