// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { encodeOctNormals, normalAt, asFloatNormals, isOct, normalChannels } from './octNormals.js'

describe('octahedral normals', () => {
  // Unit normals all over the sphere, the axes and the octahedron's folds included.
  const dirs = []
  let s = 7
  const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 2 ** 32) * 2 - 1
  for (let k = 0; k < 20000; k++) {
    const v = [rnd(), rnd(), rnd()]
    const l = Math.hypot(...v)
    if (l > 1e-3) dirs.push(v.map((x) => x / l))
  }
  for (const v of [
    [0, 0, -1],
    [0, 0, 1],
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0.6, 0, -0.8],
    [0, -0.6, 0.8],
  ])
    dirs.push(v)
  const f32 = new Float32Array(dirs.flat())

  it('round-trips every direction within 0.01°, as unit vectors', () => {
    const oct = encodeOctNormals(f32)
    expect(isOct(oct)).toBe(true)
    expect(oct.length).toBe((2 * f32.length) / 3)
    const out = [0, 0, 0]
    let worst = 0
    for (let i = 0; i < dirs.length; i++) {
      normalAt(oct, i, out)
      expect(Math.hypot(...out)).toBeCloseTo(1, 6)
      const dot = out[0] * dirs[i][0] + out[1] * dirs[i][1] + out[2] * dirs[i][2]
      worst = Math.max(worst, (Math.acos(Math.min(1, dot)) * 180) / Math.PI)
    }
    expect(worst).toBeLessThan(0.01)
  })

  it('reads a Float32 plane as it is, and decodes an Int16 plane to one', () => {
    const out = [0, 0, 0]
    expect(normalAt(f32, 3, out)).toEqual([f32[9], f32[10], f32[11]])
    expect(asFloatNormals(f32)).toBe(f32)
    const back = asFloatNormals(encodeOctNormals(f32))
    expect(back).toBeInstanceOf(Float32Array)
    for (let i = 0; i < back.length; i++) expect(Math.abs(back[i] - f32[i])).toBeLessThan(2e-4)
    expect(normalChannels(f32)).toBe(3)
    expect(normalChannels(encodeOctNormals(f32))).toBe(2)
  })

  it('a pixel without a normal decodes as a unit vector, never NaN', () => {
    const oct = encodeOctNormals(new Float32Array([0, 0, 0, NaN, 0, 0]))
    const out = [0, 0, 0]
    expect(normalAt(oct, 0, out)).toEqual([0, 0, 1])
    expect(normalAt(oct, 1, out).every(Number.isFinite)).toBe(true)
  })
})
