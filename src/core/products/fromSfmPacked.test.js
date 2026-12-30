// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { makeFrame, frameFromScaledLocal, fromSfmPacked } from './projection.js'
import { frameFromSimilarity } from './georef.js'
import { buildMetricFrame } from './localFrame.js'
import { ensureProjection, transform } from '../crs.js'

// The batched map is fromSfm itself, point for point, to the last bit: the DEM built
// from it must not change by a rounding.

function rng(seed) {
  let s = seed >>> 0
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32
}
function cloud(n, seed = 7) {
  const r = rng(seed)
  return Float64Array.from({ length: 3 * n }, () => (r() - 0.5) * 200)
}
const pointByPoint = (frame, src) => {
  const out = new Float64Array(src.length)
  for (let j = 0; j < src.length; j += 3) out.set(frame.fromSfm([src[j], src[j + 1], src[j + 2]]), j)
  return out
}
const rot = (a) => [
  [Math.cos(a), -Math.sin(a), 0],
  [Math.sin(a), Math.cos(a), 0],
  [0, 0, 1],
]
const local = makeFrame({
  origin: [1.5, -2.25, 3],
  east: [Math.cos(0.3), Math.sin(0.3), 0],
  north: [-Math.sin(0.3), Math.cos(0.3), 0],
  up: [0, 0, 1],
})

async function frames() {
  await ensureProjection('EPSG:3031')
  const toLonLat = (xy) => transform(xy, 'EPSG:3031', 'EPSG:4326')
  const [x, y] = transform([40, -80], 'EPSG:4326', 'EPSG:3031')
  const sim = { scale: 34.3, R: rot(0.7), t: [x, y, 250] }
  const fitted = buildMetricFrame(toLonLat, x, y, { radius: 5000 })
  expect(fitted.fit).toBeTruthy() // the ellipsoid correction's own path
  return {
    local,
    'scaled': frameFromScaledLocal(local, 0.0421),
    'similarity': frameFromSimilarity(sim, 'local'),
    'similarity in a metric frame': frameFromSimilarity(
      { ...sim, t: [10, -20, 250], local: buildMetricFrame(toLonLat, x, y, { gradient: false }) },
      'EPSG:3031',
    ),
    'similarity in a metric frame with its gradient': frameFromSimilarity(
      { ...sim, t: [10, -20, 250], local: buildMetricFrame(toLonLat, x, y) },
      'EPSG:3031',
    ),
    'similarity in a fitted metric frame': frameFromSimilarity(
      { ...sim, t: [10, -20, 250], local: fitted },
      'EPSG:3031',
    ),
  }
}

describe('fromSfmPacked', () => {
  it('gives every frame kind exactly what its fromSfm gives, point by point', async () => {
    const src = cloud(500)
    for (const [name, frame] of Object.entries(await frames())) {
      const expected = pointByPoint(frame, src)
      expect(Array.from(fromSfmPacked(frame, src, new Float64Array(src.length))), name).toEqual(Array.from(expected))
    }
  })

  it('works in place, and on the first n points only', async () => {
    const { 'similarity in a fitted metric frame': frame } = await frames()
    const src = cloud(50)
    const expected = pointByPoint(frame, src)
    const buf = Float64Array.from(src)
    fromSfmPacked(frame, buf, buf, 40)
    expect(Array.from(buf.subarray(0, 120))).toEqual(Array.from(expected.subarray(0, 120)))
    expect(Array.from(buf.subarray(120))).toEqual(Array.from(src.subarray(120))) // untouched
  })

  // A frame spread into a new one with its own fromSfm (as frameSpec and georef do)
  // keeps the base's batch out: the batch belongs to the base's fromSfm.
  it("never runs a base frame's batch for a frame that replaced its fromSfm", () => {
    const shifted = { ...local, fromSfm: (p) => local.fromSfm(p).map((v) => v + 1) }
    const src = cloud(20)
    expect(Array.from(fromSfmPacked(shifted, src, new Float64Array(src.length)))).toEqual(
      Array.from(pointByPoint(shifted, src)),
    )
  })
})
