// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { planDepthTiles, sourceCropRect, cropK, cropPlane, pasteCore } from './depthTiles.js'
import { relativePose } from './denseGeometry.js'
import { planDepthRun, fitDepthQuality, depthStepDownText } from './depthMap.js'
import { MAX_BUDGET_BYTES, workingPixels } from './memBudget.js'
import { DENSE_TUNING } from '../tuning.js'
import { MAX_BUFFER_BYTES } from '../bufferLimit.js'

describe('planDepthTiles', () => {
  it('cores split the plane exactly once, crops stay inside it and reach the overlap', () => {
    for (const [w, h, tile, ov] of [
      [1000, 700, 256, 16],
      [257, 1, 128, 8],
      [100, 100, 512, 32],
      [33048, 16328, 4096, 64],
    ]) {
      const tiles = planDepthTiles(w, h, tile, ov)
      const hits = new Uint8Array(w * h)
      for (const T of tiles) {
        expect(T.cx1 - T.cx0).toBeLessThanOrEqual(tile)
        expect(T.cy1 - T.cy0).toBeLessThanOrEqual(tile)
        expect(T.x0).toBe(Math.max(0, T.cx0 - ov))
        expect(T.x1).toBe(Math.min(w, T.cx1 + ov))
        expect(T.y0).toBe(Math.max(0, T.cy0 - ov))
        expect(T.y1).toBe(Math.min(h, T.cy1 + ov))
        if (w * h <= 1e6) for (let y = T.cy0; y < T.cy1; y++) for (let x = T.cx0; x < T.cx1; x++) hits[y * w + x]++
      }
      if (w * h <= 1e6) expect(hits.every((c) => c === 1)).toBe(true)
    }
  })
})

describe('cropPlane / pasteCore', () => {
  it('a crop pasted back on its core reproduces the plane there, for 1 and 3 values a pixel', () => {
    const w = 37,
      h = 23
    for (const ch of [1, 3]) {
      const plane = Float32Array.from({ length: w * h * ch }, (_, i) => i * 0.5)
      const out = new Float32Array(w * h * ch)
      for (const T of planDepthTiles(w, h, 10, 3)) pasteCore(out, w, cropPlane(plane, w, T, ch), T, ch)
      expect(out).toEqual(plane)
    }
  })
})

describe('sourceCropRect', () => {
  // A reference and a source 40 m apart over ground 600–900 m away, rotated a little.
  const K = { fx: 1200, fy: 1200, cx: 999.5, cy: 749.5 }
  const ref = { R: rot(0.02, -0.01, 0.03), t: [0, 0, 0] }
  const src = { R: rot(-0.03, 0.05, -0.02), t: [-40, 5, 3] }
  const { R, t } = relativePose(ref, src)
  const W = 2000,
    H = 1500

  it('every point the tile can see between dMin and dMax projects inside the source crop', () => {
    let state = 12345
    const random = () => (state = (Math.imul(state, 1103515245) + 12345) >>> 0) / 2 ** 32
    const rect = { x0: 700, y0: 300, x1: 1100, y1: 650 }
    const r = sourceCropRect({ refK: K, srcK: K, R, t, rect, dMin: 600, dMax: 900, srcW: W, srcH: H })
    expect(r).not.toBeNull()
    let n = 0
    for (let k = 0; k < 2000; k++) {
      const u = rect.x0 - 0.5 + random() * (rect.x1 - rect.x0),
        v = rect.y0 - 0.5 + random() * (rect.y1 - rect.y0),
        d = 600 + random() * 300
      const x = ((u - K.cx) / K.fx) * d,
        y = ((v - K.cy) / K.fy) * d
      const p = apply(R, t, [x, y, d])
      const pu = (K.fx * p[0]) / p[2] + K.cx,
        pv = (K.fy * p[1]) / p[2] + K.cy
      if (pu < 0 || pv < 0 || pu > W - 1 || pv > H - 1) continue
      n++
      expect(pu).toBeGreaterThanOrEqual(r.x0 - 0.5)
      expect(pu).toBeLessThanOrEqual(r.x1 - 0.5)
      expect(pv).toBeGreaterThanOrEqual(r.y0 - 0.5)
      expect(pv).toBeLessThanOrEqual(r.y1 - 0.5)
    }
    expect(n).toBeGreaterThan(1000)
    // And it is a crop: far less than the whole source.
    expect((r.x1 - r.x0) * (r.y1 - r.y0)).toBeLessThan((W * H) / 4)
  })

  it('a source that cannot see the tile gives null, a corner behind it the whole image', () => {
    const away = relativePose(ref, { R: rot(0, 0, 0), t: [-5000, 0, 0] })
    expect(
      sourceCropRect({
        refK: K,
        srcK: K,
        ...away,
        rect: { x0: 0, y0: 0, x1: 100, y1: 100 },
        dMin: 600,
        dMax: 900,
        srcW: W,
        srcH: H,
      }),
    ).toBeNull()
    const behind = relativePose(ref, { R: rot(0, 0, 0), t: [0, 0, -700] })
    expect(
      sourceCropRect({
        refK: K,
        srcK: K,
        ...behind,
        rect: { x0: 0, y0: 0, x1: 100, y1: 100 },
        dMin: 600,
        dMax: 900,
        srcW: W,
        srcH: H,
      }),
    ).toEqual({ x0: 0, y0: 0, x1: W, y1: H })
  })

  it('a crop moves the principal point by its origin and nothing else', () => {
    expect(cropK(K, 700, 300)).toEqual({ fx: 1200, fy: 1200, cx: 299.5, cy: 449.5 })
  })
})

function rot(a, b, c) {
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)]
  const Rx = [
    [1, 0, 0],
    [0, ca, -sa],
    [0, sa, ca],
  ]
  const Ry = [
    [cb, 0, sb],
    [0, 1, 0],
    [-sb, 0, cb],
  ]
  const Rz = [
    [cc, -sc, 0],
    [sc, cc, 0],
    [0, 0, 1],
  ]
  return mul(Rz, mul(Ry, Rx))
}
function mul(A, B) {
  return A.map((row) => [0, 1, 2].map((j) => row[0] * B[0][j] + row[1] * B[1][j] + row[2] * B[2][j]))
}
function apply(R, t, p) {
  return [0, 1, 2].map((i) => R[i][0] * p[0] + R[i][1] * p[1] + R[i][2] * p[2] + t[i])
}

describe('planDepthRun', () => {
  const GiB = 2 ** 30
  // Four KH-9 half frames.
  const kh9 = Array.from({ length: 4 }, () => ({ width: 33048, height: 16328 }))
  const base = { sizes: kh9, backend: 'gpu', nSources: 3, streamMaps: true, geomConsistency: true, full: false }

  it('past the buffer share, keeps its planes in wasm memory for a larger size within the RAM limit', () => {
    const opts = { ...base, quality: 'ultra', budget: 12 * GiB, texLimit: 16384 }
    const plain = planDepthRun(opts)
    const p = planDepthRun({ ...opts, ramBudget: 32 * GiB, wasmOk: true })
    expect(plain.wasmPlanes).toBe(false)
    expect(p.wasmPlanes).toBe(true)
    expect(p.tilePx).toBe(DENSE_TUNING.depthTilePx)
    expect(p.maxDim).toBeGreaterThan(plain.maxDim + 5000)
    expect(p.proj.total).toBeLessThanOrEqual(32 * GiB)
    expect(p.proj.pool).toBeLessThanOrEqual(12 * GiB)
    // Its buffers alone are what the plain plan's total would be without the planes.
    expect(p.proj.pool).toBeLessThan(p.proj.total - p.proj.store - p.proj.tiles + 1)
    // No shared memory, an unstreamed run, or no limit above the share: as before.
    for (const o of [
      { ramBudget: 32 * GiB, wasmOk: false },
      { ramBudget: 32 * GiB, wasmOk: true, streamMaps: false },
      { ramBudget: 12 * GiB, wasmOk: true },
    ]) {
      const q = planDepthRun({ ...opts, ...o })
      expect(q.wasmPlanes).toBe(false)
      expect(q.maxDim).toBe(planDepthRun({ ...opts, streamMaps: o.streamMaps ?? true }).maxDim)
    }
  })

  it('a set of film scans (grey) is charged its one-channel rasters: a larger size in the same budget', () => {
    const grey = kh9.map((s) => ({ ...s, grey: true }))
    for (const o of [{ budget: 12 * GiB }, { budget: 12 * GiB, ramBudget: 32 * GiB, wasmOk: true }]) {
      const opts = { ...base, quality: 'ultra', texLimit: 16384, ...o }
      const c = planDepthRun(opts)
      const g = planDepthRun({ ...opts, sizes: grey })
      expect(g.maxDim).toBeGreaterThan(c.maxDim + 500)
      expect(g.proj.total).toBeLessThanOrEqual((o.ramBudget ?? o.budget) + 1)
      // At the same size, three fifths of the colour raster term (12 of the 20 B per scan's
      // px four colour photos hold: RGBA and a grey plane each).
      const same = planDepthRun({ ...opts, sizes: grey, maxDim: c.maxDim })
      expect(same.proj.raster).toBeCloseTo(0.6 * c.proj.raster, -3)
    }
  })

  it('a large colour block is charged the rasters held at once, so its asked size fits', () => {
    // 300 drone photos of 20 MP in a strip, each map with its 3 neighbours on each side.
    const drone = Array.from({ length: 300 }, () => ({ width: 5472, height: 3648 }))
    const uses = drone.map((_, k) => [k, ...[-3, -2, -1, 1, 2, 3].map((d) => k + d).filter((j) => j >= 0 && j < 300)])
    const opts = { ...base, sizes: drone, quality: 'high', budget: 4 * GiB, texLimit: 16384, nSources: 6 }
    const every = planDepthRun(opts)
    const live = planDepthRun({ ...opts, uses })
    // Every raster at once: 300 × 5 B a px at High is past 4 GiB, so the size steps down.
    expect(every.reduced).toBe(true)
    expect(live.reduced).toBe(false)
    expect(live.maxDim).toBeGreaterThan(every.maxDim)
    expect(live.proj.total).toBeLessThanOrEqual(4 * GiB)
    // The raster term is nine photos (k − 4 … k + 4: the map before still finishing, the
    // next map's prefetched).
    expect(live.proj.raster).toBe(9 * 5 * workingPixels(5472, 3648, live.maxDim))
  })

  it('a project that fits the buffer share runs exactly as before, whatever the RAM limit', () => {
    const small = Array.from({ length: 50 }, () => ({ width: 6000, height: 4000 }))
    const opts = { ...base, sizes: small, quality: 'high', budget: 12 * GiB, texLimit: 16384 }
    const p = planDepthRun({ ...opts, ramBudget: 32 * GiB, wasmOk: true })
    expect(p).toEqual(planDepthRun(opts))
    expect(p.wasmPlanes).toBe(false)
  })

  it('a set size past the buffer share takes wasm planes when they fit, else stays as it was', () => {
    const opts = { ...base, quality: 'ultra', maxDim: 26000, budget: 12 * GiB, texLimit: 16384 }
    expect(planDepthRun(opts).proj.total).toBeGreaterThan(12 * GiB)
    const p = planDepthRun({ ...opts, ramBudget: 32 * GiB, wasmOk: true })
    expect(p.wasmPlanes).toBe(true)
    expect(p.maxDim).toBe(26000)
    expect(p.proj.pool).toBeLessThanOrEqual(12 * GiB)
    expect(planDepthRun({ ...opts, ramBudget: 14 * GiB, wasmOk: true }).wasmPlanes).toBe(false)
  })

  it('a map that fits whole runs whole, as the plain fit has it', () => {
    const small = Array.from({ length: 50 }, () => ({ width: 6000, height: 4000 }))
    const p = planDepthRun({ ...base, sizes: small, quality: 'high', budget: 12 * GiB, texLimit: 16384 })
    const f = fitDepthQuality({ ...base, sizes: small, quality: 'high', budget: 12 * GiB })
    expect(p.tilePx).toBe(0)
    expect(p.maxDim).toBe(f.maxDim)
    expect(p.reduced).toBe(false)
  })

  it('past the GPU budget, tiles keep a larger size than the whole map could, within the budget', () => {
    const budget = 8 * GiB
    const whole = fitDepthQuality({ ...base, quality: 'high', budget })
    const p = planDepthRun({ ...base, quality: 'high', budget, texLimit: 32768 })
    expect(whole.reduced).toBe(true)
    expect(p.tilePx).toBe(DENSE_TUNING.depthTilePx)
    expect(p.maxDim).toBeGreaterThan(whole.maxDim)
    expect(p.proj.total).toBeLessThanOrEqual(budget)
    expect(p.proj.tiles).toBeGreaterThan(0)
  })

  it('past the texture side, a size that fits runs in tiles instead of being held at the limit', () => {
    const p = planDepthRun({ ...base, quality: 'high', maxDim: 16000, budget: 32 * GiB, texLimit: 8192 })
    expect(p.maxDim).toBe(16000)
    expect(p.tilePx).toBe(DENSE_TUNING.depthTilePx)
    // The same size below the texture side and within the budget runs whole.
    expect(planDepthRun({ ...base, quality: 'high', maxDim: 16000, budget: 32 * GiB, texLimit: 16384 }).tilePx).toBe(0)
  })

  it('never a size whose largest plane would pass one buffer: 12 B/px whole, 4 B/px tiled', () => {
    const px = (d) => Math.round(d) * Math.round((d * 16328) / 33048)
    // Tiled, the normals are octahedral: the depth plane and the RGBA raster (4 B/px) bound
    // it, just short of the full 33,048 px scan.
    const p = planDepthRun({ ...base, quality: 'ultra', budget: 1e15, texLimit: 16384 })
    expect(p.tilePx).toBeGreaterThan(0)
    expect(4 * px(p.maxDim)).toBeLessThanOrEqual(MAX_BUFFER_BYTES)
    expect(4 * px(p.maxDim + 50)).toBeGreaterThan(MAX_BUFFER_BYTES)
    // Whole, the kernel's Float32 normals (12 B/px) bound it.
    const w = fitDepthQuality({ ...base, quality: 'ultra', budget: 1e15 })
    expect(12 * px(w.maxDim)).toBeLessThanOrEqual(MAX_BUFFER_BYTES)
    expect(12 * px(w.maxDim + 50)).toBeGreaterThan(MAX_BUFFER_BYTES)
  })
})

describe('depthStepDownText', () => {
  const GiB = 2 ** 30
  const base = { quality: 'ultra', asked: 33048, maxDim: 19200, fitBytes: 11.9 * GiB }

  it('names the need against a budget the user can raise', () => {
    const t = depthStepDownText({ ...base, need: 30 * GiB, budget: 8 * GiB })
    expect(t).toContain('would need ≈ 30 GB against the 8.0 GB budget')
    expect(t).toContain('working at 19,200 px')
    expect(t).toContain('Raise the memory budget')
  })

  it('says a plane would pass one buffer instead of printing no number', () => {
    const t = depthStepDownText({ ...base, need: Infinity, budget: 8 * GiB })
    expect(t).toContain('larger than one browser buffer')
    expect(t).not.toMatch(/≈ —|Infinity|NaN/)
  })

  it('advises no raise at the buffer share a tab may hold', () => {
    const t = depthStepDownText({ ...base, need: Infinity, budget: MAX_BUDGET_BYTES })
    expect(t).toContain('of buffers a browser tab may hold')
    expect(t).not.toContain('Raise the memory budget')
  })
})
