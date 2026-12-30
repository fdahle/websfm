// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// FlexGlue matcher (cvg/FlexGlue; Lindenberger, Sarlin, Miksik & Pollefeys 2026): a
// learned matcher that takes ANY detector's keypoints. Each photo is described once by
// a dense feature map (a frozen DINOv3 ConvNeXt-B, 256 × 64 × 64 from a 512 × 512 view
// of the photo); a pair's transformer attends over both maps, and each keypoint of
// photo A is read out at its predicted place in photo B and paired with the nearest
// keypoint there (mutual, within a distance). The keypoints only ask where to look, so
// SIFT keypoints work as well as learned ones, and no descriptors are read.
//
// Two ONNX graphs (core/models/registry.js):
//   flexglue_descriptor   image [1, 3, 512, 512] RGB in [0, 1] (squashed, bilinear, no
//                         antialiasing) -> features [1, 256, 64, 64]
//   flexglue_matcher(_fast)  features0/1, kpts0/1 [1, N, 2] (pixels, the photo's top-left
//                         corner at 0, so a pixel centre at +0.5), image_size0/1 [1, 2]
//                         (w, h), filter_threshold, max_distance_px, min_covisibility
//                         -> matches0 [1, N0] int64 (index into kpts1 or -1),
//                         mscores0 [1, N0], covisibility_score [1]
//
// WebGPU only: the transformer attends over both 4,096-cell grids, and on CPU WASM the
// attention outgrows the 32-bit address space (ORT fails with an integer overflow).
// Sessions and the feature cache live on the pinned worker (computeClient
// matchFlexGlue); runs are serialized, as ORT sessions are not reentrant.
//
// Pure parts (the model input, the query keypoints, the output) are exported for the tests.

import { createSession, tensor, resolveBackend } from './ort.js'
import { modelUrl } from '../models/registry.js'
import { modelBytes } from '../models/modelCache.js'
import { turnPosition } from './turn.js'

export const FLEXGLUE_INPUT = 512

// The matcher model of a depth (Match Features ▸ FlexGlue depth).
export function flexGlueMatcherModel(depth) {
  return depth === 'fast' ? 'flexglue_matcher_fast' : 'flexglue_matcher'
}
export const FLEXGLUE_DESCRIPTOR = 'flexglue_descriptor'
// The models a FlexGlue run of a depth needs.
export function flexGlueModelIds(depth) {
  return [FLEXGLUE_DESCRIPTOR, flexGlueMatcherModel(depth)]
}

// Bilinear taps along one raster axis for `n` output samples spread over `span` raster
// pixels, as torch.nn.functional.interpolate(align_corners=False) places them: centre
// at (i + 0.5) · span / n − 0.5, clamped into the raster. `flip` reads the axis from its
// far end (a turn).
function axisTaps(n, span, length, flip, scale) {
  const i0 = new Int32Array(n),
    i1 = new Int32Array(n),
    w = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let e = ((i + 0.5) * span) / n // continuous position along the turned axis, edges at 0
    if (flip) e = span - e
    const c = Math.min(length - 1, Math.max(0, e * scale - 0.5))
    const a = Math.floor(c)
    i0[i] = a
    i1[i] = Math.min(a + 1, length - 1)
    w[i] = c - a
  }
  return { i0, i1, w }
}

/**
 * The descriptor's input from a decoded photo: its view turned clockwise by `turn`,
 * squashed to size × size with bilinear sampling and no antialiasing, RGB in [0, 1],
 * planar (CHW). The raster may be a reduced copy of the photo (natW × natH).
 *
 * @param {{ data?: Uint8ClampedArray|Uint8Array, channel?: Uint8Array, width: number, height: number }} raster
 *        RGBA `data`, or one grey `channel`
 * @param {{ natW: number, natH: number, turn?: number, size?: number }} opts
 * @returns {Float32Array} 3 · size · size
 */
export function flexGlueInput(raster, { natW, natH, turn = 0, size = FLEXGLUE_INPUT }) {
  const { width: rw, height: rh } = raster
  const grey = !raster.data
  const px = raster.data ?? raster.channel
  const stride = grey ? 1 : 4
  // Output columns run along the turned photo's x, rows along its y. At 0° and 180° they
  // read the raster's x and y; at 90° and 270° the raster's y and x (unturnPosition).
  const turnedW = turn === 90 || turn === 270 ? natH : natW
  const turnedH = turn === 90 || turn === 270 ? natW : natH
  const sx = rw / natW,
    sy = rh / natH
  let colTaps, rowTaps, colIsX
  if (turn === 90 || turn === 270) {
    colIsX = false
    // 90°: raster y = H − turned x, raster x = turned y. 270°: raster y = turned x, raster x = W − turned y.
    colTaps = axisTaps(size, turnedW, rh, turn === 90, sy)
    rowTaps = axisTaps(size, turnedH, rw, turn === 270, sx)
  } else {
    colIsX = true
    colTaps = axisTaps(size, turnedW, rw, turn === 180, sx)
    rowTaps = axisTaps(size, turnedH, rh, turn === 180, sy)
  }
  const out = new Float32Array(3 * size * size)
  const plane = size * size
  for (let v = 0; v < size; v++) {
    const r0 = rowTaps.i0[v],
      r1 = rowTaps.i1[v],
      rw1 = rowTaps.w[v],
      rw0 = 1 - rw1
    for (let u = 0; u < size; u++) {
      const c0 = colTaps.i0[u],
        c1 = colTaps.i1[u],
        cw1 = colTaps.w[u],
        cw0 = 1 - cw1
      // (x, y) raster indices of the four taps.
      const [xa, xb, ya, yb, wxa, wxb, wya, wyb] = colIsX
        ? [c0, c1, r0, r1, cw0, cw1, rw0, rw1]
        : [r0, r1, c0, c1, rw0, rw1, cw0, cw1]
      const o = v * size + u
      for (let ch = 0; ch < 3; ch++) {
        const k = grey ? 0 : ch
        const p00 = px[(ya * rw + xa) * stride + k],
          p10 = px[(ya * rw + xb) * stride + k],
          p01 = px[(yb * rw + xa) * stride + k],
          p11 = px[(yb * rw + xb) * stride + k]
        out[ch * plane + o] = (wya * (wxa * p00 + wxb * p10) + wyb * (wxa * p01 + wxb * p11)) / 255
      }
    }
  }
  return out
}

/**
 * The keypoints FlexGlue matches for one photo: one per physical point (SIFT's
 * orientation siblings collapse to their canonical keypoint; core/features/
 * orientationSiblings.js), at most `max`, spread over the frame when there are more.
 *
 * @param {import('./keypoints.js').Keypoints} kps
 * @param {{ canon?: Int32Array|null, max?: number }} [opts]
 * @returns {Int32Array} keypoint indices, ascending
 */
export function selectQueryKeypoints(kps, { canon = null, max = 4096 } = {}) {
  const n = kps?.length ?? 0
  const own = []
  for (let i = 0; i < n; i++) if (!canon || canon[i] === i) own.push(i)
  if (!(max > 0) || own.length <= max) return Int32Array.from(own)
  // Exactly `max`, spread: a grid of about `max` cells over the keypoints' extent, then
  // round by round each cell's next keypoint in detection order (strongest first), so
  // every occupied cell gives its best before any gives a second. (One per cell alone,
  // as the subset gate picks, keeps only the occupied cells: a quarter of `max` on a
  // photo whose keypoints cluster.)
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity
  for (const i of own) {
    const x = kps.x(i),
      y = kps.y(i)
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const w = Math.max(1e-6, maxX - minX),
    h = Math.max(1e-6, maxY - minY)
  const cols = Math.max(1, Math.round(Math.sqrt((max * w) / h)))
  const rows = Math.max(1, Math.ceil(max / cols))
  // Each keypoint's rank within its cell (0 = the cell's first), then by rank.
  const seen = new Map()
  const rank = new Int32Array(own.length)
  for (let k = 0; k < own.length; k++) {
    const i = own[k]
    const cx = Math.min(cols - 1, Math.floor(((kps.x(i) - minX) / w) * cols))
    const cy = Math.min(rows - 1, Math.floor(((kps.y(i) - minY) / h) * rows))
    const cell = cy * cols + cx
    const r = seen.get(cell) ?? 0
    rank[k] = r
    seen.set(cell, r + 1)
  }
  const order = Array.from(own.keys()).sort((a, b) => rank[a] - rank[b] || a - b)
  return Int32Array.from(order.slice(0, max).map((k) => own[k])).sort()
}

/**
 * The matcher's keypoint input: each listed keypoint in the turned photo's pixels with
 * the top-left corner at 0 (WebSfM puts pixel centres on integers, FlexGlue at +0.5).
 * → { kpts: Float32Array(2n), size: [w, h] of the turned photo }
 */
export function flexGlueKeypoints(kps, idx, natW, natH, turn = 0) {
  const kpts = new Float32Array(idx.length * 2)
  for (let i = 0; i < idx.length; i++) {
    const [x, y] = turnPosition(kps.x(idx[i]) + 0.5, kps.y(idx[i]) + 0.5, natW, natH, turn)
    kpts[i * 2] = x
    kpts[i * 2 + 1] = y
  }
  const size = turn === 90 || turn === 270 ? [natH, natW] : [natW, natH]
  return { kpts, size }
}

// matches0 / mscores0 → [{ ia, ib, score }] in the indices of the keypoints fed.
export function parseFlexGlueOutput(matches0, mscores0) {
  const out = []
  for (let i = 0; i < matches0.length; i++) {
    const j = Number(matches0[i])
    if (j >= 0) out.push({ ia: i, ib: j, score: mscores0[i] })
  }
  return out
}

// ── Sessions and the per-photo feature cache (the pinned worker) ──

const sessions = new Map() // model id → Promise<InferenceSession>
const features = new Map() // photo key → Float32Array(256 · 64 · 64), most recent last
let runChain = Promise.resolve()

function serialized(fn) {
  const p = runChain.then(fn, fn)
  runChain = p.then(
    () => {},
    () => {},
  )
  return p
}

function session(id, onLog) {
  if (!sessions.has(id)) {
    const p = (async () => {
      const bytes = await modelBytes(modelUrl(id), onLog, 'FlexGlue')
      return createSession(bytes, {}, onLog, 'webgpu')
    })()
    // A failed load is not kept: the next pair tries again (after the user supplies a file).
    p.catch(() => sessions.delete(id))
    sessions.set(id, p)
  }
  return sessions.get(id)
}

function remember(key, value, limit) {
  features.delete(key)
  features.set(key, value)
  while (features.size > Math.max(2, limit)) features.delete(features.keys().next().value)
}

/**
 * Match one pair with FlexGlue.
 *
 * @param {object} args
 * @param {{ key: string, kpts: Float32Array, size: number[] }} args.a  photo A: a cache key
 *        (photo, turn, source), its keypoints from flexGlueKeypoints, the turned size
 * @param {{ key: string, kpts: Float32Array, size: number[] }} args.b
 * @param {(side: 'a'|'b') => Promise<Float32Array>} args.loadInput  the descriptor input of
 *        a photo not in the cache (flexGlueInput of its decoded pixels)
 * @param {'full'|'fast'} [args.depth]
 * @param {number} [args.minConf]  FlexGlue's filter_threshold
 * @param {number} [args.maxDistancePx]  how far the predicted point may lie from its
 *        keypoint, in the 512 px view
 * @param {number} [args.cacheSize]  photos whose features stay in memory
 * @returns {Promise<{ matches: {ia:number, ib:number, score:number}[], covisibility: number, described: number }>}
 *          ia, ib index the keypoints fed
 */
export async function matchFlexGlue(args) {
  const { a, b, loadInput, depth = 'full', minConf = 0.1, maxDistancePx = 1, cacheSize = 64, onLog } = args
  if (!a.kpts.length || !b.kpts.length) return { matches: [], covisibility: NaN, described: 0 }
  return serialized(async () => {
    if ((await resolveBackend()) !== 'webgpu') {
      throw new Error('FlexGlue needs WebGPU (a Chromium browser with a GPU); this browser offers none')
    }
    const first = !sessions.size
    if (first) onLog?.(`FlexGlue: loading the image features and the ${depth} matcher on WebGPU…`)
    // One after the other: ORT's WebGPU backend refuses to create two sessions at once.
    const desc = await session(FLEXGLUE_DESCRIPTOR, onLog)
    const matcher = await session(flexGlueMatcherModel(depth), onLog)
    let described = 0
    const featuresOf = async (side, img) => {
      if (features.has(img.key)) {
        const f = features.get(img.key)
        remember(img.key, f, cacheSize)
        return f
      }
      const input = await loadInput(side)
      const out = await desc.run({ image: await tensor('float32', input, [1, 3, FLEXGLUE_INPUT, FLEXGLUE_INPUT]) })
      const t = out.features ?? out[desc.outputNames[0]]
      const f = await t.getData() // a GPU tensor is read back; the cache keeps CPU copies
      remember(img.key, f, cacheSize)
      described++
      return f
    }
    const t0 = performance.now()
    const fa = await featuresOf('a', a)
    const fb = await featuresOf('b', b)
    const dims = [1, 256, FLEXGLUE_INPUT / 8, FLEXGLUE_INPUT / 8]
    const scalar = (v) => tensor('float32', new Float32Array([v]), [])
    const feeds = {
      features0: await tensor('float32', fa, dims),
      features1: await tensor('float32', fb, dims),
      kpts0: await tensor('float32', a.kpts, [1, a.kpts.length / 2, 2]),
      kpts1: await tensor('float32', b.kpts, [1, b.kpts.length / 2, 2]),
      image_size0: await tensor('float32', Float32Array.from(a.size), [1, 2]),
      image_size1: await tensor('float32', Float32Array.from(b.size), [1, 2]),
      filter_threshold: await scalar(minConf),
      max_distance_px: await scalar(maxDistancePx),
      min_covisibility: await scalar(0),
    }
    const out = await matcher.run(feeds)
    const names = matcher.outputNames
    const m0 = await (out.matches0 ?? out[names[0]]).getData()
    const s0 = await (out.mscores0 ?? out[names[1]]).getData()
    const covisibility = Number((await (out.covisibility_score ?? out[names[2]]).getData())[0])
    const matches = parseFlexGlueOutput(m0, s0)
    const ms = Math.round(performance.now() - t0)
    const line =
      `FlexGlue: ${(a.kpts.length / 2).toLocaleString('en')} × ${(b.kpts.length / 2).toLocaleString('en')} keypoints → ` +
      `${matches.length.toLocaleString('en')} matches in ${ms.toLocaleString('en')} ms` +
      ` (overlap score ${covisibility.toFixed(2)}, ${described} photo${described === 1 ? '' : 's'} described)`
    onLog?.(first ? `${line}, the first pair including the GPU warm-up` : line, first ? 'info' : 'debug')
    return { matches, covisibility, described }
  })
}

// For the tests: forget the sessions and features.
export function resetFlexGlue() {
  sessions.clear()
  features.clear()
  runChain = Promise.resolve()
}
