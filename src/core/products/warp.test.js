// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import proj4 from 'proj4'
import {
  warpGrid,
  warpSourceCoords,
  sourceWindow,
  sampleHeightsWarp,
  sampleRgbaWarp,
  regridGeometry,
  snapTo,
  gridAligned,
  latticeAt,
  overviewForRatio,
  warpFootprints,
  sampleHeightsFiltered,
  sampleRgbaFiltered,
} from './warp.js'

const UTM32 = '+proj=utm +zone=32 +datum=WGS84 +units=m +no_defs'
const UTM33 = '+proj=utm +zone=33 +datum=WGS84 +units=m +no_defs'

// A plane z = a·x + b·y + c over a grid, NaN in its left column.
function planeDem(src, a, b, c) {
  const data = new Float32Array(src.width * src.height)
  for (let r = 0; r < src.height; r++)
    for (let col = 0; col < src.width; col++) {
      const x = src.originX + (col + 0.5) * src.gsd,
        y = src.originY - (r + 0.5) * src.gsd
      data[r * src.width + col] = col === 0 ? NaN : a * (x - src.originX) + b * (y - src.originY) + c
    }
  return data
}
function warpWhole(src, data, forward, inverse, sample, perCell) {
  const out = warpGrid(src, forward)
  const { sx, sy } = warpSourceCoords(out, src, inverse, 0, 0, out.width, out.height)
  const win = sourceWindow(sx, sy, src)
  const ww = win.x1 - win.x0,
    wh = win.y1 - win.y0
  const window = new data.constructor(ww * wh * perCell)
  for (let r = 0; r < wh; r++)
    window.set(
      data.subarray(((win.y0 + r) * src.width + win.x0) * perCell, ((win.y0 + r) * src.width + win.x1) * perCell),
      r * ww * perCell,
    )
  const res = new data.constructor(out.width * out.height * perCell)
  sample(window, ww, wh, win.x0, win.y0, sx, sy, res)
  return { out, res, sx, sy }
}

describe('raster warp', () => {
  const src = { width: 60, height: 40, gsd: 2, originX: 500000, originY: 5300000 }

  it('is the identity for an identity transform', () => {
    const id = (x, y) => [x, y]
    const data = planeDem(src, 0.1, -0.05, 300)
    const { out, res, sx } = warpWhole(src, data, id, id, sampleHeightsWarp, 1)
    expect(out).toMatchObject({ width: 60, height: 40, gsd: 2, originX: src.originX, originY: src.originY })
    expect(sx[0]).toBeCloseTo(0, 9)
    for (let i = 0; i < data.length; i++) {
      if (Number.isNaN(data[i])) expect(res[i]).toBeNaN()
      else expect(res[i]).toBeCloseTo(data[i], 4)
    }
  })

  it('keeps a shifted grid cell for cell', () => {
    const fwd = (x, y) => [x + 1000, y - 400],
      inv = (x, y) => [x - 1000, y + 400]
    const data = planeDem(src, 0.2, 0.1, 50)
    const { out, res } = warpWhole(src, data, fwd, inv, sampleHeightsWarp, 1)
    expect(out.originX).toBeCloseTo(src.originX + 1000, 6)
    expect(res[5 * 60 + 7]).toBeCloseTo(data[5 * 60 + 7], 4)
  })

  it('warps UTM 32 → 33 (neighbouring zone): a planar surface stays on its plane, nodata stays nodata', () => {
    // Near the zone edge (9° E is 32's centre; 12° E is the border), so the zones' grids are rotated.
    const s = { width: 200, height: 150, gsd: 5, originX: 690000, originY: 5340000 }
    const fwd = (x, y) => proj4(UTM32, UTM33, [x, y]),
      inv = (x, y) => proj4(UTM33, UTM32, [x, y])
    const a = 0.01,
      b = -0.02,
      c = 400
    const data = planeDem(s, a, b, c)
    const { out, res, sx, sy } = warpWhole(s, data, fwd, inv, sampleHeightsWarp, 1)
    // Same ground cell size (the scale factors of the two zones differ a little here).
    expect(out.gsd).toBeGreaterThan(4.98)
    expect(out.gsd).toBeLessThan(5.02)
    let checked = 0
    for (let i = 0; i < res.length; i += 37) {
      const u = sx[i],
        v = sy[i]
      if (!(u >= 1.5 && v >= 0.5 && u <= s.width - 1.5 && v <= s.height - 1.5)) continue
      // Inside the source (and off its NaN column): on the plane at the mapped position.
      const x = (u + 0.5) * s.gsd,
        y = -(v + 0.5) * s.gsd
      expect(res[i]).toBeCloseTo(a * x + b * y + c, 3)
      checked++
    }
    expect(checked).toBeGreaterThan(200)
    // Outside the source footprint (the output box's corners): nodata.
    expect(res[0]).toBeNaN()
  })

  it('round-trips a position UTM 32 → 33 → 32 within a fraction of a cell', () => {
    const fwd = (x, y) => proj4(UTM32, UTM33, [x, y]),
      inv = (x, y) => proj4(UTM33, UTM32, [x, y])
    const s = { width: 100, height: 100, gsd: 1, originX: 690000, originY: 5340000 }
    const out = warpGrid(s, fwd)
    const { sx, sy } = warpSourceCoords(out, s, inv, 0, 0, out.width, out.height)
    // The output cell nearest a source cell's centre maps back onto that centre.
    const [tx, ty] = fwd(s.originX + 50.5, s.originY - 50.5)
    const col = Math.floor((tx - out.originX) / out.gsd),
      row = Math.floor((out.originY - ty) / out.gsd)
    expect(Math.abs(sx[row * out.width + col] - 50)).toBeLessThan(0.75)
    expect(Math.abs(sy[row * out.width + col] - 50)).toBeLessThan(0.75)
  })

  it("keeps an orthophoto's transparency and blends only between opaque cells", () => {
    const rgba = Uint8ClampedArray.of(0, 0, 0, 0, 100, 0, 0, 255, 200, 0, 0, 255, 0, 0, 0, 0)
    const out = new Uint8ClampedArray(4 * 4)
    // Positions: between cells 1 and 2 (both opaque), between 0 and 1 (one transparent), on cell 3.
    sampleRgbaWarp(rgba, 4, 1, 0, 0, Float64Array.of(1.5, 0.4, 3, -3), Float64Array.of(0, 0, 0, 0), out)
    expect([...out.subarray(0, 4)]).toEqual([150, 0, 0, 255])
    expect(out[4 + 3]).toBe(0) // nearest is the transparent cell 0
    expect(out[8 + 3]).toBe(0) // cell 3 is transparent
    expect(out[12 + 3]).toBe(0) // outside
  })

  it('refines the lattice where interpolation would miss', () => {
    const s = { width: 64, height: 64, gsd: 1, originX: 0, originY: 64 }
    // A strongly curved mapping: the lattice must step down.
    const swirl = (x, y) => [x + 8 * Math.sin(y / 3), y + 8 * Math.sin(x / 3)]
    const out = { width: 64, height: 64, gsd: 1, originX: 0, originY: 64 }
    const { step } = warpSourceCoords(out, s, swirl, 0, 0, 64, 64, { step: 16, tol: 0.1 })
    expect(step).toBeLessThan(16)
  })
})

describe('resampling at another cell size', () => {
  const ident = (x, y) => [x, y]
  // A 40 × 30 grid at 1 m: the source positions of the output cells of `out`, whole.
  const src = { width: 40, height: 30, gsd: 1, originX: 100, originY: 200 }
  const positions = (out) => warpSourceCoords(out, src, ident, 0, 0, out.width, out.height)

  it('keeps the corner and covers the extent, with no column lost or gained to rounding', () => {
    expect(regridGeometry(src, 4)).toEqual({ width: 10, height: 8, gsd: 4, originX: 100, originY: 200 })
    expect(regridGeometry(src, 3)).toMatchObject({ width: 14, height: 10 })
    expect(regridGeometry(src, 0)).toMatchObject({ width: 40, height: 30, gsd: 1 })
    expect(regridGeometry({ ...src, gsd: 0.1 }, 0.2)).toMatchObject({ width: 20, height: 15 })
  })

  // Far from the origin (UTM), a corner's rounding is a visible part of a millimetre cell.
  it('keeps the size of a fine grid at UTM coordinates, as built and at a multiple of its cell', () => {
    const utm = { originX: 568141.8333379875, originY: 5747086.512890815, gsd: 0.006651278733819476 }
    expect(regridGeometry({ ...utm, width: 65535, height: 45000 })).toMatchObject({ width: 65535, height: 45000 })
    for (let i = 0; i < 2000; i++) {
      const gsd = 0.002 + 0.00001 * i
      const s = { originX: 200000 + 271.8281 * i, originY: 9000000 - 3141.5927 * i, gsd, width: 60000, height: 48000 }
      expect(regridGeometry(s)).toMatchObject({ width: 60000, height: 48000 })
      expect(regridGeometry(s, 3 * gsd)).toMatchObject({ width: 20000, height: 16000 })
      // A real part of a cell still gets its row and column.
      expect(regridGeometry({ ...s, width: 60001, height: 48001 }, 3 * gsd)).toMatchObject({
        width: 20001,
        height: 16001,
      })
    }
  })

  it('reads the coarsest overview whose cells are no larger than the output cells', () => {
    const levels = [
      { width: 1001, height: 601 },
      { width: 500, height: 300 },
      { width: 250, height: 150 },
      { width: 125, height: 75 },
    ]
    expect(overviewForRatio(levels, 1)).toEqual({ level: 0, scale: 1 })
    expect(overviewForRatio(levels, 1.9)).toEqual({ level: 0, scale: 1 })
    expect(overviewForRatio(levels, 2)).toEqual({ level: 1, scale: 2 })
    expect(overviewForRatio(levels, 7.5)).toEqual({ level: 2, scale: 4 })
    expect(overviewForRatio(levels, 100)).toEqual({ level: 3, scale: 8 })
    // Odd sizes, halved again and again and rounded up (the WebSfM builders, GDAL) or down:
    // cells are 2^L as large either way, never W / w.
    for (const round of [Math.ceil, Math.floor]) {
      const odd = [0, 1, 2, 3, 4].map((L) => ({ width: round(20001 / 2 ** L), height: round(15003 / 2 ** L) }))
      for (const L of [1, 2, 3, 4]) expect(overviewForRatio(odd, 2 ** L)).toEqual({ level: L, scale: 2 ** L })
    }
    // Not halved: taken as covering the same extent.
    expect(
      overviewForRatio(
        [
          { width: 1000, height: 600 },
          { width: 334, height: 200 },
        ],
        3.1,
      ).level,
    ).toBe(0)
    expect(
      overviewForRatio(
        [
          { width: 999, height: 600 },
          { width: 333, height: 200 },
        ],
        3.1,
      ),
    ).toEqual({
      level: 1,
      scale: 3,
    })
  })

  it('measures footprints: a coarser grid by its ratio, a turned one as no coarser', () => {
    const out = regridGeometry(src, 3)
    const { sx, sy } = positions(out)
    const f = warpFootprints(sx, sy, out.width, out.height)
    expect(f.fu[out.width + 1]).toBeCloseTo(3, 9)
    expect(f.fv[out.width + 1]).toBeCloseTo(3, 9)
    expect(f.scale).toBeCloseTo(3, 9)
    // Turned by 45° at the same cell size: the box is √2 wide, the area unchanged.
    const c = Math.SQRT1_2
    const turned = warpFootprints(
      Float64Array.from({ length: 9 }, (_, i) => (i % 3) * c - Math.floor(i / 3) * c),
      Float64Array.from({ length: 9 }, (_, i) => (i % 3) * c + Math.floor(i / 3) * c),
      3,
      3,
    )
    expect(turned.scale).toBeCloseTo(1, 9)
    expect(turned.reach).toBeCloseTo(Math.SQRT2, 6)
  })

  // Heights with one value per source cell, sampled whole onto `out`.
  function filtered(out, data) {
    const { sx, sy } = positions(out)
    const f = warpFootprints(sx, sy, out.width, out.height)
    const z = new Float32Array(out.width * out.height)
    sampleHeightsFiltered(data, src.width, src.height, 0, 0, sx, sy, f.fu, f.fv, z)
    return z
  }

  it('averages a checkerboard to its mean where point sampling keeps ±1', () => {
    const board = Float32Array.from({ length: 40 * 30 }, (_, i) => (((i % 40) + Math.floor(i / 40)) % 2 ? 1 : -1))
    const out = regridGeometry(src, 4)
    const z = filtered(out, board)
    // An inner cell, away from the outline.
    for (const i of [out.width + 1, 3 * out.width + 5]) expect(Math.abs(z[i])).toBeLessThan(1e-6)
    const { sx, sy } = positions(out)
    const point = new Float32Array(out.width * out.height)
    sampleHeightsWarp(board, src.width, src.height, 0, 0, sx, sy, point, { nearest: true })
    expect(Math.abs(point[out.width + 1])).toBe(1)
  })

  it('keeps a sloping plane on its plane, and its outline where it was', () => {
    const plane = Float32Array.from({ length: 40 * 30 }, (_, i) => 0.5 * (i % 40) - 0.25 * Math.floor(i / 40) + 10)
    const out = regridGeometry(src, 5)
    const z = filtered(out, plane)
    for (let r = 1; r < out.height - 1; r++)
      for (let c = 1; c < out.width - 1; c++) {
        // The output cell's centre in source pixels: 5c + 2 along, 5r + 2 down.
        expect(z[r * out.width + c]).toBeCloseTo(0.5 * (5 * c + 2) - 0.25 * (5 * r + 2) + 10, 4)
      }
    // Empty on the left half of the source: output cells mostly over it are empty.
    const half = Float32Array.from(plane, (v, i) => (i % 40 < 20 ? NaN : v))
    const zh = filtered(out, half)
    expect(zh[out.width * 2 + 2]).toBeNaN() // source columns 10–14
    expect(Number.isFinite(zh[out.width * 2 + 5])).toBe(true) // source columns 25–29
  })

  it('averages colours over the opaque pixels, transparent where most are empty', () => {
    const rgba = new Uint8ClampedArray(40 * 30 * 4)
    for (let i = 0; i < 40 * 30; i++) {
      const col = i % 40
      // Red and blue stripes a pixel wide; the left quarter empty.
      if (col >= 10) rgba.set(col % 2 ? [0, 0, 200, 255] : [200, 0, 0, 255], i * 4)
    }
    const out = regridGeometry(src, 4)
    const { sx, sy } = positions(out)
    const f = warpFootprints(sx, sy, out.width, out.height)
    const px = new Uint8ClampedArray(out.width * out.height * 4)
    sampleRgbaFiltered(rgba, src.width, src.height, 0, 0, sx, sy, f.fu, f.fv, px)
    const at = (r, c) => [...px.subarray((r * out.width + c) * 4, (r * out.width + c) * 4 + 4)]
    expect(at(3, 6)).toEqual([100, 0, 100, 255])
    expect(at(3, 0)).toEqual([0, 0, 0, 0])
  })
})

describe('snapping a grid to whole cells', () => {
  it('moves the corner out to whole multiples and still covers the extent', () => {
    const src = { width: 300, height: 200, gsd: 0.05, originX: 690000.123, originY: 5340200.987 }
    const g = regridGeometry(src, 0.1, { snap: true })
    expect(g.originX).toBe(690000.1)
    expect(g.originY).toBe(5340201)
    // The source spans 690000.123–690015.123 and 5340190.987–5340200.987.
    expect(g.originX + g.width * g.gsd).toBeGreaterThanOrEqual(690015.123)
    expect(g.originX + (g.width - 1) * g.gsd).toBeLessThan(690015.123)
    expect(g.originY - g.height * g.gsd).toBeLessThanOrEqual(5340190.987)
    expect(g.originY - (g.height - 1) * g.gsd).toBeGreaterThan(5340190.987)
  })

  it('leaves a corner already on whole cells where it is', () => {
    const src = { width: 300, height: 200, gsd: 1, originX: 690000, originY: 5340200 }
    expect(gridAligned(src)).toBe(true)
    expect(gridAligned({ ...src, originX: 690000.5 })).toBe(false)
    expect(gridAligned({ ...src, originX: 690000.5 }, 0.5)).toBe(true)
    expect(regridGeometry(src, 0, { snap: true })).toEqual({ ...regridGeometry(src), width: 300, height: 200 })
    expect(snapTo(13800002 * 0.05, 0.05, 'floor')).toBe(690000.1)
    expect(snapTo(-12.3, 1, 'floor')).toBe(-13)
    expect(snapTo(-12.3, 1, 'ceil')).toBe(-12)
  })

  it('adds no row or column to a fine grid at UTM coordinates that is already on whole cells', () => {
    const same = (x, y) => [x, y]
    for (const gsd of [0.002, 0.005, 0.01, 0.05])
      for (let i = 0; i < 500; i++) {
        const originX = snapTo(200000 + 271.8281 * i, gsd, 'floor')
        const originY = snapTo(9000000 - 3141.5927 * i, gsd, 'ceil')
        const s = { originX, originY, gsd, width: 60000 + i, height: 48000 - i }
        const size = { width: s.width, height: s.height, originX, originY }
        expect(regridGeometry(s, 0, { snap: true })).toMatchObject(size)
        expect(warpGrid(s, same, { gsd, snap: true })).toMatchObject(size)
      }
  })

  it('widens a reprojected box to whole cells', () => {
    const src = { width: 600, height: 400, gsd: 5, originX: 688000, originY: 5342000 }
    const fwd = (x, y) => proj4(UTM32, UTM33, [x, y])
    const g = warpGrid(src, fwd, { gsd: 10, snap: true })
    const loose = warpGrid(src, fwd, { gsd: 10 })
    expect(gridAligned(g)).toBe(true)
    expect(g.originX).toBeLessThanOrEqual(loose.originX)
    expect(g.originY).toBeGreaterThanOrEqual(loose.originY)
    expect(g.originX + g.width * 10).toBeGreaterThanOrEqual(loose.originX + loose.width * 10 - 10)
  })
})

describe('latticeAt (a datum shift between lattice nodes)', () => {
  // f = 2 + 0.01·u − 0.02·v on nodes every 8 cells: bilinear reads a plane exactly.
  const step = 8,
    cols = 5,
    rows = 4
  const data = Float32Array.from(
    { length: cols * rows },
    (_, k) => 2 + 0.01 * (k % cols) * step - 0.02 * Math.floor(k / cols) * step,
  )
  const lattice = { step, cols, rows, data }
  it('interpolates between nodes and holds at the edges', () => {
    for (const [u, v] of [
      [0, 0],
      [5.5, 3.25],
      [31, 23],
      [17, 9],
    ])
      expect(latticeAt(lattice, u, v)).toBeCloseTo(2 + 0.01 * u - 0.02 * v, 5)
    expect(latticeAt(lattice, -10, 0)).toBeCloseTo(2, 5)
    expect(latticeAt(lattice, 100, 0)).toBeCloseTo(2 + 0.01 * 32, 5)
  })
})

describe('warpGrid into degrees across the 180° meridian', () => {
  it('builds the grid there, east past 180, not around the globe', () => {
    // 2 km square in UTM 60S centred on 180° E (zone 60's central meridian is 177° E).
    const utm = '+proj=utm +zone=60 +south +datum=WGS84 +units=m +no_defs'
    const conv = proj4(utm, 'EPSG:4326')
    const [x, y] = proj4('EPSG:4326', utm).forward([180, -16.8])
    const src = { width: 200, height: 200, gsd: 10, originX: x - 1000, originY: y + 1000 }
    const out = warpGrid(src, (a, b) => conv.forward([a, b]), { geographic: true })
    expect(out.width * out.gsd).toBeLessThan(0.1) // degrees: ~2 km, not 360°
    expect(out.originX).toBeLessThan(180)
    expect(out.originX + out.width * out.gsd).toBeGreaterThan(180)
  })
})
