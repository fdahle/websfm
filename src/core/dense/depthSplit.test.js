// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { contiguousChunks, depthWorkerCount, filterSplit, mergeDepthSummaries } from './depthSplit.js'

it('uses the pool, but keeps a few maps per worker and stays in the memory budget', () => {
  const base = { poolSize: 8, budget: 6e9, perWorkerBytes: 50e6 }
  expect(depthWorkerCount({ ...base, n: 42 })).toBe(8)
  expect(depthWorkerCount({ ...base, n: 10 })).toBe(2)
  expect(depthWorkerCount({ ...base, n: 3 })).toBe(1)
  expect(depthWorkerCount({ ...base, n: 42, perWorkerBytes: 2e9 })).toBe(3)
  expect(depthWorkerCount({ ...base, n: 42, perWorkerBytes: 9e9 })).toBe(1)
})

it('splits indices into contiguous chunks that cover each index once', () => {
  const chunks = contiguousChunks(10, 3)
  expect(chunks).toEqual([
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8, 9],
  ])
  expect(contiguousChunks(2, 1)).toEqual([[0, 1]])
})

it("merges the workers' summaries as one run would report them", () => {
  const part = (nMaps, ms, extra = {}) => ({
    summary: {
      nMaps,
      backend: 'wasm',
      gpuFallbacks: 0,
      projectedPeakBytes: 100,
      budgetBytes: 1000,
      settings: { maxDim: 600 },
      ...extra,
    },
    perImage: ms.map((t) => ({ ms: t, coveragePct: 90, costMedian: 0.2 })),
  })
  const merged = mergeDepthSummaries([part(2, [10, 30]), part(1, [20])], { totalMs: 35, nImages: 3 })
  expect(merged).toMatchObject({
    nMaps: 3,
    nImages: 3,
    workers: 2,
    backend: 'wasm',
    totalMs: 35,
    medianMsPerImage: 20,
    projectedPeakBytes: 200,
    budgetBytes: 2000,
    settings: { maxDim: 600 },
  })
})

describe('filterSplit', () => {
  const GB = 1e9
  it('holds every candidate plane where one worker can, and splits by maps and memory', () => {
    // 58 film maps of 108 MB planes, 12 views, a 16 GB budget: by maps (58 / 16), all resident.
    expect(filterSplit({ n: 58, views: 12, planeBytes: 108e6, budget: 16 * GB, poolSize: 8 })).toMatchObject({
      workers: 3,
      byView: false,
    })
    // Four 29,900 px maps (1.77 GB planes), 3 views each, 32 GB: one worker, all resident.
    const few = filterSplit({ n: 4, views: 3, planeBytes: 1.77 * GB, budget: 32 * GB, poolSize: 8 })
    expect(few).toMatchObject({ workers: 1, byView: false })
    expect(few.perWorker).toBeLessThanOrEqual(32 * GB)
  })
  it('takes the views one at a time only where one worker cannot hold them all', () => {
    const at = (budget) => filterSplit({ n: 40, views: 12, planeBytes: 1.77 * GB, budget, poolSize: 8 })
    const resident = (12 + 2.25) * 1.77 * GB * 1.25
    expect(at(resident).byView).toBe(false)
    const tight = at(resident - 1)
    expect(tight.byView).toBe(true)
    expect(tight.perWorker).toBeLessThan(resident / 2)
    // The memory freed buys workers, within the budget.
    expect(tight.workers).toBe(2)
    expect(tight.workers * tight.perWorker).toBeLessThanOrEqual(resident)
    // Below one worker's share it still runs, on one.
    expect(at(1 * GB)).toMatchObject({ workers: 1, byView: true })
  })
})
