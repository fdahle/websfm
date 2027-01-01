// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Stage B's plan: every pre-pass over the depth maps before the consistency pass —
// cost statistics, the auto merge cell, scene bounds, the measured cell estimate —
// the memory preflight and the slab layout (planFusionSlabs), plus fusion's per-pixel
// gates. The plan object fusionPlanSteps returns is structured-cloned to slab workers:
// keep it plain data (objects, arrays, numbers incl. ±Infinity slab edges, typed
// arrays) — no functions or class instances. The slab pass and the runners are fusion.js.

import { DENSE_TUNING } from '../tuning.js'
import { normalizeRegion, regionContains } from '../products/region.js'
import { DENSE_FUSE_DEFAULTS, DENSE_POSITION_AUTO } from '../defaults.user.js'
import {
  projectDensifyPeakBytes,
  projectDensifyPoolBytes,
  densifyInputBytes,
  formatBytes,
  maxFusionTileCells,
  DENSIFY_CLOUD_BYTES_PER_CELL,
  MAX_BUDGET_BYTES,
  accumulatorCellLimit,
  cloudPointLimit,
  depthPlaneBytesPerPx,
  DENSIFY_STREAMED_ELIG_BYTES,
  DENSIFY_CHECK_BATCH_PX,
} from './memBudget.js'
import { unprojectPixel, pixelUnprojector, pixelReach, sliceCorners, sliceMisses, MEAN_REACH } from './denseGeometry.js'
import { cameraCenter } from '../sfm/geometry.js'
import { mix32, clampCellForBounds } from './voxelAccumulator.js'
import { numOpt, boolOpt, DENSE_KNOB_RANGES } from './denseOptions.js'
import { pluralize } from '../textFormat.js'
import { bigArrayCaps, fillArray } from '../bigArray.js'

// The valid-pixel cost distribution across all depth maps: its median (the run
// summary) and p70 (the weak-signal warning: a genuine ZNCC match is ≥ ~0.55, cost
// ≤ 0.45, so a p70 above 0.55 means the whole set matches poorly — bad intrinsics,
// window or working resolution). It does NOT set the fusion gate any more. It used to
// (p70 clamped to [0.30, 0.45]), which by construction dropped ~30 % of the pixels the
// cross-view filter's absolute minNcc floor had already vetted: the fixed default
// (DENSE_FUSE_DEFAULTS.maxCost) raised the ETH3D mean F1 at 2 cm from 52.6 to 58.9 with
// accuracy unchanged on every scene (HANDOVER ▸ B-parity, 2026-10-12).
//
// Costs are **stride-subsampled** into a single Float32Array and sorted once, so
// the whole set can pool tens of millions of pixels without a per-pixel JS-boxed
// array (the double-sort memory hog). `n` is the true valid-pixel count; `median`
// feeds the run summary (replaces the old second full pool + sort in medianOf).
// Returns { n, p70, median }.
const knownValidCounts = (maps) => maps.length > 0 && maps.every((m) => !m.depth && Number.isInteger(m.validPx))

function* fusionCostSteps(maps, { maxSamples = DENSE_TUNING.fuseCostMaxSamples } = {}) {
  // The true valid count → a stride that caps the sample budget. Saved maps record it
  // (validPx, depthCoverage's count of depth > 0); resident ones are scanned for it.
  let totalValid = 0
  if (knownValidCounts(maps)) for (const m of maps) totalValid += m.validPx
  else
    for (let mi = 0; mi < maps.length; mi++) {
      const m = yield { light: mi }
      const { depth } = m
      for (let i = 0; i < depth.length; i++) if (depth[i] > 0) totalValid++
    }
  if (!totalValid) return { n: 0, p70: 0, median: 0 }
  const stride = Math.max(1, Math.floor(totalValid / maxSamples))
  const samples = new Float32Array(Math.ceil(totalValid / stride) + 1)
  let s = 0,
    vi = 0
  for (let mi = 0; mi < maps.length; mi++) {
    const m = yield { light: mi }
    const { depth, cost } = m
    for (let i = 0; i < depth.length; i++) {
      if (depth[i] > 0) {
        if (vi % stride === 0 && s < samples.length) samples[s++] = cost[i]
        vi++
      }
    }
  }
  const arr = samples.subarray(0, s)
  arr.sort() // TypedArray.sort is numeric ascending
  const at = (q) => arr[Math.min(s - 1, Math.max(0, Math.round(q * (s - 1))))]
  return { n: totalValid, p70: at(0.7), median: at(0.5) }
}

// ── The map-request protocol (fusion's generators ↔ their runners) ─────────────
// Every Stage B pass is a generator, so one body serves resident and streamed maps:
//   • yield mi (a number)  ⇒ the runner sends back map `mi` ({ width, height, K, R, t,
//     depth, cost, rgb?, normals? }). runWithMaps answers from a resident array;
//     fusion.js fuseDepthMapsStreamed answers with `await loadMap(mi)`.
//   • yield { light: mi }  ⇒ the same map, of which only { width, height, K, R, t, depth,
//     cost } will be read (every pre-pass here). A streamed runner may load just those
//     (hooks.loadLight): at High a map's colour and normals are 2/3 of its bytes, and
//     the pre-passes read every map five times.
//   • yield a check request (an object; only fusion.js fusionSlabSteps, only when
//     hooks.streaming) { mi, m, minViews, minTriAngleDeg, maxCost, depthTolRel,
//     consistencyPx, step, slab, box, rows, band, bands, slabIndex, slabCount,
//     plan: { visits, corners, views, bands } }
//     ⇒ the streamed runner runs the consistency check for reference `mi`'s pixels in
//     rows [rows[0], rows[1]) (null: all) and sends back { agree, angle, seen, dsum,
//     nsum }, one entry per such pixel. The runner plans its comparison cache from `plan`
//     when slabIndex changes and then consumes that plan in order, so a slab must issue
//     exactly plan.bands[k] requests (bands 0, 1, …: fusion.js checkBands) per map of
//     plan.visits, in visits order (its nextUse positions are visits × bands × each
//     reference's cull).
// The generator's return value is the pass's result.
export function runWithMaps(iterator, maps) {
  let step = iterator.next()
  while (!step.done) step = iterator.next(maps[typeof step.value === 'number' ? step.value : step.value.light])
  return step.value
}
export function fusionCostStats(maps, options = {}) {
  return runWithMaps(fusionCostSteps(maps, options), maps)
}

// Auto voxel size for the spatial merge: the median ground-sample-distance across
// maps (median valid depth / fx = the world-space span of one pixel). One cell ≈ one
// pixel footprint, so cross-view overlap dedupes without discarding real resolution.
// Per map here (the bounds pass calls it, so it costs no read of its own), the median
// of the per-map values in mergeCellOf. Quickselect on a reused Float32Array: boxing
// every valid depth into a JS array and sorting it took ~0.5 s a map, three of quarry's
// four silent planning minutes. Same element of rank ⌊n/2⌋, so the same cell.
function mapGsd(m, scratch) {
  const { depth } = m
  const fx = m.K?.fx || 0
  if (!(fx > 0)) return null
  if (scratch.buf.length < depth.length) scratch.buf = new Float32Array(depth.length)
  const ds = scratch.buf
  let n = 0
  for (let i = 0; i < depth.length; i++) if (depth[i] > 0) ds[n++] = depth[i]
  if (!n) return null
  return selectRank(ds, n, n >> 1) / fx
}
function mergeCellOf(gsds) {
  if (!gsds.length) return 0
  gsds.sort((a, b) => a - b)
  return gsds[gsds.length >> 1]
}

// The value of rank k (0-based, ascending) among a[0..n): Hoare-partition quickselect,
// reorders a in place.
function selectRank(a, n, k) {
  let lo = 0,
    hi = n - 1
  while (hi > lo) {
    const pivot = a[(lo + hi) >> 1]
    let i = lo,
      j = hi
    while (i <= j) {
      while (a[i] < pivot) i++
      while (a[j] > pivot) j--
      if (i <= j) {
        const t = a[i]
        a[i] = a[j]
        a[j] = t
        i++
        j--
      }
    }
    if (k <= j) hi = j
    else if (k >= i) lo = i
    else break
  }
  return a[k]
}

// Measured fusion size: the distinct merge cells of every pixel fusion could keep —
// valid depth, cost ≤ maxCost, on the `step` grid, inside the region — at the real
// merge cell. An upper bound on the fused cloud (the consistency, parallax, grazing
// and isolated-cell filters only remove), measured instead of guessed from the pixel
// count: with a merge cell of one ground pixel, a surface seen by k views collapses
// ~k pixels into a cell, and that overlap is what a pixel-count guess cannot see.
// Distinct counting by hash sampling: a cell is tracked only while its hash's low
// `level` bits are zero, and the level rises whenever more than `sampleCap` cells
// are tracked, so memory stays bounded and the estimate is exact for small scenes
// (level 0) and within ~1/√sampleCap otherwise. Cells are identified by two
// independent hashes (53 bits), never by coordinates. Same origin-anchored cells as
// createVoxelAccumulator, so the count is the accumulator's.
// It also records what tiled fusion plans from (`tile` = { axis }): the distinct
// cells per cell index along the tile axis (`hist`, a Map over the sampled cells, so
// at most sampleCap entries), and per map the cell range
// along that axis of every pixel past the cost gate (`mapLo`/`mapHi`, ±∞ when none),
// region or not — a tile visits exactly the maps whose range reaches it. With `reach`
// (Point position "mean", pixelReach's k) the range is of every pixel's reach, the cells
// its point may move to, and `mapReach` the map's largest reach in cells.
// With `withCorners` it also keeps each map's depth-slice corners (`corners`, the
// frustum the streamed consistency check culls with), so the streamed runner knows
// every reference's comparison list before the pass starts.
function* fusionCellEstimateSteps(maps, refs, params) {
  const est = cellEstimator(refs, params)
  for (let r = 0; r < refs.length; r++) est.add(r, yield { light: refs[r], pass: 'estimate' })
  return est.part()
}
// The same at several merge cells (`cells`: [{ cell, reach }]) in one read of each map: a
// part per cell. What a plan over budget measures its coarser cells with.
function* fusionCellLadderSteps(maps, refs, { cells, ...params }) {
  const ests = cells.map((c) => cellEstimator(refs, { ...params, ...c }))
  for (let r = 0; r < refs.length; r++) {
    const m = yield { light: refs[r], pass: 'coarserCells' }
    for (const est of ests) est.add(r, m)
  }
  return ests.map((est) => est.part())
}
function cellEstimator(refs, { cell, step, maxCost, region, sampleCap, tile = null, withCorners = false, reach = 0 }) {
  const inv = 1 / cell
  let level = 0,
    mask = 0,
    candidates = 0
  const seen = new Map() // sampled cell hash → its cell index along the tile axis
  const k = tile ? 'xyz'[tile.axis] : null
  const mapLo = fillArray(new Float64Array(refs.length), Infinity),
    mapHi = fillArray(new Float64Array(refs.length), -Infinity),
    mapReach = new Float64Array(refs.length)
  const corners = withCorners ? new Array(refs.length).fill(null) : null
  // Per map, its pixels past the gates by cell index along the tile axis, in bins of
  // ELIG_BIN cells: what a streamed slab's check holds for it (planStreamedInput).
  const mapBins = k ? [] : null
  // Map `refs[r]`'s pixels.
  const add = (r, m) => {
    const { width: w, height: h, depth, cost } = m
    const unproject = pixelUnprojector(m),
      P = { x: 0, y: 0, z: 0 }
    const bins = k ? new Map() : null
    const reachOf = k ? pixelReach(m, reach) : null
    let lo = Infinity,
      hi = -Infinity,
      far = 0
    for (let v = 0; v < h; v += step) {
      for (let u = 0; u < w; u += step) {
        const idx = v * w + u,
          d = depth[idx]
        if (!(d > 0) || cost[idx] > maxCost) continue
        unproject(u, v, d, P)
        const ia = k ? Math.floor(P[k] * inv) : 0
        const r = reachOf ? reachOf(u, v, d) : 0
        if (ia - r < lo) lo = ia - r
        if (ia + r > hi) hi = ia + r
        if (r > far) far = r
        if (bins) {
          const b = Math.floor(ia / ELIG_BIN)
          bins.set(b, (bins.get(b) ?? 0) + 1)
        }
        if (region && !regionContains(region, P.x, P.y, P.z)) continue
        candidates++
        const ix = Math.floor(P.x * inv) | 0,
          iy = Math.floor(P.y * inv) | 0,
          iz = Math.floor(P.z * inv) | 0
        const h1 = mix32(mix32(mix32(ix) ^ iy) ^ iz)
        if ((h1 & mask) !== 0) continue
        const h2 = mix32(mix32(mix32(iz ^ 0x5bd1e995) ^ ix) ^ iy) & 0x1fffff
        const key = h1 * 2097152 + h2
        if (!seen.has(key)) seen.set(key, ia)
        if (seen.size > sampleCap) {
          level++
          mask = (2 ** level - 1) | 0
          for (const sk of seen.keys()) if ((Math.floor(sk / 2097152) & mask) !== 0) seen.delete(sk)
        }
      }
    }
    mapLo[r] = lo
    mapHi[r] = hi
    mapReach[r] = far
    if (bins) mapBins.push(Float64Array.from([...bins].flat()))
    if (corners) corners[r] = sliceCorners(m, 0, w, 0, h)
  }
  const part = () => ({
    refs: Int32Array.from(refs),
    mapBins,
    candidates,
    level,
    keys: Float64Array.from(seen.keys()),
    ias: Float64Array.from(seen.values()),
    mapLo,
    mapHi,
    mapReach,
    corners,
  })
  return { add, part }
}

// The estimate of all maps from the parts of fusionCellEstimateSteps (each over some of
// them, in any split). A cell is in a part's sample when its hash passes that part's
// level; the whole pass's sample is every observed cell passing the lowest level at
// which the sample fits `sampleCap` — which level that is does not depend on the order
// the cells came in (a level is left as soon as its sample passes the cap, and the
// sample only grows within a level). So: the parts' samples at the highest part level,
// raised until they fit, is the single pass's sample, and so are its cells and hist.
export function mergeCellEstimates(parts, nMaps, { sampleCap, tile = null, withCorners = false }) {
  let level = 0,
    candidates = 0
  for (const p of parts) {
    level = Math.max(level, p.level)
    candidates += p.candidates
  }
  let mask = (2 ** level - 1) | 0
  const seen = new Map()
  for (const p of parts)
    for (let i = 0; i < p.keys.length; i++)
      if ((Math.floor(p.keys[i] / 2097152) & mask) === 0) seen.set(p.keys[i], p.ias[i])
  while (seen.size > sampleCap) {
    level++
    mask = (2 ** level - 1) | 0
    for (const sk of seen.keys()) if ((Math.floor(sk / 2097152) & mask) !== 0) seen.delete(sk)
  }
  const mapLo = fillArray(new Float64Array(nMaps), Infinity),
    mapHi = fillArray(new Float64Array(nMaps), -Infinity),
    mapReach = new Float64Array(nMaps)
  const corners = withCorners ? new Array(nMaps).fill(null) : null
  const mapBins = tile ? new Array(nMaps).fill(null) : null
  for (const p of parts)
    p.refs.forEach((mi, r) => {
      mapLo[mi] = p.mapLo[r]
      mapHi[mi] = p.mapHi[r]
      mapReach[mi] = p.mapReach?.[r] ?? 0
      if (corners) corners[mi] = p.corners[r]
      if (mapBins && p.mapBins) mapBins[mi] = p.mapBins[r]
    })
  const cells = Math.min(candidates, Math.ceil(seen.size * 2 ** level))
  let hist = null
  if (tile) {
    hist = new Map()
    for (const ia of seen.values()) hist.set(ia, (hist.get(ia) ?? 0) + 2 ** level)
  }
  return { cells, candidates, level, sampled: seen.size, hist, mapLo, mapHi, mapReach, corners, mapBins }
}

// Cells along the tile axis per bin of the estimate's per-map pixel counts.
const ELIG_BIN = 16

// A streamed fusion run's input bytes for a slab plan (memBudget.js densifyInputBytes
// with each reference's eligible pixels as the plan gives them): per reference, its
// planes plus the check's buffers for its pixels in the slab (and halo) holding most of
// them, the largest over the maps. `slabs` null: one piece, every pixel past the gates;
// a map without counts is charged whole. Bins straddling a slab edge count whole, so
// this over- rather than under-counts. `mapReach` (per map, cells): how far beyond the
// halo a map's pixels may be checked for a slab (Point position "mean"). The check holds
// one band of at most `batchPx` of them at a time (fusion.js checkBands).
export function planStreamedInput(maps, mapBins, slabs, halo = 0, mapReach = null, batchPx = DENSIFY_CHECK_BATCH_PX) {
  return densifyInputBytes(maps, {
    streamed: true,
    batchPx,
    eligible: (mi) => {
      const flat = mapBins?.[mi]
      if (!flat) return null
      let most = 0
      const reach = halo + (mapReach?.[mi] ?? 0)
      for (const s of slabs ?? [{ lo: -Infinity, hi: Infinity }]) most = Math.max(most, eligibleIn(flat, s, reach))
      return most
    },
  })
}
// Map pixels the estimate's bins put in slab `s` or within `reach` cells of it.
function eligibleIn(flat, s, reach) {
  const a = Math.floor((s.lo - reach) / ELIG_BIN),
    b = Math.floor((s.hi - 1 + reach) / ELIG_BIN)
  let n = 0
  for (let i = 0; i < flat.length; i += 2) if (flat[i] >= a && flat[i] <= b) n += flat[i + 1]
  return n
}

// A tiled streamed run's input per worker when each slab reads only its box of a
// reference (fusion.js, depthFileReader.js cropMapPlanes): per slab and map, the box's
// planes plus the check's buffers for its pixels in the slab, the largest over all.
// The comparison cache is the caller's to add. Pure.
export function boxedStreamedInput(
  maps,
  slabBoxes,
  mapBins,
  slabs,
  halo = 0,
  mapReach = null,
  batchPx = DENSIFY_CHECK_BATCH_PX,
) {
  let peak = 0
  slabs.forEach((s, ti) =>
    maps.forEach((m, mi) => {
      const b = slabBoxes[ti]?.[mi]
      if (!b) return
      const px = (b[1] - b[0] + 1) * (b[3] - b[2] + 1)
      const flat = mapBins?.[mi]
      const elig = Math.min(batchPx, flat ? Math.min(px, eligibleIn(flat, s, halo + (mapReach?.[mi] ?? 0))) : px)
      peak = Math.max(peak, px * depthPlaneBytesPerPx(m) + elig * DENSIFY_STREAMED_ELIG_BYTES)
    }),
  )
  return peak
}

// boxedStreamedInput before the outlines pass has measured the boxes: each map's box in a
// slab guessed as the share of its pixels past the gates that the estimate's bins put in
// the slab (and its halo and reach), of the whole map, as a band across it. Right where
// the slab axis runs along a map's rows or columns, short where it runs across them at an
// angle (a band's box is larger than the band): only a guess to plan from, which the
// outlines pass then measures. Pure.
export function guessedBoxedInput(maps, mapBins, slabs, halo = 0, mapReach = null, batchPx = DENSIFY_CHECK_BATCH_PX) {
  let peak = 0
  maps.forEach((m, mi) => {
    const px = m.width * m.height
    const flat = mapBins?.[mi]
    let all = 0
    if (flat) for (let i = 1; i < flat.length; i += 2) all += flat[i]
    for (const s of slabs) {
      const inS = flat ? eligibleIn(flat, s, halo + (mapReach?.[mi] ?? 0)) : px
      if (!inS) continue
      const box = flat && all ? Math.min(px, Math.ceil((px * inS) / all)) : px
      peak = Math.max(peak, box * depthPlaneBytesPerPx(m) + Math.min(batchPx, inS) * DENSIFY_STREAMED_ELIG_BYTES)
    }
  })
  return peak
}

// About how many bytes a slab plan reads from the saved maps: per slab, each map it visits
// (one whose pixels may land in the slab or its halo, `mapLo`/`mapHi` from the estimate)
// read as a reference, whole or, with `boxes`, its box, and compared with as many of the
// other visiting maps as `maxViews` allows (0: all), a whole depth plane each, cache hits
// left out. Every slab that a map spans reads it again: a plan of many thin slabs over a
// few large maps reads each of them once per slab. Pure.
export function planReadBytes(maps, mapLo, mapHi, slabs, halo = 0, { boxes = null, maxViews = 0 } = {}) {
  let total = 0
  slabs.forEach((s, ti) => {
    const vis = []
    for (let mi = 0; mi < maps.length; mi++)
      if (mapLo[mi] <= mapHi[mi] && mapHi[mi] >= s.lo - halo && mapLo[mi] < s.hi + halo) vis.push(mi)
    if (!vis.length) return
    const planes = vis.reduce((a, mi) => a + 4 * maps[mi].width * maps[mi].height, 0)
    const views = maxViews > 0 ? Math.min(vis.length - 1, maxViews) : vis.length - 1
    for (const mi of vis) {
      const m = maps[mi]
      const b = boxes?.[ti]?.[mi]
      const px = b ? (b[1] - b[0] + 1) * (b[3] - b[2] + 1) : m.width * m.height
      total += px * depthPlaneBytesPerPx(m)
      if (views > 0) total += (views * (planes - 4 * m.width * m.height)) / (vis.length - 1)
    }
  })
  return total
}

// The cost samples and the scene-bounds grid of `refs`, in one read of each map (the
// plan's first pass). Cost: every valid pixel whose index among all maps' valid pixels
// (from `starts[mi]`, the valid pixels of the maps before mi) is a multiple of
// `stride`. Bounds: the coarse grid's min / max, and the map's GSD when `gsd`.
function* fusionCostBoundsSteps(maps, refs, { stride, starts, bboxStride, gsd }) {
  const out = refs.map(() => null)
  const scratch = { buf: new Float32Array(0) }
  for (let r = 0; r < refs.length; r++) {
    const mi = refs[r]
    const m = yield { light: mi, pass: 'costBounds' }
    const { width: w, height: h, depth, cost } = m
    let samples = null,
      valid = 0
    if (stride > 0) {
      const v0 = starts[mi]
      const buf = new Float32Array(Math.ceil((starts[mi + 1] - v0) / stride) + 1)
      let s = 0
      for (let i = 0; i < depth.length; i++) {
        if (depth[i] > 0) {
          if ((v0 + valid) % stride === 0 && s < buf.length) buf[s++] = cost[i]
          valid++
        }
      }
      samples = buf.slice(0, s)
    }
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
    const unproject = pixelUnprojector(m),
      P = { x: 0, y: 0, z: 0 }
    for (let v = 0; v < h; v += bboxStride) {
      for (let u = 0; u < w; u += bboxStride) {
        const d = depth[v * w + u]
        if (!(d > 0)) continue
        unproject(u, v, d, P)
        if (P.x < b[0]) b[0] = P.x
        if (P.x > b[3]) b[3] = P.x
        if (P.y < b[1]) b[1] = P.y
        if (P.y > b[4]) b[4] = P.y
        if (P.z < b[2]) b[2] = P.z
        if (P.z > b[5]) b[5] = P.z
      }
    }
    out[r] = { samples, valid, bounds: b, gsd: gsd ? mapGsd(m, scratch) : null }
  }
  return { refs: Int32Array.from(refs), maps: out }
}

// Each slab's frustum corners of `refs` over just the pixels that land in it (+ halo, + the
// pixel's reach with Point position "mean"), and
// the pixel box they span: [per ref: [per slab: { corners, box: [u0, u1, v0, v1] } | null]
// | null (no pixel past the gate)]. Every pixel of the slab lies in its box, so the fusion
// pass and the streamed check walk only that box (fusion.js).
function* fusionSlabOutlineSteps(maps, refs, { slabs, halo, reach = 0, step, maxCost, cell, axis, mapLo, mapHi }) {
  const inv = 1 / cell,
    k = 'xyz'[axis]
  const out = refs.map(() => null)
  for (let r = 0; r < refs.length; r++) {
    const mi = refs[r]
    const ranged = mapLo[mi] <= mapHi[mi]
    const m = yield { light: mi, pass: 'outlines' }
    const { width: w, height: h, depth, cost } = m
    const unproject = pixelUnprojector(m),
      P = { x: 0, y: 0, z: 0 }
    const reachOf = pixelReach(m, reach)
    const box = slabs.map(() => [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity]) // u0 u1 v0 v1 d0 d1
    // The pixels of the step grid the first two gates drop, as a map's first slab visit
    // counts them (fusion.js fusionSlabSteps): a slab that reads only its box adds these.
    let noDepth = 0,
      highCost = 0
    for (let v = 0; v < h; v += step) {
      for (let u = 0; u < w; u += step) {
        const idx = v * w + u,
          d = depth[idx]
        if (!(d > 0)) {
          noDepth++
          continue
        }
        if (cost[idx] > maxCost) {
          highCost++
          continue
        }
        if (!ranged) continue
        const ca = Math.floor(unproject(u, v, d, P)[k] * inv)
        const hr = halo + (reachOf ? reachOf(u, v, d) : 0)
        // Slabs are sorted and contiguous: the first whose far edge (+ halo) is past ca,
        // then on while their near edge (− halo) is not.
        let a = 0,
          z = slabs.length
        while (a < z) {
          const mid = (a + z) >> 1
          if (slabs[mid].hi + hr <= ca) a = mid + 1
          else z = mid
        }
        for (let ti = a; ti < slabs.length && slabs[ti].lo - hr <= ca; ti++) {
          if (ca < slabs[ti].lo - hr || ca >= slabs[ti].hi + hr) continue
          const bx = box[ti]
          if (u < bx[0]) bx[0] = u
          if (u > bx[1]) bx[1] = u
          if (v < bx[2]) bx[2] = v
          if (v > bx[3]) bx[3] = v
          if (d < bx[4]) bx[4] = d
          if (d > bx[5]) bx[5] = d
        }
      }
    }
    const slabsOut = box.map((bx) => {
      if (!(bx[5] > 0)) return null
      const cs = []
      for (const d of [bx[4], bx[5]])
        for (const u of [bx[0], bx[1]]) for (const v of [bx[2], bx[3]]) cs.push(unprojectPixel(m, u, v, d))
      return { corners: cs, box: [bx[0], bx[1], bx[2], bx[3]] }
    })
    out[r] = { slabs: slabsOut, gates: { noDepth, highCost } }
  }
  return { refs: Int32Array.from(refs), maps: out }
}

// One pre-pass over `refs` (a share of the maps, in order), for a worker of a split
// plan (workers/ops/dense.js `mode: 'prepass'`); the plan merges the shares in map
// order. `kind`: 'costBounds' | 'estimate' | 'coarserCells' | 'outlines', with that pass's
// parameters.
export function* fusionPrepassSteps(maps, refs, kind, params) {
  if (kind === 'costBounds') return yield* fusionCostBoundsSteps(maps, refs, params)
  if (kind === 'estimate') return yield* fusionCellEstimateSteps(maps, refs, params)
  if (kind === 'coarserCells') return yield* fusionCellLadderSteps(maps, refs, params)
  if (kind === 'outlines') return yield* fusionSlabOutlineSteps(maps, refs, params)
  throw new Error(`fusion pre-pass: unknown kind ${kind}`)
}

// The views each map's consistency check may use when there are more overlapping maps
// than `maxViews` (DENSE_TUNING.fuseMaxViews): of the maps whose frustum reaches its
// depth slice (`corners`, the cull both fusion runners apply), the nearest cameras
// whose baseline gives `minTriAngleDeg` at the slice's mean depth first, then the
// nearest of the rest. A pixel is settled by its nearest few agreeing views, but one
// that fails was compared with every overlapping map: on 58 film maps at High (~50
// each, 108 MB a plane) that was 2,380 plane reads, 17 of fusion's 22 min. Per map an
// Int32Array of view indices, or null where the cap does not bite. Pure.
export function fusionViews(maps, corners, { maxViews, minTriAngleDeg = 0, rad = 0 }) {
  const centres = maps.map((m) => cameraCenter(m))
  return maps.map((_, mi) => {
    const cs = corners[mi]
    if (!cs) return new Int32Array(0)
    const c = centres[mi]
    const d2 = (ci) => (centres[ci][0] - c[0]) ** 2 + (centres[ci][1] - c[1]) ** 2 + (centres[ci][2] - c[2]) ** 2
    const cand = []
    for (let ci = 0; ci < maps.length; ci++) if (ci !== mi && !sliceMisses(cs, maps[ci], rad + 1)) cand.push(ci)
    if (cand.length <= maxViews) return null
    cand.sort((a, b) => d2(a) - d2(b) || a - b)
    const depth = cs.reduce((acc, P) => acc + Math.hypot(P.x - c[0], P.y - c[1], P.z - c[2]), 0) / cs.length
    const minBase = minTriAngleDeg > 0 ? 2 * depth * Math.tan((minTriAngleDeg * Math.PI) / 360) : 0
    const wide = cand.filter((ci) => Math.sqrt(d2(ci)) >= minBase),
      narrow = cand.filter((ci) => Math.sqrt(d2(ci)) < minBase)
    return Int32Array.from([...wide, ...narrow].slice(0, maxViews))
  })
}

// Slabs along the tile axis. `hist` maps a cell index along the axis to its estimated
// cell count. Edges are integer cell indices, so a merge cell belongs to exactly one
// slab, [lo, hi), and the outer slabs reach ±∞. A slab's accumulator also holds the
// cells within `halo` cell indices of its edges (fusionSteps), so a slab ends before
// its own cells and its halo's would pass `cap` (one cell index over the cap stays one
// slab). Each slab gives `cells`, its own (the cloud's share), and `accCells`, with
// its halo (the accumulator's).
export function planFusionSlabs(hist, cap, halo = 0) {
  const idx = [...hist.keys()].sort((a, b) => a - b)
  const n = idx.length
  const prefix = new Float64Array(n + 1)
  for (let k = 0; k < n; k++) prefix[k + 1] = prefix[k] + hist.get(idx[k])
  // Cells at cell indices in [lo, hi).
  const below = (x) => {
    let a = 0,
      b = n
    while (a < b) {
      const m = (a + b) >> 1
      if (idx[m] < x) a = m + 1
      else b = m
    }
    return a
  }
  const cellsIn = (lo, hi) => prefix[below(hi)] - prefix[below(lo)]
  const slab = (lo, hi) => ({ lo, hi, cells: cellsIn(lo, hi), accCells: cellsIn(lo - halo, hi + halo) })
  const slabs = []
  let start = -Infinity,
    first = 0
  for (let k = 0; k < n; k++) {
    // Taking idx[k] in, the slab would end at the next cell index (or reach +∞).
    const end = k + 1 < n ? idx[k + 1] : Infinity
    if (k > first && cellsIn(start - halo, end + halo) > cap) {
      slabs.push(slab(start, idx[k]))
      start = idx[k]
      first = k
    }
  }
  slabs.push(slab(start, Infinity))
  return slabs
}

/**
 * Slabs for `workers` workers running whole slabs at once: the fewest that keep every
 * accumulator within `cap` (planFusionSlabs), their count rounded up to a whole number of
 * rounds, and the smallest cap that still gives no more than that many, so the cells are
 * spread evenly and no worker is left with one large slab while the others wait.
 */
export function balancedFusionSlabs(hist, cap, halo = 0, workers = 1) {
  const fewest = planFusionSlabs(hist, cap, halo)
  const k = Math.max(1, workers)
  const count = Math.ceil(fewest.length / k) * k
  let total = 0
  for (const c of hist.values()) total += c
  let lo = Math.max(1, Math.floor(total / count)),
    hi = cap
  if (!(lo < hi)) return fewest
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (planFusionSlabs(hist, mid, halo).length <= count) hi = mid
    else lo = mid + 1
  }
  return planFusionSlabs(hist, lo, halo)
}

// Where a kept point sits ('mean' | 'own'): an explicit choice wins; 'auto', blank or
// unknown follows the project's scene type (DENSE_POSITION_AUTO, aerial when unknown).
export function resolveFusePosition(position, sceneType) {
  if (position === 'mean' || position === 'own') return position
  return DENSE_POSITION_AUTO[sceneType] ?? DENSE_POSITION_AUTO.aerial
}

// Fusion's per-pixel gates, read through the engine-boundary checks (numOpt): a blank,
// non-finite or out-of-range value takes its DENSE_FUSE_DEFAULTS / tuning value, and
// `step` is an integer ≥ 1 — the slab loops advance by it.
export function fusionGates(opts = {}) {
  // depthTolRel/step are user-facing (DENSE_FUSE_DEFAULTS); consistencyPx is internal (tuning.js).
  const consistencyPx = numOpt(opts.consistencyPx, DENSE_TUNING.consistencyPx, DENSE_KNOB_RANGES.consistencyPx)
  const depthTolRel = numOpt(opts.depthTolRel, DENSE_FUSE_DEFAULTS.depthTolPct / 100, { positive: true, max: 1 })
  const step = numOpt(opts.step, DENSE_FUSE_DEFAULTS.step, { int: true, min: 1, max: 1024 })
  // WS4 geometric filters (0 disables each).
  const minTriAngleDeg = numOpt(opts.minTriAngleDeg, DENSE_FUSE_DEFAULTS.minTriAngleDeg, { min: 0, max: 90 })
  const maxIncidenceDeg = numOpt(opts.maxIncidenceDeg, DENSE_FUSE_DEFAULTS.maxIncidenceDeg, { min: 0, max: 180 })
  const removeIsolated = boolOpt(opts.removeIsolated, DENSE_FUSE_DEFAULTS.removeIsolated)
  // The lone-point test after fusion (tuning.js; Debug ▸ Flags ▸ Dense Cloud sets them in the run's settings).
  const isolated = {
    radius: numOpt(opts.isolatedRadius, DENSE_TUNING.isolatedRadius, DENSE_KNOB_RANGES.isolatedRadius),
    minNeighbors: numOpt(
      opts.isolatedMinNeighbors,
      DENSE_TUNING.isolatedMinNeighbors,
      DENSE_KNOB_RANGES.isolatedMinNeighbors,
    ),
    maxSupport: numOpt(opts.isolatedMaxSupport, DENSE_TUNING.isolatedMaxSupport, DENSE_KNOB_RANGES.isolatedMaxSupport),
  }
  // cos of the incidence gate; ≤0 or ≥90 ⇒ disabled (cosInc ≥ 0 always passes).
  const incidenceOn = maxIncidenceDeg > 0 && maxIncidenceDeg < 90
  const cosIncGate = incidenceOn ? Math.cos((maxIncidenceDeg * Math.PI) / 180) : -1
  const meanPosition = resolveFusePosition(opts.position, opts.sceneType) === 'mean'
  return {
    consistencyPx,
    depthTolRel,
    step,
    minTriAngleDeg,
    maxIncidenceDeg,
    removeIsolated,
    isolated,
    incidenceOn,
    cosIncGate,
    meanPosition,
  }
}

// The pre-passes read every map once per pass (cost count, cost samples, bounds, cell
// estimate and, tiled + streamed, the slab outlines) and log nothing in between: on
// quarry's 347 saved maps that was minutes of a bar with no news. `hooks.onPlanProgress
// (done, total, label, fraction)` hears each read: done/total within the current pass,
// fraction over the whole plan (the last pass is only planned when streaming, so an
// untiled plan ends with a short jump; a plan over budget adds the coarser cells' pass, and
// the fraction waits where it was until that one is past it).
// The plan's share of a fusion progress bar: on quarry (347 saved maps) the pre-passes
// are roughly a quarter of Stage B once the merge-cell pass stopped sorting boxed depths.
export const FUSION_PLAN_SHARE = 0.25
const PLAN_PASS_LABELS = {
  count: 'counting valid pixels',
  costBounds: 'cost statistics and scene bounds',
  estimate: 'measuring the cloud size',
  coarserCells: 'measuring the cloud at coarser cells',
  outlines: 'slab outlines',
}
export function* fusionPlanSteps(maps, opts, onLog, hooks = {}) {
  const report = hooks.onPlanProgress,
    n = maps.length
  const steps = planSteps(maps, opts, onLog, hooks)
  if (!report || !n) return yield* steps
  // Each map read names its pass; a pass split over the pool is one batch request, whose
  // runner reports its own progress.
  const order = [...(knownValidCounts(maps) ? [] : ['count']), 'costBounds', 'estimate']
  if (hooks.streaming) order.push('outlines')
  let pass = null,
    done = 0,
    shown = 0,
    r = steps.next()
  const at = (f) => (shown = Math.max(shown, f))
  while (!r.done) {
    const q = r.value
    const kind = q?.batch ?? q?.pass
    if (kind) {
      if (kind !== pass) {
        pass = kind
        done = 0
        if (!order.includes(kind)) order.splice(order.indexOf('estimate') + 1, 0, kind)
      }
      const k = Math.max(0, order.indexOf(kind))
      const label = `Planning fusion (${k + 1}/${order.length}): ${PLAN_PASS_LABELS[kind]}`
      if (q.batch) report(0, n, label, at(k / order.length))
      else {
        done++
        report(done, n, label, at(Math.min(0.99, (k + done / n) / order.length)))
      }
    }
    r = steps.next(yield q)
  }
  return r.value
}

// The plan's first pass: what it knows of the scene whatever the merge cell and the step.
function* sceneSteps(maps, { prepass, perMap, bboxStride, withGsd }) {
  // Cost samples (sampled, one sort: the summary median and the weak-signal check) and
  // the scene bounds, in one read of each map. The samples are every valid pixel whose
  // index among all maps' valid pixels is a multiple of the stride, the stride capping
  // them at DENSE_TUNING.fuseCostMaxSamples; saved maps record their valid counts
  // (validPx), resident ones are counted first.
  // Scene bounds from a coarse valid-depth grid (fuseBboxStride-th row/col of each
  // map) — enough to size the voxel-key packing without a full unprojection pass.
  // The same read gives each map's GSD when the merge cell is automatic (mapGsd).
  const counts = []
  if (knownValidCounts(maps)) for (const m of maps) counts.push(m.validPx)
  else
    for (let mi = 0; mi < maps.length; mi++) {
      const { depth } = yield { light: mi, pass: 'count' }
      let c = 0
      for (let i = 0; i < depth.length; i++) if (depth[i] > 0) c++
      counts.push(c)
    }
  const startsOf = (cs) => {
    const st = [0]
    for (const c of cs) st.push(st[st.length - 1] + c)
    return st
  }
  let starts = startsOf(counts)
  const totalValid = starts[maps.length]
  const stride = totalValid ? Math.max(1, Math.floor(totalValid / DENSE_TUNING.fuseCostMaxSamples)) : 0
  const abParams = { stride, bboxStride, gsd: withGsd }
  let ab = perMap(yield* prepass('costBounds', { ...abParams, starts }))
  // A recorded count that is not the map's own (a map rewritten since) moves every later
  // sample: sample again from the counts the read found, as one pass over the actual
  // pixels would have.
  if (stride && ab.some((x, mi) => x.valid !== counts[mi])) {
    starts = startsOf(ab.map((x) => x.valid))
    ab = perMap(yield* prepass('costBounds', { ...abParams, starts }))
  }
  // The counts the read found (the recorded ones may be stale, above), and none sampled
  // when the maps hold no valid pixel after all: zero statistics, never a median of nothing.
  const readValid = ab.reduce((n, x) => n + x.valid, 0)
  const sampled = ab.reduce((n, x) => n + x.samples.length, 0)
  let costStats = { n: 0, p70: 0, median: 0 }
  if (stride && readValid && sampled) {
    const cap = Math.ceil(readValid / stride) + 1
    const arr = new Float32Array(Math.min(cap, sampled))
    let o = 0
    for (const x of ab) {
      const take = Math.min(x.samples.length, arr.length - o)
      arr.set(x.samples.subarray(0, take), o)
      o += take
    }
    arr.sort() // TypedArray.sort is numeric ascending
    const n = arr.length
    const at = (q) => arr[Math.min(n - 1, Math.max(0, Math.round(q * (n - 1))))]
    costStats = { n: readValid, p70: at(0.7), median: at(0.5) }
  }

  const gsds = withGsd ? [] : null
  const bounds = { minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity }
  for (const { bounds: b, gsd } of ab) {
    if (gsds && gsd != null) gsds.push(gsd)
    if (b[0] < bounds.minX) bounds.minX = b[0]
    if (b[1] < bounds.minY) bounds.minY = b[1]
    if (b[2] < bounds.minZ) bounds.minZ = b[2]
    if (b[3] > bounds.maxX) bounds.maxX = b[3]
    if (b[4] > bounds.maxY) bounds.maxY = b[4]
    if (b[5] > bounds.maxZ) bounds.maxZ = b[5]
  }
  const hasBounds = Number.isFinite(bounds.minX)
  if (!hasBounds) {
    bounds.minX = bounds.minY = bounds.minZ = 0
    bounds.maxX = bounds.maxY = bounds.maxZ = 0
  }
  return { costStats, bounds, hasBounds, gsds }
}

// `known`: what an earlier plan of the same maps measured, for a re-plan at a coarser cell or
// step: `scene` (the cost statistics, bounds and GSDs, which depend on neither) and
// `estimates` (the cells at each coarser cell, by `cellScale`; they hold for one step).
function* planSteps(maps, opts, onLog, hooks, known = {}) {
  const gates = fusionGates(opts)
  const { consistencyPx, depthTolRel, step, removeIsolated } = gates

  // Every pre-pass is one read of every map, split over the pool's workers when the
  // runner can (hooks.batches: it answers a { batch, params } request with the shares'
  // parts, in map order — fusion.js fuseDepthMapsStreamed), else run here as one part.
  // Either way the parts merge to the same plan (fusionPrepassSteps).
  const all = maps.map((_, i) => i)
  function* prepass(kind, params) {
    if (hooks.batches) return yield { batch: kind, params }
    return [yield* fusionPrepassSteps(maps, all, kind, params)]
  }
  const perMap = (parts) => {
    const out = new Array(maps.length)
    for (const p of parts) p.refs.forEach((mi, r) => (out[mi] = p.maps[r]))
    return out
  }

  // mergeCell: null ⇒ auto (median GSD); ≤0 ⇒ "disabled" — streamed as a tiny cell so
  // the flat output ≈ raw count but never a per-point object list (a true no-merge
  // would resurrect the OOM).
  const mergeOpt = numOpt(opts.mergeCell, null) // blank / non-finite ⇒ auto
  const bboxStride = DENSE_TUNING.fuseBboxStride
  const scene = known.scene ?? (yield* sceneSteps(maps, { prepass, perMap, bboxStride, withGsd: !(mergeOpt > 0) }))
  const { costStats, bounds, hasBounds, gsds } = scene

  // Defaults when the user hasn't overridden them (null, or blank / out of range): minViews
  // = min(2, nMaps−1) so a 2-image project can still fuse (needs 1 agreeing view); maxCost
  // = the fixed default (fusionCostSteps says why it no longer adapts to the data);
  // Infinity is an explicit "no cost gate".
  const minViews = numOpt(opts.minViews, Math.max(1, Math.min(2, maps.length - 1)), { int: true, min: 1 })
  const twoPhotoStereo = boolOpt(opts.twoPhotoStereo, DENSE_TUNING.filterTwoPhotoStereo)
  const maxCost = opts.maxCost === Infinity ? Infinity : numOpt(opts.maxCost, DENSE_FUSE_DEFAULTS.maxCost, { min: 0 })
  // A re-plan logs only what it changes.
  const first = !known.scene
  if (first)
    onLog(
      `Fusion: valid-pixel cost median ${costStats.median.toFixed(2)}, p70 ${costStats.p70.toFixed(2)} ` +
        `(${costStats.n} px)`,
      'info',
      'Dense',
    )
  // A real ZNCC match is ≥ ~0.55 (cost ≤ 0.45). A p70 above 0.55 means the
  // photoconsistency signal is weak across the whole set: the problem is upstream of
  // fusion, so say so.
  if (first && costStats.p70 > 0.55) {
    onLog(
      `Fusion: the depth maps match weakly — 70 % of pixels cost ${costStats.p70.toFixed(2)} or more (> 0.55: most match at a correlation below 0.45). ` +
        'Check the camera calibration, or build the depth maps at a higher Quality.',
      'warn',
      'Dense',
    )
  }

  if (!known.estimates)
    onLog(
      `Fusion: ${pluralize(maps.length, 'map')}, minViews ${minViews}, maxCost ${maxCost}, ` +
        `depth tol ${(depthTolRel * 100).toFixed(1)}%, consistency ±${consistencyPx}px, step ${step}px` +
        `${twoPhotoStereo && minViews > 1 ? '; 1 view where only two photos see the ground' : ''}`,
      'info',
      'Dense',
    )

  // Merge cell in world units (≈ one ground-sample-distance), clamped up if the
  // packed key would overflow float64.
  // `cellScale`: how much coarser than one ground sample an automatic cell was made to fit
  // the budget (the re-plan below); a cell the user set is never changed.
  const cellScale = mergeOpt != null ? 1 : (opts.cellScale ?? 1)
  let mergeCell = mergeOpt != null ? mergeOpt : mergeCellOf(gsds) * cellScale
  if (!(mergeCell > 0)) {
    const auto = mergeCellOf(gsds)
    mergeCell = (auto > 0 ? auto : 1) * 1e-3
    onLog(
      `Fusion: merge disabled — streaming near-unmerged at cell ${mergeCell.toExponential(2)} ` +
        `(flat output, no raw point objects)`,
      'warn',
      'Dense',
    )
  }
  mergeCell = clampCellForBounds(bounds, mergeCell)
  const region = normalizeRegion(opts.region)

  // Tiles are slabs along the scene's longest axis, cut at merge-cell boundaries.
  const ext = [bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, bounds.maxZ - bounds.minZ]
  const axis = ext[0] >= ext[1] && ext[0] >= ext[2] ? 0 : ext[1] >= ext[2] ? 1 : 2
  const axKey = 'xyz'[axis]

  // Stage B pre-flight: measure the merged size, project the peak and refuse before
  // the expensive consistency pass. Runs in the worker because the cell count needs
  // every map's pixels at the real merge cell; a refusal returns normally (no
  // throw), so the caller still gets transferred buffers home.
  const maxViews = numOpt(opts.maxViews ?? opts.fuseMaxViews, DENSE_TUNING.fuseMaxViews, DENSE_KNOB_RANGES.fuseMaxViews)
  const capViews = maxViews > 0 && maps.length - 1 > maxViews
  const estOpts = {
    sampleCap: DENSE_TUNING.fuseEstimateSampleCap,
    tile: { axis },
    withCorners: !!hooks.streaming || capViews,
  }
  // Point position "mean" moves a point along its ray, at most pixelReach cells: a slab
  // checks every pixel whose point may land in it or its halo (fusion.js), each by its own
  // reach. One reach for the whole scene, from its farthest corner, made the halo of an
  // oblique block (photos that see to the horizon) wider than a slab, and the plan cut a
  // slab at every cell row: thousands of slabs, each reading its maps again.
  const reachAt = (cell) => (gates.meanPosition && hasBounds ? (MEAN_REACH * depthTolRel) / cell : 0)
  const reach = reachAt(mergeCell)
  const estParams = { step, maxCost, region, ...estOpts }
  const est = mergeCellEstimates(
    known.estimates?.get(cellScale) ?? (yield* prepass('estimate', { cell: mergeCell, reach, ...estParams })),
    maps.length,
    estOpts,
  )
  const views = capViews
    ? fusionViews(maps, est.corners, {
        maxViews,
        minTriAngleDeg: gates.minTriAngleDeg,
        rad: Math.max(0, Math.round(gates.consistencyPx)),
      })
    : null
  const margin = est.level > 0 ? DENSE_TUNING.fuseEstimateMargin : 1
  // A slab (when there are several) also accumulates a halo as wide as the isolated-cell
  // search, so every neighbour of its own cells is exactly as occupied as in a single pass.
  // The isolated-cell test judges on cells `step` merge cells wide (voxelAccumulator.js
  // filterIsolated `group`): its block reaches (radius + 1)·step − 1 cells past a cell.
  const isoHalo = removeIsolated ? (gates.isolated.radius + 1) * Math.max(1, Math.round(step)) - 1 : 0
  const slabHalo = isoHalo
  const estCells = Math.ceil(est.cells * margin)
  // Per worker: its maps (streamed: the largest reference + its check buffers) and,
  // streamed, its comparison cache (memBudget.js densifyInputBytes).
  // Streamed, a slab holds its references' pixels in it (and its halo), not whole maps:
  // the input depends on the slab plan (planStreamedInput); `inputBytes` is one piece's.
  // It checks a map's pixels in bands of at most `batchPx` (`opts.limits.checkBatchPx`:
  // tests), so no map needs slabs for its pixels alone.
  const batchPx = Math.max(1, Math.floor(opts.limits?.checkBatchPx ?? DENSIFY_CHECK_BATCH_PX))
  const inputFor = (plan) =>
    hooks.streaming
      ? planStreamedInput(maps, est.mapBins, plan, plan ? slabHalo : 0, plan ? est.mapReach : null, batchPx) +
        (opts.cacheBytes ?? 0)
      : densifyInputBytes(maps)
  const inputBytes = inputFor(null)
  let proj = projectDensifyPeakBytes({ inputBytes, cells: estCells })
  // Two limits. The run's whole peak against the budget, and its ArrayBuffers against
  // what the tab's pool can hold (`poolCap`, at most memBudget.js MAX_BUDGET_BYTES).
  // Accumulators in wasm memory (core/bigArray.js) and a cloud past 2 GiB in shared
  // memory are outside the pool, so the budget may be the user's whole limit
  // (`ramBudgetBytes`, Settings ▸ Compute); without wasm memories both are the pool's.
  // What the page already holds (`pageBytes`, of it `pagePoolBytes` in ArrayBuffers: the
  // store's open clouds) comes off both.
  const caps = bigArrayCaps()
  const held = Math.max(0, opts.pageBytes ?? 0),
    heldPool = Math.max(0, opts.pagePoolBytes ?? 0)
  const poolCap = opts.memBudgetBytes > 0 ? Math.max(1, Math.min(opts.memBudgetBytes, MAX_BUDGET_BYTES) - heldPool) : 0
  // With wasm memories, the run's peak is held to the whole budget less what the page
  // holds — not to the larger of that and the buffer share: the page's clouds in shared
  // memory leave the share whole while the budget is already spent.
  const ram = opts.ramBudgetBytes ?? 0
  const budget = poolCap && caps.wasm && ram > 0 ? Math.max(1, ram - held) : poolCap
  if (first && held > 0 && budget)
    onLog(
      `Fusion: the open project holds ${formatBytes(held)} in this tab — planning with ${formatBytes(budget)} ` +
        `of the budget (${formatBytes(poolCap)} of it in buffers)`,
      'info',
      'Dense',
    )
  // The chosen plan's input (one piece's until slabs are chosen below).
  let planInput = inputBytes
  const poolOf = (p, inp = planInput) =>
    projectDensifyPoolBytes({
      inputBytes: inp,
      cells: estCells,
      tileCells: p.tileCells,
      workers: p.workers,
      accumulatorsInPool: !caps.wasm,
      // A streamed run reads its planes into wasm memory (depthFileReader.js `local`).
      inputInPool: !(hooks.streaming && caps.wasm),
      sharedPastPlain: caps.shared,
      slabsShared: caps.shared,
      cloudShared: caps.shared,
    }).total
  const fits = (p, inp = planInput) => (!budget || p.total <= budget) && (!poolCap || poolOf(p, inp) <= poolCap)
  // The least a streamed run's input can be: every reference's planes, its check buffers
  // spread over ever more slabs. Resident: the maps themselves, whatever the slabs.
  const inputFloor = hooks.streaming ? inputFor([]) : inputBytes
  onLog(
    `Fusion: measured ${est.candidates.toLocaleString('en')} candidate px → ≤ ${estCells.toLocaleString('en')} ` +
      `merge cells at ${mergeCell.toExponential(2)}${est.level ? ` (hash-sampled 1/${2 ** est.level}, +${Math.round((DENSE_TUNING.fuseEstimateMargin - 1) * 100)}% margin)` : ' (exact)'}; ` +
      `projected peak ≈ ${formatBytes(proj.total)} (input ${formatBytes(proj.input)} + accumulator ` +
      `${formatBytes(proj.accumulator)})` +
      (budget ? ` vs budget ${formatBytes(budget)}` : ''),
    'info',
    'Dense',
  )
  const scaledHist = () => new Map([...est.hist].map(([ia, c]) => [ia, c * margin]))
  let slabs = [{ lo: -Infinity, hi: Infinity, cells: estCells, accCells: estCells }]
  let workers = 1
  // Whatever the budget, no slab may need an accumulator past accumulatorCellLimit (its
  // index table would pass the largest array this browser can make); a tiled slab's capacity
  // carries a 5% margin over its estimate (fusionSlabSteps). Both browser limits can be
  // lowered through `opts.limits` (tests: no test scene reaches the real ones).
  const maxAccCells = opts.limits?.accumulatorCells ?? accumulatorCellLimit()
  const maxCloudPoints = opts.limits?.cloudPoints ?? cloudPointLimit()
  const slabMax = Math.floor(maxAccCells / 1.05)
  const onePieceFits = estCells <= maxAccCells
  // Parallel (`opts.parallel` workers, each running whole slabs): about one slab per
  // worker, each small enough that every worker can hold one slab's accumulator beside
  // the finished slabs.
  const parallel = Math.max(1, Math.floor(opts.parallel ?? 1))
  // A plan on `k` workers is only worth its slabs while it reads no more of the saved maps
  // than `k` times what one piece reads (planReadBytes): each worker then reads no more than
  // one worker alone would. Many thin slabs over a few very large maps read every map once
  // per slab: four film scans planned for six workers came to 6,057 slabs.
  const readOpts = { maxViews: capViews ? maxViews : 0 }
  const oneRead = hooks.streaming
    ? planReadBytes(maps, est.mapLo, est.mapHi, [{ lo: -Infinity, hi: Infinity }], 0, readOpts)
    : 0
  const readsWithin = (plan, k, boxes = null) =>
    !hooks.streaming || planReadBytes(maps, est.mapLo, est.mapHi, plan, slabHalo, { ...readOpts, boxes }) <= k * oneRead
  if (parallel > 1 && est.hist.size > 1) {
    // Each worker holds one slab's input and accumulator. Streamed, a slab's input is its
    // references' share, less than the whole cloud's: plan from the least input, then
    // from the plan's own until it fits (a few rounds), as one worker's slabs are below.
    // Planned from the whole cloud's input, very large maps (four film scans of 200 MP)
    // left no room for a second worker at 32 GB and ran on one.
    // Fewer workers when that many do not fit side by side (each holds its own input): the
    // most that fit, down to two.
    const tryWorkers = (k) => {
      let inp = inputFloor
      for (let round = 0; round < 4; round++) {
        const cap = Math.min(
          maxFusionTileCells({ inputBytes: inp, cells: estCells, budget: budget || Infinity, workers: k }),
          slabMax,
        )
        if (!(cap > 0)) break
        // One slab per worker when they fit, balanced by cells: every extra cut makes the maps
        // that span it read and unprojected once more (17 slabs on quarry ran slower than
        // one). Smaller than that, as few as fit, in whole rounds of the workers, balanced.
        const planned = balancedFusionSlabs(scaledHist(), cap, slabHalo, k)
        if (planned.length < 2) break
        // Smaller slabs only read more: past the guard, no later round helps.
        if (!readsWithin(planned, k)) break
        inp = inputFor(planned)
        const parProj = projectDensifyPeakBytes({
          inputBytes: inp,
          cells: estCells,
          tileCells: Math.max(...planned.map((s) => s.accCells)),
          workers: Math.min(k, planned.length),
        })
        if (fits(parProj, inp)) return { planned, parProj, inp, k }
      }
      return null
    }
    let found = null
    for (let k = parallel; k >= 2 && !found; k--) found = tryWorkers(k)
    if (found) {
      const { planned, parProj, inp, k } = found
      const largest = Math.max(...planned.map((s) => s.accCells))
      slabs = planned
      proj = parProj
      planInput = inp
      workers = Math.min(k, planned.length)
      onLog(
        `Fusion: ${slabs.length} slabs along ${axKey} on ${workers} workers (≤ ${Math.ceil(largest).toLocaleString('en')} cells each); ` +
          `projected peak ≈ ${formatBytes(proj.total)} (accumulators ${formatBytes(proj.accumulator)} + finished slabs ` +
          `${formatBytes(proj.finished)}; joining ${formatBytes(proj.assemble)})`,
        'info',
        'Dense',
      )
    }
  }
  // Very large maps (a few film scans) that no worker can hold whole beside another: slabs
  // planned for box reads, each reading only its part of each map, so several workers fit
  // where the plans above found one. The boxes are guessed from the estimate's bins to size
  // the slabs (guessedBoxedInput), then measured by the outlines pass; the plan is taken
  // only when the measured boxes fit, on as many workers as they do, down to two. Otherwise
  // the run goes on below as before, one read of every map later. `opts.boxPlan: false`
  // leaves it out.
  // The comparison cache holds at least one whole depth plane.
  const cachePlane = Math.max(opts.cacheBytes ?? 0, ...maps.map((m) => 4 * m.width * m.height))
  let boxed = null
  if (
    workers === 1 &&
    parallel > 1 &&
    hooks.streaming &&
    est.hist.size > 1 &&
    opts.boxPlan !== false &&
    (!fits(proj) || !onePieceFits)
  ) {
    let guess = null
    for (let k = parallel; k >= 2 && !guess; k--) {
      let inp = cachePlane
      for (let round = 0; round < 4; round++) {
        const cap = Math.min(
          maxFusionTileCells({ inputBytes: inp, cells: estCells, budget: budget || Infinity, workers: k }),
          slabMax,
        )
        if (!(cap > 0)) break
        const planned = balancedFusionSlabs(scaledHist(), cap, slabHalo, k)
        if (planned.length < 2) break
        inp = guessedBoxedInput(maps, est.mapBins, planned, slabHalo, est.mapReach, batchPx) + cachePlane
        const largest = Math.max(...planned.map((sl) => sl.accCells))
        const p = projectDensifyPeakBytes({ inputBytes: inp, cells: estCells, tileCells: largest, workers: k })
        if (fits(p, inp)) {
          // Whether its reads stay within the guard is known only with the measured boxes.
          guess = { planned, k }
          break
        }
      }
    }
    if (guess) {
      const outlines = perMap(
        yield* prepass('outlines', {
          slabs: guess.planned,
          halo: slabHalo,
          reach,
          step,
          maxCost,
          cell: mergeCell,
          axis,
          mapLo: est.mapLo,
          mapHi: est.mapHi,
        }),
      )
      const boxes = guess.planned.map((_, ti) => outlines.map((o) => o?.slabs[ti]?.box ?? null))
      const inp =
        boxedStreamedInput(maps, boxes, est.mapBins, guess.planned, slabHalo, est.mapReach, batchPx) + cachePlane
      const largest = Math.max(...guess.planned.map((sl) => sl.accCells))
      for (let k = Math.min(guess.k, guess.planned.length); k > 1 && !boxed; k--) {
        const p = projectDensifyPeakBytes({ inputBytes: inp, cells: estCells, tileCells: largest, workers: k })
        if (fits(p, inp) && readsWithin(guess.planned, k, boxes))
          boxed = { slabs: guess.planned, outlines, inp, proj: p, k }
      }
      if (boxed) {
        slabs = boxed.slabs
        proj = boxed.proj
        planInput = boxed.inp
        workers = boxed.k
        onLog(
          `Fusion: ${slabs.length} slabs along ${axKey} on ${workers} workers, each reading only its part of each map ` +
            `(≤ ${formatBytes(boxed.inp)} per worker with its cache, ≤ ${Math.ceil(largest).toLocaleString('en')} cells ` +
            `each); projected peak ≈ ${formatBytes(proj.total)} (accumulators ${formatBytes(proj.accumulator)} + ` +
            `finished slabs ${formatBytes(proj.finished)}; joining ${formatBytes(proj.assemble)})`,
          'info',
          'Dense',
        )
      } else
        onLog(
          `Fusion: ${guess.planned.length} slabs reading only their parts of the maps would need ` +
            `${formatBytes(inp)} per worker, more than ${guess.k} workers can hold; fusing as planned for one worker`,
          'info',
          'Dense',
        )
    }
  }
  // Over budget in one piece: build the cloud slab by slab, so only one slab's
  // accumulator is resident beside the finished slabs (already in the cloud's 27 B
  // layout). The cloud itself still has to fit, twice while the slabs are joined.
  if (workers === 1 && (!fits(proj) || !onePieceFits)) {
    // Streamed, more slabs also shrink the input (each holds its references' pixels in
    // it): plan from the least input, then from the plan's own until it fits (a few rounds).
    let inp = inputFloor,
      planned = null,
      tiledProj = null
    for (let round = 0; round < 4; round++) {
      const cap = Math.min(
        budget ? maxFusionTileCells({ inputBytes: inp, cells: estCells, budget }) : estCells,
        slabMax,
      )
      if (!(cap > 0)) break
      planned = planFusionSlabs(scaledHist(), cap, slabHalo)
      inp = inputFor(planned)
      tiledProj = projectDensifyPeakBytes({
        inputBytes: inp,
        cells: estCells,
        tileCells: Math.max(...planned.map((s) => s.accCells)),
      })
      if (fits(tiledProj, inp)) break
    }
    if (planned && tiledProj) {
      const largest = Math.max(...planned.map((s) => s.accCells))
      if (planned.length > 1 && fits(tiledProj, inp)) {
        slabs = planned
        proj = tiledProj
        planInput = inp
        onLog(
          `Fusion: one piece would need ${formatBytes(projectDensifyPeakBytes({ inputBytes, cells: estCells }).total)} — ` +
            `fusing in ${slabs.length} slabs along ${axKey} (≤ ${Math.ceil(largest).toLocaleString('en')} cells each); ` +
            `projected peak ≈ ${formatBytes(proj.total)} (accumulator ${formatBytes(proj.accumulator)} + finished slabs ` +
            `${formatBytes(proj.finished)}; joining ${formatBytes(proj.assemble)})`,
          'info',
          'Dense',
        )
      }
    }
  }
  // Over budget even in slabs, or past what the browser can hold at all (a cloud whose
  // positions would not fit one ArrayBuffer, or a piece too large for one accumulator
  // that the scene gives no room to split): coarsen the sample grid before refusing.
  // Stage A has already been paid for (37 min on Casa Grande's 1978 film at High), and a
  // refusal left the user with 0 points and a DEM from the sparse cloud; a cloud at ¼ the
  // pixels is the useful outcome. Each doubling quarters the candidates; the plan is
  // re-measured, not extrapolated, because overlapping views share merge cells.
  // `autoStep: false` keeps the old refusal.
  const overPool = poolCap > 0 && poolOf(proj) > poolCap
  const overBudget = (budget && proj.total > budget) || overPool
  const tooLarge = estCells > maxCloudPoints || (!onePieceFits && slabs.length === 1)
  const why = tooLarge
    ? `${estCells.toLocaleString('en')} merge cells are more than the browser can hold in one cloud ` +
      `(${maxCloudPoints.toLocaleString('en')} points; one piece at most ${maxAccCells.toLocaleString('en')} cells)`
    : budget && proj.total > budget
      ? `projected peak ${formatBytes(proj.total)} exceeds the budget ${formatBytes(budget)}`
      : `projected buffer memory ${formatBytes(poolOf(proj))} exceeds the ${formatBytes(poolCap)} the tab's ` +
        'buffer pool may take'
  // First, with the automatic merge cell, coarsen the cell 2^¼ at a time: every pixel still
  // counts (averaged into fewer cells), so the cloud stays complete at a wider spacing; a
  // larger step would leave cells empty and its pixels unread. Only where the cells are the
  // problem: past the budget with no cells at all (the maps alone), only the step helps.
  const cellStep = 2 ** 0.25,
    cellMax = numOpt(opts.fuseAutoCellMax, DENSE_TUNING.fuseAutoCellMax ?? 1, DENSE_KNOB_RANGES.fuseAutoCellMax)
  const cellsMatter =
    tooLarge || !budget || projectDensifyPeakBytes({ inputBytes: inputFloor, cells: 0 }).total < budget
  if (
    (overBudget || tooLarge) &&
    opts.autoStep !== false &&
    mergeOpt == null &&
    mergeCell > 0 &&
    cellsMatter &&
    cellScale * cellStep <= cellMax * (1 + 1e-9)
  ) {
    onLog(
      `Fusion: ${why} at merge cell ${mergeCell.toExponential(2)} — re-planning at a ${(cellScale * cellStep).toFixed(2)}× ` +
        'coarser cell, keeping every pixel',
      'info',
      'Dense',
    )
    // All the coarser cells in one read of the maps, the first time: a read per cell, and the
    // scene's with it, was 27 of the 34 minutes of planning on 125 film maps of 5,713 px.
    let estimates = known.estimates
    if (!estimates) {
      const scales = []
      for (let c = cellScale * cellStep; c <= cellMax * (1 + 1e-9); c *= cellStep) scales.push(c)
      const cells = scales.map((c) => {
        const cell = clampCellForBounds(bounds, mergeCellOf(gsds) * c)
        return { cell, reach: reachAt(cell) }
      })
      const parts = yield* prepass('coarserCells', { cells, ...estParams })
      estimates = new Map(scales.map((c, i) => [c, parts.map((p) => p[i])]))
    }
    return yield* planSteps(maps, { ...opts, cellScale: cellScale * cellStep }, onLog, hooks, { scene, estimates })
  }
  const autoStepMax = numOpt(opts.fuseAutoStepMax, DENSE_TUNING.fuseAutoStepMax ?? 4, DENSE_KNOB_RANGES.fuseAutoStepMax)
  if ((overBudget || tooLarge) && opts.autoStep !== false && step * 2 <= autoStepMax) {
    onLog(
      `Fusion: ${why} at sample step ${step}px — re-planning at step ${step * 2}px (¼ the pixels) instead of refusing`,
      'warn',
      'Dense',
    )
    return yield* planSteps(maps, { ...opts, step: step * 2 }, onLog, hooks, { scene })
  }
  if (tooLarge) {
    onLog(`Fusion: ${why}.`, 'error', 'Dense')
    onLog(
      'Fusion: aborting before the consistency pass. Raise the point-density sample step, set a Region around ' +
        'the subject (Tools ▸ Model), raise the merge cell, or build depth maps at a lower Quality.',
      'error',
      'Dense',
    )
    return { refused: { ...proj, budget, mergeCell, maxCloudPoints } }
  }
  if (overBudget) {
    onLog(
      `Fusion: ${why} even in slabs ` + `(the cloud alone is ${formatBytes(estCells * DENSIFY_CLOUD_BYTES_PER_CELL)}).`,
      'error',
      'Dense',
    )
    onLog(
      'Fusion: aborting before the consistency pass — projected memory exceeds the budget. ' +
        'Raise the point-density sample step to 2 (¼ the pixels), set a Region around the subject ' +
        '(Tools ▸ Model), or build depth maps at a lower Quality; or raise the memory budget ' +
        '(Settings ▸ Compute) if the machine has the RAM.',
      'error',
      'Dense',
    )
    return { refused: { ...proj, budget, mergeCell } }
  }
  if (cellScale > 1)
    onLog(
      `Fusion: the cloud at one point per ground sample would not fit the memory budget — merge cell ` +
        `${mergeCell.toExponential(2)}, ${cellScale.toFixed(2)}× the ground sample, so the cloud is thinner ` +
        'than the depth maps allow. Raise the memory budget (Settings ▸ Compute) to keep the full density',
      'warn',
      'Dense',
    )
  const tiled = slabs.length > 1
  const halo = tiled ? slabHalo : 0
  // A slab visits only the maps with a pixel past the cost gate that lands in it or
  // its halo; a map with none is visited once, by the first slab, for the cull
  // accounting. With each map's slice corners a slab's visit list is its whole
  // sequence of plane requests (the streamed cache plans on it). Per-pixel culls
  // before a world point exists are counted by a map's first visiting slab.
  const nM = maps.length
  const firstSlab = new Int32Array(nM).fill(-1)
  const visits = slabs.map(({ lo, hi }, ti) => {
    const list = []
    for (let mi = 0; mi < nM; mi++) {
      const hasRange = est.mapLo[mi] <= est.mapHi[mi]
      if (!tiled || (hasRange ? est.mapHi[mi] >= lo - halo && est.mapLo[mi] < hi + halo : ti === 0)) {
        list.push(mi)
        if (firstSlab[mi] < 0) firstSlab[mi] = ti
      }
    }
    return list
  })
  // Streamed + tiled: each map's frustum corners over just the pixels landing in each
  // slab (+ halo), so a slab compares a map only with the views that can see ITS part of
  // it. The whole-map corners made every slab compare with every view that sees any of
  // the map — 17 slabs on quarry did 307 k comparisons for the single pass's 56 k. Exact
  // for the same reason the whole-map cull is: the box still covers every pixel the slab
  // considers. One more read of every map, only when tiled.
  let slabCorners = null,
    slabBoxes = null,
    gateCounts = null,
    cropReads = opts.cropReads === true || !!boxed
  if (tiled && hooks.streaming) {
    const outlines =
      boxed?.outlines ??
      perMap(
        yield* prepass('outlines', {
          slabs,
          halo,
          reach,
          step,
          maxCost,
          cell: mergeCell,
          axis,
          mapLo: est.mapLo,
          mapHi: est.mapHi,
        }),
      )
    slabCorners = slabs.map((_, ti) => outlines.map((o) => o?.slabs[ti]?.corners ?? null))
    slabBoxes = slabs.map((_, ti) => outlines.map((o) => o?.slabs[ti]?.box ?? null))
    gateCounts = outlines.map((o) => o?.gates ?? null)
    // A slab may read only its boxes of the maps: on very large maps the input per slab
    // worker is then a fraction of a whole map's planes, so slabs planned for one worker
    // may run on several. Only then: a box spans most rows of a strip-shaped slab, so
    // it costs the whole map's read and a copy (one worker: CG MC 1,432 → 1,616 s).
    // The comparison cache holds at least one whole depth plane. `opts.cropReads`
    // forces box reads (tests).
    if (workers === 1 && parallel > 1 && slabs.length > 1) {
      const plane = Math.max(0, ...maps.map((m) => 4 * m.width * m.height))
      const inp =
        boxedStreamedInput(maps, slabBoxes, est.mapBins, slabs, slabHalo, est.mapReach, batchPx) +
        Math.max(opts.cacheBytes ?? 0, plane)
      const largest = Math.max(...slabs.map((sl) => sl.accCells ?? sl.cells))
      for (let k = Math.min(parallel, slabs.length); k > 1; k--) {
        const p = projectDensifyPeakBytes({ inputBytes: inp, cells: estCells, tileCells: largest, workers: k })
        if (!fits(p, inp)) continue
        workers = k
        cropReads = true
        onLog(
          `Fusion: each slab reads only its part of each map (≤ ${formatBytes(inp)} per worker with its cache) — ` +
            `${slabs.length} slabs on ${k} workers; projected peak ≈ ${formatBytes(p.total)}`,
          'info',
          'Dense',
        )
        break
      }
    }
  }
  return {
    nMaps: nM,
    gates,
    minViews,
    // Where one other map at most sees a pixel, its agreement is enough
    // (DENSE_TUNING.filterTwoPhotoStereo, as in the depth filter).
    twoPhotoStereo,
    maxCost,
    costMedian: costStats.median,
    bounds,
    bboxStride,
    mergeCell,
    region,
    axis,
    slabs,
    tiled,
    halo,
    // Point position "mean": pixelReach's k, how far a pixel's point may move (cells per unit
    // of distance); a tiled slab checks a pixel within halo + its reach (fusion.js).
    reach: tiled ? reach : 0,
    workers,
    visits,
    firstSlab,
    estCells,
    // The input one worker holds under this plan, and the whole cloud's in one piece.
    inputBytes: planInput,
    inputWholeBytes: inputBytes,
    slabCorners,
    slabBoxes,
    gateCounts,
    cropReads,
    checkBatchPx: batchPx,
    views,
    est: { mapLo: est.mapLo, mapHi: est.mapHi, corners: hooks.streaming ? est.corners : null },
  }
}
