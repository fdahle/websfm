// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { createRasterCache } from './depthRasters.js'
import { peakLiveRasterBytes } from '../../core/dense/memBudget.js'

// The memory plan replays the depth loop's raster cache (memBudget.js peakLiveRasterBytes):
// it must charge at least what the cache itself holds at its peak, its own ledger, when
// driven the way workers/ops/dense.js drives it (each map's rasters awaited, the next
// map's prefetched, each map finished, its rasters released, behind the loop).
const delay = (ms) => new Promise((r) => setTimeout(r, ms))

async function driveLoop({ n, views, sizes, seed }) {
  let s = seed
  const rnd = () => (s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
  const images = sizes.map(([w, h], i) => ({
    uuid: `u${i}`,
    url: `img${i}`,
    K: { fx: 100, fy: 100, cx: w / 2, cy: h / 2 },
    width: w,
    height: h,
  }))
  const rasterize = async (url) => {
    await delay(rnd() * 2)
    const [w, h] = sizes[Number(url.slice(3))]
    const data = new Uint8ClampedArray(4 * w * h)
    for (let p = 0; p < w * h; p++) data.set([10 + (p % 7), 50, 200, 255], 4 * p) // colour, not grey
    return { width: w, height: h, data, scale: 1 }
  }
  const order = images.map((_, i) => i)
  const srcUuidsByImg = new Map(order.map((i) => [i, views[i].map((j) => `u${j}`)]))
  const { ready, prefetch, releaseAfter, imageByUuid, ledger } = createRasterCache({
    rasterize,
    images,
    order,
    srcUuidsByImg,
    maxDim: 1e9,
  })
  let postChain = Promise.resolve(),
    postBehind = Promise.resolve()
  for (let k = 0; k < n; k++) {
    await postBehind
    const i = order[k]
    const srcUuids = srcUuidsByImg.get(i)
    if (srcUuids.length === 0) {
      releaseAfter(i)
      continue
    }
    await ready(images[i])
    for (const u of srcUuids) await ready(imageByUuid.get(u))
    prefetch(k + 1)
    await delay(rnd() * 3) // the map's matching
    const finishMap = async () => {
      await delay(rnd() * 6) // filtering and the page's save, sometimes slower than a map
      releaseAfter(i)
    }
    postBehind = postChain
    postChain = postChain.then(finishMap)
  }
  await postChain
  const uses = order.map((i) => [i, ...views[i]])
  const bytes = sizes.map(([w, h]) => 5 * w * h)
  return { measured: ledger.peak(), planned: peakLiveRasterBytes(bytes, uses) }
}

describe('the planned raster peak against the raster cache', () => {
  it('is never below what the cache holds, on strips and on random views', async () => {
    let seed = 11
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
    for (let trial = 0; trial < 12; trial++) {
      const n = 8 + Math.floor(rnd() * 20)
      const sizes = Array.from({ length: n }, () => [4 + Math.floor(rnd() * 6), 3 + Math.floor(rnd() * 5)])
      // Half the trials a strip (neighbours), half views anywhere in the block.
      const strip = trial % 2 === 0
      const views = Array.from({ length: n }, (_, i) => {
        const set = new Set()
        for (let t = 0; t < 4; t++) {
          const j = strip ? i + Math.round((rnd() - 0.5) * 6) : Math.floor(rnd() * n)
          if (j >= 0 && j < n && j !== i) set.add(j)
        }
        return [...set]
      })
      const { measured, planned } = await driveLoop({ n, views, sizes, seed: 1 + trial })
      expect(planned, `trial ${trial}`).toBeGreaterThanOrEqual(measured)
    }
  })
})
