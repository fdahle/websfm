// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { pointCameras, widestRayAngle } from './tieRays.js'
import { SparsePoints } from '../sfm/sparsePoints.js'

describe('pointCameras', () => {
  it('lists the cameras of one point, each once, in view order', () => {
    const points = new SparsePoints({
      pos: new Float64Array(6),
      viewUuids: ['a', 'b', 'c'],
      vcount: new Uint32Array([2, 3]),
      vcam: new Uint32Array([0, 1, 2, 0, 2]),
      vkp: new Uint32Array(5),
    })
    expect(pointCameras(points, 0)).toEqual(['a', 'b'])
    // A camera that sees the point twice is listed once.
    expect(pointCameras(points, 1)).toEqual(['c', 'a'])
  })
})

describe('widestRayAngle', () => {
  it('is the largest angle between any two rays', () => {
    // Rays along +x, +y and a ray 45° between them: the widest pair is x and y, 90°.
    expect(
      widestRayAngle(
        [0, 0, 0],
        [
          [5, 0, 0],
          [1, 1, 0],
          [0, 3, 0],
        ],
      ),
    ).toBeCloseTo(90, 9)
    // Two cameras 2 m apart, 10 m away: 2·atan(1/10).
    expect(
      widestRayAngle(
        [0, 0, 0],
        [
          [-1, 0, 10],
          [1, 0, 10],
        ],
      ),
    ).toBeCloseTo((2 * Math.atan(0.1) * 180) / Math.PI, 9)
  })
  it('is 0 with fewer than two rays, and ignores a camera on the point', () => {
    expect(widestRayAngle([1, 2, 3], [[4, 5, 6]])).toBe(0)
    expect(
      widestRayAngle(
        [0, 0, 0],
        [
          [0, 0, 0],
          [1, 0, 0],
        ],
      ),
    ).toBe(0)
  })
})
