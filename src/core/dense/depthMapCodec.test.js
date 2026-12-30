// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import {
  serializeDepthMap,
  deserializeDepthMap,
  buildDepthIndex,
  isDepthIndexStale,
  depthMapBytes,
  depthCoverage,
} from './depthMapCodec.js'

// A 2×3 depth map with distinct values per plane so a mix-up is visible.
function makeMap(overrides = {}) {
  const px = 6
  return {
    uuid: 'img-a',
    width: 2,
    height: 3,
    K: { fx: 100, fy: 101, cx: 1, cy: 1.5 },
    R: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    t: [1, 2, 3],
    depth: Float32Array.from({ length: px }, (_, i) => i + 0.5),
    cost: Float32Array.from({ length: px }, (_, i) => i * 0.1),
    rgb: Uint8Array.from({ length: px * 3 }, (_, i) => i),
    normals: Float32Array.from({ length: px * 3 }, (_, i) => -i),
    displayBlob: new Blob(['png']),
    ...overrides,
  }
}

// Round-trip through the on-disk shape: serialize → (bytes) → deserialize.
function roundTrip(m) {
  const { meta, buffers } = serializeDepthMap(m)
  return deserializeDepthMap(JSON.parse(JSON.stringify(meta)), buffers)
}

describe('serialize/deserializeDepthMap', () => {
  it('round-trips planes and metadata', () => {
    const m = makeMap()
    const back = roundTrip(m)
    expect(back.uuid).toBe('img-a')
    expect(back.width).toBe(2)
    expect(back.height).toBe(3)
    expect(back.K).toEqual({ fx: 100, fy: 101, cx: 1, cy: 1.5 })
    expect(back.R).toEqual([
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ])
    expect(back.t).toEqual([1, 2, 3])
    expect(Array.from(back.depth)).toEqual(Array.from(m.depth))
    expect(Array.from(back.cost)).toEqual(Array.from(m.cost))
    expect(Array.from(back.rgb)).toEqual(Array.from(m.rgb))
    expect(Array.from(back.normals)).toEqual(Array.from(m.normals))
  })

  it('round-trips octahedral normals (4 B/px) and marks them in the meta', () => {
    const oct = Int16Array.from({ length: 12 }, (_, i) => (i - 6) * 1000)
    const { meta, buffers } = serializeDepthMap(makeMap({ normals: oct }))
    expect(meta.normalsOct).toBe(true)
    expect(buffers.nrm.byteLength).toBe(6 * 4)
    const back = deserializeDepthMap(meta, buffers)
    expect(back.normals).toBeInstanceOf(Int16Array)
    expect(Array.from(back.normals)).toEqual(Array.from(oct))
  })

  it('reads a map saved with Float32 normals (12 B/px) as it was', () => {
    const { meta, buffers } = serializeDepthMap(makeMap())
    expect(meta.normalsOct).toBeUndefined()
    const back = deserializeDepthMap(meta, buffers)
    expect(back.normals).toBeInstanceOf(Float32Array)
    expect(back.normals.length).toBe(18)
  })

  it('drops the display PNG (the images store owns it)', () => {
    const { meta, buffers } = serializeDepthMap(makeMap())
    expect(meta.displayBlob).toBeUndefined()
    expect(buffers.displayBlob).toBeUndefined()
    expect(roundTrip(makeMap()).displayBlob).toBeUndefined()
  })

  it('round-trips a map without normals', () => {
    const { meta, buffers } = serializeDepthMap(makeMap({ normals: null }))
    expect(meta.hasNormals).toBe(false)
    expect(buffers.nrm).toBeNull()
    expect(deserializeDepthMap(meta, buffers).normals).toBeNull()
  })

  it('copies a plane that is a view onto a larger buffer', () => {
    // Persisting `ta.buffer` wholesale would write the neighbouring bytes too.
    const backing = new Float32Array([99, 99, 0.5, 1.5, 2.5, 3.5, 4.5, 5.5])
    const m = makeMap({ depth: backing.subarray(2) })
    const { buffers } = serializeDepthMap(m)
    expect(buffers.depth.byteLength).toBe(6 * 4)
    expect(Array.from(new Float32Array(buffers.depth))).toEqual([0.5, 1.5, 2.5, 3.5, 4.5, 5.5])
  })

  it('rejects a map whose planes are missing or the wrong size', () => {
    const { meta, buffers } = serializeDepthMap(makeMap())
    expect(deserializeDepthMap(meta, { ...buffers, depth: null })).toBeNull()
    expect(deserializeDepthMap(meta, { ...buffers, rgb: new ArrayBuffer(4) })).toBeNull()
    // A truncated write must not fuse as a partial plane.
    expect(deserializeDepthMap(meta, { ...buffers, cost: new ArrayBuffer(8) })).toBeNull()
    // Present-but-wrong-sized normals are corruption, not "no normals".
    expect(deserializeDepthMap(meta, { ...buffers, nrm: new ArrayBuffer(12) })).toBeNull()
    expect(deserializeDepthMap(meta, { ...buffers, nrm: new ArrayBuffer(6 * 8) })).toBeNull()
    expect(deserializeDepthMap({ ...meta, width: 0 }, buffers)).toBeNull()
    expect(deserializeDepthMap(null, buffers)).toBeNull()
  })
})

describe('buildDepthIndex', () => {
  it('stamps the sparse cloud identity and lists map metadata', () => {
    const cloud = { id: 'cloud-1', createdAt: 1000 }
    const index = buildDepthIndex([makeMap(), makeMap({ uuid: 'img-b' })], {
      sparseCloud: cloud,
      settings: { quality: 'high' },
    })
    expect(index.version).toBe(3)
    expect(index.sparseCloudId).toBe('cloud-1')
    expect(index.sparseCreatedAt).toBe(1000)
    expect(index.settings).toEqual({ quality: 'high' })
    expect(index.maps.map((m) => m.uuid)).toEqual(['img-a', 'img-b'])
    expect(index.maps[0].hasNormals).toBe(true)
    // coverage fields: all six depths are > 0, spanning 0.5..5.5.
    expect(index.maps[0].validPx).toBe(6)
    expect(index.maps[0].depthMin).toBeCloseTo(0.5, 6)
    expect(index.maps[0].depthMax).toBeCloseTo(5.5, 6)
    // v3 median: sorted [0.5,1.5,2.5,3.5,4.5,5.5], upper-middle = 3.5.
    expect(index.maps[0].depthMedian).toBeCloseTo(3.5, 6)
  })
})

describe('isDepthIndexStale', () => {
  const cloud = { id: 'cloud-1', createdAt: 1000 }
  const index = buildDepthIndex([makeMap()], { sparseCloud: cloud })

  it('accepts maps matching the current sparse cloud', () => {
    expect(isDepthIndexStale(index, { id: 'cloud-1', createdAt: 1000 })).toBe(false)
  })

  it('rejects maps from a re-run that kept the cloud id', () => {
    // upsertSparseCloud carries the previous id forward but refreshes createdAt,
    // so createdAt is the part that actually detects a rebuild.
    expect(isDepthIndexStale(index, { id: 'cloud-1', createdAt: 2000 })).toBe(true)
  })

  it('rejects maps from a different cloud, or with no cloud at all', () => {
    expect(isDepthIndexStale(index, { id: 'cloud-2', createdAt: 1000 })).toBe(true)
    expect(isDepthIndexStale(index, null)).toBe(true)
  })

  it('rejects an unstamped index rather than trusting it', () => {
    expect(isDepthIndexStale({ maps: [makeMap()] }, cloud)).toBe(true)
  })

  it('treats an empty/absent index as not stale (nothing to discard)', () => {
    expect(isDepthIndexStale(null, cloud)).toBe(false)
    expect(isDepthIndexStale({ maps: [] }, cloud)).toBe(false)
  })
})

describe('depthMapBytes', () => {
  it('sums the planes from metadata alone', () => {
    const index = buildDepthIndex([makeMap()], { sparseCloud: { id: 'c', createdAt: 1 } })
    // 6 px: depth 24 + cost 24 + rgb 18 + nrm 72
    expect(depthMapBytes(index.maps)).toBe(138)
  })

  it('counts octahedral normals at 4 B/px', () => {
    const index = buildDepthIndex([makeMap({ normals: new Int16Array(12) })], {
      sparseCloud: { id: 'c', createdAt: 1 },
    })
    // 6 px: depth 24 + cost 24 + rgb 18 + nrm 24
    expect(depthMapBytes(index.maps)).toBe(90)
  })

  it('excludes normals when the run produced none', () => {
    const index = buildDepthIndex([makeMap({ normals: null })], { sparseCloud: { id: 'c', createdAt: 1 } })
    expect(depthMapBytes(index.maps)).toBe(66)
  })
})

describe('depthCoverage', () => {
  it('gives the count, span and median the boxed sort gave', () => {
    let st = 6
    const r = () => (st = (Math.imul(st, 1103515245) + 12345) >>> 0) / 2 ** 32
    for (const n of [1, 2, 7, 1000, 4097]) {
      const depth = Float32Array.from({ length: n }, (_, i) => (i % 5 === 0 ? 0 : i % 11 === 0 ? NaN : 1 + r() * 9))
      const vals = [...depth].filter((d) => d > 0).sort((a, b) => a - b)
      expect(depthCoverage(depth)).toEqual(
        vals.length
          ? { validPx: vals.length, depthMin: vals[0], depthMax: vals.at(-1), depthMedian: vals[vals.length >> 1] }
          : { validPx: 0, depthMin: null, depthMax: null, depthMedian: null },
      )
    }
  })

  // The median is selected from the float's bits in two histograms: depths that share
  // the high half of their bits, ties, other signs and an offset or shared view must all
  // give the sorted array's (n >> 1)-th value.
  it('selects the exact median wherever the depths fall in the histograms', () => {
    let st = 11
    const r = () => (st = (Math.imul(st, 1103515245) + 12345) >>> 0) / 2 ** 32
    const median = (a) => [...a].filter((d) => d > 0).sort((x, y) => x - y)[[...a].filter((d) => d > 0).length >> 1]
    const sets = [
      Float32Array.from({ length: 5000 }, () => 2.18 + r() * 0.03), // one high bin
      Float32Array.from({ length: 5000 }, (_, i) => [3, 3, 3, 5][i % 4]), // ties
      Float32Array.from({ length: 5000 }, () => (r() < 0.3 ? -r() : 10 ** (r() * 12 - 6))), // negatives, every scale
      Float32Array.from({ length: 6 }, (_, i) => [0, -1, 7, Infinity, 2, 2][i]),
    ]
    for (const depth of sets) expect(depthCoverage(depth).depthMedian).toBe(median(depth))
    const backing = Float32Array.from({ length: 4001 }, () => 1 + r())
    const view = backing.subarray(7, 3000)
    expect(depthCoverage(view).depthMedian).toBe(median(view))
    const shared = new Float32Array(new SharedArrayBuffer(view.byteLength))
    shared.set(view)
    expect(depthCoverage(shared)).toEqual(depthCoverage(view))
  })
})
