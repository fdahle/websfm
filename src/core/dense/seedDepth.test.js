// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { seedDepthFromSparse } from './depthMap.js'

// A camera at the origin looking down +z (x = R·X + t, R = I, t = 0), 100 × 80 px.
const cam = {
  R: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  t: [0, 0, 0],
  K: { fx: 100, fy: 100, cx: 50, cy: 40 },
}

describe('seedDepthFromSparse', () => {
  it('splats each point to its pixel and keeps the nearest where two land on one', () => {
    // Two points on the optical axis (pixel 50, 40): depth 5 in front, depth 9 behind it,
    // the farther one listed last (it used to win, as the last write).
    const pos = Float64Array.of(0, 0, 5, 0, 0, 9, 1, 0.8, 4)
    const { seedDepth } = seedDepthFromSparse(cam, pos, 100, 80)
    expect(seedDepth[40 * 100 + 50]).toBeCloseTo(5, 6)
    // (1, 0.8, 4) → pixel (75, 60).
    expect(seedDepth[60 * 100 + 75]).toBeCloseTo(4, 6)
    expect(seedDepth.filter((d) => d > 0)).toHaveLength(2)
  })

  it('skips points behind the camera or outside the image', () => {
    const pos = Float64Array.of(0, 0, -3, 100, 0, 1, 0, 0, 6, 0.1, 0, 6)
    const r = seedDepthFromSparse(cam, pos, 100, 80)
    expect(r.seeded).toBe(2)
  })

  it('pads the 5–95th percentile of the seed depths into the range', () => {
    const pos = new Float64Array(3 * 101)
    for (let i = 0; i <= 100; i++) pos.set([0.001 * i, 0, 10 + i / 10], 3 * i) // depths 10…20
    const { depthMin, depthMax } = seedDepthFromSparse(cam, pos, 100, 80)
    // 5th 10.5, 95th 19.5, padded by a quarter of the spread (2.25) either side.
    expect(depthMin).toBeCloseTo(8.25, 6)
    expect(depthMax).toBeCloseTo(21.75, 6)
  })
})
