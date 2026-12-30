// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { initSync } from '../../wasm/detection/sift.js'
import { detectSift } from './sift.js'

beforeAll(() => {
  initSync({ module: readFileSync(fileURLToPath(new URL('../../wasm/detection/sift_bg.wasm', import.meta.url))) })
})

// Smoothed value noise: blobs SIFT finds, the same on every run.
function texture(w, h) {
  const rgba = new Uint8ClampedArray(w * h * 4)
  const hash = (x, y) => (((x * 374761393 + y * 668265263) ^ (x * 1274126177)) >>> 0) % 256
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const gx = x / 8,
        gy = y / 8,
        x0 = Math.floor(gx),
        y0 = Math.floor(gy),
        tx = gx - x0,
        ty = gy - y0
      const v =
        hash(x0, y0) * (1 - tx) * (1 - ty) +
        hash(x0 + 1, y0) * tx * (1 - ty) +
        hash(x0, y0 + 1) * (1 - tx) * ty +
        hash(x0 + 1, y0 + 1) * tx * ty
      rgba.set([v, v, v, 255], (y * w + x) * 4)
    }
  return rgba
}

describe('detectSift', () => {
  it('reads a view at its byteOffset, as a copy of it', async () => {
    const w = 96,
      h = 80,
      img = texture(w, h)
    const own = await detectSift(img, w, h, { maxKeypoints: 200 })
    expect(own.flat.length).toBeGreaterThan(2 * 133) // keypoints found, not just the sentinels
    // The same pixels behind other bytes in a larger buffer.
    const big = new Uint8ClampedArray(img.length + 4096).fill(77)
    big.set(img, 4096)
    const view = await detectSift(big.subarray(4096), w, h, { maxKeypoints: 200 })
    expect(Array.from(view.flat)).toEqual(Array.from(own.flat))
  })
})
