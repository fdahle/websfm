// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { writeArrayBuffer } from 'geotiff'
import {
  buildPyramidFromTiff,
  openPyramid,
  readLevelRect,
  readNativeRect,
  isPyramid,
  rasterizePyramid,
  rasterizePyramidTo,
} from '../workers/rasterSource.js'
import { halveRows, PYRAMID_TUNING } from '../core/io/rasterPyramid.js'

// A deterministic gray / RGB test image as a baseline TIFF (geotiff's writer).
function testImage(W, H, spp) {
  const px = new Uint8Array(W * H * spp)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      for (let c = 0; c < spp; c++) {
        px[(y * W + x) * spp + c] = (x * 7 + y * 13 + c * 50 + ((x * y) >> 4)) & 255
      }
  const buf = writeArrayBuffer(px, {
    width: W,
    height: H,
    SamplesPerPixel: spp,
    BitsPerSample: Array(spp).fill(8),
    PhotometricInterpretation: spp === 1 ? 1 : 2,
    PlanarConfiguration: 1,
  })
  return { px, blob: new Blob([buf]) }
}

describe('buildPyramidFromTiff → readLevelRect', () => {
  it('stores level 0 exactly and every level as the 2×2 box cascade (gray)', async () => {
    const W = 301,
      H = 177
    const { px, blob } = testImage(W, H, 1)
    const desc = await buildPyramidFromTiff(blob, { tileSize: 64, minLong: 40, previews: false })
    expect(isPyramid(desc)).toBe(true)
    expect(desc.index).toMatchObject({ width: W, height: H, channels: 1, tileSize: 64 })
    const src = await openPyramid(desc)
    // A rect across tile seams, level 0: the source pixels, gray in R = G = B.
    const r = readNativeRect(src, { x0: 50, y0: 40, x1: 190, y1: 140 })
    expect([r.width, r.height]).toEqual([140, 100])
    for (const [x, y] of [
      [0, 0],
      [13, 23],
      [139, 99],
      [77, 24],
    ]) {
      const v = px[(40 + y) * W + 50 + x]
      expect([...r.data.subarray((y * 140 + x) * 4, (y * 140 + x) * 4 + 4)]).toEqual([v, v, v, 255])
    }
    // Level 2 equals halving twice.
    let want = px,
      w = W,
      h = H
    for (let k = 0; k < 2; k++) {
      want = halveRows(want, w, h, 1)
      w = Math.ceil(w / 2)
      h = Math.ceil(h / 2)
    }
    const L2 = readLevelRect(src, 2, { x0: 0, y0: 0, x1: w, y1: h })
    expect([L2.width, L2.height]).toEqual([w, h])
    for (let i = 0; i < w * h; i += 97) expect(L2.data[i * 4]).toBe(want[i])
  })

  it('builds a one-channel pyramid from a gray scan that is not 8/16-bit (readRGB path)', async () => {
    const W = 90,
      H = 50
    for (const [bps, fmt, Arr, at] of [
      [32, 3, Float32Array, (i) => (i % 97) / 97],
      [4, 1, Uint8Array, (i) => i % 16],
    ]) {
      const px = Arr.from({ length: W * H }, (_, i) => at(i))
      const buf = writeArrayBuffer(px, {
        width: W,
        height: H,
        SamplesPerPixel: 1,
        BitsPerSample: [bps],
        SampleFormat: [fmt],
        PhotometricInterpretation: 1,
        PlanarConfiguration: 1,
      })
      const desc = await buildPyramidFromTiff(new Blob([buf]), { tileSize: 32, minLong: 20, previews: false })
      expect(desc.index.channels).toBe(1)
      const src = await openPyramid(desc)
      const r = readNativeRect(src, { x0: 0, y0: 0, x1: W, y1: H })
      expect([r.width, r.height]).toEqual([W, H])
      // Gray in R = G = B, opaque.
      for (const i of [0, 33, W * H - 1]) {
        expect(r.data[i * 4]).toBe(r.data[i * 4 + 1])
        expect(r.data[i * 4 + 3]).toBe(255)
      }
    }
  })

  it('keeps RGB channels and clips a rect at the image edge', async () => {
    const W = 130,
      H = 70
    const { px, blob } = testImage(W, H, 3)
    const src = await openPyramid(await buildPyramidFromTiff(blob, { tileSize: 32, previews: false }))
    expect(src.index.channels).toBe(3)
    const r = readNativeRect(src, { x0: 120, y0: 60, x1: 200, y1: 99 })
    expect([r.width, r.height]).toEqual([10, 10])
    const i = (69 * W + 129) * 3
    expect([...r.data.subarray((9 * 10 + 9) * 4, (9 * 10 + 9) * 4 + 3)]).toEqual([px[i], px[i + 1], px[i + 2]])
  })
})

describe('rasterizePyramidTo from a level past one canvas', () => {
  it('averages the level down in bands: every output pixel is the mean of the native area it covers', async () => {
    const W = 301,
      H = 600
    const { px, blob } = testImage(W, H, 3)
    const desc = await buildPyramidFromTiff(blob, { tileSize: 64, minLong: 40, previews: false })
    const src = await openPyramid(desc)
    // 200 × 399 (four bands of rows) needs level 0 (more than half the size); with a 0.1 MP canvas level 0 (0.18 MP)
    // is past it, so no canvas is made (none exists in Node: the canvas path would throw).
    const area = PYRAMID_TUNING.maxAreaPx
    PYRAMID_TUNING.maxAreaPx = 100_000
    let r
    try {
      r = rasterizePyramidTo(src, 200, 399)
    } finally {
      PYRAMID_TUNING.maxAreaPx = area
    }
    expect([r.width, r.height]).toEqual([200, 399])
    expect(r.scaleXY).toEqual([200 / W, 399 / H])
    // The exact area mean over [ox·fx, (ox+1)·fx) × [oy·fy, (oy+1)·fy), pixel by pixel.
    const fx = W / 200,
      fy = H / 399
    const cover = (a, b, j) => Math.max(0, Math.min(b, j + 1) - Math.max(a, j))
    let worst = 0
    for (const [ox, oy] of [
      [0, 0],
      [199, 398],
      [57, 3],
      [123, 127],
      [1, 128],
      [198, 255],
      [77, 256],
      [140, 390],
    ]) {
      for (let c = 0; c < 3; c++) {
        let sum = 0,
          area = 0
        for (let y = Math.floor(oy * fy); y < Math.ceil((oy + 1) * fy); y++)
          for (let x = Math.floor(ox * fx); x < Math.ceil((ox + 1) * fx); x++) {
            const a = cover(ox * fx, (ox + 1) * fx, x) * cover(oy * fy, (oy + 1) * fy, y)
            sum += a * px[(y * W + x) * 3 + c]
            area += a
          }
        worst = Math.max(worst, Math.abs(r.data[(oy * 200 + ox) * 4 + c] - sum / area))
      }
      expect(r.data[(oy * 200 + ox) * 4 + 3]).toBe(255)
    }
    expect(worst).toBeLessThanOrEqual(0.5 + 1e-3)
  })

  it('serves a result itself past one canvas (a large depth map in tiles) the same way', async () => {
    const W = 301,
      H = 600
    const { blob } = testImage(W, H, 3)
    const src = await openPyramid(await buildPyramidFromTiff(blob, { tileSize: 64, minLong: 40, previews: false }))
    const area = PYRAMID_TUNING.maxAreaPx
    let small, big
    try {
      PYRAMID_TUNING.maxAreaPx = 100_000
      small = rasterizePyramidTo(src, 200, 399)
      // 200 × 399 = 0.08 MP is past a 0.05 MP canvas: it used to be refused.
      PYRAMID_TUNING.maxAreaPx = 50_000
      big = rasterizePyramidTo(src, 200, 399)
    } finally {
      PYRAMID_TUNING.maxAreaPx = area
    }
    expect([big.width, big.height]).toEqual([200, 399])
    expect(Array.from(big.data)).toEqual(Array.from(small.data))
  })
})

describe('a grey pyramid read as its one channel', () => {
  // Each read with { channel: true } against the RGBA read: the channel must be the RGBA's
  // red, value for value, at a quarter of the bytes.
  const red = (rgba) => Array.from(rgba).filter((_, i) => i % 4 === 0)
  const build = async (spp) => {
    const { blob } = testImage(301, 600, spp)
    return openPyramid(await buildPyramidFromTiff(blob, { tileSize: 64, minLong: 40, previews: false }))
  }

  it('reads a level rect as one channel', async () => {
    const src = await build(1)
    const rect = { x0: 30, y0: 50, x1: 200, y1: 300 }
    const rgba = readLevelRect(src, 0, rect)
    const one = readLevelRect(src, 0, rect, { one: true })
    expect([one.width, one.height]).toEqual([rgba.width, rgba.height])
    expect(one.data.length).toBe(one.width * one.height)
    expect(Array.from(one.data)).toEqual(red(rgba.data))
  })

  it('serves a level as it is, and averages a level past one canvas down in bands, as one channel', async () => {
    const src = await build(1)
    const area = PYRAMID_TUNING.maxAreaPx
    try {
      PYRAMID_TUNING.maxAreaPx = 100_000
      for (const [w, h] of [
        [200, 399],
        [151, 300],
      ]) {
        const rgba = rasterizePyramidTo(src, w, h)
        const one = rasterizePyramidTo(src, w, h, { channel: true })
        expect(one.data).toBe(null)
        expect(one.channel).toBeInstanceOf(Uint8Array)
        expect(one.channel.length).toBe(w * h)
        expect(Array.from(one.channel)).toEqual(red(rgba.data))
        expect(one.scaleXY).toEqual(rgba.scaleXY)
      }
      // Level 1 within 2 %: served as it is.
      const lvl = rasterizePyramid(src, 300)
      const lvlOne = rasterizePyramid(src, 300, { channel: true })
      expect(lvlOne.width * lvlOne.height).toBe(lvl.width * lvl.height)
      expect(Array.from(lvlOne.channel)).toEqual(red(lvl.data))
    } finally {
      PYRAMID_TUNING.maxAreaPx = area
    }
  })

  it('leaves a colour pyramid in RGBA', async () => {
    const src = await build(3)
    const area = PYRAMID_TUNING.maxAreaPx
    try {
      PYRAMID_TUNING.maxAreaPx = 100_000
      const rgba = rasterizePyramidTo(src, 200, 399)
      const asked = rasterizePyramidTo(src, 200, 399, { channel: true })
      expect(asked.channel).toBeUndefined()
      expect(Array.from(asked.data)).toEqual(Array.from(rgba.data))
    } finally {
      PYRAMID_TUNING.maxAreaPx = area
    }
  })
})
