// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Stage A, one reference image at a time: source-view selection, the sparse depth seed,
// the coarse-to-fine gray pyramid around the PatchMatch kernel (depthMapForImage, with
// its GPU↔CPU validation), the per-map speckle filter, quality presets and Stage A's
// knobs (depthMapSettings). The cross-view filter that follows is geomFilter.js.

import { computeDepthMap, planeCosts } from '../sfm/reconstruction.js'
import { DENSE_TUNING } from '../tuning.js'
import { normalizeRegion } from '../products/region.js'
import { viewIndex, positionsInRegion } from './sparseInput.js'
import { DEPTHMAP_DEFAULTS } from '../defaults.user.js'
import { levelPerturbStarts } from './refineSchedule.js'
import { cameraCenter, triangulationAngle, toScaledPx } from '../sfm/geometry.js'
import { relativePose, project } from './denseGeometry.js'
import { numOpt, boolOpt, DENSE_KNOB_RANGES } from './denseOptions.js'
import {
  projectDensePeakBytes,
  workingPixels,
  streamedRetainedMaps,
  depthMapsUnsavedFor,
  MAX_BUDGET_BYTES,
} from './memBudget.js'
import { formatBytes } from '../formatBytes.js'
import { filterSettings } from './geomFilter.js'
import { buildPlanarPrior, planarSupport, drawPlanarPrior } from './planarPrior.js'
import { MAX_BUFFER_BYTES } from '../bufferLimit.js'
import { bigArrayCaps, localArray, localArrays } from '../bigArray.js'
import { isOct, encodeOctNormals, asFloatNormals, normalAt, normalChannels } from './octNormals.js'
import { planDepthTiles, sourceCropRect, cropK, cropPlane, pasteCore } from './depthTiles.js'

// ── Stage A helpers ──────────────────────────────────────────────────────────

// Pick the best source views for a reference image: candidates that share the
// most sparse 3D points with the reference at a healthy parallax angle. Returns
// up to `maxSources` source uuids, best first.
//   cameras: Map<uuid, { R, t, K }>   sparse: the packed sparse input (sparseInput.js)
//   index: viewIndex(sparse) — pass the run's one index; built here when omitted.
// Walks only the points the reference sees: O(its observations), not O(points).
export function selectSourceViews(cameras, sparse, refUuid, opts = {}, index = viewIndex(sparse)) {
  // maxSources is user-facing (DEPTHMAP_DEFAULTS); the angle window is internal (tuning.js).
  const {
    maxSources = DEPTHMAP_DEFAULTS.maxSources,
    minAngleDeg = DENSE_TUNING.minAngleDeg,
    maxAngleDeg = DENSE_TUNING.maxAngleDeg,
  } = opts
  const refCam = cameras.get(refUuid)
  if (!refCam) return []
  const Cref = cameraCenter(refCam)
  const centers = new Map()
  const score = new Map()

  const { pos, vstart, vcam, viewUuids } = sparse
  const pt = { x: 0, y: 0, z: 0 }
  for (const i of index.get(refUuid) ?? []) {
    pt.x = pos[3 * i]
    pt.y = pos[3 * i + 1]
    pt.z = pos[3 * i + 2]
    for (let k = vstart[i]; k < vstart[i + 1]; k++) {
      const u = viewUuids[vcam[k]]
      if (u === refUuid || !cameras.has(u)) continue
      if (!centers.has(u)) centers.set(u, cameraCenter(cameras.get(u)))
      const ang = triangulationAngle(Cref, centers.get(u), pt)
      if (ang >= minAngleDeg && ang <= maxAngleDeg) score.set(u, (score.get(u) || 0) + 1)
    }
  }
  return [...score.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxSources)
    .map(([u]) => u)
}

/**
 * Whether an image's depth raster carries a mask (1 B/px) in the raster cache
 * (workers/ops/depthRasters.js): its mask file, or, for a photo undistorted on its own
 * grid (a lens, a self-calibration, a rolling-shutter or refraction correction), the
 * pixels the undistortion leaves off the photo (`outside`), even without a mask file.
 * A film scan warps its mask only when it has one.
 */
export const depthRasterMasked = (im) => !!(im.mask || (!im.fid && (im.dist || im.selfCal || im.rs || im.refraction)))

/**
 * Each map's source views for a depth run, and the rasters each map reads: `views`
 * Map<image index, source uuids> (selectSourceViews over the run's one view index) and
 * `uses`, per map in `order`, the indices into `images` of its own raster and its
 * sources', which the raster cache keeps (workers/ops/depthRasters.js) and the memory
 * plan replays (memBudget.js peakLiveRasterBytes). `images`: [{ uuid, R, t, K }].
 */
export function depthRunViews({ images, sparse, order = null, maxSources, minAngleDeg }) {
  const cameras = new Map(images.map((im) => [im.uuid, { R: im.R, t: im.t, K: im.K }]))
  const indexOf = new Map(images.map((im, i) => [im.uuid, i]))
  const index = viewIndex(sparse)
  const run = order ?? images.map((_, i) => i)
  const views = new Map(
    run.map((i) => [i, selectSourceViews(cameras, sparse, images[i].uuid, { maxSources, minAngleDeg }, index)]),
  )
  const uses = run.map((i) => [
    i,
    ...views
      .get(i)
      .map((u) => indexOf.get(u))
      .filter((j) => j != null),
  ])
  return { views, uses, index }
}

// Seed a depth map + depth range for a reference image from the sparse cloud:
// project every point (`pos`, flat xyz: the points the photo sees, workers/ops/dense.js)
// in front of the reference camera, splat its depth to the nearest working pixel; where
// several land on one pixel the nearest wins (a farther one is behind it). Returns
// { seedDepth: Float32Array(w*h), depthMin, depthMax } where the range is a padded
// 5–95th percentile of the seeds.
export function seedDepthFromSparse(refCam, pos, width, height) {
  const seed = new Float32Array(width * height) // 0 ⇒ no seed
  const depths = []
  for (let i = 0; i < pos.length; i += 3) {
    const p = project(refCam, pos[i], pos[i + 1], pos[i + 2])
    if (!p) continue
    const u = Math.round(p.u),
      v = Math.round(p.v)
    if (u < 0 || v < 0 || u >= width || v >= height) continue
    const at = v * width + u
    if (!(seed[at] > 0) || p.depth < seed[at]) seed[at] = p.depth
    depths.push(p.depth)
  }
  if (depths.length < 2) return { seedDepth: seed, depthMin: 0, depthMax: 0 }
  depths.sort((a, b) => a - b)
  const at = (q) => depths[Math.min(depths.length - 1, Math.max(0, Math.round(q * (depths.length - 1))))]
  const lo = at(0.05),
    hi = at(0.95)
  const pad = (hi - lo) * 0.25 || hi * 0.1
  return { seedDepth: seed, depthMin: Math.max(1e-4, lo - pad), depthMax: hi + pad, seeded: depths.length }
}

// ── Coarse-to-fine pyramid helpers (Step 2 — fixes freckle) ──────────────────
// PatchMatch propagates ~1px per red-black sweep, so at high working resolution
// information from the sparse seed can't reach most pixels and each pixel is
// stuck on its random init (salt-and-pepper depth). Running the SAME kernel on a
// gray pyramid — coarsest first, then upsampling each level's depth as the next
// level's full-coverage seed — lets a match found at low resolution propagate
// globally for free. Depth is view-space (invariant under image rescale), so no
// depth value scaling is needed between levels — only the intrinsics scale.

// 2× box-downsample a Uint8 grayscale plane. Floor dims (≥1): an odd last row/column is
// dropped, not squeezed in, so coarse pixel u is exactly fine pixels 2u…2u+1 and the
// coarse grid is the fine one at a factor of exactly ½ (halfScale). Returns { gray,w,h }.
function downsampleGray2x(gray, w, h) {
  const nw = Math.max(1, w >> 1),
    nh = Math.max(1, h >> 1)
  const out = new Uint8Array(nw * nh)
  for (let v = 0; v < nh; v++) {
    const v0 = 2 * v,
      v1 = Math.min(v0 + 1, h - 1)
    for (let u = 0; u < nw; u++) {
      const u0 = 2 * u,
        u1 = Math.min(u0 + 1, w - 1)
      out[v * nw + u] = (gray[v0 * w + u0] + gray[v0 * w + u1] + gray[v1 * w + u0] + gray[v1 * w + u1] + 2) >> 2
    }
  }
  return { gray: out, w: nw, h: nh }
}

// A source's coarser mask, kept with its mask: a source serves the maps of several
// photos, and a mask object that stays the same lets the GPU keep what it derives from it
// (depthMapGpu.js maskTexels).
const halfMasks = new WeakMap()
function halfMask(mask, w, h) {
  let half = halfMasks.get(mask)
  if (!half) halfMasks.set(mask, (half = downsampleMaskMax2x(mask, w, h)))
  return half
}

// 2× max-pool a 0/1 exclusion mask: a downsampled texel is masked if ANY of its
// (up to) four contributors is masked (so a coarse warp can't sample near a
// frame/fiducial edge that the fine mask would have rejected).
function downsampleMaskMax2x(mask, w, h) {
  const nw = Math.max(1, w >> 1),
    nh = Math.max(1, h >> 1)
  const out = new Uint8Array(nw * nh)
  for (let v = 0; v < nh; v++) {
    const v0 = 2 * v,
      v1 = Math.min(v0 + 1, h - 1)
    for (let u = 0; u < nw; u++) {
      const u0 = 2 * u,
        u1 = Math.min(u0 + 1, w - 1)
      out[v * nw + u] = mask[v0 * w + u0] || mask[v0 * w + u1] || mask[v1 * w + u0] || mask[v1 * w + u1] ? 1 : 0
    }
  }
  return out
}

// The coarse/fine factor of a downsampleGray2x axis of `n` fine pixels: exactly ½ (the
// odd last pixel is cropped, not resampled), or 1 for a 1-px axis that cannot halve.
// floor(n/2)/n — what the level dims suggest — is NOT it on an odd axis: 20/41 put the
// far edge of a 41-px level half a coarse pixel off.
const halfScale = (n) => (n >= 2 ? 0.5 : 1)

// Nearest-neighbour upsample a depth plane cw×ch → fw×fh, the inverse of one
// downsampleGray2x step (edge-preserving: keeps depth discontinuities crisp for the next
// level's refinement to sharpen).
// `local`: the plane in the worker's wasm memory (wasmPlanes), outside the buffer pool.
function upsampleDepthNearest(depth, cw, ch, fw, fh, local = false) {
  const out = local ? localArray(Float32Array, fw * fh) : new Float32Array(fw * fh)
  const sx = halfScale(fw),
    sy = halfScale(fh)
  for (let v = 0; v < fh; v++) {
    // Centre-aligned nearest (geometry.js toScaledPx): fine pixel centre v + ½ lands at
    // (v + ½)·½ on the coarse grid, i.e. coarse pixel ⌊v/2⌋; a cropped odd last row
    // takes the last coarse row.
    const sv = Math.min(ch - 1, ((v + 0.5) * sy) | 0)
    for (let u = 0; u < fw; u++) {
      const su = Math.min(cw - 1, ((u + 0.5) * sx) | 0)
      out[v * fw + u] = depth[sv * cw + su]
    }
  }
  return out
}

// Scale intrinsics with independent horizontal/vertical factors — one pyramid step is
// halfScale per axis, which differs only on a 1-px axis. The principal point moves by
// the centre-aligned rule (geometry.js toScaledPx).
function scaleKxy(K, sx, sy) {
  return { fx: K.fx * sx, fy: K.fy * sy, cx: toScaledPx(K.cx, sx), cy: toScaledPx(K.cy, sy) }
}

// Number of pyramid levels so the coarsest longest side is ≈ `coarseLong` (default
// 600 — low enough that even a Medium-quality working image gets a coarse level to
// carry global propagation). 1 level (no pyramid) when the working image is already
// at/under that.
function pyramidLevelCount(w, h, coarseLong = DENSE_TUNING.coarseLong) {
  const long = Math.max(w, h)
  if (long <= coarseLong) return 1
  return Math.floor(Math.log2(long / coarseLong)) + 1
}

// The tiling of a run (settings.tilePx > 0), or null: a level whose crop would pass
// `tilePx` + 2·overlap a side runs in tiles (kernelOnLevel). The overlap covers the window
// and the few pixels propagation needs to settle near a crop's edge; the source margin the
// window's reach through a slanted plane.
function tilingOf(settings, window, depthMin, depthMax) {
  const tilePx = numOpt(settings.tilePx, 0, { int: true, min: 0 })
  if (!(tilePx > 0)) return null
  const overlap = numOpt(settings.tileOverlap, DENSE_TUNING.depthTileOverlap, { int: true, min: 0 })
  // `local`: the whole-level planes tiles are written into go to the worker's wasm memory
  // (settings.wasmPlanes, planDepthRun), outside the tab's buffer pool.
  return {
    tilePx,
    overlap,
    margin: 4 * (window + 1) + 8,
    depthMin,
    depthMax,
    local: settings.wasmPlanes === true,
  }
}

// One kernel call over level `L` ({ gray, w, h, K, srcs }), or, when `tiling` says the
// level is too large, one per tile: each tile's reference crop with its K, the sources
// cropped to what can match it (depthTiles.js sourceCropRect; a source that cannot see
// the tile is left out of it), and the per-pixel inputs in `kopts` (seedDepth,
// seedNormals, prior, the geometric pass's srcDepth) cropped alike; the results are
// written to whole-level planes on each tile's core. `perTile(tile, K)` may add inputs a
// tile needs from its own crop (the planar prior), or return null to keep `keep`'s planes
// there instead of running the kernel. `onTile(done, total)` follows the tiles. Returns
// the kernel's { depth, cost, normals?, width, height }, tiled with `tiles` (their count)
// and `first` (the first tile's inputs and result, for the GPU check).
const levelTiled = (L, tiling) => !!tiling && Math.max(L.w, L.h) > tiling.tilePx + 2 * tiling.overlap

async function kernelOnLevel(fn, L, kopts, tiling, { perTile = null, keep = null, onTile = null } = {}) {
  // The kernels take Float32 normals; a saved map's may be octahedral (octNormals.js).
  if (!levelTiled(L, tiling))
    return fn(
      L.gray,
      L.w,
      L.h,
      L.K,
      L.srcs,
      kopts.seedNormals ? { ...kopts, seedNormals: asFloatNormals(kopts.seedNormals) } : kopts,
    )
  const tiles = planDepthTiles(L.w, L.h, tiling.tilePx, tiling.overlap)
  const npix = L.w * L.h
  const [depth, cost] = tiling.local
    ? localArrays([
        [Float32Array, npix],
        [Float32Array, npix],
      ])
    : [new Float32Array(npix), new Float32Array(npix)]
  // A pixel no tile computed reads as no depth at the highest cost (the kernels' range).
  cost.fill(2)
  // The whole level's normals in 4 B a pixel (octahedral): at 12 B the plane of a map
  // large enough to need tiles would pass one buffer.
  let normals = null,
    first = null
  const pasteFrom = (dm, T) => {
    pasteCore(depth, L.w, dm.depth, T)
    pasteCore(cost, L.w, dm.cost, T)
    if (dm.normals) {
      normals ??= tiling.local ? localArray(Int16Array, 2 * npix) : new Int16Array(2 * npix)
      pasteCore(normals, L.w, isOct(dm.normals) ? dm.normals : encodeOctNormals(dm.normals), T, 2)
    }
  }
  for (let ti = 0; ti < tiles.length; ti++) {
    const T = tiles[ti]
    const tw = T.x1 - T.x0,
      th = T.y1 - T.y0
    const K = cropK(L.K, T.x0, T.y0)
    const extra = perTile ? perTile(T, K) : {}
    if (extra === null) {
      if (keep) pasteFrom(keepCrop(keep, L.w, T), T)
      onTile?.(ti + 1, tiles.length)
      continue
    }
    const srcs = [],
      kept = []
    L.srcs.forEach((s, k) => {
      const r = sourceCropRect({
        refK: L.K,
        srcK: s.K,
        R: s.R,
        t: s.t,
        rect: T,
        dMin: tiling.depthMin,
        dMax: tiling.depthMax,
        srcW: s.w,
        srcH: s.h,
        margin: tiling.margin,
      })
      if (!r) return
      srcs.push({
        gray: cropPlane(s.gray, s.w, r),
        w: r.x1 - r.x0,
        h: r.y1 - r.y0,
        K: cropK(s.K, r.x0, r.y0),
        R: s.R,
        t: s.t,
        mask: s.mask ? cropPlane(s.mask, s.w, r) : null,
      })
      kept.push([k, r])
    })
    if (srcs.length) {
      const o = { ...kopts, ...extra, seed: ((kopts.seed ?? 0) ^ Math.imul(ti + 1, 0x85ebca6b)) >>> 0 }
      if (kopts.seedDepth) o.seedDepth = cropPlane(kopts.seedDepth, L.w, T)
      if (kopts.seedNormals)
        o.seedNormals = asFloatNormals(cropPlane(kopts.seedNormals, L.w, T, normalChannels(kopts.seedNormals)))
      if (kopts.srcDepth)
        o.srcDepth = kept.map(([k, r]) => (kopts.srcDepth[k] ? cropPlane(kopts.srcDepth[k], L.srcs[k].w, r) : null))
      const gray = cropPlane(L.gray, L.w, T)
      const dm = await fn(gray, tw, th, K, srcs, o)
      if (dm) {
        pasteFrom(dm, T)
        first ??= { gray, w: tw, h: th, K, srcs, dm }
      }
    }
    onTile?.(ti + 1, tiles.length)
  }
  return { depth, cost, ...(normals ? { normals } : {}), width: L.w, height: L.h, tiles: tiles.length, first }
}

// `dm`'s planes over tile T's crop, as a tile's kernel result would be.
function keepCrop(dm, w, T) {
  return {
    depth: cropPlane(dm.depth, w, T),
    cost: cropPlane(dm.cost, w, T),
    ...(dm.normals ? { normals: cropPlane(dm.normals, w, T, normalChannels(dm.normals)) } : {}),
  }
}

// Run PatchMatch for one reference image given already-rasterised pixels. `ref`
// and each `sources[i]` carry { gray, width/w, height/h }; cameras carry the
// scaled working K.
//   ref:     { gray, width, height, K, cam:{R,t,K?} }
//   sources: [{ gray, w, h, K, cam }]   (cam = full { R, t, K } pose)
// `computeDepthMapFn` is the per-pixel depth-map kernel (default: the WASM
// implementation). The worker injects a WebGPU backend here when available — both
// share the (refGray, refW, refH, refK, sources, opts) → { depth, cost, w, h }
// contract, so this orchestration is backend-agnostic.
// `pos`: the sparse positions (flat xyz Float64Array; sparseInput.js `pos`).
export async function depthMapForImage(
  ref,
  sources,
  pos,
  settings = {},
  computeDepthMapFn = computeDepthMap,
  hooks = {},
) {
  // window/iterations/bestK are user-facing (DEPTHMAP_DEFAULTS); coarseLong is internal (tuning.js).
  const window = numOpt(settings.window, DEPTHMAP_DEFAULTS.window, { int: true, min: 1 })
  const iterations = numOpt(settings.iterations, DEPTHMAP_DEFAULTS.iterations, { int: true, min: 1 })
  const bestK = numOpt(settings.bestK, 3, { int: true, min: 1 })
  const coarseLong = numOpt(settings.coarseLong, DENSE_TUNING.coarseLong, DENSE_KNOB_RANGES.coarseLong)
  // Bilateral-weighted NCC (mvs.rs Bilateral): σc in grey levels (0 = plain NCC), σs in
  // px, by default the window radius (COLMAP's). The same at every pyramid level.
  const R = DENSE_KNOB_RANGES
  const sigmaColor = numOpt(settings.bilateralSigmaColor, DENSE_TUNING.bilateralSigmaColor, R.bilateralSigmaColor)
  // Every other window row and column (mvs.rs Patch) when 2.
  const windowStep = numOpt(settings.windowStep, DENSE_TUNING.windowStep, DENSE_KNOB_RANGES.windowStep)
  const sigmaSpatial = numOpt(settings.bilateralSigmaSpatial, Math.min(5, Math.max(1, window)), { positive: true })
  const refCamScaled = { R: ref.cam.R, t: ref.cam.t, K: ref.K }
  // Depth range is view-space (resolution-invariant): derive it once from the
  // working-res projection (most sparse points visible → tightest percentiles).
  // A region narrows the depth search to the sparse points inside it.
  const region = normalizeRegion(settings.region)
  const seedPos = region ? positionsInRegion(pos, region) : pos
  const { depthMin, depthMax, seeded } = seedDepthFromSparse(refCamScaled, seedPos, ref.width, ref.height)
  if (!(depthMax > depthMin)) return null // no sparse support → can't bound depth
  const tiling = tilingOf(settings, window, depthMin, depthMax)

  // Relative poses are resolution-independent (R,t only) — shared across levels.
  const src = sources.map((s) => {
    const { R, t } = relativePose(ref.cam, s.cam)
    return { gray: s.gray, w: s.w, h: s.h, K: s.K, R, t, mask: s.mask ?? null }
  })

  // Build the gray pyramid, coarsest → finest. The finest level IS the working
  // resolution, so it reuses ref/src directly (no copy); coarser levels are 2×
  // box-downsampled (masks max-pooled). Each level carries its own scaled K.
  const nLevels = pyramidLevelCount(ref.width, ref.height, coarseLong)
  const finest = {
    gray: ref.gray,
    w: ref.width,
    h: ref.height,
    K: ref.K,
    srcs: src.map((s) => ({ gray: s.gray, w: s.w, h: s.h, K: s.K, R: s.R, t: s.t, mask: s.mask })),
  }
  const levels = [finest]
  for (let l = 1; l < nLevels; l++) {
    const cur = levels[0]
    const dr = downsampleGray2x(cur.gray, cur.w, cur.h)
    const level = {
      gray: dr.gray,
      w: dr.w,
      h: dr.h,
      K: scaleKxy(cur.K, halfScale(cur.w), halfScale(cur.h)),
      srcs: cur.srcs.map((s) => {
        const ds = downsampleGray2x(s.gray, s.w, s.h)
        return {
          gray: ds.gray,
          w: ds.w,
          h: ds.h,
          K: scaleKxy(s.K, halfScale(s.w), halfScale(s.h)),
          R: s.R,
          t: s.t,
          mask: s.mask ? halfMask(s.mask, s.w, s.h) : null,
        }
      }),
    }
    levels.unshift(level)
  }

  // Coarse-to-fine sweep: seed the coarsest from the sparse cloud (the Region's points
  // when one is set, the same `seedPos` the depth range came from — a point outside it
  // would be clamped into the range and could overwrite a good seed on its pixel), then
  // upsample each level's depth as the next (finer) level's full-coverage seed. Coarser
  // levels get more iterations (cheap, and they carry the global propagation).
  if (levels.length > 1) {
    const plan = levels.map((L, li) => `${L.w}×${L.h}×${iterations + (levels.length - 1 - li)}it`).join(' → ')
    hooks.onLog?.(`Coarse-to-fine ${levels.length} levels (${sources.length} src) — ${plan}`, 'debug', 'Dense')
  }
  const baseSeed = (ref.width * 73856093) ^ (ref.height * 19349663)
  // Per-level progress weights (this image is 0..1): a level's cost ≈ its pixels ×
  // its iteration count, so the finest level dominates — the fraction advances after
  // each level resolves (per-sweep would need a callback from the Rust kernel).
  const levelWeight = levels.map((L, li) => L.w * L.h * (iterations + (levels.length - 1 - li)))
  const totalWeight = levelWeight.reduce((a, b) => a + b, 0) || 1
  let doneWeight = 0
  let dm = null,
    prevDepth = null,
    prevW = 0,
    prevH = 0
  // Refinement continues across levels rather than restarting (refineSchedule.js).
  const perturbStarts = levelPerturbStarts(levels.map((_, li) => iterations + (levels.length - 1 - li)))
  for (let li = 0; li < levels.length; li++) {
    const L = levels[li]
    let seedDepth
    if (li === 0) {
      const camL = { R: ref.cam.R, t: ref.cam.t, K: L.K }
      seedDepth = seedDepthFromSparse(camL, seedPos, L.w, L.h).seedDepth
    } else {
      seedDepth = upsampleDepthNearest(prevDepth, prevW, prevH, L.w, L.h, !!tiling?.local && levelTiled(L, tiling))
    }
    const levelIters = iterations + (levels.length - 1 - li) // coarsest gets the most
    const doneBefore = doneWeight
    dm = await kernelOnLevel(
      computeDepthMapFn,
      L,
      {
        depthMin,
        depthMax,
        seedDepth,
        window,
        iterations: levelIters,
        bestK,
        seed: (baseSeed ^ (li * 0x9e3779b1)) >>> 0,
        perturbStart: perturbStarts[li],
        sigmaSpatial,
        sigmaColor,
        viewSelection: settings.viewSelection === 'acmh' ? 'acmh' : 'bestk',
        windowStep,
        threads: numOpt(settings.threads, 0, { int: true, min: 0 }),
      },
      tiling,
      { onTile: (d, n) => hooks.onProgress?.((doneBefore + (levelWeight[li] * d) / n) / totalWeight) },
    )
    if (!dm) return null
    if (dm.tiles) hooks.onLog?.(`Level ${L.w}×${L.h} in ${dm.tiles} tiles of ≤${tiling.tilePx} px`, 'debug', 'Dense')
    prevDepth = dm.depth
    prevW = L.w
    prevH = L.h
    doneWeight += levelWeight[li]
    hooks.onProgress?.(doneWeight / totalWeight)
  }

  // ACMP (Xu & Tao 2020): the credible pixels of the finished map, triangulated in the image,
  // give every pixel inside a triangle a planar prior (planarPrior.js), and PatchMatch runs
  // again at the working resolution from this map with that prior in its cost (mvs.rs
  // prior_cost). The paper's α 0.18, γ 0.5, σ_d = range / 64, σ_n = 5°.
  if (boolOpt(settings.planarPrior, DENSE_TUNING.planarPrior)) {
    const L = levels[levels.length - 1]
    const ppOpts = {
      grid: DENSE_TUNING.priorGrid,
      maxCost: numOpt(settings.priorMaxCost, DENSE_TUNING.priorMaxCost, DENSE_KNOB_RANGES.priorMaxCost),
    }
    // A tiled level triangulates the support points of the whole map once and draws the
    // prior (16 B a pixel) tile by tile, so each tile gets the prior the whole map would.
    const pt = { support: 0, triangles: 0, covered: 0 }
    const pack = (pp) => {
      pt.support = pp.support
      pt.triangles += pp.triangles
      pt.covered += pp.covered
      if (!(pp.covered > 0)) return null
      const npix = pp.depth.length
      const prior = new Float32Array(4 * npix)
      for (let i = 0; i < npix; i++) {
        prior[4 * i] = pp.depth[i]
        prior[4 * i + 1] = pp.normal[3 * i]
        prior[4 * i + 2] = pp.normal[3 * i + 1]
        prior[4 * i + 3] = pp.normal[3 * i + 2]
      }
      return prior
    }
    const kopts = {
      depthMin,
      depthMax,
      seedDepth: dm.depth,
      seedNormals: dm.normals ?? null,
      priorAlpha: DENSE_TUNING.priorAlpha,
      priorGamma: DENSE_TUNING.priorGamma,
      priorSigD: (depthMax - depthMin) / 64,
      priorSigN: (DENSE_TUNING.priorSigNDeg * Math.PI) / 180,
      window,
      iterations: numOpt(settings.priorIterations, DENSE_TUNING.priorIterations, DENSE_KNOB_RANGES.priorIterations),
      bestK,
      seed: (baseSeed ^ 0x2545f491) >>> 0,
      perturbStart: DENSE_TUNING.priorPerturbStart,
      sigmaSpatial,
      sigmaColor,
      viewSelection: settings.viewSelection === 'acmh' ? 'acmh' : 'bestk',
      windowStep,
      threads: numOpt(settings.threads, 0, { int: true, min: 0 }),
    }
    let next = null
    if (levelTiled(L, tiling)) {
      const sup = planarSupport({ depth: dm.depth, cost: dm.cost, width: L.w, height: L.h }, L.K, ppOpts)
      next = await kernelOnLevel(computeDepthMapFn, L, kopts, tiling, {
        keep: dm,
        perTile: (T) => {
          const prior = pack(drawPlanarPrior(sup, T))
          return prior ? { prior } : null
        },
      })
    } else {
      const prior = pack(buildPlanarPrior({ depth: dm.depth, cost: dm.cost, width: L.w, height: L.h }, L.K, ppOpts))
      if (prior) next = await computeDepthMapFn(L.gray, L.w, L.h, L.K, L.srcs, { ...kopts, prior })
    }
    hooks.onLog?.(
      `Planar prior: ${pt.support} support points, ${pt.triangles} triangles, ` +
        `${((100 * pt.covered) / (L.w * L.h)).toFixed(0)} % of pixels covered`,
      'debug',
      'Dense',
    )
    if (next) dm = next
  }

  // GPU↔CPU validation (WebGPU port), over every source:
  //   1. cost consistency — score the GPU's own final (depth, normal) with the Rust cost
  //      a CPU run uses (mvs.rs plane_costs). Judged on the median difference
  //      (DENSE_TUNING.gpuCheckWarn / gpuCheckMax): `gpuCheck.ok` false means the GPU
  //      computes something else, and the caller moves the run to the CPU.
  //   2. convergence — the median final cost; PatchMatch should pull this well
  //      below the ~1.0 of random/unmatched (the signal the sweeps actually work).
  // A tiled map is checked on its first tile, with that tile's crops (the whole images
  // would not fit the CPU cost's memory on the frames that need tiles).
  let gpuCheck = null
  const { tiles, first, ...result } = dm
  const V = first ?? { gray: ref.gray, w: ref.width, h: ref.height, K: ref.K, srcs: src, dm: result }
  if (hooks.validate && V.srcs.length && !(tiles && !first)) {
    const vd = V.dm
    const k = Math.min(Math.max(bestK, 1), V.srcs.length) // reported best-K (upper bound)
    const stride = Math.max(1, Math.floor(vd.depth.length / 4000))
    const idx = []
    const hyps = []
    for (let i = 0; i < vd.depth.length; i += stride) {
      const n = vd.normals ? normalAt(vd.normals, i, [0, 0, 0]) : [0, 0, -1]
      idx.push(i)
      hyps.push({ u: i % V.w, v: (i / V.w) | 0, depth: vd.depth[i], n })
    }
    const cpu = await planeCosts(V.gray, V.w, V.h, V.K, V.srcs, hyps, {
      window,
      bestK,
      sigmaSpatial,
      sigmaColor,
      windowStep,
    })
    const costs = idx.map((i) => vd.cost[i]).sort((a, b) => a - b)
    // No reference (planeCosts refused the input): no verdict either way.
    const diffs = cpu ? idx.map((i, j) => Math.abs(cpu[j].agg - vd.cost[i])).sort((a, b) => a - b) : []
    const n = diffs.length
    const at = (q) => (n ? diffs[Math.min(n - 1, Math.floor(q * n))] : 0)
    gpuCheck = {
      rms: n ? Math.sqrt(diffs.reduce((s, d) => s + d * d, 0) / n) : 0,
      median: at(0.5),
      p90: at(0.9),
      max: n ? diffs[n - 1] : 0,
      n,
      ok: !(at(0.5) > DENSE_TUNING.gpuCheckMax),
    }
    const medCost = costs.length ? costs[costs.length >> 1] : 0
    hooks.onLog?.(
      `GPU validate: cost consistency RMS ${gpuCheck.rms.toExponential(2)} (median ${gpuCheck.median.toExponential(2)}, ` +
        `90 % ${gpuCheck.p90.toExponential(2)}, max ${gpuCheck.max.toExponential(2)}) ` +
        `over ${n} px${first ? ' of the first tile' : ''}; median final cost ${medCost.toFixed(3)} (${V.srcs.length} src, best-${k})`,
      gpuCheck.median > DENSE_TUNING.gpuCheckWarn ? 'warn' : 'info',
      'Dense',
    )
  }

  // Carry the seeding diagnostics through so the caller can log them.
  return { ...result, depthMin, depthMax, seeded, ...(gpuCheck ? { gpuCheck } : {}) }
}

// The geometric-consistency pass for one image (ACMP's last stage, Xu & Tao 2020; COLMAP's
// geom_consistency): PatchMatch again at the working resolution from the image's finished
// map, each source's cost raised by the forward–backward reprojection error through that
// source's own finished depth (mvs.rs Geom). It needs every map of the run first.
// `photo`: { depth, normals } of the reference; `srcDepth`: the sources' depth planes, in
// `sources` order (null where missing). The depth range and seeding are depthMapForImage's.
export async function geomDepthMapForImage(
  ref,
  sources,
  pos,
  photo,
  srcDepth,
  settings = {},
  computeDepthMapFn = computeDepthMap,
) {
  const window = numOpt(settings.window, DEPTHMAP_DEFAULTS.window, { int: true, min: 1 })
  const bestK = numOpt(settings.bestK, 3, { int: true, min: 1 })
  const region = normalizeRegion(settings.region)
  const seedPos = region ? positionsInRegion(pos, region) : pos
  const { depthMin, depthMax, seeded } = seedDepthFromSparse(
    { R: ref.cam.R, t: ref.cam.t, K: ref.K },
    seedPos,
    ref.width,
    ref.height,
  )
  if (!(depthMax > depthMin)) return null
  const srcs = sources.map((s) => {
    const { R, t } = relativePose(ref.cam, s.cam)
    return { gray: s.gray, w: s.w, h: s.h, K: s.K, R, t, mask: s.mask ?? null }
  })
  const sigmaColor = numOpt(
    settings.bilateralSigmaColor,
    DENSE_TUNING.bilateralSigmaColor,
    DENSE_KNOB_RANGES.bilateralSigmaColor,
  )
  const L = { gray: ref.gray, w: ref.width, h: ref.height, K: ref.K, srcs }
  const dm = await kernelOnLevel(
    computeDepthMapFn,
    L,
    {
      depthMin,
      depthMax,
      seedDepth: photo.depth,
      seedNormals: photo.normals ?? null,
      srcDepth,
      geomWeight: numOpt(settings.geomWeight, DENSE_TUNING.geomWeight, { min: 0 }),
      geomMax: numOpt(settings.geomMax, DENSE_TUNING.geomMaxPx, { positive: true }),
      window,
      iterations: numOpt(settings.geomIterations, DENSE_TUNING.geomIterations, { int: true, min: 1 }),
      bestK,
      seed: ((ref.width * 73856093) ^ (ref.height * 19349663) ^ 0x5bd1e995) >>> 0,
      perturbStart: DENSE_TUNING.geomPerturbStart,
      sigmaSpatial: numOpt(settings.bilateralSigmaSpatial, Math.min(5, Math.max(1, window)), { positive: true }),
      sigmaColor,
      viewSelection: settings.viewSelection === 'acmh' ? 'acmh' : 'bestk',
      windowStep: numOpt(settings.windowStep, DENSE_TUNING.windowStep, DENSE_KNOB_RANGES.windowStep),
      threads: numOpt(settings.threads, 0, { int: true, min: 0 }),
    },
    tilingOf(settings, window, depthMin, depthMax),
  )
  if (!dm) return null
  const { tiles: _tiles, first: _first, ...result } = dm
  return { ...result, depthMin, depthMax, seeded }
}

// Post-process one depth plane to suppress the noise the per-image photometric
// PatchMatch leaves behind (the cross-view geometric check only happens later, at
// fusion). Two effects in a single (2·radius+1)² pass over valid pixels:
//   • speckle / flying-pixel removal — a valid pixel whose depth disagrees with
//     its local median by more than `relTol` (relative), or that sits in a region
//     with fewer than `minValidNeighbors` valid depths, is dropped (set to 0).
//   • smoothing — surviving pixels are set to the local median (edge-preserving),
//     unless `smooth` is false.
// Pure: returns { depth: Float32Array, removed, smoothed }; input is not mutated.
// The median of the 3×3 window centred on `idx`, or 0 when any of its nine depths is a
// hole (the caller then takes the general path). Paeth's median-of-9 network: 19
// compare-swaps leave the median in the middle slot.
function median9(depth, idx, w) {
  let a0 = depth[idx - w - 1],
    a1 = depth[idx - w],
    a2 = depth[idx - w + 1],
    a3 = depth[idx - 1],
    a4 = depth[idx],
    a5 = depth[idx + 1],
    a6 = depth[idx + w - 1],
    a7 = depth[idx + w],
    a8 = depth[idx + w + 1],
    t
  if (!(a0 > 0 && a1 > 0 && a2 > 0 && a3 > 0 && a5 > 0 && a6 > 0 && a7 > 0 && a8 > 0)) return 0
  if (a1 > a2) ((t = a1), (a1 = a2), (a2 = t))
  if (a4 > a5) ((t = a4), (a4 = a5), (a5 = t))
  if (a7 > a8) ((t = a7), (a7 = a8), (a8 = t))
  if (a0 > a1) ((t = a0), (a0 = a1), (a1 = t))
  if (a3 > a4) ((t = a3), (a3 = a4), (a4 = t))
  if (a6 > a7) ((t = a6), (a6 = a7), (a7 = t))
  if (a1 > a2) ((t = a1), (a1 = a2), (a2 = t))
  if (a4 > a5) ((t = a4), (a4 = a5), (a5 = t))
  if (a7 > a8) ((t = a7), (a7 = a8), (a8 = t))
  if (a0 > a3) a3 = a0
  if (a5 > a8) a5 = a8
  if (a4 > a7) ((t = a4), (a4 = a7), (a7 = t))
  if (a3 > a6) a6 = a3
  if (a1 > a4) a4 = a1
  if (a2 > a5) a2 = a5
  if (a4 > a7) a4 = a7
  if (a4 > a2) ((t = a4), (a4 = a2), (a2 = t))
  if (a6 > a4) a4 = a6
  if (a4 > a2) a4 = a2
  return a4
}

// The filter's options, resolved once (filterDepthMap, filterDepthMapChunked).
function filterOptions(opts) {
  return {
    radius: numOpt(opts.radius, 1, { int: true, min: 1 }),
    relTol: numOpt(opts.relTol, DEPTHMAP_DEFAULTS.filterRelTol / 100, { positive: true }),
    minValidNeighbors: numOpt(opts.minValidNeighbors, 4, { int: true, min: 0 }),
    smooth: boolOpt(opts.smooth, true),
  }
}

// Rows v0…v1−1 of the filter into `out`; returns the counts for those rows. Each output
// pixel reads only `depth`, so row blocks can run in any order or with pauses between.
function filterRows(depth, out, w, h, v0, v1, { radius, relTol, minValidNeighbors, smooth }) {
  // The window's valid depths, kept sorted as they arrive (insertion into a fixed
  // buffer): a JS array pushed and comparator-sorted per pixel cost ~15 s on each
  // 27 MP map of a film block at High.
  const win = new Float64Array((2 * radius + 1) ** 2)
  let removed = 0,
    smoothed = 0
  for (let v = v0; v < v1; v++) {
    for (let u = 0; u < w; u++) {
      const idx = v * w + u
      const d = depth[idx]
      if (!(d > 0)) continue // already a hole
      // A full 3×3 window inside the map (most pixels at the default radius): its
      // median from a fixed 19-comparison network, the same value as the sort below,
      // about four times faster.
      if (radius === 1 && u > 0 && v > 0 && u < w - 1 && v < h - 1) {
        const med = median9(depth, idx, w)
        if (med > 0) {
          if (Math.abs(d - med) > relTol * med) {
            removed++
            continue
          }
          out[idx] = smooth ? med : d
          if (smooth && med !== d) smoothed++
          continue
        }
      }
      let n = 0
      for (let dv = -radius; dv <= radius; dv++) {
        const vv = v + dv
        if (vv < 0 || vv >= h) continue
        for (let du = -radius; du <= radius; du++) {
          const uu = u + du
          if (uu < 0 || uu >= w) continue
          const nd = depth[vv * w + uu]
          if (nd > 0) {
            let j = n++
            while (j > 0 && win[j - 1] > nd) {
              win[j] = win[j - 1]
              j--
            }
            win[j] = nd
          }
        }
      }
      if (n < minValidNeighbors) {
        removed++
        continue
      } // isolated → drop
      const med = win[n >> 1]
      if (Math.abs(d - med) > relTol * med) {
        removed++
        continue
      } // speckle → drop
      out[idx] = smooth ? med : d
      if (smooth && med !== d) smoothed++
    }
  }
  return { removed, smoothed }
}

export function filterDepthMap(depth, w, h, opts = {}) {
  const out = new Float32Array(depth.length)
  const { removed, smoothed } = filterRows(depth, out, w, h, 0, h, filterOptions(opts))
  return { depth: out, removed, smoothed }
}

// The same filter in blocks of rows, awaiting `pause()` between them: the depth worker
// runs it while the next map matches on the GPU, and a pause lets that map's next band be
// submitted instead of leaving the GPU idle for the whole filter. Same output.
// `out`: where the filtered plane goes (a wasm-backed plane of the finished map), else new.
export async function filterDepthMapChunked(
  depth,
  w,
  h,
  opts = {},
  pause = async () => {},
  rowsPerBlock = 64,
  out = new Float32Array(depth.length),
) {
  const o = filterOptions(opts)
  let removed = 0,
    smoothed = 0
  for (let v0 = 0; v0 < h; v0 += rowsPerBlock) {
    const r = filterRows(depth, out, w, h, v0, Math.min(h, v0 + rowsPerBlock), o)
    removed += r.removed
    smoothed += r.smoothed
    if (v0 + rowsPerBlock < h) await pause()
  }
  return { depth: out, removed, smoothed }
}

// ── Step 3: quality presets + derived params ─────────────────────────────────
// Metashape-style *relative* quality presets replace an absolute pixel count as
// the primary control. Each preset is a fraction of the largest native image
// dimension; the derived working longest-side is floored at 200px (below that a
// depth map is useless). `ultra` = native resolution (no downscale).
const QUALITY_FRACTION = { low: 1 / 8, medium: 1 / 4, high: 1 / 2, ultra: 1 }

// Resolve a quality preset + the largest native image dimension → working maxDim.
export function qualityToMaxDim(quality, nativeLongSide) {
  const f = QUALITY_FRACTION[quality] ?? QUALITY_FRACTION.medium
  return Math.max(200, Math.round((nativeLongSide || 0) * f))
}

// The working long side a GPU run can upload: a map is one texture, so a side past the
// device's maxTextureDimension2D fails, and its CPU fallback holds the same pixels in
// WebAssembly memory. Returns { maxDim, held }: `held` when the limit lowered it (only
// where the images are larger than the limit; a smaller image is never scaled up).
export function holdToTextureLimit(maxDim, nativeLongSide, texLimit) {
  const working = Math.min(maxDim, nativeLongSide || maxDim)
  if (!(texLimit > 0) || working <= texLimit) return { maxDim, held: false }
  return { maxDim: texLimit, held: true }
}

// The working size a depth run takes for `quality` within `budget` (memBudget.js
// projectDensePeakBytes over the images' real working sizes): the quality's own size
// when it fits, else the largest size below it that does, rather than refusing, as
// fusion re-plans its step. Not the next preset down: on very large frames that halves
// the size when a little less would have fitted. `sizes`: [{ width, height }] of each
// image's working basis (native, or the film canonical frame). `poolCap`: what of it may
// sit in ArrayBuffers (with `wasmPlanes` the projection's `pool`, else all of it). Returns
// { quality, maxDim, proj, reduced } (`quality` as asked; `reduced` when the size was
// lowered) or null when not even Low's size fits; `proj` is the chosen size's projection.
export const DEPTH_QUALITY_ORDER = ['ultra', 'high', 'medium', 'low']
const FIT_STEP_PX = 50 // a lowered size is a multiple of this, so the log reads plainly
export function fitDepthQuality({
  quality,
  sizes,
  budget,
  poolCap = Infinity,
  backend = 'wasm',
  nSources = 6,
  streamMaps = true,
  geomConsistency = true,
  full = false,
  tilePx = 0,
  tileOverlap = 0,
  wasmPlanes = false,
  uses = null,
}) {
  const nativeLong = sizes.reduce((m, s) => Math.max(m, s.width || 0, s.height || 0), 0)
  const project = (maxDim) =>
    projectDepthRun({
      sizes,
      uses,
      maxDim,
      backend,
      nSources,
      streamMaps,
      geomConsistency,
      full,
      tilePx,
      tileOverlap,
      wasmPlanes,
    })
  const fits = (p) => p.total <= budget && p.pool <= poolCap
  const asked = DEPTH_QUALITY_ORDER.includes(quality) ? quality : 'medium'
  const top = qualityToMaxDim(asked, nativeLong)
  const proj = project(top)
  if (fits(proj)) return { quality: asked, maxDim: top, proj, reduced: false }
  const floor = Math.min(top, qualityToMaxDim('low', nativeLong))
  if (!fits(project(floor))) return null
  // The peak grows with the working size, so the largest size that fits is a bisection
  // between Low's size (fits) and the asked one (does not), in FIT_STEP_PX steps.
  let lo = Math.ceil(floor / FIT_STEP_PX)
  let hi = Math.ceil(top / FIT_STEP_PX) - 1
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (fits(project(mid * FIT_STEP_PX))) lo = mid
    else hi = mid - 1
  }
  // Low's own size may sit between two steps; when the step above it does not fit, it is
  // the answer.
  let maxDim = Math.max(floor, lo * FIT_STEP_PX)
  let fit = project(maxDim)
  if (!fits(fit)) fit = project((maxDim = floor))
  return { quality: asked, maxDim, proj: fit, reduced: true }
}

// A depth run's projected peak at `maxDim` (memBudget.js projectDensePeakBytes over the
// images' working sizes), with `tilePx` the tiled run's. `uses` (per map in run order,
// the indices into `sizes` of the rasters it reads) charges the rasters held at once
// instead of every one; `sizes[i].masked` adds a colour photo's mask. A map whose largest plane would
// pass one buffer cannot be held at all: its total is Infinity. Whole, that is the
// kernel's normals (12 B a pixel); tiled, the normals are octahedral (4 B) and the largest
// planes are the depth, the cost and the photo's RGBA raster (4 B each).
function projectDepthRun({
  sizes,
  uses = null,
  maxDim,
  backend,
  nSources,
  streamMaps,
  geomConsistency,
  full,
  tilePx,
  tileOverlap,
  wasmPlanes = false,
}) {
  const pixels = sizes.map((s) => workingPixels(s.width, s.height, maxDim))
  const proj = projectDensePeakBytes({
    nImages: sizes.length,
    maxDim,
    nSources,
    backend,
    pixels,
    grey: sizes.map((s) => !!s.grey),
    masked: sizes.map((s) => !!s.masked),
    rasterUses: uses,
    retainedMaps: streamMaps ? streamedRetainedMaps(depthMapsUnsavedFor(15 * Math.max(0, ...pixels))) : sizes.length,
    filterMaps: geomConsistency && !streamMaps ? sizes.length : 0,
    planarPrior: full,
    geomPass: full,
    geomCacheMaps: DENSE_TUNING.geomDepthCache,
    tilePx,
    tileOverlap,
    wasmPlanes,
  })
  if ((proj.tiles > 0 ? 4 : 12) * Math.max(0, ...pixels) > MAX_BUFFER_BYTES) proj.total = proj.pool = Infinity
  return proj
}

// May a run keep its planes in WebAssembly memory (wasmPlanes)? Its finished maps go to
// the page in shared memory, so the page must be cross-origin isolated.
export const depthWasmPlanesAvailable = () => bigArrayCaps().shared

// The working size and tiling of a depth run. A map runs whole when it fits as it is: on
// the GPU no larger than its texture side (`texLimit`), and within `budget`. Past either,
// it runs in tiles (DENSE_TUNING.depthTilePx, depthMap.js kernelOnLevel) when that keeps a
// larger size: tiles hold one tile on the GPU instead of the map, so a map past the
// texture side or the GPU's share of the budget fits. `maxDim` set: that size, tiled when
// it passes the texture side or only fits tiled; else the size for `quality`
// (fitDepthQuality), tiled or not, whichever is larger.
// `budget` is what the run may hold in ArrayBuffers (the tab's buffer share at most).
// `ramBudget` (Settings ▸ Compute's whole limit) above it, with `wasmOk` (shared memory,
// depthWasmPlanesAvailable) and streamed maps: when the plan in buffers does not reach the
// size, a tiled plan with its planes in WebAssembly memory (`wasmPlanes`), outside the
// pool, is tried within `ramBudget`, its buffers still within `budget`; it is taken when it
// keeps a larger size. `uses`: each map's rasters, as projectDepthRun takes them (null:
// every raster held for the whole run). Returns { maxDim, tilePx (0 = whole), proj, reduced, wasmPlanes }
// or null when not even Low's size fits.
export function planDepthRun({
  quality,
  maxDim = null,
  sizes,
  uses = null,
  budget,
  ramBudget = 0,
  wasmOk = false,
  backend = 'wasm',
  texLimit = null,
  nSources = 6,
  streamMaps = true,
  geomConsistency = true,
  full = false,
  tilePx = DENSE_TUNING.depthTilePx,
  tileOverlap = DENSE_TUNING.depthTileOverlap,
}) {
  const nativeLong = sizes.reduce((m, s) => Math.max(m, s.width || 0, s.height || 0), 0)
  const base = { sizes, uses, backend, nSources, streamMaps, geomConsistency, full }
  const tiling = { tilePx, tileOverlap }
  const overTex = (d) => backend === 'gpu' && texLimit > 0 && Math.min(d, nativeLong) > texLimit
  const canWasm = wasmOk && streamMaps && tilePx > 0 && ramBudget > budget
  const inWasm = (fit) => fit && { ...fit, tilePx, wasmPlanes: true }
  if (maxDim > 0) {
    const whole = projectDepthRun({ ...base, maxDim, tilePx: 0 })
    const tiled = projectDepthRun({ ...base, maxDim, ...tiling })
    const useTiles = overTex(maxDim) || (whole.total > budget && tiled.total < whole.total)
    const plain = { maxDim, tilePx: useTiles ? tilePx : 0, proj: useTiles ? tiled : whole, reduced: false }
    if (canWasm && plain.proj.total > budget) {
      const wasm = projectDepthRun({ ...base, maxDim, ...tiling, wasmPlanes: true })
      if (wasm.total <= ramBudget && wasm.pool <= budget) return inWasm({ maxDim, proj: wasm, reduced: false })
    }
    return { ...plain, wasmPlanes: false }
  }
  const plainPlan = () => {
    const whole = fitDepthQuality({ quality, budget, ...base })
    if (whole && !whole.reduced && !overTex(whole.maxDim)) return { ...whole, tilePx: 0 }
    const tiled = fitDepthQuality({ quality, budget, ...base, ...tiling })
    if (tiled && (!whole || overTex(whole.maxDim) || tiled.maxDim > whole.maxDim)) return { ...tiled, tilePx }
    return whole ? { ...whole, tilePx: 0 } : null
  }
  const plain = plainPlan()
  if (!canWasm || (plain && !plain.reduced)) return plain && { ...plain, wasmPlanes: false }
  const wasm = fitDepthQuality({ quality, budget: ramBudget, poolCap: budget, ...base, ...tiling, wasmPlanes: true })
  if (wasm && (!plain || wasm.maxDim > plain.maxDim)) return inWasm(wasm)
  return plain && { ...plain, wasmPlanes: false }
}

// The log's warning when the fit lowered the working size (planDepthRun `reduced`):
// `asked` px for `quality` would need `need` bytes (Infinity: a plane past one browser
// buffer), the run works at `maxDim` px projected at `fitBytes` within `budget`.
// `inBuffers`: `budget` is what the run may hold in ArrayBuffers (else the whole memory
// limit, a run with wasmPlanes). Raising the budget is advised where it helps (`canRaise`;
// by default below the tab's buffer share, MAX_BUDGET_BYTES, which buffers never pass).
export function depthStepDownText({ quality, asked, need, budget, maxDim, fitBytes, inBuffers = true, canRaise }) {
  const atShare = inBuffers && budget >= MAX_BUDGET_BYTES
  const raise = canRaise ?? !atShare
  return (
    `Quality '${quality}' at ${asked.toLocaleString('en')} px ` +
    (Number.isFinite(need)
      ? `would need ≈ ${formatBytes(need)} against the ${formatBytes(budget)} ${inBuffers ? 'budget' : 'memory limit'}`
      : `would hold a plane larger than one browser buffer (${formatBytes(MAX_BUFFER_BYTES)})`) +
    ` — working at ${maxDim.toLocaleString('en')} px, the largest size that fits ` +
    (atShare
      ? `the ${formatBytes(budget)} of buffers a browser tab may hold`
      : `the ${formatBytes(budget)} ${inBuffers ? 'budget' : 'memory limit'}`) +
    ` (≈ ${formatBytes(fitBytes)}).` +
    (raise ? ' Raise the memory budget (Settings ▸ Compute) for a larger size.' : '')
  )
}

// The method a run uses (DEPTHMAP_DEFAULTS.method): 'full' or 'fast', 'auto' (or blank) =
// full on the GPU, fast on the CPU, where the full chain costs several times the time.
export function resolveDepthMethod(setting, onGpu) {
  if (setting === 'full' || setting === 'fast') return setting
  return onGpu ? 'full' : 'fast'
}

// The view selection a call uses when the store did not set it: ACMH on the GPU, best-K on
// the CPU (the Auto method's choice).
export function resolveViewSelection(setting, onGpu) {
  if (setting === 'acmh' || setting === 'bestk') return setting
  return onGpu ? 'acmh' : 'bestk'
}

// Per-image best-K from the number of available source views: average roughly the
// better half, clamped to [1, 4] (occlusion-robust without over-smoothing).
export function autoBestK(nSources) {
  return Math.min(4, Math.max(1, Math.ceil(nSources / 2)))
}

// Stage A's knobs (workers/ops/dense.js computeDepthMaps), read through the engine-
// boundary checks above: a blank / non-finite / out-of-range value takes its default.
// bestK null ⇒ auto per image; maxDim (the store resolves Quality into it) defaults to
// 800 px when absent. The cross-view filter's four come from filterSettings.
export function depthMapSettings(settings = {}) {
  return {
    quality: Object.hasOwn(QUALITY_FRACTION, settings.quality) ? settings.quality : DEPTHMAP_DEFAULTS.quality,
    maxDim: numOpt(settings.maxDim, 800, { int: true, min: 1 }),
    maxSources: numOpt(settings.maxSources, DEPTHMAP_DEFAULTS.maxSources, { int: true, min: 1 }),
    minAngleDeg: numOpt(settings.minAngleDeg, DENSE_TUNING.minAngleDeg, DENSE_KNOB_RANGES.minAngleDeg),
    window: numOpt(settings.window, DEPTHMAP_DEFAULTS.window, { int: true, min: 1 }),
    iterations: numOpt(settings.iterations, DEPTHMAP_DEFAULTS.iterations, { int: true, min: 1 }),
    bestK: numOpt(settings.bestK, null, { int: true, min: 1 }),
    speckleFilter: boolOpt(settings.speckleFilter, DEPTHMAP_DEFAULTS.speckleFilter),
    filterRadius: numOpt(settings.filterRadius, 1, { int: true, min: 1 }),
    filterRelTol: numOpt(settings.filterRelTol, DEPTHMAP_DEFAULTS.filterRelTol / 100, { positive: true }),
    coarseLong: numOpt(settings.coarseLong, DENSE_TUNING.coarseLong, DENSE_KNOB_RANGES.coarseLong),
    geomConsistency: boolOpt(settings.geomConsistency, DEPTHMAP_DEFAULTS.geomConsistency),
    ...filterSettings(settings),
    streamMaps: boolOpt(settings.streamMaps, false),
  }
}
