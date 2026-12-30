// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { terrainSurface } from './terrainSurface.js'
import { render } from './i18n/index.js'

// Every tile flat at 100 m (EGM96).
const flat = () => ({ elev: new Float32Array(16).fill(100), w: 4, h: 4 })
// A 1 km box in UTM 32N around 9° E, 45° N.
const bounds = [500000, 4983000, 501000, 4984000]

describe('terrainSurface', () => {
  it('samples the terrain in the DEM CRS, as it is when the datum is unknown', async () => {
    const s = await terrainSurface({ crs: 'EPSG:32632', bounds, loadTile: flat })
    expect(s.sample(500500, 4983500)).toBeCloseTo(100, 6)
    expect(render(s.datumNote)).toMatch(/unknown/)
  })

  it('reads a DEM over the 180° meridian as finely as one elsewhere', async () => {
    // The same 1 km box in UTM 60 S, 3° east of the zone's middle: over the meridian.
    const columns = new Set()
    const loadTile = (z, x) => {
      columns.add(x)
      return flat()
    }
    const s = await terrainSurface({ crs: 'EPSG:32760', bounds: [819000, 8117500, 820000, 8118500], loadTile })
    const there = await terrainSurface({
      crs: 'EPSG:32632',
      bounds: [819000, 5117500, 820000, 5118500],
      loadTile: flat,
    })
    expect(s.zoom).toBe(there.zoom)
    expect(columns.size).toBeLessThanOrEqual(3)
    for (const x of [819100, 819500, 819900]) expect(s.sample(x, 8118000)).toBeCloseTo(100, 6)
  })

  it("converts to the DEM's vertical datum", async () => {
    const s = await terrainSurface({ crs: 'EPSG:32632', bounds, datum: 'geoid:EGM96', loadTile: flat })
    expect(s.sample(500500, 4983500)).toBeCloseTo(100, 6)
    expect(s.datumNote).toBeNull()
  })

  it('refuses a DEM without a CRS, one past 85°, and one whose tiles cannot be read', async () => {
    await expect(terrainSurface({ crs: 'local', bounds, loadTile: flat })).rejects.toThrow(/coordinate system/)
    await expect(terrainSurface({ crs: 'EPSG:4326', bounds: [0, -89, 1, -88], loadTile: flat })).rejects.toThrow(/85°/)
    await expect(
      terrainSurface({
        crs: 'EPSG:32632',
        bounds,
        loadTile: () => {
          throw new Error('offline')
        },
      }),
    ).rejects.toThrow(/offline/)
  })
})
