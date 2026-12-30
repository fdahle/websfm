// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { NO_SOURCE, createSourceIndex, labelRegions, sourceIndexPolygons } from './orthoSourceIndex.js'

const N = NO_SOURCE

// Twice the signed area (y up for map rings).
const area2 = (ring) => {
  let s = 0
  for (let i = 0; i + 1 < ring.length; i++) s += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]
  return s
}

describe('createSourceIndex', () => {
  it('keeps a small ortho cell for cell, from blocks in any order', () => {
    const idx = createSourceIndex(4, 3)
    const full = Uint16Array.from([0, 0, 1, 1, 0, 0, 1, 1, 2, 2, N, N])
    // Two blocks: the right half, then the left.
    const block = (col0, w) => {
      const labels = new Uint16Array(w * 3)
      for (let r = 0; r < 3; r++) for (let c = 0; c < w; c++) labels[r * w + c] = full[r * 4 + col0 + c]
      return { col0, row0: 0, width: w, height: 3, labels }
    }
    idx.add(block(2, 2))
    idx.add(block(0, 2))
    const out = idx.finish()
    expect(out).toMatchObject({ width: 4, height: 3, scale: 1 })
    expect([...out.labels]).toEqual([...full])
  })

  it('samples a large ortho at each coarse cell centre, at most maxDim a side', () => {
    // 10×6 cells, label = column; maxDim 4 → scale 3, a 4×2 index.
    const W = 10,
      H = 6
    const labels = new Uint16Array(W * H)
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) labels[r * W + c] = c
    const idx = createSourceIndex(W, H, { maxDim: 4 })
    idx.add({ col0: 0, row0: 0, width: W, height: H, labels })
    const out = idx.finish()
    expect(out).toMatchObject({ width: 4, height: 2, scale: 3 })
    // Centres at columns 1, 4, 7 and (clamped) 9.
    expect([...out.labels]).toEqual([1, 4, 7, 9, 1, 4, 7, 9])
  })

  it('is null when no block carries labels (an averaged ortho)', () => {
    const idx = createSourceIndex(4, 4)
    idx.add({ col0: 0, row0: 0, width: 4, height: 4, labels: null })
    expect(idx.finish()).toBeNull()
  })
})

describe('labelRegions', () => {
  it('traces one square ring per label of a split grid', () => {
    const rings = labelRegions(Uint16Array.from([0, 1, 0, 1]), 2, 2)
    expect(rings).toHaveLength(2)
    const zero = rings.find((r) => r.label === 0).ring
    // Corners only, clockwise on screen (y down).
    expect(zero).toHaveLength(4)
    expect(new Set(zero.map((p) => p.join(',')))).toEqual(new Set(['0,0', '1,0', '1,2', '0,2']))
  })

  it('keeps cells that touch at a corner as two regions', () => {
    const rings = labelRegions(Uint16Array.from([0, 1, 1, 0]), 2, 2)
    expect(rings.filter((r) => r.label === 0)).toHaveLength(2)
    expect(rings.filter((r) => r.label === 1)).toHaveLength(2)
    for (const r of rings) expect(r.ring).toHaveLength(4)
  })
})

describe('sourceIndexPolygons', () => {
  const geom = { originX: 100, originY: 50, gsd: 0.5 }

  it('gives each photo its area, in the CRS, outer rings anticlockwise', () => {
    // 4×2: photo 1 the top right two cells, photo 0 the other five but one, left empty.
    const labels = Uint16Array.from([0, 0, 1, 1, 0, 0, 0, N])
    const fc = sourceIndexPolygons({ width: 4, height: 2, scale: 2, labels }, geom, (l) => `IMG_${l}`)
    const by = (n) => fc.filter((f) => f.properties.name === n)
    expect(by('IMG_0')).toHaveLength(1)
    expect(by('IMG_1')).toHaveLength(1)
    const cell = 1 // gsd 0.5 × scale 2
    const a0 = area2(by('IMG_0')[0].geometry.coordinates[0]) / 2
    const a1 = area2(by('IMG_1')[0].geometry.coordinates[0]) / 2
    expect(a0).toBeCloseTo(5 * cell * cell)
    expect(a1).toBeCloseTo(2 * cell * cell)
    // Closed rings, inside the ortho's extent.
    const ring = by('IMG_0')[0].geometry.coordinates[0]
    expect(ring[0]).toEqual(ring[ring.length - 1])
    for (const [x, y] of ring) {
      expect(x).toBeGreaterThanOrEqual(100)
      expect(x).toBeLessThanOrEqual(104)
      expect(y).toBeLessThanOrEqual(50)
      expect(y).toBeGreaterThanOrEqual(48)
    }
  })

  it('puts a photo enclosed by another into a hole of it', () => {
    // 3×3 of photo 0 around a centre of photo 1.
    const labels = Uint16Array.from([0, 0, 0, 0, 1, 0, 0, 0, 0])
    const fc = sourceIndexPolygons({ width: 3, height: 3, scale: 1, labels }, { originX: 0, originY: 3, gsd: 1 })
    const outer = fc.find((f) => f.properties.photo === 0)
    expect(outer.geometry.coordinates).toHaveLength(2)
    const [shell, hole] = outer.geometry.coordinates
    expect(area2(shell)).toBeCloseTo(18) // anticlockwise, 9 cells
    expect(area2(hole)).toBeCloseTo(-2) // clockwise, 1 cell
    const inner = fc.find((f) => f.properties.photo === 1)
    expect(inner.geometry.coordinates).toHaveLength(1)
  })

  it('covers every labelled cell exactly once over a random mosaic', () => {
    const W = 23,
      H = 17
    let seed = 7
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
    // Blobs: each cell copies its left or upper neighbour, or picks a new label.
    const labels = new Uint16Array(W * H)
    for (let r = 0; r < H; r++)
      for (let c = 0; c < W; c++) {
        const u = rnd()
        labels[r * W + c] =
          u < 0.05 ? N : u < 0.45 && c ? labels[r * W + c - 1] : u < 0.85 && r ? labels[(r - 1) * W + c] : rnd() * 6
      }
    const fc = sourceIndexPolygons({ width: W, height: H, scale: 1, labels }, { originX: 0, originY: H, gsd: 1 })
    for (let l = 0; l < 6; l++) {
      const cells = labels.filter((x) => x === l).length
      const polyArea = fc
        .filter((f) => f.properties.photo === l)
        .reduce((s, f) => s + f.geometry.coordinates.reduce((a, ring) => a + area2(ring) / 2, 0), 0)
      expect(polyArea).toBeCloseTo(cells)
    }
  })
})
