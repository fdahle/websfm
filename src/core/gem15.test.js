// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { gem15Cells, gem15Url, gem15Grid, joinGem15, boxIn, utmOf } from './gem15.js'
import { ensureProjection, transformer } from './crs.js'

describe('the cells and their files', () => {
  // Names of files that exist in the bucket (read there by hand).
  it.each([
    [[8.4, 47.3, 8.5, 47.4], 'dsm', 'p40_p0/w8s47/dsm'],
    [[-90.4, -0.7, -90.3, -0.6], 'dtm', 'm10_m100/wm91sm1/dtm'],
  ])('%j', (bbox, surface, path) => {
    const cells = gem15Cells(bbox)
    expect(cells).toHaveLength(1)
    expect(gem15Url(cells[0], surface)).toBe(
      `https://storage.googleapis.com/climate-and-sustainability/gem-15_v1.1.0/${path}/zall/mosaic.tif`,
    )
  })

  it('a box over a degree line takes the cells of both sides, over ±180° too', () => {
    expect(gem15Cells([5.9, 46.9, 6.1, 47.1]).map((c) => c.id)).toEqual(['w5s46', 'w6s46', 'w5s47', 'w6s47'])
    expect(gem15Cells([179.9, -17, 180.1, -16.5]).map((c) => c.id)).toEqual(['w179sm17', 'wm180sm17'])
    // An edge on the line itself does not take the cell past it.
    expect(gem15Cells([8, 47, 9, 48]).map((c) => c.id)).toEqual(['w8s47'])
  })

  it('the zone of the box', () => {
    expect(utmOf([8.4, 47.3, 8.5, 47.4])).toBe('EPSG:32632')
    expect(utmOf([-90.4, -0.7, -90.3, -0.6])).toBe('EPSG:32715')
    expect(utmOf([179.9, 10, 180.3, 10.1])).toBe('EPSG:32601')
  })
})

describe('joining cells', () => {
  it('a grid on multiples of 15 m that holds the box, and refuses one too wide', () => {
    const g = gem15Grid({ west: 100, south: 200, east: 400, north: 500 }, { maxPx: 100 })
    expect(g).toEqual({ west: 90, north: 510, dx: 15, dy: 15, width: 21, height: 21 })
    expect(gem15Grid({ west: 0, south: 0, east: 3000, north: 10 }, { maxPx: 100 })).toEqual({ tooWide: 3 })
  })

  const grid = { west: 0, north: 60, dx: 15, dy: 15, width: 4, height: 4 }

  it('copies a cell of the same grid and leaves its gaps as gaps', () => {
    const data = Float32Array.from({ length: 16 }, (_, i) => (i === 5 ? NaN : i))
    expect([...joinGem15([{ ...grid, data, project: null }], grid)]).toEqual([...data])
  })

  it('fills one cell’s gap from the next, and never averages a gap in', () => {
    const a = { ...grid, project: null, data: new Float32Array(16).fill(10) }
    a.data[0] = NaN
    // Half a cell off, so every value is between four of its cells; NaN along its left.
    const b = { ...grid, west: -7.5, width: 5, project: null, data: new Float32Array(20).fill(20) }
    for (const i of [0, 5, 10, 15]) b.data[i] = NaN
    const out = joinGem15([a, b], grid)
    expect(out[0] === 20 || Number.isNaN(out[0])).toBe(true)
    expect([...out.slice(1)]).toEqual(new Array(15).fill(10))
  })

  // Heights that are a plane over longitude and latitude, held in zone 31, asked for in
  // zone 32 across the zones' border: each cell must come out at its own place.
  it('puts a cell of the neighbouring zone at its place', async () => {
    await Promise.all(['EPSG:32631', 'EPSG:32632'].map((c) => ensureProjection(c)))
    const plane = (lon, lat) => 1000 * (lon - 6) + 2000 * (lat - 47)
    const box = [5.98, 47, 6.02, 47.02]
    const own = gem15Grid(boxIn([5.95, 46.98, 6.05, 47.04], transformer('EPSG:4326', 'EPSG:32631')), { maxPx: 2000 })
    const back = transformer('EPSG:32631', 'EPSG:4326')
    const data = new Float32Array(own.width * own.height)
    for (let r = 0; r < own.height; r++)
      for (let c = 0; c < own.width; c++)
        data[r * own.width + c] = plane(...back(own.west + (c + 0.5) * 15, own.north - (r + 0.5) * 15))
    const target = gem15Grid(boxIn(box, transformer('EPSG:4326', 'EPSG:32632')), { maxPx: 2000 })
    const out = joinGem15([{ ...own, data, project: transformer('EPSG:32632', 'EPSG:32631') }], target)
    const lonLat = transformer('EPSG:32632', 'EPSG:4326')
    let worst = 0
    for (let r = 0; r < target.height; r++)
      for (let c = 0; c < target.width; c++) {
        const truth = plane(...lonLat(target.west + (c + 0.5) * 15, target.north - (r + 0.5) * 15))
        worst = Math.max(worst, Math.abs(out[r * target.width + c] - truth))
      }
    // The plane rises 0.2 m a cell, so a centimetre here is a metre on the ground.
    expect(worst).toBeLessThan(0.005)
  })
})
