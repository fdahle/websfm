// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { det3, mul3, solve3, transpose3 } from './mat3.js'

const I3 = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
]

describe('mul3', () => {
  it('is the identity element on the left', () => {
    const A = [
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 9],
    ]
    expect(mul3(I3, A)).toEqual(A)
  })

  it('computes a known product', () => {
    const A = [
      [1, 2, 0],
      [0, 1, 0],
      [0, 0, 1],
    ]
    const B = [
      [1, 0, 0],
      [3, 1, 0],
      [0, 0, 1],
    ]
    expect(mul3(A, B)).toEqual([
      [7, 2, 0],
      [3, 1, 0],
      [0, 0, 1],
    ])
  })
})

describe('transpose3, det3', () => {
  it('transposes, and gives the determinant of a known matrix', () => {
    const A = [
      [2, 0, 1],
      [1, 3, 2],
      [1, 1, 1],
    ]
    expect(transpose3(A)).toEqual([
      [2, 1, 1],
      [0, 3, 1],
      [1, 2, 1],
    ])
    // 2·(3−2) − 0 + 1·(1−3) = 0: singular.
    expect(det3(A)).toBe(0)
    expect(det3(I3)).toBe(1)
    expect(det3(transpose3(A))).toBe(det3(A))
  })
})

describe('solve3', () => {
  it('solves a system with a known answer, and refuses a singular one', () => {
    const A = [
      [4, 1, 2],
      [1, 5, 3],
      [2, 3, 6],
    ]
    const x = [1, -2, 3]
    const b = A.map((r) => r[0] * x[0] + r[1] * x[1] + r[2] * x[2])
    solve3(A, b).forEach((v, i) => expect(v).toBeCloseTo(x[i], 12))
    expect(
      solve3(
        [
          [1, 2, 3],
          [2, 4, 6],
          [0, 1, 1],
        ],
        [1, 2, 3],
      ),
    ).toBeNull()
  })
  it("refuses a determinant not above the caller's threshold", () => {
    const tiny = [
      [1e-5, 0, 0],
      [0, 1e-5, 0],
      [0, 0, 1e-5],
    ]
    expect(solve3(tiny, [1, 1, 1])).toBeNull() // det 1e-15 ≤ 1e-12
    solve3(tiny, [1, 1, 1], 1e-300).forEach((v) => expect(v).toBeCloseTo(1e5, 6))
  })
})
