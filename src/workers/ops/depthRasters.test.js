// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { createRasterCache } from './depthRasters.js'
import { rgbaToGray } from '../../core/sfm/geometry.js'
import { projectDensePeakBytes } from '../../core/dense/memBudget.js'

// Three images, each the others' source: every raster is held at once. `kind` per url:
// 'grey' decodes as RGBA with R = G = B, 'channel' as a grey pyramid's one channel,
// 'colour' as RGBA.
const W = 40,
  H = 30
function fakeRasterize(kind) {
  return async (url) => {
    const n = W * H
    if (kind[url] === 'channel') {
      const channel = new Uint8Array(n)
      for (let i = 0; i < n; i++) channel[i] = (i * 7) & 255
      return { data: null, channel, width: W, height: H, scale: 1, scaleXY: [1, 1] }
    }
    const data = new Uint8ClampedArray(4 * n)
    for (let i = 0; i < n; i++) {
      const v = (i * 7) & 255
      data[4 * i] = v
      data[4 * i + 1] = kind[url] === 'colour' ? (v * 3) & 255 : v
      data[4 * i + 2] = v
      data[4 * i + 3] = 255
    }
    return { data, width: W, height: H, scale: 1, scaleXY: [1, 1] }
  }
}
const K = { fx: 50, fy: 50, cx: W / 2, cy: H / 2 }
function cacheOf(kind) {
  const images = Object.keys(kind).map((url, i) => ({ uuid: `u${i}`, url, K, width: W, height: H, mask: null }))
  const srcUuidsByImg = new Map(images.map((_, i) => [i, images.filter((_, j) => j !== i).map((im) => im.uuid)]))
  const cache = createRasterCache({
    rasterize: fakeRasterize(kind),
    images,
    order: images.map((_, i) => i),
    srcUuidsByImg,
    maxDim: 100,
  })
  return { cache, images }
}

describe('createRasterCache: a grey raster', () => {
  it('is held as its one channel, which is its grey plane: the value itself', async () => {
    const { cache, images } = cacheOf({ a: 'grey', b: 'channel' })
    for (const im of images) {
      const { r, gray } = await cache.prepare(im)
      expect(r.data).toBe(null)
      expect(gray).toBe(r.channel)
      for (let i = 0; i < W * H; i++) expect(gray[i]).toBe((i * 7) & 255)
    }
  })

  it('a colour raster keeps RGBA and its weighted grey', async () => {
    const { cache, images } = cacheOf({ c: 'colour' })
    const { r, gray } = await cache.prepare(images[0])
    expect(Array.from(gray)).toEqual(Array.from(rgbaToGray(r.data, W, H)))
  })

  it('the plan charges a grey set at least what the cache holds of it', async () => {
    const kind = { a: 'grey', b: 'channel', c: 'grey' }
    const { cache, images } = cacheOf(kind)
    for (const im of images) await cache.prepare(im)
    // Each grey raster holds its channel alone (no mask here).
    expect(cache.ledger.peak()).toBe(3 * W * H)
    const plan = projectDensePeakBytes({
      nImages: 3,
      maxDim: 100,
      pixels: [W * H, W * H, W * H],
      grey: [true, true, true],
    })
    expect(plan.raster).toBeGreaterThanOrEqual(cache.ledger.peak())
  })
})
