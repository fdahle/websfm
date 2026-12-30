// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Memory ledger + dense-run pre-flight (Step 5). Safari exposes no memory APIs
// (performance.memory / navigator.deviceMemory / measureUserAgentSpecificMemory
// are Chrome-only) and its OOM tab-kill is not interceptable, so the only viable
// strategy is self-accounting: project the peak allocation of a dense run BEFORE
// starting and refuse (with actionable numbers) when it exceeds a user budget,
// and track live allocations so the projection can be audited against reality.
//
// Pure module — no DOM/OPFS/Vue, so it lives in core/ (and its tests run there).
// The worker owns a ledger instance and threads it through rasters / planes / GPU
// buffers; the pre-flight is a plain arithmetic projection from image count,
// working dims, source count, and backend.

import { formatBytes } from '../formatBytes.js'
import { MAX_BUFFER_BYTES, TAB_BUFFER_POOL_BYTES } from '../bufferLimit.js'
import { LOCAL_MIN_BYTES, maxLocalArrayBytes, maxShareableArrayBytes } from '../bigArray.js'
import { clamp } from '../stats.js'
import { DENSE_TUNING } from '../tuning.js'

// Default budget: ~2 GB. Conservative for a browser tab on unified-memory Macs
// (the GPU competes for the same RAM Safari polices).
export const DEFAULT_BUDGET_BYTES = 2 * 1024 * 1024 * 1024

const GiB = 1024 ** 3

// What Chrome lets a tab hold, whatever the machine has (core/bufferLimit.js): one
// ArrayBuffer of at most 2 GiB − 2 MiB, and 16 GiB of them for the page and all its
// workers together. A 103 M-point fusion died at its very end on one 2.48 GB output
// array, and a 16 GB budget promised memory the tab can never have.
// The most a budget may claim in ArrayBuffers: the pool less room for the rest of the
// tab (images, clouds, the viewer, other workers). Every run whose data sits in
// ArrayBuffers takes at most this of the user's budget. Fusion keeps its accumulators
// and a cloud past 2 GiB in wasm memory (core/bigArray.js), outside the pool: it may use
// the whole budget, as long as its ArrayBuffers stay within this (fusionPlan.js).
export const MAX_BUDGET_BYTES = TAB_BUFFER_POOL_BYTES - 4 * GiB
// The most points a fused cloud may have: it keeps its positions in one Float32Array
// (12 B a point), which crosses to the page (core/bigArray.js shareableArray). 178 M with
// plain buffers only; 1.4 G in a cross-origin isolated page with Memory64.
export const cloudPointLimit = (maxArrayBytes = maxShareableArrayBytes()) => Math.floor(maxArrayBytes / 12)

// A device-derived budget never gates below 1 GB (even a small machine can run a modest
// dense job, and the per-run pre-flight is the real guard). It has no ceiling of its own:
// runs held in ArrayBuffers take at most MAX_BUDGET_BYTES of it. The ceiling was 6 GB
// while deviceMemory read at most 8; Chrome 156 reads up to 32 (61 GB machine, probed
// 2026-10-23), and the 6 GB clamp had stepped a High run down to Medium on a machine
// with room for it.
const MIN_DEVICE_BUDGET_BYTES = 1 * GiB
const MAX_DEVICE_BUDGET_BYTES = Infinity
// Fraction of total device memory a single tab may claim for a dense run.
const DEVICE_MEMORY_FRACTION = 0.5
// Fraction of the JS-heap ceiling to use when that is the only signal (weaker: it
// caps the JS heap, not the typed-array/wasm/GPU allocations a dense run dominates with).
const HEAP_LIMIT_FRACTION = 0.75

/**
 * Derive a dense-run memory budget from injected hardware readings. PURE: the
 * caller (main thread) reads `navigator.deviceMemory` (GB) and
 * `performance.memory.jsHeapSizeLimit` (bytes) — both Chrome-only — and passes the
 * numbers in; core never touches a global. When nothing is known (Safari/Firefox)
 * it returns the conservative {@link DEFAULT_BUDGET_BYTES}, so behaviour is
 * unchanged from before this existed.
 *
 * `deviceMemoryGB` is passed straight through for `core/recommend.js` (U2) to pick
 * a dense quality; it is null unless `navigator.deviceMemory` was the source.
 *
 * @param {{ deviceMemoryGB?: number|null, jsHeapLimitBytes?: number|null }} [readings]
 * @returns {{ budgetBytes: number, deviceMemoryGB: number|null, source: string, note: string }}
 */
export function deviceBudget({ deviceMemoryGB = null, jsHeapLimitBytes = null } = {}) {
  if (Number.isFinite(deviceMemoryGB) && deviceMemoryGB > 0) {
    const budgetBytes = clamp(
      deviceMemoryGB * GiB * DEVICE_MEMORY_FRACTION,
      MIN_DEVICE_BUDGET_BYTES,
      MAX_DEVICE_BUDGET_BYTES,
    )
    return {
      budgetBytes,
      deviceMemoryGB,
      source: 'navigator.deviceMemory',
      // deviceMemory is rounded down to a power of two and capped (at 32 in Chrome 156,
      // at 8 in older versions) for fingerprinting resistance, so a high-RAM machine
      // reads the cap and lands at the clamp — that is expected, not a bug.
      note: `Device budget ${formatBytes(budgetBytes)} — ${DEVICE_MEMORY_FRACTION * 100}% of ${deviceMemoryGB} GB device memory (as the browser reports it); runs held in ArrayBuffers use at most ${formatBytes(Math.min(budgetBytes, MAX_BUDGET_BYTES))} of it.`,
    }
  }
  if (Number.isFinite(jsHeapLimitBytes) && jsHeapLimitBytes > 0) {
    const budgetBytes = clamp(jsHeapLimitBytes * HEAP_LIMIT_FRACTION, MIN_DEVICE_BUDGET_BYTES, MAX_BUDGET_BYTES)
    return {
      budgetBytes,
      deviceMemoryGB: null,
      source: 'performance.memory',
      note: `Device budget ${formatBytes(budgetBytes)} — ${HEAP_LIMIT_FRACTION * 100}% of the ${formatBytes(jsHeapLimitBytes)} JS-heap limit (no deviceMemory available).`,
    }
  }
  return {
    budgetBytes: DEFAULT_BUDGET_BYTES,
    deviceMemoryGB: null,
    source: 'default',
    note: `Device budget ${formatBytes(DEFAULT_BUDGET_BYTES)} — no memory API available (Safari/Firefox); using the conservative default.`,
  }
}

// A tagged allocation ledger. track()/release() by tag; used() is the current
// live total; peak() the high-water mark. Re-tracking a live tag replaces its
// size (so a resized buffer is accounted correctly). Releasing an unknown tag is
// a no-op (idempotent cleanup on error paths).
export function createMemLedger() {
  const entries = new Map() // tag → bytes
  let used = 0
  let peak = 0
  return {
    track(tag, bytes) {
      // Not `bytes | 0`: it wraps 2–4 GiB to a negative number (recorded as 0).
      const b = Math.max(0, Number(bytes) || 0)
      used += b - (entries.get(tag) || 0)
      entries.set(tag, b)
      if (used > peak) peak = used
      return used
    },
    release(tag) {
      if (entries.has(tag)) {
        used -= entries.get(tag)
        entries.delete(tag)
      }
      return used
    },
    used: () => used,
    peak: () => peak,
    size: () => entries.size,
  }
}

// The finished maps a streamed depth run holds at once: the one being computed, the one
// being finished beside it (workers/ops/dense.js chains them), and up to `unsaved` handed
// to the page and not yet written (DENSE_TUNING.depthMapsUnsaved). Charged as one, a run
// of 240-MP maps planned 12 GB and ran the tab's buffers out.
export const streamedRetainedMaps = (unsaved) => 2 + Math.max(0, unsaved | 0)

// How many finished maps of `mapBytes` each may wait unsaved on the page: at most
// DENSE_TUNING.depthMapsUnsaved, and no more than depthUnsavedBytes hold (0: each map
// waits for its save).
export function depthMapsUnsavedFor(mapBytes) {
  const byBytes = Math.floor(DENSE_TUNING.depthUnsavedBytes / Math.max(1, mapBytes))
  return Math.max(0, Math.min(DENSE_TUNING.depthMapsUnsaved, byBytes))
}

// A raster the depth loop holds (workers/ops/depthRasters.js createRasterCache, whose
// ledger tracks the same): a colour photo's RGBA and its grey plane, 5 B/px, and its mask
// (1 B/px) when it has one; a grey one its channel, also its grey plane, and its mask
// (charged whether it has one or not). Plus, with any grey image, one being read.
const COLOUR_RASTER_BYTES_PER_PX = 5
const MASK_BYTES_PER_PX = 1
const GREY_RASTER_BYTES_PER_PX = 2
const GREY_DECODE_BYTES_PER_PX = 4

/**
 * Each image's raster in the depth loop's cache (createRasterCache), from its working
 * `pixels`: 5 B/px colour (+1 with a mask, `masked[i]`), 2 B/px grey (`grey[i]`).
 */
export function depthRasterBytes(pixels, grey = null, masked = null) {
  return pixels.map(
    (p, i) =>
      (grey?.[i] ? GREY_RASTER_BYTES_PER_PX : COLOUR_RASTER_BYTES_PER_PX + (masked?.[i] ? MASK_BYTES_PER_PX : 0)) * p,
  )
}

/**
 * The most bytes of rasters the depth loop holds at once (createRasterCache): a raster is
 * prepared when the map before its first use starts (the loop prefetches the next map's
 * images while one matches), and released when its last map is finished, which runs
 * behind the loop (workers/ops/dense.js finishMap: filtered and saved while the next map
 * matches), so it is held through the map after its last. `bytes[r]` is raster r's size,
 * `uses[k]` the rasters map k reads (its own and its sources'), in run order. A raster no
 * map reads is never held.
 */
export function peakLiveRasterBytes(bytes, uses) {
  const n = bytes.length
  const first = new Int32Array(n).fill(-1)
  const last = new Int32Array(n).fill(-1)
  uses.forEach((list, k) => {
    for (const r of list) {
      if (!(r >= 0 && r < n)) continue
      if (first[r] < 0) first[r] = k
      last[r] = k
    }
  })
  // Held while map k runs: prepared by then (first use ≤ k + 1), not yet released
  // (last use ≥ k − 1). A difference array over k: +bytes from max(0, first − 1),
  // −bytes from last + 2.
  const m = uses.length
  const delta = new Float64Array(m + 2)
  for (let r = 0; r < n; r++) {
    if (first[r] < 0) continue
    delta[Math.max(0, first[r] - 1)] += bytes[r]
    delta[last[r] + 2] -= bytes[r]
  }
  let live = 0,
    peak = 0
  for (let k = 0; k < m; k++) {
    live += delta[k]
    if (live > peak) peak = live
  }
  return peak
}

// Project the peak resident bytes of a Build-Depth-Maps run, so the pre-flight over-
// rather than under-counts:
//   • store cache — depth (f32) + cost (f32) + rgb (u8) + normals (2×i16, octNormals.js)
//     planes: 15 B/px × `retainedMaps`. Without streaming every map is retained to the end
//     (retainedMaps = nImages); a streamed run hands each map off as it finishes, so
//     only the one in flight is resident (retainedMaps = 1).
//   • worker raster cache (depthRasters.js createRasterCache): a colour photo 5 B/px
//     (RGBA and its grey plane) and 1 more with a mask (`masked[i]`), a grey one
//     (`grey[i]`, a film scan) 2 B/px, its one channel, which is also its grey plane,
//     and its mask; plus, with any grey image, one being read (4 B/px of the largest
//     grey one: a decoded file's RGBA before it is cut to one channel, or the scan
//     before the film warp beside its warped copy). With `rasterUses` (per map in run
//     order, the indices into `pixels` of the rasters it reads: its own and its
//     sources') the rasters held at once (peakLiveRasterBytes); without, every raster
//     for the whole batch, which a small block does hold and a large one never does.
//   • GPU transient (gpu backend only) — for the image in flight: state (16) +
//     readback (16) + JS-heap slice (16) + source textures (4 B/px × nSources).
//   • cross-view filter masks — the in-memory filter (mvs.js filterDepthMapsGeometric)
//     holds an unpacked 1 B/px drop mask for every map it judges, all at once, beside
//     the retained maps: 1 B/px × `filterMaps`. The worker passes 0 when the filter is
//     off or runs as its own streamed pass over the saved maps; the default assumes it
//     runs over every retained map. Charged on top of the raster term (already the
//     batch-long upper bound), so the projection still over-counts.
//   • Full method (`planarPrior`, `geomPass`) — the prior's depth + normal planes for the
//     image in flight (16 B/px, again on the GPU), and the geometric pass's cache of
//     `geomCacheMaps` neighbour depth planes (4 B/px each) plus, on the GPU, one depth
//     buffer per source (4 B/px × nSources). The two passes run one after the other;
//     both are charged.
//   • tiles (`tilePx` > 0, depthMap.js kernelOnLevel) — the kernel terms above (the GPU's,
//     the prior's planes, the geometric pass's per-source buffers) count one tile's crop
//     ((tilePx + 2·overlap)², each source's crop as large again) instead of the map, and
//     `tiles` charges the whole-map planes the tiles are written into: depth, cost and
//     octahedral normals (12 B/px) and the next level's seed (4 B/px). A map no larger than one tile
//     runs whole and is charged as untiled.
//   • `wasmPlanes` (depthMap.js planDepthRun, a streamed run past the tab's buffer share):
//     the finished maps' planes live in shared WebAssembly memory, posted to the page
//     uncopied, and the tiled planes in the worker's own (core/bigArray.js), both outside
//     the tab's ArrayBuffer pool. A map being finished holds its tiled planes (12 B/px)
//     beside its shared ones until they are copied over: `wasm` charges that copy.
// Working dims are the maxDim² upper bound (longest side = maxDim, other ≤ it).
// Returns a byte breakdown { store, raster, gpu, filter, method, tiles, wasm, total, pool }:
// `pool` is the part held in ArrayBuffers, all of `total` unless `wasmPlanes`.
export function projectDensePeakBytes({
  nImages,
  maxDim,
  nSources = 6,
  backend = 'wasm',
  grey = null,
  masked = null,
  rasterUses = null,
  retainedMaps = nImages,
  filterMaps = retainedMaps,
  pixels = null,
  planarPrior = false,
  geomPass = false,
  geomCacheMaps = 24,
  tilePx = 0,
  tileOverlap = 0,
  wasmPlanes = false,
}) {
  // Per-image working pixels when the sizes are known (workingPixels); else the
  // maxDim² upper bound, which counts a 2 : 1 frame at twice its size (the KH-9
  // mapping camera's 7.1 GB at High was 3.6 GB of real pixels).
  const px = pixels?.length ? pixels : Array.from({ length: nImages }, () => maxDim * maxDim)
  const largest = px.reduce((m, v) => Math.max(m, v), 0)
  const sum = px.reduce((a, v) => a + v, 0)
  // `count` maps of the largest size, or all of them when every map is held.
  const some = (count) => (count >= px.length ? sum : count * largest)
  const store = 15 * some(retainedMaps) // depth 4 + cost 4 + rgb 3 + normals 4 (octahedral)
  const rasterBytes = depthRasterBytes(px, grey, masked)
  let raster = rasterUses ? peakLiveRasterBytes(rasterBytes, rasterUses) : rasterBytes.reduce((a, b) => a + b, 0)
  let greyMax = 0
  for (let i = 0; i < px.length; i++) if (grey?.[i]) greyMax = Math.max(greyMax, px[i])
  raster += GREY_DECODE_BYTES_PER_PX * greyMax
  const crop = tilePx > 0 ? (tilePx + 2 * tileOverlap) ** 2 : Infinity
  const tiled = largest > crop
  const kernel = tiled ? crop : largest // the pixels one kernel call holds
  const gpu = backend === 'gpu' ? 48 * kernel + nSources * 4 * kernel : 0
  const filter = some(filterMaps)
  const onGpu = backend === 'gpu'
  const method =
    (planarPrior ? (onGpu ? 32 : 16) * kernel : 0) +
    (geomPass ? 4 * largest * geomCacheMaps + (onGpu ? 4 * kernel * nSources : 0) : 0)
  const tiles = tiled ? 16 * largest : 0
  const wasm = wasmPlanes ? 12 * largest : 0
  const total = store + raster + gpu + filter + method + tiles + wasm
  const pool = wasmPlanes ? raster + gpu + filter + method : total
  return { store, raster, gpu, filter, method, tiles, wasm, total, pool }
}

// Working pixels of one image when its long side is brought to ≤ maxDim (the dense
// rasterize rule): width·height scaled, not maxDim². Unknown size ⇒ the square bound.
export function workingPixels(width, height, maxDim) {
  if (!(width > 0 && height > 0)) return maxDim * maxDim
  const s = Math.min(1, maxDim / Math.max(width, height))
  return Math.round(width * s) * Math.round(height * s)
}

// Fusion's voxel accumulator (core/dense/mvs.js createVoxelAccumulator), per merged
// cell: Float64×3 position sums (24) + Uint32×3 colour sums (12) + Float32×3 normal
// sums (12) + Uint32 count (4) + Float64 packed key (8) = 60 B, plus the
// open-addressing index — an Int32 table kept at load ≤ ½, so ≤ 16 B/cell. Fusion
// presizes the accumulator from the measured cell count, so there is no doubling
// slack to charge for. That is 76 B while accumulating. Finishing a slab drops the index
// and writes the cloud's own layout (27 B) beside the sums, which are one memory freed
// as a whole (voxelAccumulator finalizeCloud: wasm memories are few, core/bigArray.js),
// so the peak is 60 + 27 = 87 B a cell.
export const DENSIFY_CELL_BYTES = 87
// The most cells one accumulator may hold. Its largest arrays are the index table, an
// Int32 power of two at least twice the capacity, and the Float64 sums (8 B a cell, as
// large). They stay in the worker (core/bigArray.js localArray): with plain buffers
// only, 2^28 table entries (1 GiB) serve 2^27 cells, and the next size, 2 GiB, is over
// MAX_BUFFER_BYTES; in a 4 GiB wasm memory 2^29 cells; with Memory64 2^30, where the
// table's 2^31 entries are as many as its Int32 probe mask can address.
export const accumulatorCellLimit = (maxArrayBytes = maxLocalArrayBytes()) =>
  2 ** Math.floor(Math.log2(Math.min(maxArrayBytes / 4, 2 ** 31))) / 2

// What the streamed consistency check (fusion.js fuseDepthMapsStreamed) allocates per
// eligible reference pixel (valid depth, past the cost gate, on the step grid, in the
// slab or its halo) beside the map itself: agree (Uint32) 4 + angle (Float64) 8 + the
// depth sum (Float64) 8 and count 1 of Point position 'mean' (charged either way) + the
// two-photo count 1, the eligible index (Int32) and world point (Float64×3) 28, and the
// Int32 list of pixels still open 4.
export const DENSIFY_STREAMED_ELIG_BYTES = 22 + 28 + 4
// The check takes a reference's pixels in one slab in bands of rows of at most this many
// (fusion.js checkBands), so a very large map needs no slabs for them: the largest array,
// the world points (Float64×3), then fits one plain ArrayBuffer (MAX_BUFFER_BYTES / 24,
// ≈ 89 M) where it is not in WebAssembly memory, and the check's buffers are at most
// ~4.8 GB whatever the map.
export const DENSIFY_CHECK_BATCH_PX = Math.floor(MAX_BUFFER_BYTES / 24)

// A depth map's planes per pixel from its meta: depth 4 + cost 4 + rgb 3, and normals
// octahedral (4) or, in a map saved before, Float32 (12).
export const depthPlaneBytesPerPx = (m) => 11 + (m.hasNormals ? (m.normalsOct ? 4 : 12) : 0)

// Bytes the fusion input holds resident. Resident maps (`streamed: false`) are the
// planes themselves, transferred to the worker (×1; residency 2 models a clone).
// Streamed maps are read from disk on demand, one reference at a time: the peak is the
// largest reference's planes plus its check buffers, per eligible pixel
// (DENSIFY_STREAMED_ELIG_BYTES); `eligible(mi)` gives map mi's count in the piece that
// holds most of them (fusionPlan.js planStreamedInput), null or absent: every pixel; at
// most one band's (`batchPx`, DENSIFY_CHECK_BATCH_PX) is held at a time.
// Comparison maps are depth planes in the comparison cache, which the caller charges
// separately (fusion.js adds `cacheBytes`) — no second full map is ever held.
export function densifyInputBytes(
  maps,
  { streamed = false, residency = 1, eligible = null, batchPx = DENSIFY_CHECK_BATCH_PX } = {},
) {
  if (streamed) {
    let peak = 0
    maps.forEach((m, mi) => {
      const px = m.width * m.height
      const elig = Math.min(px, eligible?.(mi) ?? px, batchPx)
      const bytes = px * depthPlaneBytesPerPx(m) + elig * DENSIFY_STREAMED_ELIG_BYTES
      if (bytes > peak) peak = bytes
    })
    return peak
  }
  let bytes = 0
  for (const m of maps) {
    bytes +=
      (m.depth?.byteLength || 0) + (m.cost?.byteLength || 0) + (m.rgb?.byteLength || 0) + (m.normals?.byteLength || 0)
  }
  return bytes * residency
}

// Project the peak resident bytes of a Build-Point-Cloud (Stage B fusion) run, so
// the gate can refuse before the browser OOM-kills the tab. `cells` is MEASURED by
// fusion itself (mvs.js fusionCellEstimateSteps: the distinct merge cells of every
// pixel that passes the cost gate, at the real merge cell, step and region) — an
// upper bound, since the consistency/parallax/grazing/isolated filters only remove.
// It used to be guessed as valid px ÷ 2, which ignored the merge cell, the step and
// the view overlap, so the remedies the refusal suggested could not change it.
// A tiled run (`tileCells` < `cells`, mvs.js planFusionSlabs) holds one slab's
// accumulator at a time, beside the finished slabs already in the cloud's own layout;
// joining the slabs at the end holds the cloud twice.
// `workers` slabs in flight at once (parallel fusion) each hold their own input and
// accumulator.
// Returns { input, accumulator, finished, assemble, total, cells, tileCells, workers }.
export function projectDensifyPeakBytes({ inputBytes, cells, tileCells = cells, workers = 1 }) {
  const t = Math.min(tileCells, cells),
    k = Math.max(1, workers)
  const live = Math.min(cells, k * t)
  const input = k * inputBytes
  const accumulator = live * DENSIFY_CELL_BYTES
  const finished = (cells - live) * DENSIFY_CLOUD_BYTES_PER_CELL
  const assemble = t < cells ? 2 * cells * DENSIFY_CLOUD_BYTES_PER_CELL : 0
  const fusing = input + accumulator + finished
  return { input, accumulator, finished, assemble, total: Math.max(fusing, assemble), cells, tileCells: t, workers: k }
}

// The dense cloud's own arrays per point: Float32 position (12) + Uint8 colour (3) +
// Float32 normal (12) — what a finished slab is converted to.
export const DENSIFY_CLOUD_BYTES_PER_CELL = 27

// The share of a fusion run's peak held in ArrayBuffers, the tab's 16 GiB pool, for the
// same plan as projectDensifyPeakBytes. The inputs are, unless a streamed run reads them
// into wasm memory (`inputInPool: false`, depthFileReader.js `local`); the accumulators
// are not when they are wasm memory (`accumulatorsInPool: false`, core/bigArray.js localArray);
// a cloud's array is not when it passes 2 GiB and shared memory takes it
// (`sharedPastPlain`, shareableArray), and the slabs of a tiled run are not when they are
// in shared memory whatever their size (`slabsShared`, voxelAccumulator finalizeCloud), and
// the joined cloud is not from LOCAL_MIN_BYTES where the page is isolated (`cloudShared`,
// core/dense/cloudParts.js).
// Returns { fusing, assemble, total }.
export function projectDensifyPoolBytes({
  inputBytes,
  cells,
  tileCells = cells,
  workers = 1,
  accumulatorsInPool = true,
  inputInPool = true,
  sharedPastPlain = false,
  slabsShared = false,
  cloudShared = false,
}) {
  const p = projectDensifyPeakBytes({ inputBytes, cells, tileCells, workers })
  const t = p.tileCells
  const plain = (bytes) => (sharedPastPlain && bytes > MAX_BUFFER_BYTES ? 0 : bytes)
  const cloud = (n) =>
    cloudShared && DENSIFY_CLOUD_BYTES_PER_CELL * n >= LOCAL_MIN_BYTES
      ? 0
      : plain(12 * n) + plain(3 * n) + plain(12 * n)
  // Finished slabs are clouds of up to `t` cells each.
  const slab = t < cells && slabsShared ? 0 : cloud(t)
  const finished = t > 0 ? (p.finished / (DENSIFY_CLOUD_BYTES_PER_CELL * t)) * slab : 0
  const fusing = (inputInPool ? p.input : 0) + (accumulatorsInPool ? p.accumulator : 0) + finished
  const assemble = t < cells ? (cells / t) * slab + cloud(cells) : 0
  return { fusing, assemble, total: Math.max(fusing, assemble) }
}

// The largest slab (in cells) that keeps a tiled fusion run within `budget`; 0 when
// no slab size does (the cloud itself, held twice while joining, is over budget).
export function maxFusionTileCells({ inputBytes, cells, budget, workers = 1 }) {
  if (2 * cells * DENSIFY_CLOUD_BYTES_PER_CELL > budget) return 0
  const k = Math.max(1, workers)
  const perTileCell = DENSIFY_CELL_BYTES - DENSIFY_CLOUD_BYTES_PER_CELL
  const t = Math.floor((budget - k * inputBytes - cells * DENSIFY_CLOUD_BYTES_PER_CELL) / (k * perTileCell))
  return Math.max(0, Math.min(cells, t))
}

// The one byte formatter (core/formatBytes.js), re-exported for existing importers.
export { formatBytes }
