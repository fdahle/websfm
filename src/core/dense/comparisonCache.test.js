// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { comparisonCache } from './comparisonCache.js'

// Planes of one byte each, so `cacheBytes` counts planes.
const cacheOf = (planes) => {
  const loads = []
  const c = comparisonCache(
    planes,
    (ci) => (loads.push(ci), { ci }),
    () => 1,
  )
  return { c, loads }
}

describe('comparisonCache', () => {
  it('evicts the plane wanted furthest ahead (Belady), not the least recently used', async () => {
    const { c, loads } = cacheOf(2)
    const seq = [0, 1, 2, 0, 1, 2]
    c.plan(seq)
    for (const ci of seq) await c.take(ci)
    // MIN over 0 1 2 0 1 2 with two planes: misses 0, 1, 2 (drop 1), hit 0, miss 1 (drop 0), hit 2.
    // LRU would miss all six.
    expect(loads).toEqual([0, 1, 2, 1])
    expect(c.stats).toMatchObject({ reads: 4, hits: 2 })
  })

  it('judges planes held from an earlier slab or a skipped turn by the new sequence', async () => {
    const { c, loads } = cacheOf(2)
    // Slab 1: plane 0 is wanted again at position 2, but its reference settles early and
    // that request is passed over: plane 0 stays held, and is never wanted again.
    c.plan([0, 1, 0])
    await c.take(0)
    await c.take(1)
    c.skip(1)
    // Slab 2 wants 2 3 4 3 4 2: neither held plane. Keeping plane 0 for the position it
    // was wanted at in slab 1 (2, earlier than anything here) would evict each new plane
    // in turn and read all six; judged by slab 2, both old planes go first, and 3 and 4
    // come back from the cache.
    const seq = [2, 3, 4, 3, 4, 2]
    c.plan(seq)
    for (const ci of seq) await c.take(ci)
    expect(loads).toEqual([0, 1, 2, 3, 4, 2])
    expect(c.stats.reads).toBe(6)
    expect(c.stats.hits).toBe(2)
  })
})
