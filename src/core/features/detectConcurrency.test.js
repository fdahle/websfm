// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { detectionConcurrency, fiducialDetectionConcurrency } from './detectConcurrency.js'
const images = (size, n = 10) => Array.from({ length: n }, () => ({ meta: { width: size, height: size } }))
it('bounds SIFT concurrency by the pool, image count and estimated decode/pyramid memory', () => {
  expect(detectionConcurrency(images(1200), { maxDim: 1200 }, 8)).toBe(4)
  expect(detectionConcurrency(images(1200), { maxDim: 1200 }, 2)).toBe(2)
  expect(detectionConcurrency(images(1200, 1), {}, 8)).toBe(1)
  expect(detectionConcurrency(images(10000), { maxDim: 5000 }, 8)).toBe(1)
  expect(detectionConcurrency([{}], {}, 8)).toBe(1)
  expect(detectionConcurrency(images(1200), { detector: 'superpoint' }, 8)).toBe(1)
})

it('sizes SIFT concurrency to the machine compute budget when one is given', () => {
  // South Building at native resolution: ~620 MB per job.
  const sb = Array.from({ length: 10 }, () => ({ meta: { width: 3072, height: 2304 } }))
  expect(detectionConcurrency(sb, { maxDim: 3200 }, 8, 8)).toBe(1) // the 1 GB fallback
  expect(detectionConcurrency(sb, { maxDim: 3200, memBudgetBytes: 6 * 1024 ** 3 }, 8, 8)).toBe(8) // the pool, not the budget
  expect(detectionConcurrency(sb, { maxDim: 3200, memBudgetBytes: 3 * 1024 ** 3 }, 8, 8)).toBe(5) // 3 GB / 594 MB
  expect(detectionConcurrency(sb, { maxDim: 3200, memBudgetBytes: 1.5 * 1024 ** 3 }, 8, 8)).toBe(2)
  expect(detectionConcurrency(sb, { maxDim: 3200, memBudgetBytes: 6 * 1024 ** 3 }, 3, 8)).toBe(3) // the pool
})

describe('fiducialDetectionConcurrency', () => {
  const img = (w, h) => ({ meta: { width: w, height: h } })
  const scans = (w, h, n = 10) => Array.from({ length: n }, () => img(w, h))
  it('runs full-resolution film scans one at a time on the 1 GB fallback', () => {
    expect(fiducialDetectionConcurrency(scans(11000, 8800, 2), 8, { deviceMemoryGB: 8 })).toBe(1)
  })
  it('sizes film scans to the machine compute budget when one is given', () => {
    // 11,000 × 8,800 px at 8 B/px: 774 MB per scan.
    const GiB = 1024 ** 3
    expect(fiducialDetectionConcurrency(scans(11000, 8800), 8, { memBudgetBytes: 4 * GiB })).toBe(5) // 4 GiB / 774 MB
    expect(fiducialDetectionConcurrency(scans(11000, 8800), 8, { memBudgetBytes: 24 * GiB })).toBe(8) // the pool
    expect(fiducialDetectionConcurrency(scans(11000, 8800, 3), 8, { memBudgetBytes: 24 * GiB })).toBe(3) // the scans
    expect(fiducialDetectionConcurrency(scans(11000, 8800), 8, { memBudgetBytes: 0.5 * GiB })).toBe(1) // never below one
  })
  it('lets small scans use the whole pool', () => {
    // 3,000 × 2,400 px: 58 MB per scan, 18 in the 1 GB fallback.
    expect(fiducialDetectionConcurrency(scans(3000, 2400), 8, { deviceMemoryGB: 8 })).toBe(8)
  })
  it('stays serial when any size is unknown', () => {
    expect(fiducialDetectionConcurrency([img(3000, 2400), { meta: {} }], 8, { memBudgetBytes: 1024 ** 4 })).toBe(1)
  })
})
