// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finishDepthMap } from './depthMapFinish.js'
import { MASKED_DEPTH } from '../../core/dense/denseGeometry.js'
import { isSharedArray } from '../../core/bigArray.js'
import { encodeOctNormals } from '../../core/dense/octNormals.js'

// The preview PNG needs a canvas, which Node lacks: a stand-in that encodes nothing.
beforeEach(() => {
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(w, h) {
        this.width = w
        this.height = h
        this.data = new Uint8ClampedArray(4 * w * h)
      }
    },
  )
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return { putImageData() {} }
      }
      convertToBlob() {
        return Promise.resolve(new Blob([]))
      }
    },
  )
})
afterEach(() => vi.unstubAllGlobals())

// A computed 40×30 map: a slanted plane with a few unmeasured pixels and speckles.
function computedMap() {
  const w = 40,
    h = 30,
    n = w * h
  const depth = new Float32Array(n),
    cost = new Float32Array(n)
  const normals = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) {
    depth[i] = 10 + 0.01 * (i % w) + (i % 97 === 0 ? 3 : 0)
    cost[i] = i % 53 === 0 ? 2 : 0.1 + 0.001 * (i % 7)
    normals.set([0.1, -0.05, -0.99], 3 * i)
  }
  return { depth, cost, normals: encodeOctNormals(normals), width: w, height: h, depthMin: 9, depthMax: 12, seeded: 5 }
}
const ctx = (dm) => ({
  img: { uuid: 'u', name: 'a.tif', R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] },
  rRef: { channel: new Uint8Array(dm.width * dm.height).map((_, i) => i % 251), width: dm.width, height: dm.height },
  refMask: null,
  ref: { K: { fx: 50, fy: 50, cx: 20, cy: 15 } },
  srcUuids: ['s'],
  imgBestK: 1,
  imgMs: 1,
})
const opts = (wasmPlanes) => ({
  speckleFilter: true,
  filterRadius: 1,
  filterRelTol: 0.05,
  emit: () => {},
  yieldNow: async () => {},
  wasmPlanes,
})

describe('finishDepthMap', () => {
  it('marks the masked pixels, apart from the holes', async () => {
    const dm = computedMap()
    const refMask = new Uint8Array(dm.width * dm.height).map((_, i) => (i % dm.width < 5 ? 1 : 0))
    const { map } = await finishDepthMap(dm, { ...ctx(dm), refMask }, { ...opts(false), speckleFilter: false })
    for (let i = 0; i < refMask.length; i++) {
      if (refMask[i]) expect(map.depth[i]).toBe(MASKED_DEPTH)
      else if (i % 53 === 0) expect(map.depth[i]).toBe(0)
      else expect(map.depth[i]).toBeGreaterThan(0)
    }
  })

  it('with wasm planes, the same map in shared memory, nothing to transfer', async () => {
    const plain = await finishDepthMap(computedMap(), ctx(computedMap()), opts(false))
    const wasm = await finishDepthMap(computedMap(), ctx(computedMap()), opts(true))
    for (const key of ['depth', 'cost', 'rgb', 'normals']) {
      expect(isSharedArray(plain.map[key]), key).toBe(false)
      expect(isSharedArray(wasm.map[key]), key).toBe(true)
      expect([...wasm.map[key]], key).toEqual([...plain.map[key]])
    }
    expect(plain.planes).toHaveLength(4)
    expect(wasm.planes).toEqual([])
    expect(wasm.cs).toEqual(plain.cs)
  })
})
