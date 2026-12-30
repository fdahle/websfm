// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { cuthillMcKeeOrder, depthRunOrder, depthRunOrderFor, greedyOrder } from './depthOrder.js'
import { peakLiveRasterBytes } from './memBudget.js'

const isPermutation = (perm, m) => perm.length === m && new Set(perm).size === m && perm.every((k) => k >= 0 && k < m)

// Two flight strips flown the same way, photo i of strip A beside photo i of strip B, each
// map reading its strip neighbours and the photo across: in file order (all of A, then all
// of B) a photo of A is held from its own map until its partner's, half the block at once.
function twoStrips(L) {
  const uses = []
  for (let s = 0; s < 2; s++)
    for (let i = 0; i < L; i++) {
      const at = (t, j) => t * L + j
      const list = [at(s, i), at(1 - s, i)]
      if (i > 0) list.push(at(s, i - 1))
      if (i < L - 1) list.push(at(s, i + 1))
      uses.push(list)
    }
  return uses
}

describe('depthRunOrder: the order a depth run holds the fewest rasters in', () => {
  it('keeps a strip whose photos read only their neighbours in image order', () => {
    const uses = Array.from({ length: 30 }, (_, i) => [i, i - 1, i + 1].filter((j) => j >= 0 && j < 30))
    const r = depthRunOrder(
      uses,
      uses.map(() => 1),
    )
    expect(r.perm).toEqual(uses.map((_, k) => k))
    expect(r.peak).toBe(r.peakInOrder)
  })

  it('runs two strips side by side instead of one after the other', () => {
    const L = 40
    const uses = twoStrips(L)
    const bytes = uses.map(() => 1)
    const r = depthRunOrder(uses, bytes)
    expect(r.peakInOrder).toBeGreaterThanOrEqual(L) // half the block at once
    expect(isPermutation(r.perm, uses.length)).toBe(true)
    // Across the strips, a photo is held for a few maps: a handful of rasters, whatever L.
    expect(r.peak).toBeLessThanOrEqual(10)
    expect(r.peak).toBe(
      peakLiveRasterBytes(
        bytes,
        r.perm.map((k) => uses[k]),
      ),
    )
  })

  it('is a permutation and never holds more than image order, on random blocks', () => {
    let seed = 5
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
    for (let trial = 0; trial < 40; trial++) {
      const m = 1 + Math.floor(rnd() * 60)
      const near = trial % 2 === 0 // half the trials views near in the file, half anywhere
      const uses = Array.from({ length: m }, (_, i) => {
        const set = new Set([i])
        for (let t = 0; t < 5; t++) {
          const j = near ? i + Math.round((rnd() - 0.5) * 12) : Math.floor(rnd() * m)
          if (j >= 0 && j < m) set.add(j)
        }
        return [...set]
      })
      const bytes = uses.map(() => 1 + Math.floor(rnd() * 9))
      const r = depthRunOrder(uses, bytes)
      expect(isPermutation(r.perm, m)).toBe(true)
      expect(r.peak).toBeLessThanOrEqual(r.peakInOrder)
      expect(r.peakInOrder).toBe(peakLiveRasterBytes(bytes, uses))
      for (const cand of [cuthillMcKeeOrder(uses, m), greedyOrder(uses, bytes, cuthillMcKeeOrder(uses, m))])
        expect(isPermutation(cand, m)).toBe(true)
    }
  })

  it('orders each component of a block that falls apart', () => {
    const a = twoStrips(10)
    const uses = [...a, ...a.map((l) => l.map((r) => r + 20))]
    expect(isPermutation(cuthillMcKeeOrder(uses, 40), 40)).toBe(true)
    expect(isPermutation(greedyOrder(uses, new Array(40).fill(1), [...Array(40).keys()]), 40)).toBe(true)
  })
})

describe('depthRunOrderFor: the one order the page plans and the worker runs', () => {
  it('reorders the uses by the photos native sizes, the same for the same input', () => {
    const uses = twoStrips(12)
    const images = uses.map((_, i) => ({ width: 400 + (i % 3) * 10, height: 300 }))
    const a = depthRunOrderFor(images, uses)
    expect(isPermutation(a.perm, uses.length)).toBe(true)
    expect(a.uses).toEqual(a.perm.map((k) => uses[k]))
    expect(depthRunOrderFor(images, uses)).toEqual(a)
  })
})
