// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { projectRasterWindow, splitWindow } from './projectRasterWindow.js'

// A geographic raster, 0.0001° cells, north-up, its corner at (10°E, 50°N).
const geo = { originX: 10, originY: 50, scaleX: 0.0001, scaleY: -0.0001 }
const identity = (lon, lat) => [lon, lat]

describe('projectRasterWindow', () => {
  it('reads the images’ box grown by half its extent', () => {
    const { window: w, factor } = projectRasterWindow({
      points: [
        [10.2, 49.8],
        [10.3, 49.7],
      ],
      toRaster: identity,
      geoTransform: geo,
      width: 100000,
      height: 100000,
      minMarginM: 0,
    })
    // lon 10.15–10.35, lat 49.65–49.85 → columns 1500–3500, rows 1500–3500, rounded
    // outward (by at most a cell).
    const want = [1500, 1500, 3500, 3500]
    w.forEach((v, i) => expect(Math.abs(v - want[i])).toBeLessThanOrEqual(1))
    expect(w[0]).toBeLessThanOrEqual(1500)
    expect(w[2]).toBeGreaterThanOrEqual(3500)
    expect(factor).toBe(1)
  })

  it('takes at least the minimum margin around a single image', () => {
    const {
      window: [x0, y0, x1, y1],
    } = projectRasterWindow({
      points: [[10.25, 49.75]],
      toRaster: identity,
      geoTransform: geo,
      width: 100000,
      height: 100000,
    })
    // 1 km ≈ 0.009° of latitude ≈ 90 rows each side.
    expect(y1 - y0).toBeGreaterThan(170)
    expect(y1 - y0).toBeLessThan(190)
    expect(x1 - x0).toBeGreaterThan(y1 - y0) // a degree of longitude is shorter at 50°N
  })

  it('clamps to the raster, says why there is no window, and reads coarser to fit', () => {
    const base = { toRaster: identity, geoTransform: geo, width: 1000, height: 1000, minMarginM: 0 }
    const one = projectRasterWindow({ ...base, points: [[10.01, 49.99]] }).window
    one.forEach((v) => expect(Math.abs(v - 100)).toBeLessThanOrEqual(1))
    expect(projectRasterWindow({ ...base, points: [[9.9, 49.99]], minMarginM: 30000 }).window[0]).toBe(0) // clamped
    expect(projectRasterWindow({ ...base, points: [] })).toEqual({ reason: 'no-points' })
    expect(projectRasterWindow({ ...base, points: [[20, 40]] })).toEqual({ reason: 'outside' })
    // 40,000 × 40,000 cells at 4 B would be 6.4 GB: every second cell (1.6 GB) fits.
    const huge = projectRasterWindow({
      ...base,
      width: 40000,
      height: 40000,
      points: [
        [10, 50],
        [14, 46],
      ],
    })
    expect(huge.window).toEqual([0, 0, 40000, 40000])
    expect(huge.factor).toBe(2)
  })

  describe('over the 180° meridian', () => {
    // Photos on both sides of it, as their GPS has them; 0.01° cells.
    const points = [
      [179.9, -17.1],
      [-179.8, -16.9],
    ]
    const window = (originX, width, turn = 360) =>
      projectRasterWindow({
        points,
        toRaster: identity,
        geoTransform: { originX, originY: -16, scaleX: 0.01, scaleY: -0.01 },
        width,
        height: 200,
        minMarginM: 0,
        turn,
      })

    it('finds the photos in a raster that counts past 180° or past -180°', () => {
      // lon 179.75–180.35.
      for (const originX of [179, -181]) {
        const r = window(originX, 200)
        const want = [75, 80, 135, 120]
        r.window.forEach((v, i) => expect(Math.abs(v - want[i])).toBeLessThanOrEqual(1))
        expect(r.cut).toBeUndefined()
      }
    })

    it('goes on at the first column of a raster of the whole globe', () => {
      for (const width of [36000, 36001]) {
        // (one whose last column repeats its first too)
        const r = window(-180, width)
        const want = [35975, 80, 36035, 120]
        r.window.forEach((v, i) => expect(Math.abs(v - want[i])).toBeLessThanOrEqual(1))
        expect(r.around).toBe(36000)
        expect(r.cut).toBeUndefined()
        const parts = splitWindow(r.window, r.around, r.factor)
        expect(parts.map((p) => p.window[2])).toEqual([36000, r.window[2] - 36000])
        expect(parts[1].window[0]).toBe(0)
        expect(parts[0].width + parts[1].width).toBe(r.window[2] - r.window[0])
      }
    })

    it('reads such a window coarser with the join between two cells', () => {
      const r = projectRasterWindow({
        points,
        toRaster: identity,
        geoTransform: { originX: -180, originY: -16, scaleX: 0.00001, scaleY: -0.00001 },
        width: 36e6,
        height: 200000,
        minMarginM: 0,
        turn: 360,
      })
      expect(r.factor).toBeGreaterThan(1)
      const parts = splitWindow(r.window, r.around, r.factor)
      for (const p of parts) expect((p.window[2] - p.window[0]) % r.factor).toBe(0)
      const rows = Math.ceil((r.window[3] - r.window[1]) / r.factor)
      expect((parts[0].width + parts[1].width) * rows * 4).toBeLessThanOrEqual(2 ** 31)
    })

    it('reads the larger side of a raster with a gap at the meridian, and says so', () => {
      const r = window(-180, 35990)
      expect(r.around).toBeUndefined()
      expect(r.window[0]).toBe(0)
      expect(Math.abs(r.window[2] - 35)).toBeLessThanOrEqual(1)
      expect(r.cut).toBe(true)
    })
  })
})
