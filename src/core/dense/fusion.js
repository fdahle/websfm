// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Stage B's run: the slab pass (fusionSlabSteps — consistency check, normals, gates,
// voxel merge), the orchestration (fusionSteps: plan → slabs → finish), the counters a
// split run merges, finishFusion, and the two runners — resident fuseDepthMaps and
// fuseDepthMapsStreamed with its Belady comparison cache (comparisonCache.js; +
// streamedEligible). The plan
// and the map-request protocol the runners drive are fusionPlan.js (runWithMaps).

import { msg } from '../i18n/msg.js'
import { DENSE_TUNING } from '../tuning.js'
import { regionContains } from '../products/region.js'
import { formatBytes, DENSIFY_CHECK_BATCH_PX } from './memBudget.js'
import { cameraCenter, triangulationAngle } from '../sfm/geometry.js'
import { project, pixelProjector, pixelUnprojector, pixelReach, sliceMisses, MEAN_REACH } from './denseGeometry.js'
import { createVoxelAccumulator } from './voxelAccumulator.js'
import { runWithMaps, fusionPlanSteps } from './fusionPlan.js'
import { comparisonCache } from './comparisonCache.js'
import { cropMapPlanes } from './depthFileReader.js'
import { nounFor, pluralize } from '../textFormat.js'
import { localArrays } from '../bigArray.js'
import { normalAt } from './octNormals.js'

// Whether the rays from camera centres A and B to P open at least the angle whose
// cosine is cosMin: a view under it does not count as seeing P for the two-photo rule,
// as geomFilter.js counts its views (it cannot vouch for the depth there).
function hasParallax(A, B, P, cosMin) {
  const ax = P.x - A[0],
    ay = P.y - A[1],
    az = P.z - A[2]
  const bx = P.x - B[0],
    by = P.y - B[1],
    bz = P.z - B[2]
  return !(
    ax * bx + ay * by + az * bz >
    cosMin * Math.sqrt((ax * ax + ay * ay + az * az) * (bx * bx + by * by + bz * bz))
  )
}

// Camera-frame depth (z) of world point X in map m.
const refDepthOf = (m, X) => m.R[2][0] * X[0] + m.R[2][1] * X[1] + m.R[2][2] * X[2] + m.t[2]

// Where an agreeing view puts the surface, as a depth on the reference pixel's ray. The
// view measures the point at s = (its depth there) / (the depth it predicted for P),
// i.e. at C' + s·(P − C') on its own ray; depth is linear along a ray, so in the
// reference camera that point lies at zC + s·(dRef − zC), zC the reference-frame depth
// of the view's centre C'. Within the depth tolerance this is the view's measurement
// carried onto the reference ray (exact for a point on the line C'P). A view whose centre
// lies far behind the reference camera or far beyond the point (|dRef − zC| ≫ dRef)
// would carry a tolerated depth error that much further: each term is held within
// `maxRel` of dRef (MEAN_REACH × depthTolRel), the move the slab plan allows for, so a
// tiled run keeps every point a single-piece run keeps.
export const consensusDepth = (dRef, zC, s, maxRel = Infinity) => {
  const z = zC + s * (dRef - zC)
  const lo = dRef * (1 - maxRel),
    hi = dRef * (1 + maxRel)
  return z < lo ? lo : z > hi ? hi : z
}

// A map's depth at sub-pixel (u, v), bilinear in inverse depth over its four pixels; 0 where any of them
// has none. The consensus reads a view at P's exact projection: the rounded pixel the
// agreement test accepts lies up to half a pixel (more with the search radius) away, and
// on a sloped surface its depth is not the depth at P.
export function depthAt(map, u, v) {
  const x0 = Math.floor(u),
    y0 = Math.floor(v)
  if (x0 < 0 || y0 < 0 || x0 + 1 >= map.width || y0 + 1 >= map.height) return 0
  const w = map.width,
    i = y0 * w + x0,
    a = map.depth[i],
    b = map.depth[i + 1],
    c = map.depth[i + w],
    d = map.depth[i + w + 1]
  if (!(a > 0 && b > 0 && c > 0 && d > 0)) return 0
  const fx = u - x0,
    fy = v - y0
  // Inverse depth: on a plane it is linear in the pixel coordinates, depth is not.
  return 1 / ((1 / a) * (1 - fx) * (1 - fy) + (1 / b) * fx * (1 - fy) + (1 / c) * (1 - fx) * fy + (1 / d) * fx * fy)
}

// ── Stage B: fusion ──────────────────────────────────────────────────────────

// Fuse per-image depth maps into a dense point cloud. Each map carries its
// reference pose + working K, the depth/cost planes, and an RGB buffer (colours
// at working resolution). A pixel's 3D point is kept only if it reprojects into
// at least `minViews` OTHER maps within `consistencyPx` and at a consistent depth
// (geometric consistency — the cross-view check the per-image PatchMatch omits).
//   maps: [{ uuid, width, height, K, R, t, depth:Float32Array, cost:Float32Array,
//            rgb:Uint8Array(w*h*3) }]
// Returns a flat Float32Array, 6 values per point (x, y, z, r, g, b — the voxel
// accumulator's layout), carrying `.nrm` (Float32Array, 3 per point, or null),
// `.summary` (the fusion counters) and `.count` (points). A run refused by the memory
// plan returns an empty array with `.refused` instead. `onLog(msg, level, category)`
// (optional) receives a breakdown of why pixels were kept or culled.
//
// Both runners execute the same fusion/voxel code. The async runner retains one
// reference map and a byte-bounded cache of comparison depth planes. Pair-major
// consistency preserves view order and the original early acceptance gates, using two
// scratch planes and the reference's eligible pixels (streamedEligible).
// `hooks.loadDepth(i)` (optional) loads a comparison view's depth plane + camera
// only; the check reads nothing else, and it runs N² times. Falls back to loadMap.
const STREAMED_CHECK_SHARE = 0.9
export function fuseDepthMaps(maps, opts = {}, onLog = () => {}, hooks = {}) {
  return runWithMaps(fusionSteps(maps, opts, onLog, hooks), maps)
}
// The consistency check compares each reference only with the maps its depth frustum
// can reach (the cull below), in index order, and reads those planes through a
// byte-bounded cache (`opts.cacheBytes`, optimal eviction over the known request
// sequence — see below). Both are exact: a map whose box misses the
// reference's frustum by more than the ±consistencyPx window cannot produce a hit, and
// the surviving comparisons run in the same order, so the cloud is identical to
// fuseDepthMaps' (streamedProducts.test.js). Reading every other map for every
// reference was N² plane reads: 33 min of fusion on quarry's 347 maps.
export async function fuseDepthMapsStreamed(metas, loadMap, opts = {}, onLog = () => {}, hooks = {}) {
  // The comparison cache is part of the run's memory: an eighth of the budget, at
  // most 1 GiB, and counted in the fusion preflight's input term.
  const cacheBytes =
    opts.cacheBytes ?? Math.min(1024 ** 3, (opts.memBudgetBytes > 0 ? opts.memBudgetBytes : 4 * 1024 ** 3) / 8)
  // hooks.runBatch(request) → the parts: the plan's pre-passes, each split over the pool
  // (fusionPlan.js fusionPrepassSteps; workers/ops/dense.js runs the shares).
  const iterator = fusionSteps(metas, { ...opts, cacheBytes }, onLog, {
    ...hooks,
    streaming: true,
    batches: !!hooks.runBatch,
  })
  // The whole request sequence of a slab is known before its pass (its visit list and
  // every reference's frustum cull), so the cache evicts the plane wanted furthest ahead
  // (Belady's MIN). LRU over index order thrashed (quarry: 39 k reads for 56 k
  // comparisons at ~150 cached planes).
  let compared = 0,
    culled = 0,
    skipped = 0
  // Where a streamed run's time goes, for the timing line: plane reads, finding each
  // reference's eligible pixels, and the consistency comparisons.
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())
  let loadMs = 0,
    eligMs = 0,
    checkMs = 0
  const cache = comparisonCache(
    cacheBytes,
    (ci) => (hooks.loadDepth ?? loadMap)(ci),
    (m) => m.depth?.byteLength ?? 0,
    now,
  )
  // Nearest camera first: the views most likely to confirm a pixel come early, so most
  // pixels are settled after a few comparisons and the rest of the list runs on the
  // few still open, or not at all (below). The verdict does not depend on the order: a
  // pixel passes when enough views agree and one of them has the parallax, whichever
  // view comes first, and a failing pixel is compared with every view either way.
  const centres = metas.map((m) => cameraCenter(m))
  let viewSets = null // per map, the views the plan allows (fusionViews), or null for all
  const candidatesOf = (mi, corners, rad) => {
    const cand = []
    const allowed = viewSets?.[mi]
    for (let ci = 0; ci < metas.length; ci++) {
      if (ci === mi || (allowed && !allowed.has(ci))) continue
      if (!corners[mi] || sliceMisses(corners[mi], metas[ci], rad + 1)) continue
      cand.push(ci)
    }
    const c = centres[mi],
      d2 = (ci) => (centres[ci][0] - c[0]) ** 2 + (centres[ci][1] - c[1]) ** 2 + (centres[ci][2] - c[2]) ** 2
    const dist = new Map(cand.map((ci) => [ci, d2(ci)]))
    return cand.sort((a, b) => dist.get(a) - dist.get(b) || a - b)
  }
  let planSlab = -1,
    candByRef = null
  // Each reference asks once per band of its rows (checkBands), each band over its views.
  const planSequence = ({ visits, corners, views, bands }, rad) => {
    viewSets ??= views ? views.map((v) => (v ? new Set(v) : null)) : null
    candByRef = new Map(visits.map((mi) => [mi, candidatesOf(mi, corners, rad)]))
    const seq = []
    visits.forEach((mi, k) => {
      for (let b = 0; b < (bands?.[k] ?? 1); b++) for (const ci of candByRef.get(mi)) seq.push(ci)
    })
    cache.plan(seq)
  }
  let next = iterator.next()
  while (!next.done) {
    const request = next.value
    if (request.batch) {
      next = iterator.next(await hooks.runBatch(request))
    } else if (request.crop !== undefined) {
      const t = now()
      const map = hooks.loadCrop
        ? await hooks.loadCrop(request.crop, request.box)
        : cropMapPlanes(await loadMap(request.crop), request.box)
      loadMs += now() - t
      next = iterator.next(map)
    } else if (typeof request === 'number' || request.light !== undefined) {
      const light = typeof request !== 'number'
      const t = now(),
        map = light ? await (hooks.loadLight ?? loadMap)(request.light) : await loadMap(request)
      loadMs += now() - t
      next = iterator.next(map)
    } else {
      const {
        m,
        mi,
        minViews,
        minTriAngleDeg,
        maxCost,
        depthTolRel,
        consistencyPx,
        step,
        meanPosition = false,
        slab,
        box,
        rows = null,
        band = 0,
        bands = 1,
        slabIndex = 0,
        slabCount = 1,
      } = request
      const C = cameraCenter(m),
        rad = Math.max(0, Math.round(consistencyPx)),
        cosMinTri = Math.cos((minTriAngleDeg * Math.PI) / 180)
      if (slabIndex !== planSlab) {
        planSequence(request.plan, rad)
        planSlab = slabIndex
      }
      const cand = candByRef.get(mi)
      if (band === 0) culled += metas.length - 1 - cand.length
      // Progress within this map's check slot: its bands one after another.
      const at = (f) => slabIndex * metas.length + mi + (STREAMED_CHECK_SHARE * (band + f)) / bands
      let t = now()
      const { idx: elig, wp } = streamedEligible(m, { step, maxCost, slab, box, rows })
      eligMs += now() - t
      // Per eligible pixel of this band, in the order the fusion pass walks them
      // (fusionSlabSteps counts them the same way): so a slab holds one band of its own
      // pixels, not a map-sized plane of each. In wasm memory from 64 MB (core/bigArray.js),
      // outside the tab's ArrayBuffer pool, which the planes' reads share.
      const n = elig.length
      const [agree, angle, seen, open, dsum, nsum] = localArrays([
        [Uint32Array, n],
        [Float64Array, n],
        // The maps the pixel's point falls inside (in front, within the frame, at the
        // parallax gate), for the two-photo rule (fusionSlabSteps needHere), up to two.
        [Uint8Array, n],
        // The eligible pixels still open (not yet enough agreeing views, or no view with
        // the parallax), as positions in `elig`, compacted after every comparison. Once
        // none is left, the remaining views would change nothing: their planes are not read.
        [Int32Array, n],
        // Σ over the agreeing views of their surface depth on this pixel's ray, for a
        // point at the mean of the views (Point position), a double as the resident sum,
        // and its count; empty without it.
        [Float64Array, meanPosition ? n : 0],
        [Uint8Array, meanPosition ? n : 0],
      ])
      const settled = (e) => agree[e] >= minViews && (minTriAngleDeg <= 0 || angle[e] >= minTriAngleDeg)
      let nOpen = 0
      for (let e = 0; e < elig.length; e++) if (!settled(e)) open[nOpen++] = e
      for (let k = 0; k < cand.length; k++) {
        if (!nOpen) {
          cache.skip(cand.length - k)
          skipped += cand.length - k
          hooks.onProgress?.(at(1), slabCount * metas.length, 'Checking depth consistency…')
          break
        }
        const other = await cache.take(cand[k])
        compared++
        t = now()
        const otherC = cameraCenter(other)
        const zC = meanPosition ? refDepthOf(m, otherC) : 0
        // One point and one projection, reused over the pixels (denseGeometry.js).
        const projectOther = pixelProjector(other),
          P = { x: 0, y: 0, z: 0 },
          proj = { u: 0, v: 0, depth: 0 }
        let kept = 0
        for (let j = 0; j < nOpen; j++) {
          const e = open[j],
            idx = elig[e]
          P.x = wp[3 * e]
          P.y = wp[3 * e + 1]
          P.z = wp[3 * e + 2]
          const p = projectOther(P.x, P.y, P.z, proj)
          if (!p) {
            open[kept++] = e
            continue
          }
          const cu = Math.round(p.u),
            cv = Math.round(p.v),
            tol = depthTolRel * p.depth
          // Only whether one view at most sees it matters (needHere): counted to two.
          if (
            seen[e] < 2 &&
            cu >= 0 &&
            cu < other.width &&
            cv >= 0 &&
            cv < other.height &&
            !(other.depth[cv * other.width + cu] < 0) && // masked there (MASKED_DEPTH)
            (minTriAngleDeg <= 0 || hasParallax(C, otherC, P, cosMinTri))
          )
            seen[e]++
          let hit = false
          for (let dv = -rad; dv <= rad && !hit; dv++) {
            const y = cv + dv
            if (y < 0 || y >= other.height) continue
            for (let du = -rad; du <= rad; du++) {
              const x = cu + du
              if (x < 0 || x >= other.width) continue
              const od = other.depth[y * other.width + x]
              if (od > 0 && Math.abs(od - p.depth) <= tol) {
                hit = true
                break
              }
            }
          }
          if (hit) {
            agree[e]++
            const od = meanPosition ? depthAt(other, p.u, p.v) : 0
            if (od > 0 && Math.abs(od - p.depth) <= tol && nsum[e] < 255) {
              dsum[e] += consensusDepth(m.depth[idx], zC, od / p.depth, MEAN_REACH * depthTolRel)
              nsum[e]++
            }
            if (minTriAngleDeg > 0) angle[e] = Math.max(angle[e], triangulationAngle(C, otherC, P))
            if (settled(e)) continue
          }
          open[kept++] = e
        }
        nOpen = kept
        checkMs += now() - t
        // The N comparisons dominate a streamed map's time: they take the first
        // 90% of its progress slot, the single fusion pass the rest (see fusionSteps).
        hooks.onProgress?.(at((k + 1) / cand.length), slabCount * metas.length, 'Checking depth consistency…')
      }
      next = iterator.next({ agree, angle, dsum: meanPosition ? dsum : null, nsum: meanPosition ? nsum : null, seen })
    }
  }
  const { reads, hits } = cache.stats
  const stream = {
    compared,
    culled,
    skipped,
    reads,
    hits,
    cacheBytes,
    loadMs: loadMs + cache.stats.loadMs,
    eligMs,
    checkMs,
  }
  // A slab run (opts.slabIndices) hands its counters to the caller that merges them.
  if (!opts.slabIndices && !opts.planOnly) logFusionStream(onLog, stream)
  const out = next.value
  if (out && typeof out === 'object') out.stream = stream
  return out
}

// The reference's eligible pixels for the streamed consistency check (valid depth,
// cost-gated, on the step grid, and — tiled fusion — whose point lands in this slab or
// its halo) and their world points, found once: the check used to unproject every
// pixel again for every candidate and only then drop those outside the slab — with
// narrow slabs that was most of the work. Same pixels, same order, same points as the
// fusion pass. Two passes, count then fill, into exactly sized typed arrays: growable
// JS arrays (push) threw "Invalid array length" past V8's ~2^27-element limit — ~40 M
// eligible px, two 42-Mpx maps — and boxed 8 B per element on the way there.
// Returns { idx: Int32Array(n), wp: Float64Array(3n) } — 28 B per eligible pixel
// (memBudget.js densifyInputBytes charges it).
// `box` ([u0, u1, v0, v1], the slab's pixel box; null: none) limits the walk to it, and
// `rows` ([va, vb), one band of checkBands) to those rows of it.
// `slab.reach` (Point position "mean"): a pixel counts while its point is within its own
// reach of the slab and halo (pixelReach), as in fusionSlabSteps.
export function streamedEligible(m, { step, maxCost, slab = null, box = undefined, rows = null }) {
  const W = m.width,
    H = m.height,
    { depth, cost } = m
  const v0 = rows ? rows[0] : box ? box[2] : 0,
    v1 = rows ? rows[1] : box ? box[3] + 1 : box === null ? 0 : H,
    u0 = box ? box[0] : 0,
    u1 = box ? box[1] + 1 : W
  const unproject = pixelUnprojector(m),
    P = { x: 0, y: 0, z: 0 }
  // A cropped map's planes hold its box alone (depthFileReader.js cropMapPlanes).
  const cu0 = m.crop?.u0 ?? 0,
    cv0 = m.crop?.v0 ?? 0,
    cw = m.crop?.w ?? W
  const reachOf = slab ? pixelReach(m, slab.reach) : null
  const inSlab = (u, v, d) => {
    const ca = Math.floor(unproject(u, v, d, P)[slab.key] * slab.inv)
    const r = reachOf ? reachOf(u, v, d) : 0
    return ca >= slab.lo - r && ca < slab.hi + r
  }
  let n = 0
  for (let v = v0; v < v1; v += step)
    for (let u = u0; u < u1; u += step) {
      const i = (v - cv0) * cw + (u - cu0),
        d = depth[i]
      if (!(d > 0) || cost[i] > maxCost) continue
      if (!slab || inSlab(u, v, d)) n++
    }
  const [idx, wp] = localArrays([
    [Int32Array, n],
    [Float64Array, 3 * n],
  ])
  let e = 0
  for (let v = v0; v < v1 && e < n; v += step)
    for (let u = u0; u < u1; u += step) {
      const i = (v - cv0) * cw + (u - cu0),
        d = depth[i]
      if (!(d > 0) || cost[i] > maxCost) continue
      unproject(u, v, d, P)
      if (slab) {
        const ca = Math.floor(P[slab.key] * slab.inv)
        const r = reachOf ? reachOf(u, v, d) : 0
        if (ca < slab.lo - r || ca >= slab.hi + r) continue
      }
      idx[e] = i
      wp[3 * e] = P.x
      wp[3 * e + 1] = P.y
      wp[3 * e + 2] = P.z
      e++
    }
  return { idx, wp }
}

// The bands of rows a reference's pixels are checked in (fuseDepthMapsStreamed): the
// rows streamedEligible walks (its `box`, or the whole map), cut so that a band holds at
// most `batchPx` grid pixels: [[va, vb), …] in walk order, each starting on the walk's
// grid; one empty band where there are no rows. Both the pass and the check cut them
// here, so they agree on which pixel is which band's.
export function checkBands(m, box, step, batchPx = DENSIFY_CHECK_BATCH_PX) {
  const v0 = box ? box[2] : 0,
    v1 = box ? box[3] + 1 : box === null ? 0 : m.height
  const cols = Math.ceil(Math.max(0, box ? box[1] + 1 - box[0] : m.width) / step),
    rows = Math.ceil(Math.max(0, v1 - v0) / step)
  const per = Math.max(1, Math.floor(batchPx / Math.max(1, cols)))
  const out = []
  for (let r = 0; r < rows; r += per) out.push([v0 + r * step, Math.min(v1, v0 + (r + per) * step)])
  return out.length ? out : [[v0, v0]]
}

export function logFusionStream(
  onLog,
  { compared, culled, skipped = 0, reads, hits, cacheBytes, workers = 1, loadMs = 0, eligMs = 0, checkMs = 0 },
) {
  onLog(
    `Fusion: consistency over ${pluralize(compared, 'map pair')} (${culled} culled as out of view, ` +
      `${skipped} skipped once every pixel was settled); ` +
      `${reads} plane reads, ${hits} cache hits (≤${formatBytes(cacheBytes)} cache${workers > 1 ? ` per worker, ${workers} workers` : ''})`,
    'info',
    'Dense',
  )
  onLog(
    `Fusion timing${workers > 1 ? ` (summed over ${workers} workers)` : ''}: reading maps ${secs(loadMs)}, ` +
      `eligible pixels ${secs(eligMs)}, consistency check ${secs(checkMs)}`,
    'info',
    'Dense',
  )
}
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`
const pctOf = (n, of) => Math.round((100 * n) / Math.max(1, of))

// Fusion in three parts, so a run can be split over workers: the plan (every pre-pass
// over the maps, the preflight and the slab layout; serialisable), the slabs (any
// subset of the plan's, each independent and exact thanks to its halo), and the
// finish (merged counters → logs + summary). `opts.planOnly` returns the plan,
// `opts.plan` + `opts.slabIndices` run those slabs and return { parts, counters };
// without either, one call does all three, as before.
function* fusionSteps(maps, opts = {}, onLog = () => {}, hooks = {}) {
  const plan = opts.plan ?? (yield* fusionPlanSteps(maps, opts, onLog, hooks))
  if (plan.refused) return Object.assign(new Float32Array(0), { nrm: null, summary: null, refused: plan.refused })
  if (opts.planOnly) return plan
  const slabIdx = opts.slabIndices ?? plan.slabs.map((_, i) => i)
  const run = yield* fusionSlabSteps(maps, plan, slabIdx, onLog, hooks)
  if (opts.slabIndices) return run
  return finishFusion(plan, run.counters, run.parts, onLog, hooks)
}

const zeroFusionCounters = () => ({
  considered: 0,
  noDepth: 0,
  highCost: 0,
  failedConsistency: 0,
  kept: 0,
  lowParallax: 0,
  grazing: 0,
  outsideRegion: 0,
  mergedCells: 0,
  isolatedRemoved: 0,
  degenerate: 0,
  overflowCells: 0,
  accBytes: 0,
  cells: 0,
  noNormalMaps: 0,
  passMs: 0,
  finishMs: 0,
})
// Counters of several slab runs as one (sums; the accumulator figure is the largest).
export function mergeFusionCounters(list) {
  const out = zeroFusionCounters()
  for (const c of list)
    for (const k of Object.keys(out)) out[k] = k === 'accBytes' ? Math.max(out[k], c[k]) : out[k] + c[k]
  return out
}

function* fusionSlabSteps(maps, plan, slabIdx, onLog, hooks) {
  const { consistencyPx, depthTolRel, step, minTriAngleDeg, removeIsolated, incidenceOn, cosIncGate, meanPosition } =
    plan.gates
  const { minViews, maxCost, bounds, mergeCell, region, axis, slabs, tiled, halo, visits, firstSlab, est } = plan
  const reach = tiled ? (plan.reach ?? 0) : 0
  const batchPx = plan.checkBatchPx ?? DENSIFY_CHECK_BATCH_PX
  const twoPhotoStereo = plan.twoPhotoStereo === true
  const cosMinTri = Math.cos((minTriAngleDeg * Math.PI) / 180)
  const { onProgress } = hooks
  const inv = 1 / mergeCell,
    axKey = 'xyz'[axis]
  // Cameras for reprojection consistency checks.
  const cams = maps.map((m) => ({ R: m.R, t: m.t, K: m.K, m }))
  // Precompute each camera centre for the triangulation-angle check (WS4).
  const camCenters = cams.map((c) => cameraCenter(c))
  // The views each reference may compare with (fusionViews; null = every map).
  const viewSets = plan.views ? plan.views.map((v) => (v ? new Set(v) : null)) : null
  // Each reference's views, nearest camera first, as the streamed path walks them
  // (fuseDepthMapsStreamed ▸ candidatesOf): a pixel's comparisons stop once it settles,
  // and Point position "mean" averages the views counted until then, so both paths must
  // count them in one order to fuse the same points.
  const viewOrder = cams.map((_, mi) => {
    const c = camCenters[mi]
    const d2 = (ci) =>
      (camCenters[ci][0] - c[0]) ** 2 + (camCenters[ci][1] - c[1]) ** 2 + (camCenters[ci][2] - c[2]) ** 2
    const list = []
    for (let ci = 0; ci < cams.length; ci++) if (ci !== mi && !(viewSets?.[mi] && !viewSets[mi].has(ci))) list.push(ci)
    const dist = new Map(list.map((ci) => [ci, d2(ci)]))
    return Int32Array.from(list.sort((a, b) => dist.get(a) - dist.get(b) || a - b))
  })
  let lastEmit = 0
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

  // Rotate a camera-frame direction to world: n_world = Rᵀ · n_cam (same convention
  // as unproject's rotation block; no translation for a direction).
  // Into `out` (reused per pixel), as pixelUnprojector does for the point.
  const rotToWorld = (m, nx_, ny_, nz_, out) => {
    out.x = m.R[0][0] * nx_ + m.R[1][0] * ny_ + m.R[2][0] * nz_
    out.y = m.R[0][1] * nx_ + m.R[1][1] * ny_ + m.R[2][1] * nz_
    out.z = m.R[0][2] * nx_ + m.R[1][2] * ny_ + m.R[2][2] * nz_
    return out
  }
  const NW = { x: 0, y: 0, z: 0 }
  const NC = [0, 0, 0]
  const counters = zeroFusionCounters()
  const parts = []
  const nT = slabs.length,
    nM = maps.length

  for (const ti of slabIdx) {
    const { lo, hi } = slabs[ti],
      loH = lo - halo,
      hiH = hi + halo
    const within = tiled ? { axis, lo, hi } : null
    const tT = now()
    // A tiled slab's accumulator holds its halo too (planFusionSlabs accCells).
    const accCells = tiled ? (slabs[ti].accCells ?? slabs[ti].cells) * 1.05 : slabs[ti].cells
    let acc = createVoxelAccumulator(mergeCell, bounds, { capacity: Math.ceil(accCells) })
    for (const mi of visits[ti]) {
      const firstVisit = firstSlab[mi] === ti
      // Tiled + streamed with the outline pass's gate counts: the slab reads only its box
      // of the map (depthFileReader.js cropMapPlanes), and a map's first visit adds the
      // counts of the pixels the gates drop instead of walking the whole map for them.
      const cropped = !!(hooks.streaming && tiled && plan.cropReads && plan.slabBoxes && plan.gateCounts?.[mi])
      const m = yield cropped ? { crop: mi, box: plan.slabBoxes[ti]?.[mi] ?? null } : mi
      // This map's pixels unprojected into one reused point (denseGeometry.js).
      const unproject = pixelUnprojector(m),
        P = { x: 0, y: 0, z: 0 }
      // Point position "mean", tiled: how far this pixel's point may move (pixelReach).
      const reachOf = pixelReach(m, reach)
      // Streamed: a check request ↔ { agree, angle, dsum, nsum } (protocol: fusionPlan.js
      // runWithMaps), one per band of the rows (checkBands), asked for as the walk reaches it.
      const checkBox = tiled && plan.slabBoxes ? (plan.slabBoxes[ti]?.[mi] ?? null) : undefined
      const bands = hooks.streaming ? checkBands(m, checkBox, step, batchPx) : null
      const checkOf = (b) => ({
        mi,
        m,
        minViews,
        minTriAngleDeg,
        maxCost,
        depthTolRel,
        consistencyPx,
        step,
        meanPosition,
        slab: tiled ? { key: axKey, inv, lo: loH, hi: hiH, reach } : null,
        box: checkBox,
        rows: bands.length > 1 ? bands[b] : null,
        band: b,
        bands: bands.length,
        slabIndex: ti,
        slabCount: nT,
        plan: {
          visits: visits[ti],
          corners: plan.slabCorners?.[ti] ?? est.corners,
          views: plan.views,
          bands: visits[ti].map(
            (vi) =>
              checkBands(
                maps[vi],
                tiled && plan.slabBoxes ? (plan.slabBoxes[ti]?.[vi] ?? null) : undefined,
                step,
                batchPx,
              ).length,
          ),
        },
      })
      let band = 0
      let checks = hooks.streaming ? yield checkOf(0) : null
      const { width: w, height: h, depth, cost, rgb, normals } = m
      if (!normals && firstVisit) counters.noNormalMaps++
      // Camera centre C = −Rᵀt, for the view-direction normal fallback (stale caches).
      const C = rotToWorld(m, -m.t[0], -m.t[1], -m.t[2], { x: 0, y: 0, z: 0 })
      let mapKept = 0,
        mapConsidered = 0
      const tPass = now()
      let considered = 0,
        noDepth = 0,
        highCost = 0,
        failedConsistency = 0,
        kept = 0
      let lowParallax = 0,
        grazing = 0,
        outsideRegion = 0
      // The streamed check's buffers hold one entry per pixel past the gates below, in
      // this walk's order (fuseDepthMapsStreamed, streamedEligible): `ek` is its position.
      let ek = 0
      // Tiled + streamed, the pixel box of this map's pixels in this slab (fusionPlan.js
      // slab outlines; null: none): only it can hold the slab's pixels, so a later visit
      // walks just the box, and the first (which counts every pixel's gates) unprojects
      // only inside it. Without boxes (undefined) every pixel is unprojected and tested.
      const box = tiled && plan.slabBoxes ? (plan.slabBoxes[ti]?.[mi] ?? null) : undefined
      const boxed = box !== undefined,
        bu0 = box ? box[0] : 0,
        bu1 = box ? box[1] : -1,
        bv0 = box ? box[2] : 0,
        bv1 = box ? box[3] : -1
      const whole = !boxed || (firstVisit && !cropped)
      // Planes of a cropped map hold its box alone: pixel (u, v) is at (v − cv0)·cw + (u − cu0).
      const cu0 = m.crop?.u0 ?? 0,
        cv0 = m.crop?.v0 ?? 0,
        cw = m.crop?.w ?? w
      const countGates = firstVisit && !cropped
      if (firstVisit && cropped) {
        const g = plan.gateCounts[mi]
        noDepth += g.noDepth
        highCost += g.highCost
        considered += g.noDepth + g.highCost
        mapConsidered += g.noDepth + g.highCost
      }
      const vFrom = whole ? 0 : bv0,
        vTo = whole ? h : bv1 + 1,
        uFrom = whole ? 0 : bu0,
        uTo = whole ? w : bu1 + 1
      for (let v = vFrom; v < vTo; v += step) {
        // The next band's checks once the walk reaches its first row.
        while (bands && band + 1 < bands.length && v >= bands[band + 1][0]) {
          checks = yield checkOf(++band)
          ek = 0
        }
        const rowIn = v >= bv0 && v <= bv1
        // Throttled progress: done = mapIdx + rowsDone/h, so the bar glides within a map.
        if (onProgress) {
          const t = now()
          if (t - lastEmit >= DENSE_TUNING.fuseProgressMs) {
            lastEmit = t
            const base = hooks.streaming ? STREAMED_CHECK_SHARE : 0
            onProgress(ti * nM + mi + base + ((1 - base) * v) / h, nT * nM, m.name ?? m.uuid?.slice(0, 8) ?? '')
          }
        }
        for (let u = uFrom; u < uTo; u += step) {
          const idx = (v - cv0) * cw + (u - cu0)
          const d = depth[idx]
          if (!(d > 0)) {
            if (countGates) {
              considered++
              mapConsidered++
              noDepth++
            }
            continue
          }
          if (cost[idx] > maxCost) {
            if (countGates) {
              considered++
              mapConsidered++
              highCost++
            }
            continue
          }
          if (boxed && !(rowIn && u >= bu0 && u <= bu1)) continue // not in this slab
          unproject(u, v, d, P)
          let own = true
          if (tiled) {
            const ca = Math.floor(P[axKey] * inv)
            // A point that may move is checked by every slab it may land in (or in whose
            // halo), each pixel by its own reach; where it lands decides below.
            const r = reachOf ? reachOf(u, v, d) : 0
            if (ca < loH - r || ca >= hiH + r) continue
            own = ca >= lo && ca < hi
          }
          if (own) {
            considered++
            mapConsidered++
          }

          // Geometric consistency: reproject into other maps and require a pixel
          // within a `consistencyPx` radius whose depth agrees (relative tolerance).
          // The radius search makes the check robust to sub-pixel reprojection /
          // PatchMatch noise — a single rounded-pixel probe rejected most valid
          // points (and `consistencyPx` was previously inert: added to a world-unit
          // depth tolerance scaled by 1e-3, i.e. ≈0).
          const rad = Math.max(0, Math.round(consistencyPx))
          const e = ek++
          let agree = checks ? checks.agree[e] : 0,
            seen = checks ? checks.seen[e] : 0,
            maxAngle = checks ? checks.angle[e] : 0,
            dsum = checks?.dsum ? checks.dsum[e] : 0,
            nsum = checks?.nsum ? checks.nsum[e] : 0
          const order = viewOrder[mi]
          for (let oi = 0; oi < order.length && !checks; oi++) {
            const ci = order[oi]
            const c = cams[ci]
            const p = project(c, P.x, P.y, P.z)
            if (!p) continue
            const cu = Math.round(p.u),
              cv = Math.round(p.v)
            if (
              seen < 2 &&
              cu >= 0 &&
              cu < c.m.width &&
              cv >= 0 &&
              cv < c.m.height &&
              !(c.m.depth[cv * c.m.width + cu] < 0) && // masked there (MASKED_DEPTH)
              (minTriAngleDeg <= 0 || hasParallax(camCenters[mi], camCenters[ci], P, cosMinTri))
            )
              seen++
            const tol = depthTolRel * p.depth
            let hit = false
            for (let dv = -rad; dv <= rad && !hit; dv++) {
              const pv = cv + dv
              if (pv < 0 || pv >= c.m.height) continue
              for (let du = -rad; du <= rad; du++) {
                const pu = cu + du
                if (pu < 0 || pu >= c.m.width) continue
                const od = c.m.depth[pv * c.m.width + pu]
                if (od > 0 && Math.abs(od - p.depth) <= tol) {
                  hit = true
                  break
                }
              }
            }
            if (hit) {
              agree++
              const od = meanPosition ? depthAt(c.m, p.u, p.v) : 0
              if (od > 0 && Math.abs(od - p.depth) <= tol) {
                dsum += consensusDepth(d, refDepthOf(m, camCenters[ci]), od / p.depth, MEAN_REACH * depthTolRel)
                nsum++
              }
              // WS4: track the widest triangulation angle among agreeing views. A pixel
              // that only "agrees" at ~0° parallax (sky / distant haze) never reaches
              // minTriAngleDeg, so it is culled below rather than fused into a flyer.
              if (minTriAngleDeg > 0) {
                // camCenters[mi] is the reference centre as an array — triangulationAngle
                // indexes both centres as [x,y,z], so C ({x,y,z}) must NOT be passed here
                // (it reads C[0] as undefined → NaN angle → every pixel culled as low-parallax).
                const ang = triangulationAngle(camCenters[mi], camCenters[ci], P)
                if (ang > maxAngle) maxAngle = ang
              }
              // Stop only when BOTH enough views AND enough parallax are satisfied.
              if (agree >= minViews && (minTriAngleDeg <= 0 || maxAngle >= minTriAngleDeg)) break
            }
          }
          // Two-photo stereo: where at most one other map sees the point, its agreement
          // is all the evidence there is (DENSE_TUNING.filterTwoPhotoStereo).
          const needHere = twoPhotoStereo && seen <= 1 ? 1 : minViews
          if (agree < needHere) {
            if (own) failedConsistency++
            continue
          }
          if (minTriAngleDeg > 0 && maxAngle < minTriAngleDeg) {
            if (own) lowParallax++
            continue
          }
          // Point position 'mean': the point at the mean of its own depth and the
          // agreeing views' (as in COLMAP's fusion), so each view's error averages out
          // instead of every pixel keeping its own map's noise. 'own' leaves nsum 0.
          if (nsum > 0) unproject(u, v, (d + dsum) / (nsum + 1), P)

          // World-space oriented normal: rotate the converged camera-frame normal
          // (nz<0 ⇒ facing camera ⇒ outward for aerial). No normals (stale cache) ⇒
          // view direction (C − P) normalized — always camera-facing, never skipped.
          let nwx, nwy, nwz
          if (normals) {
            // Octahedral (octNormals.js) or, in a map saved before, Float32.
            const nc = normalAt(normals, idx, NC)
            const nw = rotToWorld(m, nc[0], nc[1], nc[2], NW)
            nwx = nw.x
            nwy = nw.y
            nwz = nw.z
          } else {
            nwx = C.x - P.x
            nwy = C.y - P.y
            nwz = C.z - P.z
          }
          const nm = Math.hypot(nwx, nwy, nwz)
          if (nm > 1e-9) {
            nwx /= nm
            nwy /= nm
            nwz /= nm
          } else {
            nwx = 0
            nwy = 0
            nwz = 1
          }
          // Orient toward the camera that saw it. The kernels only keep n_z < 0 in the
          // camera frame, which is not the same as facing the ray for an off-axis
          // oblique surface — such a plane is only representable as −n, and its
          // homography is identical. Poisson needs outward (camera-facing) normals, and
          // averaging opposite normals in one voxel would cancel them.
          if (nwx * (C.x - P.x) + nwy * (C.y - P.y) + nwz * (C.z - P.z) < 0) {
            nwx = -nwx
            nwy = -nwy
            nwz = -nwz
          }

          // WS4 grazing-angle reject: the incidence angle between the surface normal and
          // the viewing ray (C − P). A grazing (edge-on) surface — thin vegetation shells,
          // silhouette fringes — is seen at ~90° incidence (cosInc ≈ 0), where depth is
          // least reliable. Cull below cos(maxIncidenceDeg). The view-direction fallback
          // normal (no per-pixel normal) equals the viewing ray, so cosInc = 1 and it is
          // never culled — the filter is automatically inert on stale/normal-less maps.
          if (incidenceOn) {
            let vx = C.x - P.x,
              vy = C.y - P.y,
              vz = C.z - P.z
            const vm = Math.hypot(vx, vy, vz)
            if (vm > 1e-9) {
              vx /= vm
              vy /= vm
              vz /= vm
              const cosInc = Math.abs(nwx * vx + nwy * vy + nwz * vz)
              if (cosInc < cosIncGate) {
                if (own) grazing++
                continue
              }
            }
          }

          if (region && !regionContains(region, P.x, P.y, P.z)) {
            if (own) outsideRegion++
            continue
          }

          // Stream straight into the voxel merge — no raw point ever exists. A point that
          // moved past this slab and its halo is merged by the slab it landed in (which
          // checked it too); its pixel is still counted here, where it was own.
          const cf = reachOf ? Math.floor(P[axKey] * inv) : 0
          const o = idx * 3
          if (!reachOf || (cf >= loH && cf < hiH)) acc.add(P.x, P.y, P.z, rgb[o], rgb[o + 1], rgb[o + 2], nwx, nwy, nwz)
          if (own) {
            kept++
            mapKept++
          }
        }
      }
      // Every band is asked for, even one the walk had no row of (the check side planned them).
      while (bands && band + 1 < bands.length) yield checkOf(++band)
      counters.considered += considered
      counters.noDepth += noDepth
      counters.highCost += highCost
      counters.failedConsistency += failedConsistency
      counters.kept += kept
      counters.lowParallax += lowParallax
      counters.grazing += grazing
      counters.outsideRegion += outsideRegion
      counters.passMs += now() - tPass
      onLog(
        `Fusion: ${m.name ?? m.uuid?.slice(0, 8) ?? '?'}${tiled ? ` (slab ${ti + 1}/${nT})` : ''} — ${mapKept}/${mapConsidered} px kept ` +
          `(${((100 * mapKept) / Math.max(1, mapConsidered)).toFixed(1)}%)` +
          // The pixel box this slab walks, as shares of the map's columns and rows: what a
          // read of only the box would save.
          (box ? `; box ${pctOf(bu1 - bu0 + 1, w)}% of columns × ${pctOf(bv1 - bv0 + 1, h)}% of rows` : ''),
        'debug',
        'Dense',
      )
    }

    // The slab's own cells: merged, then isolated-cell removal judged with the halo
    // as neighbours, then the halo dropped before finalizing.
    const tFinish = now()
    counters.mergedCells += within ? acc.countWithin(within) : acc.count
    // WS4 post-fusion isolated-cell removal: drop lone low-support cells (fusion noise
    // that slipped the per-pixel gates) with too few occupied neighbours.
    if (removeIsolated) {
      counters.isolatedRemoved += acc.filterIsolated({
        ...plan.gates.isolated,
        within,
        // Judged on step-sized cells: samples every `step` px land about `step` cells apart.
        group: step,
      })
    }
    if (within) acc.restrict(within)
    counters.overflowCells += acc.overflowCells
    counters.accBytes = Math.max(counters.accBytes, acc.bytes)
    const slabCells = acc.count
    counters.cells += slabCells
    // Straight into the cloud's layout, releasing the accumulator on the way.
    // Shared memory (where isolated): a slab the page joins, or the whole cloud, which
    // later workers then read uncopied (core/dense/cloudParts.js).
    const { degenerate, ...part } = acc.finalizeCloud({ shared: true })
    counters.degenerate += degenerate
    // Dropped before the next slab's is built, so the two never hold memory at once.
    // eslint-disable-next-line no-useless-assignment
    acc = null
    counters.finishMs += now() - tFinish
    if (tiled) {
      onLog(
        `Fusion: slab ${ti + 1}/${nT} (${axKey} cells ${Number.isFinite(lo) ? lo : '−∞'}…${Number.isFinite(hi) ? hi : '∞'}) → ` +
          `${slabCells.toLocaleString('en')} points in ${((now() - tT) / 1000).toFixed(1)}s`,
        'debug',
        'Dense',
      )
    }
    if (hooks.onTile) hooks.onTile(part, { index: ti, count: nT })
    else parts.push(part)
  }
  return { parts, counters }
}

// Logs and summary of a fusion run from its (merged) counters; with `parts` (flat
// slabs, in slab order) it also joins the cloud — empty when the slabs went to onTile.
export function finishFusion(plan, counters, parts = [], onLog = () => {}, hooks = {}) {
  const { minViews, maxCost, mergeCell, region, estCells, tiled, bboxStride, slabs, nMaps } = plan
  const { minTriAngleDeg, maxIncidenceDeg, incidenceOn, meanPosition } = plan.gates
  const {
    considered,
    noDepth,
    highCost,
    failedConsistency,
    kept,
    lowParallax,
    grazing,
    outsideRegion,
    mergedCells,
    isolatedRemoved,
    degenerate,
    overflowCells,
    accBytes,
    cells,
    noNormalMaps,
    passMs,
    finishMs,
  } = counters
  const nT = slabs.length
  hooks.onProgress?.(nT * nMaps - 0.02 * nT * nMaps, nT * nMaps, msg('progress.label.packing'))

  // Where did the candidate pixels go? (kept + the cull buckets = considered.)
  const pct = (n) => ((100 * n) / Math.max(1, considered)).toFixed(1)
  onLog(
    `Fusion: ${considered} candidate px → ${kept} kept (${pct(kept)}%); culled ` +
      `${noDepth} no-depth (${pct(noDepth)}%), ${highCost} cost>${maxCost} (${pct(highCost)}%), ` +
      `${failedConsistency} <${minViews} views (${pct(failedConsistency)}%)` +
      `${minTriAngleDeg > 0 ? `, ${lowParallax} <${minTriAngleDeg}° parallax (${pct(lowParallax)}%)` : ''}` +
      `${incidenceOn ? `, ${grazing} >${maxIncidenceDeg}° grazing (${pct(grazing)}%)` : ''}` +
      `${region ? `, ${outsideRegion} outside the region (${pct(outsideRegion)}%)` : ''}; ` +
      `points at ${meanPosition ? 'the mean depth of the agreeing views' : 'their own depth map’s depth'}`,
    'info',
    'Dense',
  )

  // The voxel merge already collapsed the per-source-pixel "shell" duplicates (a
  // surface seen by k views → k coincident points → one averaged cell). Report it.
  if (overflowCells) {
    onLog(
      `Fusion: ${pluralize(overflowCells, 'merged cell')} lay outside the ${bboxStride}-px-sampled scene bounds ` +
        '— merged exactly in the overflow map (thin features the bounds sample missed)',
      'debug',
      'Dense',
    )
  }
  if (mergedCells !== kept) {
    onLog(
      `Fusion: spatial merge cell ${mergeCell.toExponential(2)} — ${kept} → ${mergedCells} pts ` +
        `(−${kept - mergedCells} dupes, ${((100 * (kept - mergedCells)) / Math.max(1, kept)).toFixed(1)}%)`,
      'info',
      'Dense',
    )
  }

  // Audit the pre-flight: how tight was the measured bound, and what did the
  // accumulator actually hold.
  onLog(
    `Fusion: ${mergedCells.toLocaleString('en')} merged cells vs the measured bound ` +
      `${estCells.toLocaleString('en')} (${((100 * mergedCells) / Math.max(1, estCells)).toFixed(0)}%); ` +
      `accumulator held ${formatBytes(accBytes)}${tiled ? ' (largest slab)' : ''}`,
    'info',
    'Dense',
  )
  onLog(
    `Fusion timing${plan.workers > 1 ? ` (summed over ${plan.workers} workers)` : ''}: fusion pass ${secs(passMs)} ` +
      `(unproject, gates, merge), finishing slabs ${secs(finishMs)} (isolated cells, packing)`,
    'info',
    'Dense',
  )
  if (isolatedRemoved) {
    onLog(
      `Fusion: isolated-cell removal — dropped ${pluralize(isolatedRemoved, 'lone cell')} ` +
        `(${((100 * isolatedRemoved) / Math.max(1, mergedCells)).toFixed(1)}% of merged)`,
      'info',
      'Dense',
    )
  }

  // The slabs ({ count, pos, col, nrm }) as the flat [x,y,z,r,g,b] + normals that
  // in-process callers read. The worker takes the slabs through onTile instead.
  let flat
  if (!parts.length) flat = Object.assign(new Float32Array(0), { nrm: null })
  else {
    flat = new Float32Array(cells * 6)
    const nrm = new Float32Array(cells * 3)
    let o = 0
    for (const p of parts) {
      for (let i = 0; i < p.count; i++) {
        const d = (o + i) * 6,
          q = i * 3
        flat[d] = p.pos[q]
        flat[d + 1] = p.pos[q + 1]
        flat[d + 2] = p.pos[q + 2]
        flat[d + 3] = p.col[q]
        flat[d + 4] = p.col[q + 1]
        flat[d + 5] = p.col[q + 2]
      }
      nrm.set(p.nrm, o * 3)
      o += p.count
    }
    flat.nrm = nrm
  }
  if (noNormalMaps) {
    onLog(
      `Fusion: ${noNormalMaps}/${nMaps} ${nounFor(nMaps, 'map')} had no per-pixel normals — ` +
        `used view-direction fallback (re-run depth maps to refresh)`,
      'warn',
      'Dense',
    )
  }
  if (degenerate) {
    onLog(
      `Fusion: ${degenerate}/${cells} ${nounFor(cells, 'cell')} had cancelling normals — set to (0,0,1)`,
      'debug',
      'Dense',
    )
  }

  // Q3: a small, persistable summary so successive dense runs are comparable
  // (attached to the returned typed array — non-breaking for callers that iterate).
  const denom = Math.max(1, considered)
  flat.summary = {
    costMedian: plan.costMedian,
    keptPct: (100 * kept) / denom,
    mergeCell,
    estimatedCells: estCells,
    mergedPct: kept ? (100 * (kept - mergedCells)) / kept : 0,
    isolatedRemoved,
    slabs: nT,
    cullBreakdown: {
      noDepthPct: (100 * noDepth) / denom,
      highCostPct: (100 * highCost) / denom,
      lowViewsPct: (100 * failedConsistency) / denom,
      lowParallaxPct: (100 * lowParallax) / denom,
      grazingPct: (100 * grazing) / denom,
      ...(region ? { outsideRegionPct: (100 * outsideRegion) / denom } : {}),
    },
  }
  flat.count = cells
  return flat
}
