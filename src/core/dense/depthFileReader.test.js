// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import {
  readWhole,
  readDepthFiles,
  readDepthOnly,
  readDepthCostMap,
  readDepthCrop,
  setReadLimits,
} from './depthFileReader.js'
import { transferList, viewAs } from '../bigArray.js'

// A large plane is read in pieces into one array: every byte where it was, whatever the
// chunk size, also when the last chunk is short.
describe('readWhole', () => {
  const bytes = Uint8Array.from({ length: 1000 }, (_, i) => (i * 37 + 11) % 251)
  it.each([
    [7, 0],
    [100, 0],
    [1000, 0],
    [64, 10_000],
  ])('chunks of %i B (whole up to %i B) give the file as it is', async (chunkBytes, wholeMax) => {
    const out = await readWhole(new Blob([bytes]), { chunkBytes, wholeMax })
    expect(out).toBeInstanceOf(ArrayBuffer)
    expect([...new Uint8Array(out)]).toEqual([...bytes])
  })
})

// `local`: a large plane read for this worker alone goes into WebAssembly memory, outside
// the tab's buffer pool (core/bigArray.js), and every reader views it as a plain read.
describe('local reads', () => {
  const W = 300,
    H = 256 // a 307,200 B depth plane
  const meta = { uuid: 'm', name: 'm', width: W, height: H, K: { fx: 1 }, R: [], t: [] }
  const depth = Float32Array.from({ length: W * H }, (_, i) => 1 + (i % 97) / 10)
  const cost = Float32Array.from({ length: W * H }, (_, i) => (i % 13) / 20)
  const rgb = Uint8Array.from({ length: 3 * W * H }, (_, i) => i % 251)
  const entry = {
    ...meta,
    files: { depth: new Blob([depth]), cost: new Blob([cost]), rgb: new Blob([rgb]), nrm: null },
  }
  // Small thresholds, so these planes count as large.
  beforeAll(() => setReadLimits({ wholeMax: 0, chunkBytes: 4096, localMin: 0 }))
  afterAll(() => setReadLimits())
  const isWasm = (a) => !(a.buffer instanceof SharedArrayBuffer) && transferList([a]).length === 0
  it('a large file comes back in wasm memory, byte for byte', async () => {
    const out = await readWhole(entry.files.depth, { local: true })
    expect(out).toBeInstanceOf(Uint8Array)
    expect(isWasm(out)).toBe(true) // a wasm memory, which cannot be transferred
    expect([...viewAs(Float32Array, out)]).toEqual([...depth])
    expect(await readWhole(entry.files.depth)).toBeInstanceOf(ArrayBuffer)
  })
  it('each reader gives the planes a plain read gives', async () => {
    for (const [read, keys] of [
      [(o) => readDepthFiles(entry, o), ['depth', 'cost', 'rgb']],
      [(o) => readDepthOnly(entry, o), ['depth']],
      [(o) => readDepthCostMap(entry, o), ['depth', 'cost']],
      [(o) => readDepthCrop(entry, [10, 200, 3, 250], o), ['depth', 'cost', 'rgb']],
    ]) {
      const a = await read({ local: true }),
        b = await read({ local: false })
      for (const k of keys) {
        expect(isWasm(a[k])).toBe(true)
        expect(isWasm(b[k])).toBe(false)
        expect(a[k].constructor).toBe(b[k].constructor)
        expect([...a[k]]).toEqual([...b[k]])
      }
    }
  })
})
