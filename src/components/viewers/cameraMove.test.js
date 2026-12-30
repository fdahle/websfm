// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { cameraMoveAt, easeInOutCubic, slerpDir } from './cameraMove.js'

const len = (a) => Math.hypot(...a)
const dist = (a, b) => len([a[0] - b[0], a[1] - b[1], a[2] - b[2]])

describe('easeInOutCubic', () => {
  it('starts and ends at rest, and is half way at half time', () => {
    expect(easeInOutCubic(0)).toBe(0)
    expect(easeInOutCubic(1)).toBe(1)
    expect(easeInOutCubic(0.5)).toBe(0.5)
    expect(easeInOutCubic(0.1)).toBeLessThan(0.1)
    expect(easeInOutCubic(0.9)).toBeGreaterThan(0.9)
  })
})

describe('slerpDir', () => {
  it('stays a unit vector on the great circle', () => {
    const p = slerpDir([1, 0, 0], [0, 1, 0], 0.5)
    expect(p[0]).toBeCloseTo(Math.SQRT1_2, 9)
    expect(p[1]).toBeCloseTo(Math.SQRT1_2, 9)
    expect(p[2]).toBeCloseTo(0, 9)
  })
  it('turns between opposite directions through the vector it is given', () => {
    const p = slerpDir([0, 0, 1], [0, 0, -1], 0.5, [0, 1, 0])
    expect(p[1]).toBeCloseTo(1, 9)
    expect(len(p)).toBeCloseTo(1, 9)
    // A `via` along the start still gives a turn, square to it.
    const q = slerpDir([0, 0, 1], [0, 0, -1], 0.5, [0, 0, 1])
    expect(len(q)).toBeCloseTo(1, 9)
    expect(q[2]).toBeCloseTo(0, 9)
  })
})

describe('cameraMoveAt', () => {
  const top = { position: [0, 0, 10], target: [0, 0, 0], up: [0, 1, 0] }
  const bottom = { position: [0, 0, -10], target: [0, 0, 0], up: [0, 1, 0] }
  it('ends exactly where it was sent', () => {
    expect(cameraMoveAt(top, bottom, 0)).toEqual(top)
    expect(cameraMoveAt(top, bottom, 1)).toEqual(bottom)
  })
  it('swings round the target, never through the model', () => {
    for (let k = 0.05; k < 1; k += 0.05) {
      expect(dist(cameraMoveAt(top, bottom, k).position, [0, 0, 0])).toBeCloseTo(10, 6)
    }
  })
  it('zooms by the same factor each step', () => {
    const far = { position: [0, 0, 100], target: [0, 0, 0], up: [0, 1, 0] }
    const near = { position: [0, 0, 1], target: [0, 0, 0], up: [0, 1, 0] }
    expect(dist(cameraMoveAt(far, near, 0.5).position, [0, 0, 0])).toBeCloseTo(10, 6)
  })
  it('carries the target along and keeps the up a unit vector', () => {
    const a = { position: [10, 0, 0], target: [0, 0, 0], up: [0, 0, 1] }
    const b = { position: [15, 5, 0], target: [5, 5, 0], up: [0, 1, 0] }
    const m = cameraMoveAt(a, b, 0.5)
    expect(m.target).toEqual([2.5, 2.5, 0])
    expect(len(m.up)).toBeCloseTo(1, 9)
    expect(dist(m.position, m.target)).toBeCloseTo(10, 6)
  })
  it('turns an up that would cancel halfway', () => {
    const a = { position: [0, -10, 0], target: [0, 0, 0], up: [0, 0, 1] }
    const b = { position: [0, -10, 0], target: [0, 0, 0], up: [0, 0, -1] }
    expect(len(cameraMoveAt(a, b, 0.5).up)).toBeCloseTo(1, 9)
  })
})
