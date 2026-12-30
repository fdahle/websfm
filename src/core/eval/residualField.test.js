// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { residualField, residualFieldSvg } from './residualField.js'
import { SparsePoints } from '../sfm/sparsePoints.js'

const I = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
]
const cam = { R: I, t: [0, 0, 0], K: { fx: 1000, fy: 1000, cx: 500, cy: 400 } }
// Points on a grid in front of the camera, each observed where `shift` moves its
// projection: the residual (observation − projection) is exactly the shift.
function block(shift) {
  const records = []
  for (let u = 10; u < 1000; u += 20)
    for (let v = 10; v < 800; v += 20) {
      const [du, dv] = shift(u, v)
      records.push({ x: (u - 500) / 100, y: (v - 400) / 100, z: 10, viewsPx: new Map([['a', [u + du, v + dv]]]) })
    }
  return SparsePoints.fromRecords(records)
}

describe('residual field', () => {
  it('averages a uniform shift into every cell, with a round enlargement', () => {
    const f = residualField(
      new Map([['a', cam]]),
      block(() => [0.5, -0.25]),
      ['a'],
    )
    expect(f.cols).toBe(16)
    expect(f.rows).toBe(13) // 16 · 780/980, the observations' extent
    expect(f.nObs).toBe(50 * 40)
    for (const c of f.cells) {
      expect(c.du).toBeCloseTo(0.5, 6)
      expect(c.dv).toBeCloseTo(-0.25, 6)
    }
    // The arrows reach under a cell: 0.56 px × magnify ≤ 0.9 · 61 px, and a 1-2-5 number.
    expect(f.magnify * Math.hypot(0.5, 0.25)).toBeLessThanOrEqual((0.9 * f.w) / f.cols)
    expect([1, 2, 5]).toContain(f.magnify / 10 ** Math.floor(Math.log10(f.magnify)))
  })

  it('shows a radial misfit pointing away from the centre', () => {
    const f = residualField(
      new Map([['a', cam]]),
      block((u, v) => [0.004 * (u - 500), 0.004 * (v - 400)]),
      ['a'],
    )
    const left = f.cells.find((c) => c.i === 0 && c.j === 6)
    const right = f.cells.find((c) => c.i === 15 && c.j === 6)
    const top = f.cells.find((c) => c.i === 8 && c.j === 0)
    expect(left.du).toBeLessThan(-1.5)
    expect(right.du).toBeGreaterThan(1.5)
    expect(top.dv).toBeLessThan(-1.2)
  })

  it('leaves out cells with few observations, and photos not in the model', () => {
    const pts = block(() => [1, 0])
    expect(residualField(new Map([['a', cam]]), pts, ['b'])).toBeNull()
    const sparse = residualField(new Map([['a', cam]]), pts, ['a'], { cols: 2, minObs: 1001 })
    expect(sparse).toBeNull() // 2 × 2 cells of 500 observations each
  })

  it('draws numbers only: a frame and one arrow per cell', () => {
    const f = residualField(
      new Map([['a', cam]]),
      block(() => [1, 0]),
      ['a'],
    )
    const svg = residualFieldSvg(f, { width: 320 })
    expect(svg.startsWith('<svg')).toBe(true)
    expect(svg).not.toMatch(/<script|<text|on\w+=/)
    expect(svg.match(/<path /g)).toHaveLength(f.cells.length)
  })
})
