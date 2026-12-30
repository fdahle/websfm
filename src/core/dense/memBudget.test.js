// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { planStreamedInput } from './fusionPlan.js'
import { DENSE_TUNING } from '../tuning.js'
import {
  createMemLedger,
  projectDensePeakBytes,
  peakLiveRasterBytes,
  projectDensifyPeakBytes,
  projectDensifyPoolBytes,
  accumulatorCellLimit,
  cloudPointLimit,
  densifyInputBytes,
  DENSIFY_CELL_BYTES,
  formatBytes,
  DEFAULT_BUDGET_BYTES,
  MAX_BUDGET_BYTES,
  deviceBudget,
  DENSIFY_STREAMED_ELIG_BYTES,
  depthMapsUnsavedFor,
  streamedRetainedMaps,
  workingPixels,
} from './memBudget.js'

const GiB = 1024 ** 3

describe('deviceBudget', () => {
  it('derives from navigator.deviceMemory (50%, passed through for U2)', () => {
    const b = deviceBudget({ deviceMemoryGB: 8 })
    expect(b.budgetBytes).toBe(4 * GiB) // 50% of 8
    expect(b.deviceMemoryGB).toBe(8)
    expect(b.source).toBe('navigator.deviceMemory')
  })

  it('derives at least 1 GB, and half of what the browser reports past the pool', () => {
    expect(deviceBudget({ deviceMemoryGB: 2 }).budgetBytes).toBe(1 * GiB) // 50%·2 = 1, at floor
    expect(deviceBudget({ deviceMemoryGB: 1 }).budgetBytes).toBe(1 * GiB) // below floor → clamped
    expect(deviceBudget({ deviceMemoryGB: 16 }).budgetBytes).toBe(8 * GiB) // 50% of 16
    // Past the tab's buffer pool: runs held in ArrayBuffers take at most MAX_BUDGET_BYTES of it.
    expect(deviceBudget({ deviceMemoryGB: 32 }).budgetBytes).toBe(16 * GiB)
    expect(deviceBudget({ jsHeapLimitBytes: 64 * GiB }).budgetBytes).toBe(MAX_BUDGET_BYTES)
  })

  it('falls back to the JS-heap limit when deviceMemory is absent (deviceMemoryGB stays null)', () => {
    const b = deviceBudget({ jsHeapLimitBytes: 4 * GiB })
    expect(b.budgetBytes).toBe(3 * GiB) // 75% of 4
    expect(b.deviceMemoryGB).toBeNull() // so U2 falls back to size-based
    expect(b.source).toBe('performance.memory')
  })

  it('prefers deviceMemory over the heap limit when both are present', () => {
    expect(deviceBudget({ deviceMemoryGB: 8, jsHeapLimitBytes: 2 * GiB }).source).toBe('navigator.deviceMemory')
  })

  it('returns the conservative default when nothing is known (Safari/Firefox)', () => {
    for (const readings of [undefined, {}, { deviceMemoryGB: 0 }, { deviceMemoryGB: null, jsHeapLimitBytes: NaN }]) {
      const b = deviceBudget(readings)
      expect(b.budgetBytes).toBe(DEFAULT_BUDGET_BYTES)
      expect(b.source).toBe('default')
      expect(b.deviceMemoryGB).toBeNull()
    }
  })

  it('always carries a human-readable note', () => {
    for (const r of [{ deviceMemoryGB: 8 }, { jsHeapLimitBytes: 3 * GiB }, {}]) {
      expect(typeof deviceBudget(r).note).toBe('string')
      expect(deviceBudget(r).note.length).toBeGreaterThan(0)
    }
  })
})

describe('createMemLedger', () => {
  it('records sizes of 2–4 GiB and beyond', () => {
    const l = createMemLedger()
    for (const gib of [1, 2, 3, 4, 6]) {
      l.track('a', gib * 2 ** 30)
      expect(l.used()).toBe(gib * 2 ** 30)
    }
  })
  it('tracks, releases, and reports live + peak usage', () => {
    const l = createMemLedger()
    expect(l.used()).toBe(0)
    l.track('a', 100)
    l.track('b', 50)
    expect(l.used()).toBe(150)
    expect(l.peak()).toBe(150)
    l.release('a')
    expect(l.used()).toBe(50)
    expect(l.peak()).toBe(150) // high-water mark stays
  })

  it('re-tracking a tag replaces its size (resized buffer)', () => {
    const l = createMemLedger()
    l.track('x', 100)
    l.track('x', 300)
    expect(l.used()).toBe(300)
    expect(l.size()).toBe(1)
  })

  it('releasing an unknown tag is a no-op', () => {
    const l = createMemLedger()
    l.track('x', 100)
    l.release('ghost')
    expect(l.used()).toBe(100)
  })
})

describe('projectDensePeakBytes', () => {
  it('counts real working pixels when sizes are given, not maxDim²', () => {
    // A 2 : 1 frame at maxDim 8000 is 8000 × 4000: half the square bound.
    expect(workingPixels(16000, 8000, 8000)).toBe(8000 * 4000)
    expect(workingPixels(1000, 500, 4000)).toBe(1000 * 500) // never upscaled
    expect(workingPixels(0, 0, 300)).toBe(300 * 300) // unknown size: the bound
    const sq = projectDensePeakBytes({ nImages: 4, maxDim: 8000, backend: 'gpu' })
    const px = Array(4).fill(workingPixels(16000, 8000, 8000))
    const real = projectDensePeakBytes({ nImages: 4, maxDim: 8000, backend: 'gpu', pixels: px })
    expect(real.total).toBe(sq.total / 2)
    // Streaming holds one map: the largest, whatever the mix of sizes.
    const mixed = projectDensePeakBytes({
      nImages: 2,
      maxDim: 1000,
      retainedMaps: 1,
      filterMaps: 0,
      pixels: [100, 400],
    })
    expect(mixed.store).toBe(15 * 400)
    expect(mixed.raster).toBe(5 * 500)
  })

  it('sums store + raster with no GPU term on the WASM path', () => {
    const npix = 1000 * 1000
    const p = projectDensePeakBytes({ nImages: 5, maxDim: 1000, backend: 'wasm' })
    expect(p.store).toBe(5 * 15 * npix) // depth 4 + cost 4 + rgb 3 + octahedral normals 4
    expect(p.raster).toBe(5 * 5 * npix) // RGBA + grey plane
    expect(p.gpu).toBe(0)
    expect(p.total).toBe(p.store + p.raster + p.filter)
  })

  it('adds a GPU transient term on the GPU path', () => {
    const wasm = projectDensePeakBytes({ nImages: 5, maxDim: 1000, backend: 'wasm' })
    const gpu = projectDensePeakBytes({ nImages: 5, maxDim: 1000, backend: 'gpu', nSources: 6 })
    expect(gpu.gpu).toBeGreaterThan(0)
    expect(gpu.total).toBeGreaterThan(wasm.total)
  })

  it('scales with maxDim² and flags an over-budget 8000px run', () => {
    const p = projectDensePeakBytes({ nImages: 5, maxDim: 8000, backend: 'gpu' })
    expect(p.total).toBeGreaterThan(DEFAULT_BUDGET_BYTES) // the reported tab-kill case
  })

  it("charges the cross-view filter's 1 B/px drop mask per map it judges in memory", () => {
    const npix = 1000 * 1000
    const p = projectDensePeakBytes({ nImages: 5, maxDim: 1000 })
    expect(p.filter).toBe(5 * npix) // in-memory filter: every map's mask at once
    expect(p.total).toBe(p.store + p.raster + p.gpu + p.filter + p.method)
    // Streamed maps are filtered by a separate pass over the saved maps; off is off.
    expect(projectDensePeakBytes({ nImages: 5, maxDim: 1000, retainedMaps: 1, filterMaps: 0 }).filter).toBe(0)
    expect(projectDensePeakBytes({ nImages: 5, maxDim: 1000, filterMaps: 3 }).filter).toBe(3 * npix)
  })

  it("charges the Full method's prior planes and the geometric pass's depth cache", () => {
    const npix = 1000 * 1000
    const base = { nImages: 5, maxDim: 1000, nSources: 10 }
    expect(projectDensePeakBytes(base).method).toBe(0)
    expect(projectDensePeakBytes({ ...base, planarPrior: true }).method).toBe(16 * npix)
    expect(projectDensePeakBytes({ ...base, geomPass: true, geomCacheMaps: 24 }).method).toBe(24 * 4 * npix)
    const gpu = projectDensePeakBytes({ ...base, backend: 'gpu', planarPrior: true, geomPass: true, geomCacheMaps: 24 })
    expect(gpu.method).toBe(32 * npix + (24 + 10) * 4 * npix)
  })

  it('charges a grey image 2 B/px held and, with any grey image, one read at 4 B/px of the largest', () => {
    const pixels = [100, 300, 200]
    const colour = projectDensePeakBytes({ nImages: 3, maxDim: 20, pixels })
    expect(colour.raster).toBe(5 * 600)
    const mixed = projectDensePeakBytes({ nImages: 3, maxDim: 20, pixels, grey: [true, false, true] })
    expect(mixed.raster).toBe(2 * 100 + 5 * 300 + 2 * 200 + 4 * 200)
    // Four film scans of P px: 12 P, not the 20 P four colour photos hold.
    const film = projectDensePeakBytes({ nImages: 4, maxDim: 20, pixels: [50, 50, 50, 50], grey: [1, 1, 1, 1] })
    expect(film.raster).toBe(12 * 50)
    expect(film.total - film.raster).toBe(
      projectDensePeakBytes({ nImages: 4, maxDim: 20, pixels: [50, 50, 50, 50] }).total - 20 * 50,
    )
  })
})

describe('peakLiveRasterBytes: the rasters the depth loop holds at once', () => {
  it('holds a raster from the map before its first use to the map after its last', () => {
    // Five images in a strip, each map reading itself and its two neighbours.
    const bytes = [1, 10, 100, 1000, 10000]
    const uses = [
      [0, 1],
      [1, 0, 2],
      [2, 1, 3],
      [3, 2, 4],
      [4, 3],
    ]
    // Map 2 runs with 0 (map 1, its last, still finishing), 1, 2, 3 and the prefetched 4:
    // all five. Map 3 runs with 1 … 4 (0 released once map 1 finished).
    expect(peakLiveRasterBytes(bytes, uses)).toBe(11111)
    expect(peakLiveRasterBytes(bytes, uses.slice(0, 2))).toBe(111)
    // A brute-force replay of the loop agrees on random orders and views.
    let seed = 7
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
    for (let trial = 0; trial < 50; trial++) {
      const n = 3 + Math.floor(rnd() * 12)
      const b = Array.from({ length: n }, () => 1 + Math.floor(rnd() * 100))
      const u = Array.from({ length: n }, (_, k) => [k, ...Array.from({ length: 3 }, () => Math.floor(rnd() * n))])
      let peak = 0
      for (let k = 0; k < n; k++) {
        let live = 0
        for (let r = 0; r < n; r++) {
          const ks = u.flatMap((list, j) => (list.includes(r) ? [j] : []))
          if (ks.length && ks[0] <= k + 1 && ks[ks.length - 1] >= k - 1) live += b[r]
        }
        peak = Math.max(peak, live)
      }
      expect(peakLiveRasterBytes(b, u)).toBe(peak)
    }
  })

  it('is what the projection charges with the views given, never more than every raster', () => {
    const pixels = Array(40).fill(1000)
    // A strip of 40 photos, each map with its 3 neighbours on each side.
    const rasterUses = pixels.map((_, k) => [
      k,
      ...[-3, -2, -1, 1, 2, 3].map((d) => k + d).filter((j) => j >= 0 && j < 40),
    ])
    const all = projectDensePeakBytes({ nImages: 40, maxDim: 40, pixels })
    const live = projectDensePeakBytes({ nImages: 40, maxDim: 40, pixels, rasterUses })
    expect(all.raster).toBe(40 * 5 * 1000)
    // While map k runs: k − 4 … k + 4 (map k − 1's k − 4 still held while it finishes, the
    // next map's k + 4 prefetched), 9 photos.
    expect(live.raster).toBe(9 * 5 * 1000)
    expect(live.total).toBe(all.total - all.raster + live.raster)
    // A mask adds its byte a pixel to the colour photos that have one.
    const masked = projectDensePeakBytes({
      nImages: 40,
      maxDim: 40,
      pixels,
      rasterUses,
      masked: pixels.map(() => true),
    })
    expect(masked.raster).toBe(9 * 6 * 1000)
  })
})

describe('projectDensifyPeakBytes', () => {
  it('sums input + measured cells × the accumulator footprint', () => {
    // Finishing writes the cloud while it frees the accumulator: no output term on top.
    const p = projectDensifyPeakBytes({ inputBytes: 1000, cells: 3 })
    expect(p.cells).toBe(3)
    expect(p.input).toBe(1000)
    expect(p.accumulator).toBe(3 * DENSIFY_CELL_BYTES)
    expect(p.total).toBe(p.input + p.accumulator)
  })
})

describe('densifyInputBytes', () => {
  // 2×2 maps.
  const mk = () => ({
    width: 2,
    height: 2,
    depth: Float32Array.from([1, 1, 0, 1]),
    cost: Float32Array.from([0.1, 0.1, 0, 0.1]),
    rgb: new Uint8Array(4 * 3),
    normals: new Float32Array(4 * 3),
  })
  const perMap = 4 * 4 + 4 * 4 + 12 + 4 * 12

  it('sums the resident planes, times residency', () => {
    expect(densifyInputBytes([mk(), mk()])).toBe(perMap * 2)
    expect(densifyInputBytes([mk()], { residency: 2 })).toBe(perMap * 2)
  })

  it("bounds a streamed run by the largest reference: its planes and its eligible pixels' check buffers", () => {
    const metas = [
      { width: 10, height: 10, hasNormals: true },
      { width: 20, height: 10, hasNormals: false },
      { width: 5, height: 5, hasNormals: true },
    ]
    // Per map: planes (23 B/px with Float32 normals, 15 with octahedral ones, 11 without),
    // and per eligible pixel the check's buffers: agree 4 + angle 8 + the mean position's
    // depth sum 8 and count 1 + the two-photo count 1 + Int32 index and Float64×3 point
    // 28 + Int32 open-list entry 4 = 54 B. Comparison planes live in the separately
    // charged cache — no second full map is ever held.
    expect(DENSIFY_STREAMED_ELIG_BYTES).toBe(22 + 28 + 4)
    // Every pixel eligible: 100·(23+54) = 7700 vs 200·(11+54) = 13000.
    expect(densifyInputBytes(metas, { streamed: true })).toBe(200 * (11 + 54))
    expect(densifyInputBytes([metas[0], metas[2]], { streamed: true })).toBe(100 * (23 + 54))
    // A map saved with octahedral normals holds 4 B/px of them, not 12.
    expect(densifyInputBytes([{ ...metas[0], normalsOct: true }], { streamed: true })).toBe(100 * (15 + 54))
    // Fewer eligible pixels (a slab holding part of a map): planes whole, buffers for those.
    expect(densifyInputBytes(metas, { streamed: true, eligible: (mi) => [10, 20, 5][mi] })).toBe(
      Math.max(100 * 23 + 10 * 54, 200 * 11 + 20 * 54, 25 * 23 + 5 * 54),
    )
  })
})

describe('formatBytes', () => {
  it('formats GB / MB / KB with one decimal below 10, and a missing value as a dash', () => {
    expect(formatBytes(2 * 1024 ** 3)).toBe('2.0 GB')
    expect(formatBytes(1.25 * 1024 ** 4)).toBe('1.3 TB')
    expect(formatBytes(512 * 1024 ** 2)).toBe('512 MB')
    expect(formatBytes(4 * 1024)).toBe('4.0 KB')
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(null)).toBe('—')
    expect(formatBytes(NaN)).toBe('—')
  })
})

describe('limits past ArrayBuffers', () => {
  it('the accumulator holds 2^27 cells in plain buffers, 2^29 in 4 GiB, 2^30 with Memory64', () => {
    expect(accumulatorCellLimit(2 ** 31 - 2 ** 21)).toBe(2 ** 27)
    expect(accumulatorCellLimit(4 * GiB)).toBe(2 ** 29)
    expect(accumulatorCellLimit(16 * GiB)).toBe(2 ** 30)
  })

  it('the cloud holds 12 B a point of its largest array', () => {
    expect(cloudPointLimit(2 ** 31 - 2 ** 21)).toBe(178782208)
    expect(cloudPointLimit(16 * GiB)).toBe(1431655765)
  })

  it('counts in the pool what stays in ArrayBuffers', () => {
    const plan = { inputBytes: 1000, cells: 1000, tileCells: 250, workers: 2 }
    const all = projectDensifyPeakBytes(plan)
    expect(projectDensifyPoolBytes(plan).total).toBe(all.total)
    const offPool = projectDensifyPoolBytes({ ...plan, accumulatorsInPool: false })
    expect(offPool.fusing).toBe(all.input + all.finished)
    // A cloud whose arrays pass 2 GiB goes to shared memory: only the colour stays.
    const big = { inputBytes: 0, cells: 2e8 }
    expect(projectDensifyPoolBytes({ ...big, accumulatorsInPool: false, sharedPastPlain: true }).total).toBe(0)
    const tiled = projectDensifyPoolBytes({ ...big, tileCells: 1e8, accumulatorsInPool: false, sharedPastPlain: true })
    expect(tiled.assemble).toBe(2 * 1e8 * 27 + 3 * 2e8)
    // Slabs in shared memory: only the joined cloud's plain colour is left.
    const shared = { ...big, tileCells: 1e8, accumulatorsInPool: false, sharedPastPlain: true, slabsShared: true }
    expect(projectDensifyPoolBytes(shared).assemble).toBe(3 * 2e8)
    // The joined cloud in shared memory too (cross-origin isolated): nothing in the pool.
    expect(projectDensifyPoolBytes({ ...shared, cloudShared: true }).assemble).toBe(0)
    // A cloud under 64 MB stays plain either way.
    const small = { inputBytes: 0, cells: 1e6, tileCells: 5e5, accumulatorsInPool: false, slabsShared: true }
    expect(projectDensifyPoolBytes({ ...small, cloudShared: true }).assemble).toBe(27 * 1e6)
  })
})

describe('planStreamedInput', () => {
  // Two maps of 100 px; map 0's pixels land in cell bins 0–1 (cells 0–31), map 1's in bin 4
  // (cells 64–79). Bins of 16 cells: [bin, count, …].
  const maps = [
    { width: 10, height: 10, hasNormals: true, normalsOct: true },
    { width: 10, height: 10, hasNormals: false },
  ]
  const bins = [Float64Array.from([0, 60, 1, 40]), Float64Array.from([4, 90])]
  const planes = (mi) => 100 * (mi ? 11 : 15)

  it('one piece holds every eligible pixel; no slabs at all only the planes', () => {
    expect(planStreamedInput(maps, bins, null)).toBe(Math.max(planes(0) + 100 * 54, planes(1) + 90 * 54))
    expect(planStreamedInput(maps, bins, [])).toBe(Math.max(planes(0), planes(1)))
  })

  it('a slab plan charges each map its pixels in the slab (and halo) holding most of them', () => {
    const slabs = [
      { lo: 0, hi: 16 },
      { lo: 16, hi: 64 },
      { lo: 64, hi: 96 },
    ]
    // Map 0: 60 in the first slab, 40 in the second; map 1: 90 in the third.
    expect(planStreamedInput(maps, bins, slabs)).toBe(Math.max(planes(0) + 60 * 54, planes(1) + 90 * 54))
    // A halo of one cell reaches bin 1 from the first slab and bin 0 from the second.
    expect(planStreamedInput(maps, bins, slabs.slice(0, 2), 1)).toBe(planes(0) + 100 * 54)
    // Without counts a map is charged whole.
    expect(planStreamedInput(maps, null, slabs)).toBe(planes(0) + 100 * 54)
  })
})

describe('maps a streamed depth run holds at once', () => {
  it('small maps may wait unsaved as many as allowed; very large ones wait for each save', () => {
    const GiB = 1024 ** 3
    expect(depthMapsUnsavedFor(0.1 * GiB)).toBe(DENSE_TUNING.depthMapsUnsaved)
    expect(depthMapsUnsavedFor(DENSE_TUNING.depthUnsavedBytes / 1.5)).toBe(Math.min(1, DENSE_TUNING.depthMapsUnsaved))
    expect(depthMapsUnsavedFor(3.6 * GiB)).toBe(0)
    // The one being computed and the one being finished, beside those.
    expect(streamedRetainedMaps(0)).toBe(2)
    expect(streamedRetainedMaps(2)).toBe(4)
  })
})
