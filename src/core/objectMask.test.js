// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { convergencePoint, backgroundMask, promptIn } from './objectMask.js'

// A camera at `c` looking at `target` (world → camera R, t; z forward, y down).
function lookAt(c, target, up = [0, 0, 1]) {
  const sub = (a, b) => a.map((v, i) => v - b[i])
  const norm = (a) => a.map((v) => v / Math.hypot(...a))
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const z = norm(sub(target, c))
  let x = cross(z, up)
  if (Math.hypot(...x) < 1e-9) x = cross(z, [0, 1, 0])
  x = norm(x)
  const y = cross(z, x)
  const R = [x, y, z]
  const t = R.map((row) => -(row[0] * c[0] + row[1] * c[1] + row[2] * c[2]))
  return { R, t }
}

const ring = (centre, radius, n, height = 0.5) =>
  Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * i) / n
    return [centre[0] + radius * Math.cos(a), centre[1] + radius * Math.sin(a), centre[2] + height]
  })

describe('convergencePoint', () => {
  it('finds the point a ring of cameras looks at', () => {
    const target = [3.2, -1.5, 0.8]
    const cams = ring(target, 4, 24).map((c) => lookAt(c, target))
    const p = convergencePoint(cams)
    for (let i = 0; i < 3; i++) expect(p[i]).toBeCloseTo(target[i], 9)
  })

  it('finds the least-squares point when the cameras aim near it', () => {
    // Each camera aims at the target moved by up to 5 cm; the point stays within that.
    const target = [0, 0, 0]
    const cams = ring(target, 3, 36, 1).map((c, i) =>
      lookAt(c, [0.05 * Math.sin(i * 1.7), 0.05 * Math.cos(i * 2.3), 0.05 * Math.sin(i * 0.9)]),
    )
    const p = convergencePoint(cams)
    expect(Math.hypot(...p)).toBeLessThan(0.05)
  })

  it('gives no point for cameras looking the same way (a nadir block)', () => {
    const cams = []
    for (let i = 0; i < 5; i++)
      for (let j = 0; j < 4; j++) cams.push(lookAt([i * 30, j * 30, 100], [i * 30, j * 30, 0], [0, 1, 0]))
    expect(convergencePoint(cams)).toBeNull()
  })

  it('gives no point for fewer than three cameras', () => {
    const target = [0, 0, 0]
    expect(convergencePoint(ring(target, 2, 2).map((c) => lookAt(c, target)))).toBeNull()
    expect(convergencePoint([])).toBeNull()
    expect(convergencePoint(null)).toBeNull()
  })

  it('gives no point when it lies behind the cameras (looking outwards)', () => {
    // Cameras in a ring looking away from its centre: their axes meet behind them.
    const cams = ring([0, 0, 0], 2, 12, 0).map((c) => lookAt(c, [c[0] * 2, c[1] * 2, c[2]]))
    expect(convergencePoint(cams)).toBeNull()
  })
})

describe('backgroundMask', () => {
  const W = 20,
    H = 10
  // A 4×4 object at columns 8–11, rows 3–6.
  const seg = new Uint8Array(W * H)
  for (let y = 3; y <= 6; y++) for (let x = 8; x <= 11; x++) seg[y * W + x] = 1

  it('masks everything but the object', () => {
    const { mask, share } = backgroundMask(seg, W, H, 0)
    expect(share).toBeCloseTo(16 / 200, 12)
    for (let i = 0; i < W * H; i++) expect(mask[i]).toBe(seg[i] ? 0 : 1)
  })

  it('keeps a margin of `grow` px around the object', () => {
    const { mask } = backgroundMask(seg, W, H, 2)
    const kept = (x, y) => mask[y * W + x] === 0
    expect(kept(6, 1)).toBe(true) // 2 px up and left of the corner (square window)
    expect(kept(13, 8)).toBe(true) // 2 px down and right
    expect(kept(5, 4)).toBe(false) // 3 px left
    expect(kept(10, 9)).toBe(false) // 3 px below
  })

  it('leaves a photo alone when the segment is too small or too large to be the object', () => {
    const speck = new Uint8Array(W * H)
    speck[0] = 1 // 0.5 %
    expect(backgroundMask(speck, W, H, 0)).toMatchObject({ mask: null, reason: 'small' })
    const all = new Uint8Array(W * H).fill(1)
    all[0] = 0 // 99.5 %
    expect(backgroundMask(all, W, H, 0)).toMatchObject({ mask: null, reason: 'large' })
  })
})

describe('promptIn', () => {
  const K = { fx: 1000, fy: 1000, cx: 500, cy: 400 }
  const cam = { ...lookAt([0, -5, 0], [0, 0, 0]), K }

  it('puts the point the camera looks at on its principal point', () => {
    const q = promptIn(cam, [0, 0, 0], null, 1000, 800)
    expect(q.x).toBeCloseTo(500, 9)
    expect(q.y).toBeCloseTo(400, 9)
  })

  it('takes the pixel back to the photo through the scan map', () => {
    const q = promptIn(cam, [0, 0, 0], (u, v) => ({ x: u * 2 + 3, y: v * 2 - 1 }), 2000, 1600)
    expect(q.x).toBeCloseTo(1003, 9)
    expect(q.y).toBeCloseTo(799, 9)
  })

  it('says when the point is behind the camera or off the photo', () => {
    expect(promptIn(cam, [0, -10, 0], null, 1000, 800)).toEqual({ reason: 'behind' })
    expect(promptIn(cam, [4, 0, 0], null, 1000, 800)).toEqual({ reason: 'outside' })
  })
})
