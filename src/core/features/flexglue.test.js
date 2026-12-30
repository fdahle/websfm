// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { keypointsFromObjects } from './keypoints.js'
import {
  flexGlueInput,
  flexGlueKeypoints,
  flexGlueModelIds,
  parseFlexGlueOutput,
  selectQueryKeypoints,
} from './flexglue.js'

// A reference built another way: turn the raster pixel by pixel first (as an image viewer
// turns a photo), then resize it as torch.nn.functional.interpolate(mode='bilinear',
// align_corners=False, antialias=False) does, which is what FlexGlue's own preprocessing
// runs. flexGlueInput folds the turn into its taps, so the two must agree.
function turnRaster(px, w, h, turn) {
  const tw = turn === 90 || turn === 270 ? h : w,
    th = turn === 90 || turn === 270 ? w : h
  const out = new Float64Array(tw * th)
  for (let y = 0; y < th; y++)
    for (let x = 0; x < tw; x++) {
      // The unturned pixel the turned (x, y) shows: clockwise 90° puts the left column on top.
      const [sx, sy] =
        turn === 90 ? [y, h - 1 - x] : turn === 180 ? [w - 1 - x, h - 1 - y] : turn === 270 ? [w - 1 - y, x] : [x, y]
      out[y * tw + x] = px[sy * w + sx]
    }
  return { px: out, w: tw, h: th }
}
function torchBilinear({ px, w, h }, size) {
  const out = new Float64Array(size * size)
  const src = (i, n, len) => Math.min(len - 1, Math.max(0, ((i + 0.5) * len) / n - 0.5))
  for (let v = 0; v < size; v++)
    for (let u = 0; u < size; u++) {
      const cx = src(u, size, w),
        cy = src(v, size, h)
      const x0 = Math.floor(cx),
        y0 = Math.floor(cy)
      const x1 = Math.min(x0 + 1, w - 1),
        y1 = Math.min(y0 + 1, h - 1)
      const fx = cx - x0,
        fy = cy - y0
      out[v * size + u] =
        (1 - fy) * ((1 - fx) * px[y0 * w + x0] + fx * px[y0 * w + x1]) +
        fy * ((1 - fx) * px[y1 * w + x0] + fx * px[y1 * w + x1])
    }
  return out
}
// A grey ramp with no symmetry, so a turn or a flip read the wrong way shows.
function ramp(w, h) {
  const px = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[y * w + x] = (x * 7 + y * 31 + ((x * y) % 13)) % 256
  return px
}

describe('flexGlueInput', () => {
  for (const turn of [0, 90, 180, 270]) {
    it(`matches turn-then-resize at ${turn}°, shrinking and enlarging`, () => {
      const w = 37,
        h = 23
      const px = ramp(w, h)
      for (const size of [16, 64]) {
        const got = flexGlueInput({ channel: px, width: w, height: h }, { natW: w, natH: h, turn, size })
        const want = torchBilinear(turnRaster(px, w, h, turn), size)
        expect(got.length).toBe(3 * size * size)
        for (let i = 0; i < size * size; i++) {
          // A grey photo feeds the same value to all three channels.
          for (let c = 0; c < 3; c++) expect(got[c * size * size + i]).toBeCloseTo(want[i] / 255, 5)
        }
      }
    })
  }

  it('reads the R, G and B of an RGBA raster into their own planes', () => {
    const w = 5,
      h = 4,
      size = 8
    const data = new Uint8ClampedArray(w * h * 4)
    const planes = [ramp(w, h), ramp(h, w).reverse(), new Uint8Array(w * h).fill(200)]
    for (let i = 0; i < w * h; i++) {
      for (let c = 0; c < 3; c++) data[i * 4 + c] = planes[c][i]
      data[i * 4 + 3] = 7 // alpha is never read
    }
    const got = flexGlueInput({ data, width: w, height: h }, { natW: w, natH: h, size })
    for (let c = 0; c < 3; c++) {
      const want = torchBilinear({ px: planes[c], w, h }, size)
      for (let i = 0; i < size * size; i++) expect(got[c * size * size + i]).toBeCloseTo(want[i] / 255, 5)
    }
  })

  it('samples a reduced copy at the same places as the full photo', () => {
    // A raster of half the photo's size whose pixels are the photo's 2 × 2 means: a linear
    // ramp survives that exactly, so the input must equal the full photo's.
    const W = 40,
      H = 24
    const full = new Uint8Array(W * H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) full[y * W + x] = 2 * x + 3 * y
    const half = new Uint8Array((W / 2) * (H / 2))
    for (let y = 0; y < H / 2; y++)
      for (let x = 0; x < W / 2; x++) half[y * (W / 2) + x] = 2 * (2 * x + 0.5) + 3 * (2 * y + 0.5)
    // Away from the border, where the clamp differs between the two.
    const size = 10
    const a = flexGlueInput({ channel: full, width: W, height: H }, { natW: W, natH: H, size, turn: 90 })
    const b = flexGlueInput({ channel: half, width: W / 2, height: H / 2 }, { natW: W, natH: H, size, turn: 90 })
    for (let v = 1; v < size - 1; v++)
      for (let u = 1; u < size - 1; u++) expect(b[v * size + u]).toBeCloseTo(a[v * size + u], 2)
  })
})

describe('flexGlueKeypoints', () => {
  const kps = keypointsFromObjects([
    { x: 0, y: 0 },
    { x: 9, y: 4 },
  ])
  it('moves pixel centres to +0.5 and gives the photo size as (w, h)', () => {
    const { kpts, size } = flexGlueKeypoints(kps, Int32Array.from([0, 1]), 10, 5, 0)
    expect(Array.from(kpts)).toEqual([0.5, 0.5, 9.5, 4.5])
    expect(size).toEqual([10, 5])
  })
  it('turns the keypoints with the photo: the last pixel of a row goes to the right place', () => {
    // Clockwise 90°: the top-left pixel lands top-right, the bottom-right bottom-left.
    const t90 = flexGlueKeypoints(kps, Int32Array.from([0, 1]), 10, 5, 90)
    expect(Array.from(t90.kpts)).toEqual([4.5, 0.5, 0.5, 9.5])
    expect(t90.size).toEqual([5, 10])
    const t180 = flexGlueKeypoints(kps, Int32Array.from([0, 1]), 10, 5, 180)
    expect(Array.from(t180.kpts)).toEqual([9.5, 4.5, 0.5, 0.5])
    const t270 = flexGlueKeypoints(kps, Int32Array.from([1]), 10, 5, 270)
    expect(Array.from(t270.kpts)).toEqual([4.5, 0.5])
  })
})

describe('selectQueryKeypoints', () => {
  it('keeps one keypoint per physical point (orientation siblings collapse)', () => {
    const kps = keypointsFromObjects([
      { x: 1, y: 1 },
      { x: 1, y: 1 },
      { x: 5, y: 5 },
      { x: 5, y: 5 },
      { x: 9, y: 2 },
    ])
    const canon = Int32Array.from([0, 0, 2, 2, 4])
    expect(Array.from(selectQueryKeypoints(kps, { canon, max: 100 }))).toEqual([0, 2, 4])
    expect(Array.from(selectQueryKeypoints(kps, { max: 100 }))).toEqual([0, 1, 2, 3, 4])
  })
  it('caps at max with keypoints spread over the frame, ascending, from the canonical ones only', () => {
    // 400 keypoints crowded in one corner and 400 spread over the frame: a cap of 100
    // must not take them all from the crowd.
    const list = []
    for (let i = 0; i < 400; i++) list.push({ x: (i % 20) * 0.5, y: Math.floor(i / 20) * 0.5 })
    for (let i = 0; i < 400; i++) list.push({ x: 50 + (i % 20) * 50, y: 50 + Math.floor(i / 20) * 50 })
    const kps = keypointsFromObjects(list)
    const canon = Int32Array.from(list.map((_, i) => (i % 2 && i >= 400 ? i - 1 : i)))
    const idx = selectQueryKeypoints(kps, { canon, max: 100 })
    expect(idx.length).toBe(100)
    for (let i = 1; i < idx.length; i++) expect(idx[i]).toBeGreaterThan(idx[i - 1])
    for (const i of idx) expect(canon[i]).toBe(i)
    const spread = Array.from(idx).filter((i) => i >= 400).length
    expect(spread).toBeGreaterThan(50)
  })
  it('gives exactly max where the keypoints cluster, each place its strongest first', () => {
    // 2,000 keypoints in four tight clusters at the corners of a large frame, in detection
    // order: a grid of about 1,000 cells has only four occupied, and still 1,000 come back,
    // a quarter from each cluster, the first-detected of each.
    const list = []
    const corners = [
      [10, 10],
      [5990, 10],
      [10, 3990],
      [5990, 3990],
    ]
    for (let i = 0; i < 2000; i++) {
      const [cx, cy] = corners[i % 4]
      list.push({ x: cx + ((i * 7) % 5), y: cy + ((i * 3) % 5) })
    }
    const idx = selectQueryKeypoints(keypointsFromObjects(list), { max: 1000 })
    expect(idx.length).toBe(1000)
    for (let c = 0; c < 4; c++) expect(Array.from(idx).filter((i) => i % 4 === c).length).toBe(250)
    expect(idx[idx.length - 1]).toBeLessThan(1000 + 4)
  })
})

describe('parseFlexGlueOutput and the models', () => {
  it('keeps the matched keypoints with their scores, from int64 indices', () => {
    const m0 = BigInt64Array.from([2n, -1n, 0n])
    const s0 = Float32Array.from([0.9, 0, 0.5])
    expect(parseFlexGlueOutput(m0, s0)).toEqual([
      { ia: 0, ib: 2, score: expect.closeTo(0.9, 6) },
      { ia: 2, ib: 0, score: 0.5 },
    ])
  })
  it('needs the image features model and the matcher of the depth', () => {
    expect(flexGlueModelIds('full')).toEqual(['flexglue_descriptor', 'flexglue_matcher'])
    expect(flexGlueModelIds('fast')).toEqual(['flexglue_descriptor', 'flexglue_matcher_fast'])
  })
})
