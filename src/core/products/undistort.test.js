// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import {
  sampleRgbaBilinear,
  sampleRgbBilinear,
  packRgb,
  resampleRgba,
  resampleMaskLut,
  pinholeFrameSize,
  validSampleRect,
  cropRgba,
  shiftPrincipalPoint,
  fisheyeCanvas,
  resampleRgbaMarked,
  resampleGrey,
  resampleGreyMarked,
  rowSampler,
} from './undistort.js'
import { RASTER_TUNING } from '../tuning.js'
import { makeSampleMap } from '../sfm/displayFrame.js'
import { toScaledPx, fromScaledPx } from '../sfm/geometry.js'
import { undistortPixel } from '../sfm/distortion.js'

const K = { fx: 800, fy: 800, cx: 320, cy: 240 }

// A synthetic RGBA raster whose red channel encodes x and green encodes y, so a
// resampled pixel reports exactly which source pixel it came from.
function rampRaster(w, h) {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let v = 0; v < h; v++) {
    for (let u = 0; u < w; u++) {
      const i = (v * w + u) * 4
      data[i] = u
      data[i + 1] = v
      data[i + 2] = 0
      data[i + 3] = 255
    }
  }
  return { data, width: w, height: h }
}

describe('sampleRgbaBilinear', () => {
  it('interpolates between neighbours and clamps outside the raster', () => {
    const r = rampRaster(4, 4)
    const out = new Uint8ClampedArray(4)
    sampleRgbaBilinear(r.data, 4, 4, 1.5, 2, out, 0)
    expect(out[0]).toBe(2) // (1+2)/2 rounded by the clamped array
    expect(out[1]).toBe(2)
    // Far outside → the corner pixel, never a wrap-around.
    sampleRgbaBilinear(r.data, 4, 4, -50, -50, out, 0)
    expect(out[0]).toBe(0)
    expect(out[1]).toBe(0)
    sampleRgbaBilinear(r.data, 4, 4, 999, 999, out, 0)
    expect(out[0]).toBe(3)
    expect(out[1]).toBe(3)
  })
})

describe('resampleRgba', () => {
  it('returns the source untouched for an identity map at the same size', () => {
    const r = rampRaster(8, 8)
    expect(resampleRgba(r, null, 8, 8)).toBe(r.data)
  })

  it('follows the map output → source', () => {
    const r = rampRaster(8, 8)
    // Shift by (+2,+1): output (u,v) reads source (u+2, v+1).
    const out = resampleRgba(r, (u, v) => ({ x: u + 2, y: v + 1 }), 4, 4)
    const at = (u, v) => [out[(v * 4 + u) * 4], out[(v * 4 + u) * 4 + 1]]
    expect(at(0, 0)).toEqual([2, 1])
    expect(at(3, 3)).toEqual([5, 4])
  })
})

describe('undistort round-trip', () => {
  // The whole point of the module: sampling the distorted raster through the
  // forward map must land back on the pixel the pipeline undistorted the
  // keypoint to. Distort-then-undistort is the same inverse pair the ingest fold
  // uses, so agreement here is agreement with the sparse model's frame.
  it('the sample map is the inverse of undistortPixel to sub-0.1px', () => {
    const dist = { k1: -0.12, k2: 0.03, k3: 0, p1: 0, p2: 0 }
    const map = makeSampleMap({ K, dist })
    let worst = 0
    for (let v = 0; v < 480; v += 37) {
      for (let u = 0; u < 640; u += 41) {
        const d = map(u, v) // ideal → distorted
        const back = undistortPixel(d.x, d.y, K, dist) // distorted → ideal
        worst = Math.max(worst, Math.hypot(back.x - u, back.y - v))
      }
    }
    expect(worst).toBeLessThan(0.1)
  })

  it('leaves the principal point fixed', () => {
    const map = makeSampleMap({ K, dist: { k1: -0.2, k2: 0, k3: 0, p1: 0, p2: 0 } })
    const c = map(K.cx, K.cy)
    expect(Math.hypot(c.x - K.cx, c.y - K.cy)).toBeLessThan(1e-9)
  })

  it('is the identity map (null) when there is nothing to remove', () => {
    expect(makeSampleMap({ K, dist: null, selfCal: null })).toBe(null)
    expect(makeSampleMap({ K, dist: { k1: 0, k2: 0, k3: 0 } })).toBe(null)
  })
})

describe('makeSampleMap scaling', () => {
  it('a scaled output grid equals scaling the full-resolution result', () => {
    const dist = { k1: -0.1, k2: 0, k3: 0, p1: 0, p2: 0 }
    const full = makeSampleMap({ K, dist })
    const half = makeSampleMap({ K, dist, outScale: 0.5, srcScale: 0.5 })
    // Centre-aligned grids (geometry.js toScaledPx): half-grid pixel u is native
    // (u + ½)/0.5 − ½, and the result goes back the same way.
    for (const [u, v] of [
      [10, 10],
      [100, 60],
      [300, 200],
    ]) {
      const a = full(fromScaledPx(u, 0.5), fromScaledPx(v, 0.5))
      const b = half(u, v)
      expect(Math.abs(b.x - toScaledPx(a.x, 0.5))).toBeLessThan(1e-6)
      expect(Math.abs(b.y - toScaledPx(a.y, 0.5))).toBeLessThan(1e-6)
    }
  })

  it('a pure scale change is still a real map, not null', () => {
    expect(makeSampleMap({ K, outScale: 0.5, srcScale: 0.5 })).not.toBe(null)
  })
})

describe('pinholeFrameSize', () => {
  it('uses the native image size for a normal camera', () => {
    expect(pinholeFrameSize({ meta: { width: 6000, height: 4000 } })).toEqual({ width: 6000, height: 4000 })
  })

  it('uses the canonical frame for a film scan, not the scan size', () => {
    const fiducial = { frame: { width: 9200, height: 9200 }, A: null }
    expect(pinholeFrameSize({ meta: { width: 20000, height: 19000 }, fiducial })).toEqual({ width: 9200, height: 9200 })
  })

  it('scales the grid down for a reduced-resolution run', () => {
    expect(pinholeFrameSize({ meta: { width: 1000, height: 500 }, scale: 0.25 })).toEqual({ width: 250, height: 125 })
  })
})

describe('validSampleRect', () => {
  it('is the whole frame for an identity map', () => {
    expect(validSampleRect(null, 10, 8, 10, 8)).toEqual({ x: 0, y: 0, width: 10, height: 8 })
  })

  it('insets by the margin a shifted map pushes out of bounds', () => {
    // Output (u,v) samples (u−2, v−1): the first two columns and first row fall
    // outside the source, and the last column/row of the source is unreachable.
    const rect = validSampleRect((u, v) => ({ x: u - 2, y: v - 1 }), 10, 8, 10, 8)
    expect(rect).toEqual({ x: 2, y: 1, width: 8, height: 7 })
  })

  it('leaves barrel distortion uncropped — its map samples inward', () => {
    // k1 < 0 shrinks the sampled radius, so every output pixel reads a source
    // pixel closer to the centre and nothing falls outside. Undistorting barrel
    // expands the image; it is pincushion that costs you a border.
    const map = makeSampleMap({ K, dist: { k1: -0.25, k2: 0, k3: 0, p1: 0, p2: 0 } })
    expect(validSampleRect(map, 640, 480, 640, 480)).toEqual({ x: 0, y: 0, width: 640, height: 480 })
  })

  it('crops pincushion distortion to an inscribed rectangle strictly inside the frame', () => {
    const dist = { k1: 0.15, k2: 0, k3: 0, p1: 0, p2: 0 }
    const map = makeSampleMap({ K, dist })
    const rect = validSampleRect(map, 640, 480, 640, 480)
    expect(rect).not.toBe(null)
    expect(rect.x).toBeGreaterThan(0)
    expect(rect.y).toBeGreaterThan(0)
    expect(rect.x + rect.width).toBeLessThan(640)
    expect(rect.y + rect.height).toBeLessThan(480)
    // Every pixel of the reported rect really is in bounds.
    for (let v = rect.y; v < rect.y + rect.height; v += 7) {
      for (let u = rect.x; u < rect.x + rect.width; u += 7) {
        const s = map(u, v)
        expect(s.x).toBeGreaterThanOrEqual(0)
        expect(s.y).toBeGreaterThanOrEqual(0)
        expect(s.x).toBeLessThanOrEqual(639)
        expect(s.y).toBeLessThanOrEqual(479)
      }
    }
  })

  it('returns null when nothing maps inside', () => {
    expect(validSampleRect(() => ({ x: -1000, y: -1000 }), 8, 8, 8, 8)).toBe(null)
  })
})

describe('cropRgba + shiftPrincipalPoint', () => {
  it('cuts the rect and moves the principal point with the origin', () => {
    const r = rampRaster(8, 8)
    const rect = { x: 2, y: 3, width: 4, height: 2 }
    const out = cropRgba(r.data, 8, 8, rect)
    expect(out.length).toBe(4 * 2 * 4)
    expect([out[0], out[1]]).toEqual([2, 3]) // top-left is source (2,3)
    const k2 = shiftPrincipalPoint(K, rect)
    expect(k2).toEqual({ fx: 800, fy: 800, cx: 318, cy: 237 })
  })

  it('returns the buffer untouched for a full-frame rect', () => {
    const r = rampRaster(4, 4)
    expect(cropRgba(r.data, 4, 4, { x: 0, y: 0, width: 4, height: 4 })).toBe(r.data)
  })
})

describe('resampleMaskLut', () => {
  it('keeps mask values boolean under the same map', () => {
    const lut = new Uint8Array(16)
    lut[2 * 4 + 2] = 1
    const out = resampleMaskLut(lut, 4, 4, (u, v) => ({ x: u + 1, y: v + 1 }), 4, 4)
    expect(out[1 * 4 + 1]).toBe(1)
    expect([...out].every((x) => x === 0 || x === 1)).toBe(true)
  })
})

describe('fisheyeCanvas', () => {
  // GoPro-class: 4000×3000, f = 1700 — the frame edge is ~67° off-axis along x.
  const K = { fx: 1700, fy: 1700, cx: 1999.5, cy: 1499.5 }
  const lens = { fisheye: true, k1: 0, k2: 0, k3: 0, k4: 0 }

  it('grows the frame to hold the field up to the cap, principal point shifted', () => {
    const c = fisheyeCanvas(K, lens, 4000, 3000)
    // Along x the 60° cap binds: f·tan 60° ≈ 2944 px from the centre.
    const half = 1700 * Math.tan(Math.PI / 3)
    expect(c.dx).toBe(Math.ceil(half - 2000))
    expect(c.width).toBe(4000 + 2 * c.dx)
    // Along y the photo edge (1500 px = 50.6° equidistant) binds: f·tan(1500/1700).
    expect(c.dy).toBe(Math.ceil(1700 * Math.tan(1500 / 1700) - 1500))
    expect(c.height).toBe(3000 + 2 * c.dy)
  })

  it('leaves non-fisheye and narrow lenses alone', () => {
    expect(fisheyeCanvas(K, { k1: -0.1, k2: 0, k3: 0, p1: 0, p2: 0 }, 4000, 3000)).toBeNull()
    expect(fisheyeCanvas(K, lens, 4000, 3000, 0)).toBeNull()
  })

  it('marks the canvas pixels whose sample falls off the photo', () => {
    const src = { data: new Uint8ClampedArray(4 * 4 * 4).fill(200), width: 4, height: 4 }
    const { data, outside } = resampleRgbaMarked(src, (u, v) => ({ x: u - 1, y: v - 1 }), 6, 6)
    expect(outside[0]).toBe(1) // (0,0) → (−1,−1): off the photo
    expect(outside[1 * 6 + 1]).toBe(0) // (1,1) → (0,0)
    expect(data[(1 * 6 + 1) * 4]).toBe(200)
    expect(outside[5 * 6 + 5]).toBe(1) // (5,5) → (4,4): past the last pixel
  })
})

describe('packed RGB photos', () => {
  it('pack in place and sample to the same three values as RGBA', () => {
    const w = 7,
      h = 5,
      rgba = Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => (i * 37 + 11) % 256)
    const ref = rgba.slice()
    const rgb = packRgb(rgba)
    expect(rgb.length).toBe(w * h * 3)
    for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) expect(rgb[3 * i + c]).toBe(ref[4 * i + c])
    const a = new Float64Array(4),
      b = new Float64Array(4)
    for (const [x, y] of [
      [0, 0],
      [2.3, 1.7],
      [6.4, 4.9],
      [-0.5, 3.2],
      [5.99, 0.01],
    ]) {
      sampleRgbaBilinear(ref, w, h, x, y, a, 0)
      sampleRgbBilinear(rgb, w, h, x, y, b, 0)
      expect([...b.subarray(0, 3)]).toEqual([...a.subarray(0, 3)])
    }
  })
  it('copies when the view does not own its whole buffer', () => {
    const buf = new Uint8ClampedArray(4 + 8),
      view = buf.subarray(4)
    view.set([1, 2, 3, 255, 4, 5, 6, 255])
    expect([...packRgb(view)]).toEqual([1, 2, 3, 4, 5, 6])
  })
})

describe('rowSampler', () => {
  // Every pixel's position from the sampler against the exact map; NaN where the map
  // cannot place a pixel must stay NaN. → { worst, calls } (calls: map evaluations the
  // sampler made, against ow·oh for the exact chain).
  function compare(map, ow, oh, opts, rowStride = 1) {
    let calls = 0
    const counted = (u, v) => {
      calls++
      return map(u, v)
    }
    const row = rowSampler(counted, ow, oh, opts)
    const xs = new Float64Array(ow),
      ys = new Float64Array(ow)
    let worst = 0
    for (let v = 0; v < oh; v += v + rowStride < oh ? rowStride : Math.max(1, oh - 1 - v)) {
      row(v, xs, ys)
      for (let u = 0; u < ow; u++) {
        const s = map(u, v)
        if (!Number.isFinite(s.x) || !Number.isFinite(s.y)) {
          expect(Number.isFinite(xs[u]) && Number.isFinite(ys[u])).toBe(false)
          continue
        }
        worst = Math.max(worst, Math.hypot(xs[u] - s.x, ys[u] - s.y))
      }
    }
    return { worst, calls }
  }
  const tol = RASTER_TUNING.resampleGridTolPx

  it('is the identity without a map', () => {
    const row = rowSampler(null, 5, 3)
    const xs = new Float64Array(5),
      ys = new Float64Array(5)
    row(2, xs, ys)
    expect([...xs]).toEqual([0, 1, 2, 3, 4])
    expect([...ys]).toEqual([2, 2, 2, 2, 2])
  })

  it('places every pixel within the tolerance of the exact map, at a fraction of its calls', () => {
    const cases = {
      // An ordinary lens on a 12 MP photo.
      lens: [
        makeSampleMap({
          K: { fx: 3000, fy: 3000, cx: 1999.5, cy: 1499.5 },
          dist: { k1: -0.12, k2: 0.03, k3: 0, p1: 1e-4, p2: -2e-4 },
        }),
        4000,
        3000,
      ],
      // A strong barrel lens: the corners bend faster than the grid follows.
      strong: [
        makeSampleMap({
          K: { fx: 300, fy: 300, cx: 320, cy: 240 },
          dist: { k1: -0.35, k2: 0.12, k3: 0, p1: 0, p2: 0 },
        }),
        640,
        480,
      ],
      // A film scan: canonical frame → scan through a fiducial affine and a lens, both
      // grids scaled.
      film: [
        makeSampleMap({
          K: { fx: 9000, fy: 9000, cx: 4000, cy: 2000 },
          dist: { k1: 0.02, k2: -0.004, k3: 0, p1: 0, p2: 0 },
          fiducial: {
            A: [142.9, 0.02, 4100, -0.03, 142.8, 1950],
            frame: { width: 8000, height: 4000, pitchMm: 0.007, originX: -28, originY: -14, ySign: 1 },
          },
          outScale: 0.1,
          srcScale: 0.11,
        }),
        800,
        400,
      ],
    }
    for (const [name, [map, ow, oh]] of Object.entries(cases)) {
      const { worst, calls } = compare(map, ow, oh, undefined, 13)
      expect(worst, name).toBeLessThanOrEqual(tol)
      // The strong lens falls back to exact cells where it bends most.
      if (name !== 'strong') expect(calls, name).toBeLessThan(0.1 * ow * oh)
    }
  })

  it('a fisheye canvas: the pixels its lens cannot place stay unplaced, the rest within the tolerance', () => {
    const Kf = { fx: 170, fy: 170, cx: 199.5, cy: 149.5 }
    const lens = { fisheye: true, k1: 0.02, k2: 0, k3: 0, k4: 0 }
    const c = fisheyeCanvas(Kf, lens, 400, 300, 89)
    const base = makeSampleMap({ K: Kf, dist: lens })
    const map = (u, v) => base(u - c.dx, v - c.dy)
    expect(compare(map, c.width, c.height).worst).toBeLessThanOrEqual(tol)
  })

  it('works out a cell pixel by pixel where the map jumps', () => {
    const map = (u, v) => ({ x: u + (u >= 45 ? 5 : 0), y: v })
    expect(compare(map, 100, 40).worst).toBe(0)
  })

  it('a grey plane resamples to the values each colour of the same grey gets', () => {
    const w = 40,
      h = 30
    const grey = new Uint8Array(w * h).map((_, i) => (i * 37) % 251)
    const rgba = new Uint8ClampedArray(4 * w * h)
    grey.forEach((g, i) => rgba.set([g, g, g, 255], 4 * i))
    const map = makeSampleMap({ K: { fx: 60, fy: 60, cx: 20, cy: 15 }, dist: { k1: -0.2, k2: 0, k3: 0, p1: 0, p2: 0 } })
    const one = resampleGrey(grey, w, h, map, w, h)
    const four = resampleRgba({ data: rgba, width: w, height: h }, map, w, h)
    for (let i = 0; i < w * h; i++) expect(one[i]).toBe(four[4 * i])
    const m1 = resampleGreyMarked(grey, w, h, (u, v) => ({ x: u - 2, y: v }), w, h)
    const m4 = resampleRgbaMarked({ data: rgba, width: w, height: h }, (u, v) => ({ x: u - 2, y: v }), w, h)
    expect([...m1.outside]).toEqual([...m4.outside])
    for (let i = 0; i < w * h; i++) expect(m1.data[i]).toBe(m4.data[4 * i])
  })
})
