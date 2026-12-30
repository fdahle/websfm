// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { aroundGrid, coverageGrid } from './coverage.js'
import { SparsePoints } from '../sfm/sparsePoints.js'

const mv = (n) => Array.from({ length: n }, (_, k) => [`c${k}`, k]) // n views

describe('coverageGrid', () => {
  it('handles the empty case without dividing by zero', () => {
    const g = coverageGrid(SparsePoints.empty(), [{ x: 1, y: 2 }])
    expect(g.cols).toBe(0)
    expect(g.rows).toBe(0)
    expect(g.maxCount).toBe(0)
    expect(g.cams).toEqual([{ x: 1, y: 2 }])
  })

  it('bins points into a grid and tracks count + max views per cell', () => {
    // A 2-cell strip: cluster near x=0 and near x=10.
    const pts = SparsePoints.fromRecords([
      { x: 0, y: 0, z: 0, views: mv(2) },
      { x: 0.1, y: 0.1, z: 0, views: mv(4) },
      { x: 10, y: 0, z: 0, views: mv(3) },
    ])
    const g = coverageGrid(pts, [{ x: 5, y: 0 }], { targetCells: 10 })
    expect(g.cols).toBeGreaterThan(1)
    // Total binned points == input count.
    let total = 0
    for (const c of g.count) total += c
    expect(total).toBe(3)
    // The densest cell holds the two clustered points; its max view count is 4.
    expect(g.maxCount).toBe(2)
    expect(Math.max(...g.maxViews)).toBe(4)
    expect(g.bbox).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 0.1 })
  })

  it('clamps edge points into the last cell (no out-of-range index)', () => {
    const g = coverageGrid(
      SparsePoints.fromRecords([
        { x: 0, y: 0, z: 0 },
        { x: 1, y: 1, z: 0 },
      ]),
      [],
      { targetCells: 4 },
    )
    let total = 0
    for (const c of g.count) total += c
    expect(total).toBe(2)
  })
})

describe('aroundGrid', () => {
  // A camera at centre C looking at T: R's rows are the camera axes, t = −R·C.
  const camAt = (C, T) => {
    const v = C.map((c, k) => T[k] - c)
    const z = v.map((x) => x / Math.hypot(...v))
    const x = [z[1], -z[0], 0].map((v, _, a) => v / Math.hypot(...a))
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]]
    const R = [x, y, z]
    return { R, t: R.map((row) => -(row[0] * C[0] + row[1] * C[1] + row[2] * C[2])) }
  }
  // An object photographed from +X only: tie points on the part of a unit sphere with
  // x > −0.2 (60 % of its surface), each seen by three photos, centred at (10, 20, 30).
  const O = [10, 20, 30]
  const records = []
  const N = 40000
  for (let i = 0; i < N; i++) {
    const zz = 1 - (2 * (i + 0.5)) / N,
      r = Math.sqrt(1 - zz * zz),
      a = i * Math.PI * (3 - Math.sqrt(5))
    const p = [r * Math.cos(a), r * Math.sin(a), zz]
    if (p[0] > -0.2) records.push({ x: O[0] + p[0], y: O[1] + p[1], z: O[2] + p[2], views: mv(3) })
  }
  const pts = SparsePoints.fromRecords(records)
  const cams = [
    [5, 1, 1],
    [5, -1, 1],
    [5, 0, -1],
  ].map((c) =>
    camAt(
      c.map((v, k) => v + O[k]),
      O,
    ),
  )

  it('maps the photographed side, the cameras in the middle, and leaves the far side empty', () => {
    const g = aroundGrid(pts, cams, { up: [0, 0, 1] })
    expect([g.cols, g.rows]).toEqual([72, 36])
    // Centre: where the cameras aim (the object's centre, though one side has no tie
    // point); the share by solid angle matches the cap's 60 %.
    for (let k = 0; k < 3; k++) expect(g.centre[k]).toBeCloseTo(O[k], 6)
    expect(g.sides.seen).toBeGreaterThan(0.55)
    expect(g.sides.seen).toBeLessThan(0.65)
    expect(g.sides.good).toBeCloseTo(g.sides.seen, 6)
    // The cameras (towards +X) sit in the middle columns; above the horizon for z = +1.
    for (const c of g.cams) expect(Math.abs(c.x - 36)).toBeLessThan(10)
    expect(g.cams.filter((c) => c.y > 18).length).toBe(2)
    // The side facing them is full; straight behind (the map's left and right edges) empty.
    const at = (col, row) => g.count[row * 72 + col]
    expect(at(36, 18)).toBeGreaterThan(0)
    expect(at(0, 18) + at(71, 18)).toBe(0)
    // Up is up: the top row (straight above) has points, as the sphere's pole is seen.
    expect([...g.count.subarray(35 * 72)].some((v) => v > 0)).toBe(true)
  })

  it('turns with the up it is given', () => {
    // With +X up, the cameras look from straight above: the top rows.
    const g = aroundGrid(pts, cams, { up: [1, 0, 0] })
    for (const c of g.cams) expect(c.y).toBeGreaterThan(27)
  })

  it("falls back to the tie points' median when the cameras look the same way", () => {
    // Parallel axes (a nadir strip) aim nowhere.
    const strip = [0, 1, 2].map((k) => camAt([O[0] + k, O[1], O[2] + 5], [O[0] + k, O[1], O[2]]))
    const g = aroundGrid(pts, strip, { up: [0, 0, 1] })
    expect(g.centre[0]).toBeGreaterThan(O[0] + 0.2) // the cap's points lie towards +X
  })

  it('is empty without points or a way to tell up', () => {
    expect(aroundGrid(SparsePoints.empty(), cams).cols).toBe(0)
    expect(aroundGrid(pts, []).cols).toBe(0)
  })
})
