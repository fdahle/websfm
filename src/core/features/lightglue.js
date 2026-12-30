// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// LightGlue matcher wrapper — the learned joint matcher, one network per detector.
// Replaces brute-force NN + Lowe ratio: it takes BOTH images' keypoints +
// descriptors and emits correspondences directly. Runs via core/features/ort.js (same
// lazy/cached session pattern as learnedDetect.js). Its output still flows through
// the store's verifyMatches (F-RANSAC) + inlierSpread gates unchanged.
//
// Model I/O (fabio-sim LightGlue-ONNX v1.0.0 `superpoint_lightglue_fused_cpu`,
// public/models/lightglue.onnx — 1.4k-node graph with fused MultiHeadAttention/
// LayerNormalization/Gelu; the old v0.1.0 export was 9.7k nodes of dynamic-shape
// bookkeeping that made ORT's WebGPU EP hang in warm-up. Outputs verified
// bit-identical between the two exports; keep the fused one):
//   in : kpts0,kpts1 [1,N,2] float — keypoints normalized to ~[-1,1] via
//        (kpt − [w/2,h/2]) / (max(w,h)/2). There is NO image-size input, so this
//        normalization MUST be applied here (fabio-sim convention) — the #1
//        correctness risk; a wrong scale/centre silently degrades matches.
//        desc0,desc1 [1,N,256] float — SuperPoint descriptors.
//   out: matches0 [M,2] int64 index pairs (i0,i1) + mscores0 [M] float conf.
//        The parser also still accepts the old per-kpt assignment format
//        ([1,N], index into image1, −1 = unmatched) so a custom model swap
//        keeps working. The first run logs the actual dims so it's auditable.

import { createSession, tensor, resolveBackend } from './ort.js'
import {
  estimateHomographyRansac,
  planGuidedTiles,
  kptIndicesInRect,
  dedupeGuidedMatches,
  marginFromResiduals,
} from './guidedTiles.js'
import { sliceDescriptorRows } from './subsetGate.js'
import { turnCentred } from './turn.js'
import { descriptorsAsFloat } from './siftDescriptors.js'
import { modelUrl } from '../models/registry.js'
import { modelBytes } from '../models/modelCache.js'

// Sessions are cached per `${modelKey}:${backend}` — a modelKey can hold both a
// WebGPU and a WASM session if we fall back mid-run (see below).
const sessions = new Map()
const warmedUp = new Set()
// Once the WebGPU path is proven unusable for a modelKey (hang/error on the
// one-time warm-up) we pin CPU WASM for the rest of the session so we don't pay
// the failed-GPU cost on every pair.
const pinnedWasm = new Set()

// ORT InferenceSessions are NOT reentrant: two concurrent `session.run()` calls on
// one wasm session deadlock/corrupt (the 7-way freeze this module used to hit).
// LightGlue is pinned to worker 0 (one heavy session), so serialize every run
// through a promise chain — any caller, present or future, queues rather than
// interleaves. Defense in depth alongside the store's serial dispatch for the
// LightGlue matcher. `fn` is retried-agnostic: the chain advances on both fulfil
// and reject so one failed pair can't wedge the queue.
let runChain = Promise.resolve()
function serialized(fn) {
  const p = runChain.then(fn, fn)
  runChain = p.then(
    () => {},
    () => {},
  )
  return p
}

// LightGlue's transformer used to be hard-pinned to CPU: the old fabio-sim export
// (opset-lower, ~9.7k nodes dominated by dynamic-shape bookkeeping) thrashed on
// ORT's WebGPU EP. On ORT 1.27's much-improved JSEP it can run on the GPU, so the
// GPU path is now *attemptable* (controlled by `useGpu`, auto-on when available)
// with a self-healing CPU
// fallback: if the one-time warm-up hangs past this budget or throws, we drop the
// GPU session, pin WASM, and re-run on CPU. Nothing downstream changes — same
// graph, same outputs, still gated by verifyMatches (F-RANSAC).
const GPU_WARMUP_TIMEOUT_MS = 30000

// LightGlue weights are trained per detector, so the caller names the model
// (core/features/learnedDetectors.js matcherModelId: 'lightglue' for SuperPoint,
// 'lightglue_disk' for DISK, 'lightglue_aliked' for ALIKED — websfm's own export with
// the same I/O, scripts/models/export-aliked.py — and 'lightglue_sift' for SIFT, whose
// keypoints carry scale and orientation, scripts/models/export-sift-lightglue.py). Downloaded on demand and served from Cache Storage
// (see core/models/); getSession resolves the URL to bytes before createSession.
// The model id doubles as the session-cache key, so both can be warm at once.
function resolveModel(args) {
  const modelId = args.modelId ?? 'lightglue'
  return { model: args.model ?? modelUrl(modelId), modelKey: args.modelKey ?? modelId }
}

// Resolve which backend to *try* for this run. WASM if the GPU path was already
// disproven for this model, or if the caller didn't opt in, or if the machine has
// no usable WebGPU adapter (resolveBackend gates that to Chromium + adapter).
async function chooseBackend(modelKey, preferGpu) {
  if (pinnedWasm.has(modelKey)) return 'wasm'
  if (preferGpu && (await resolveBackend()) === 'webgpu') return 'webgpu'
  return 'wasm'
}

function getSession(model, modelKey, backend, onLog) {
  const key = `${modelKey}:${backend}`
  if (!sessions.has(key)) {
    sessions.set(
      key,
      (async () => {
        onLog?.(
          `LightGlue: first run — backend ${backend}` +
            `${
              backend === 'webgpu' ? ' (experimental GPU path; auto-falls back to CPU on failure)' : ' (CPU WASM)'
            }; loading model…`,
        )
        const bytes = await modelBytes(model, onLog, 'LightGlue')
        const session = await createSession(bytes, {}, onLog, backend)
        onLog?.(
          `LightGlue: runtime ready — weights ${modelKey} (backend ${backend}; inputs [${session.inputNames}] → outputs [${session.outputNames}])`,
        )
        return session
      })(),
    )
  }
  return sessions.get(key)
}

/** Free the sessions of a model key, once the matches under way are done. */
export function releaseLightGlue(modelKey) {
  return serialized(async () => {
    const open = ['webgpu', 'wasm'].map((backend) => `${modelKey}:${backend}`).filter((key) => sessions.has(key))
    const held = open.map((key) => sessions.get(key))
    for (const key of open) sessions.delete(key)
    warmedUp.delete(modelKey)
    pinnedWasm.delete(modelKey)
    for (const s of await Promise.allSettled(held)) await s.value?.release()
  })
}

// Race a promise against a timeout so a hung WebGPU warm-up can't wedge the whole
// match run. The underlying run() can't actually be cancelled — on timeout we
// abandon it and switch to CPU — but that leak is one-time and only on failure.
function withTimeout(promise, ms, label) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

// Backend-aware tail for the one-time warm-up log line: the "tens of seconds"
// warning is a CPU-WASM fact — printing it on the (sub-second-per-pair) WebGPU
// path is misleading exactly when the user is watching for a hang.
function warmupHint(backend) {
  return backend === 'webgpu'
    ? ' (compiling GPU shaders; times out + falls back to CPU if it hangs)…'
    : '; single-thread wasm can take tens of seconds per pair…'
}

// int64 (BigInt64Array) / int32 → plain number.
function num(data, i) {
  const v = data[i]
  return typeof v === 'bigint' ? Number(v) : v
}

// LightGlue's expected keypoint normalization (see header). Centre on the image,
// scale by half the longer side → roughly [-1,1]. `kps` is typed
// (core/features/keypoints.js); the first `n`, or the keypoints listed in `idx`.
// `turn`: the clockwise quarter turns the image's descriptors were detected at
// (core/features/turn.js) — its keypoints, kept in its own pixels, are fed as the
// detector saw them, so positions and descriptors describe the same turned image.
// `scaleOri` (SIFT LightGlue): two more numbers per keypoint, its scale and
// orientation, as upstream's `add_scale_ori` concatenates them. It was trained on
// OpenCV SIFT at 1,024 px, whose keypoint size is twice the blob sigma, so the scale
// is 2·sigma·1024 / long side (sigma: the stored scale, full-resolution px). The
// orientation is 0: keypoints do not store it, and it changes few matches.
export function normalizeKpts(kps, w, h, { n = kps.length, idx = null, turn = 0, scaleOri = false } = {}) {
  const m = idx ? idx.length : n
  const kw = scaleOri ? 4 : 2
  const out = new Float32Array(m * kw)
  const cx = w / 2,
    cy = h / 2,
    s = Math.max(w, h) / 2 || 1,
    toTrain = 2048 / (Math.max(w, h) || 1)
  for (let i = 0; i < m; i++) {
    const k = idx ? idx[i] : i
    const [u, v] = turnCentred((kps.x(k) - cx) / s, (kps.y(k) - cy) / s, turn)
    out[i * kw] = u
    out[i * kw + 1] = v
    if (scaleOri) out[i * kw + 2] = kps.scale(k) * toTrain
  }
  return out
}

// Parse an ONNX LightGlue output map into {ia,ib,score}[] (ia→image A, ib→image B).
function parseMatches(out, session, minConf) {
  // Locate matches0 + mscores0 by name (fall back to output order).
  const names = session.outputNames
  const mName = names.find((nm) => /matches0/i.test(nm)) || names[0]
  const sName = names.find((nm) => /(mscores0|scores0|matching_scores0)/i.test(nm))
  const mT = out[mName]
  const sT = sName ? out[sName] : null
  const mData = mT.data
  const sData = sT ? sT.data : null
  const dims = mT.dims

  const matches = []
  if (dims.length >= 2 && dims[dims.length - 1] === 2) {
    // [M,2] index-pair format: each row is (i0, i1).
    const M = mData.length / 2
    for (let k = 0; k < M; k++) {
      const score = sData ? num(sData, k) : 1
      if (score < minConf) continue
      matches.push({ ia: num(mData, k * 2), ib: num(mData, k * 2 + 1), score })
    }
  } else {
    // Per-keypoint assignment: mData[i] = index into image1, or −1 if unmatched.
    for (let i = 0; i < mData.length; i++) {
      const j = num(mData, i)
      if (j < 0) continue
      const score = sData ? num(sData, i) : 1
      if (score < minConf) continue
      matches.push({ ia: i, ib: j, score })
    }
  }
  return { matches, dims, sName }
}

// One session.run on already-prepared, already-normalized feed arrays → parsed
// matches. THROWS on run failure so the caller decides whether to fall back to
// another backend (it does NOT itself switch backends). `first` guards the WebGPU
// warm-up with a timeout + watchdog; on CPU WASM run() blocks the worker loop so
// no watchdog fires there (its per-pair cost is logged after the fact by callers).
//
// feedsSpec: { kptsA:Float32Array(nA·kw), kptsB, descsA:Float32Array(nA·dim), descsB,
//              nA, nB, dim, kw } — coords already normalized (kw 2, or 4 with scale and
//              orientation), descriptors already sliced.
async function runPair(session, backend, feedsSpec, { minConf = 0, first = false, onLog } = {}) {
  const { kptsA, kptsB, descsA, descsB, nA, nB, dim, kw = 2 } = feedsSpec
  const feeds = {
    kpts0: await tensor('float32', kptsA, [1, nA, kw]),
    kpts1: await tensor('float32', kptsB, [1, nB, kw]),
    desc0: await tensor('float32', descsA, [1, nA, dim]),
    desc1: await tensor('float32', descsB, [1, nB, dim]),
  }
  const watchdog =
    first && backend === 'webgpu'
      ? setInterval(() => {
          onLog?.(
            `LightGlue: still matching ${nA}×${nB} on ${backend}… if this drags for minutes, ` +
              'the GPU warm-up will time out and fall back to CPU',
          )
        }, 15000)
      : null
  let out
  try {
    // Guard only the first WebGPU run with a timeout — that's where a bad JSEP
    // graph would hang; steady-state runs on a proven session run unguarded.
    out =
      backend === 'webgpu' && first
        ? await withTimeout(session.run(feeds), GPU_WARMUP_TIMEOUT_MS, 'LightGlue WebGPU warm-up')
        : await session.run(feeds)
  } finally {
    if (watchdog) clearInterval(watchdog)
  }
  return parseMatches(out, session, minConf)
}

// Resolve a session + backend for one serialized LightGlue invocation and return a
// `run(feedsSpec, { first })` bound to it that transparently self-heals a failed
// WebGPU run to CPU WASM (pins WASM for the rest of the session). Resolving the
// session once here lets a multi-tile run (matchLightGlueTiled) reuse it across
// coarse pass + every tile instead of re-choosing per call.
async function openRun(modelKey, model, useGpu, minConf, onLog) {
  let backend = await chooseBackend(modelKey, useGpu)
  let session = await getSession(model, modelKey, backend, onLog)
  const run = async (feedsSpec, { first = false } = {}) => {
    try {
      const r = await runPair(session, backend, feedsSpec, { minConf, first, onLog })
      return { ...r, backend }
    } catch (err) {
      if (backend !== 'webgpu') throw err
      // GPU path failed (hang→timeout, unsupported op, device lost). Disprove it
      // for this model, drop the bad session, and re-run this feed on CPU WASM.
      onLog?.(
        `LightGlue: WebGPU path failed (${err?.message || err}) — falling back to CPU WASM for the rest of this run`,
      )
      pinnedWasm.add(modelKey)
      sessions.delete(`${modelKey}:webgpu`)
      backend = 'wasm'
      session = await getSession(model, modelKey, 'wasm', onLog)
      const r = await runPair(session, backend, feedsSpec, { minConf, first, onLog })
      return { ...r, backend }
    }
  }
  return { run, getBackend: () => backend }
}

// Build a feedsSpec for a prefix-capped image pair (the plain, non-tiled path).
// Prefix cap keeps the strongest (keypoints arrive score-sorted), and because
// it's a prefix the returned indices are valid in the caller's full arrays as-is.
function prefixFeeds(kpsA, descA, wA, hA, kpsB, descB, wB, hB, maxKeypoints, turnA = 0, turnB = 0, scaleOri = false) {
  const dim = kpsA.length ? descA.length / kpsA.length : 256
  const cap = maxKeypoints > 0 ? maxKeypoints : Infinity
  const nA = Math.min(kpsA.length, cap)
  const nB = Math.min(kpsB.length, cap)
  return {
    spec: {
      kptsA: normalizeKpts(kpsA, wA, hA, { n: nA, turn: turnA, scaleOri }),
      kptsB: normalizeKpts(kpsB, wB, hB, { n: nB, turn: turnB, scaleOri }),
      descsA: descA.subarray(0, nA * dim),
      descsB: descB.subarray(0, nB * dim),
      nA,
      nB,
      dim,
      kw: scaleOri ? 4 : 2,
    },
    capped: nA < kpsA.length || nB < kpsB.length,
  }
}

/**
 * Match two images with LightGlue.
 *
 * @param {object} args
 * @param {Keypoints} args.kpsA  keypoints of image A (original px; core/features/keypoints.js)
 * @param {Float32Array} args.descA          A's descriptors, N_a × dim row-major
 * @param {number} args.wA @param {number} args.hA  A's original image size (px)
 * @param {Keypoints} args.kpsB
 * @param {Float32Array} args.descB
 * @param {number} args.wB @param {number} args.hB
 * @param {number} [args.minConf=0]  drop matches below this LightGlue confidence
 * @param {number} [args.maxKeypoints=2048]  cap per image (0 = all). Attention is
 *        O(N²) so this is THE runtime lever; keypoints arrive score-sorted from
 *        detection, so taking the prefix keeps the strongest.
 * @param {boolean} [args.useGpu=false]  opt into the experimental WebGPU backend
 *        (Chromium + adapter only; self-heals to CPU WASM on failure)
 * @param {boolean} [args.scaleOri=false]  feed each keypoint's scale and orientation
 *        too (SIFT LightGlue; see normalizeKpts)
 * @returns {Promise<{ matches: {ia:number,ib:number,score:number}[] }>}
 *          ia indexes kpsA, ib indexes kpsB (same convention as the brute-force path)
 */
export async function matchLightGlue(args) {
  const { kpsA, wA, hA, kpsB, wB, hB, minConf = 0, maxKeypoints = 2048, useGpu = false, onLog } = args
  // Stored SIFT is uint8 RootSIFT (core/features/siftDescriptors.js); the network reads floats.
  const descA = descriptorsAsFloat(args.descA),
    descB = descriptorsAsFloat(args.descB)
  const { turnA = 0, turnB = 0, scaleOri = false } = args
  const { model, modelKey } = resolveModel(args)
  const { spec, capped } = prefixFeeds(kpsA, descA, wA, hA, kpsB, descB, wB, hB, maxKeypoints, turnA, turnB, scaleOri)

  // Serialize: ORT sessions are not reentrant (see `serialized`). Everything from
  // session resolution through run() lives inside the mutex; only the feed arrays
  // (already built above) are prepared outside it.
  return serialized(async () => {
    const { run, getBackend } = await openRun(modelKey, model, useGpu, minConf, onLog)
    // Mark warm-up STARTED (not finished): with serial dispatch pairs run one at a
    // time now, but flipping the flag before the first await also stops any future
    // re-entrant caller from each claiming to be "first".
    const first = !warmedUp.has(modelKey)
    if (first) {
      warmedUp.add(modelKey)
      onLog?.(
        `LightGlue: first match ${spec.nA}×${spec.nB} keypoints` +
          `${capped ? ` (capped from ${kpsA.length}×${kpsB.length}, strongest kept)` : ''}` +
          ` — one-time graph warm-up${warmupHint(getBackend())}`,
      )
    }
    const tRun = performance.now()
    const { matches, dims, sName, backend } = await run(spec, { first })
    const ms = Math.round(performance.now() - tRun)
    if (first) {
      onLog?.(
        `LightGlue: first match ${spec.nA}×${spec.nB} kpts → ${matches.length} correspondences in ` +
          `${ms} ms on ${backend} (matches0 dims [${dims}]${sName ? '' : ', no score output'})`,
      )
    }
    // Per-pair timing at 'debug' for EVERY pair — a slow-but-alive run is then
    // distinguishable from a hang in the console.
    onLog?.(`LightGlue: ${spec.nA}×${spec.nB} kpts → ${matches.length} matches in ${ms} ms on ${backend}`, 'debug')
    return { matches }
  })
}

/**
 * Coarse-to-fine tiled LightGlue: match a pair at full keypoint density in bounded
 * memory. Match a capped coarse subset → fit a homography H (A→B) on the verified
 * coarse matches → tile A, map each tile through H (+ parallax margin) into B → run
 * LightGlue tile-vs-region at full local density → merge with one-to-one dedupe.
 *
 * Falls back cleanly to the plain capped path (identical output shape) when there
 * aren't enough coarse matches or H is a poor guide (scene too 3D / too little
 * overlap) — a fallback, not a failure. Return shape is identical to
 * matchLightGlue, so the store's verify/gate path is untouched.
 *
 * @param {object} args  matchLightGlue args, plus:
 * @param {number} [args.coarseKeypoints=1024]  per-image cap for the coarse pass
 * @param {number} [args.coarseGateMin=8]  coarse matches below this ⇒ the pair
 *        doesn't overlap: return the coarse result directly (the caller's
 *        minMatches gate skips the pair) instead of falling back to the plain
 *        capped match. The coarse pass is the LightGlue pair gate — the store's
 *        brute-force subset gate never runs for this matcher.
 * @param {number} [args.tileBudget=2048]  max keypoints per tile side (attention budget)
 * @param {number} [args.guideMinMatches=24]  min coarse matches to attempt a guide
 * @param {number} [args.guideMinInliers=15]  min H-inliers for a usable guide
 * @param {number} [args.guideMinInlierRatio=0.15]  min H-inlier fraction for a usable guide
 * @param {number} [args.guideRelThresh=0.001]  guide-H RANSAC threshold as a fraction
 *        of the image diagonal (floored at 3 px). The guide only needs locality —
 *        the margin absorbs looseness — so on large frames with relief this must be
 *        far looser than a verification threshold or every real pair falls back.
 * @param {number} [args.tileMinKps=32]  skip a tile with fewer kps than this on either side
 * @returns {Promise<{ matches: {ia:number,ib:number,score:number}[] }>}
 */
export async function matchLightGlueTiled(args) {
  const {
    kpsA,
    wA,
    hA,
    kpsB,
    wB,
    hB,
    minConf = 0,
    maxKeypoints = 2048, // cap for the plain fallback path
    coarseKeypoints = 1024,
    coarseGateMin = 8,
    tileBudget = 2048,
    guideMinMatches = 24,
    guideMinInliers = 15,
    guideMinInlierRatio = 0.15,
    guideRelThresh = 0.001,
    tileMinKps = 32,
    useGpu = false,
    turnA = 0,
    turnB = 0,
    scaleOri = false,
    onLog,
  } = args
  const descA = descriptorsAsFloat(args.descA),
    descB = descriptorsAsFloat(args.descB)
  const { model, modelKey } = resolveModel(args)
  const dim = kpsA.length ? descA.length / kpsA.length : 256

  // One mutex acquisition for the WHOLE tiled run (coarse + every tile) — all runs
  // reuse the single session `run` opened here. The fallback path stays inside too,
  // so it must NOT call the public matchLightGlue (which would re-enter this same
  // mutex and deadlock); it runs a prefix pass through `run` directly.
  return serialized(async () => {
    const { run, getBackend } = await openRun(modelKey, model, useGpu, minConf, onLog)
    // Consume the one-time warm-up flag on the first sub-run of this invocation.
    let first = !warmedUp.has(modelKey)
    if (first) warmedUp.add(modelKey)
    const consumeFirst = () => {
      const f = first
      first = false
      return f
    }

    // Plain prefix run through the already-open session (fallback + coarse pass).
    const runPrefix = async (cap) => {
      const { spec } = prefixFeeds(kpsA, descA, wA, hA, kpsB, descB, wB, hB, cap, turnA, turnB, scaleOri)
      const { matches } = await run(spec, { first: consumeFirst() })
      return matches
    }

    // 1. Coarse pass on the strongest coarseKeypoints per image.
    const nCoarseA = Math.min(kpsA.length, coarseKeypoints)
    const nCoarseB = Math.min(kpsB.length, coarseKeypoints)
    if (first) {
      onLog?.(`LightGlue tiled: first match — one-time graph warm-up on the coarse pass` + warmupHint(getBackend()))
    }
    const coarse = (await runPrefix(coarseKeypoints)).filter((m) => m.score >= minConf)

    // 2. Guard: too few coarse matches to fit a guide. Two very different causes,
    // two very different moves:
    //  - near-zero coarse matches ⇒ the pair does NOT overlap. This is the gate:
    //    return the coarse result as-is (the caller's minMatches then skips the
    //    pair) — escalating to the plain capped match, the most expensive path in
    //    the matcher, would spend its worst case confirming a non-overlap.
    //  - a moderate count ⇒ real overlap the coarse subset undersampled; that one
    //    earns the plain fallback.
    if (coarse.length < coarseGateMin) {
      onLog?.(
        `LightGlue tiled: coarse probe ${nCoarseA}×${nCoarseB} keypoints → ${coarse.length} matches ` +
          `(< ${coarseGateMin}): no convincing overlap; skipping the full match`,
        'info',
      )
      return { matches: coarse }
    }
    if (coarse.length < guideMinMatches) {
      onLog?.(
        `LightGlue tiled: coarse probe ${nCoarseA}×${nCoarseB} keypoints → ${coarse.length} matches; ` +
          `too few to guide tiles (need ≥${guideMinMatches}) — retrying unguided with the strongest ` +
          `${maxKeypoints} keypoints`,
        'info',
      )
      return { matches: await runPrefix(maxKeypoints) }
    }

    // 3. Fit H (A→B) on the coarse matches. The RANSAC threshold scales with the
    // image diagonal: the guide only predicts where a tile lands (the margin
    // absorbs the slack), and a fixed few-px threshold on a 10k-px frame with
    // terrain relief would reject nearly every real aerial pair.
    const ptsA = coarse.map((m) => [kpsA.x(m.ia), kpsA.y(m.ia)])
    const ptsB = coarse.map((m) => [kpsB.x(m.ib), kpsB.y(m.ib)])
    const guideThreshPx = Math.max(3, Math.ceil(Math.hypot(Math.max(wA, wB), Math.max(hA, hB)) * guideRelThresh))
    const fit = estimateHomographyRansac(ptsA, ptsB, { threshPx: guideThreshPx, iters: 500 })
    const ratio = fit ? fit.inlierCount / coarse.length : 0
    if (!fit || fit.inlierCount < guideMinInliers || ratio < guideMinInlierRatio) {
      onLog?.(
        `LightGlue tiled: coarse probe ${nCoarseA}×${nCoarseB} keypoints → ${coarse.length} matches; ` +
          `H ${fit ? `${fit.inlierCount} inliers (ratio ${ratio.toFixed(2)})` : 'not estimable'} @ ${guideThreshPx}px — ` +
          `tile guide rejected (requires both ≥${guideMinInliers} inliers and ratio ≥${guideMinInlierRatio}); ` +
          `retrying unguided with the strongest ${maxKeypoints} keypoints`,
        'info',
      )
      return { matches: await runPrefix(maxKeypoints) }
    }
    onLog?.(
      `LightGlue tiled: coarse probe ${nCoarseA}×${nCoarseB} keypoints → ${coarse.length} matches; ` +
        `${fit.inlierCount} H-inliers (ratio ${ratio.toFixed(2)} @ ${guideThreshPx}px), ` +
        `p95 err ${fit.p95ErrPx.toFixed(1)} px`,
      'info',
    )

    // 4. Plan tiles. Margin from the actual H fit; tile size from keypoint density
    // so an average tile holds ≤ tileBudget keypoints.
    const marginPx = marginFromResiduals(fit.p95ErrPx)
    const density = kpsA.length / Math.max(1, wA * hA)
    const tileSize = density > 0 ? Math.max(512, Math.min(4096, Math.round(Math.sqrt(tileBudget / density)))) : 4096
    const plan = planGuidedTiles({ wA, hA, wB, hB, H: fit.H, tileSize, marginPx })
    onLog?.(`LightGlue tiled: margin ${marginPx} px, tileSize ${tileSize} px → ${plan.length} tiles`, 'info')

    // 5. Per-tile full-density match.
    const all = []
    let skipped = 0
    for (let ti = 0; ti < plan.length; ti++) {
      const { tileA, regionB } = plan[ti]
      let idxA = kptIndicesInRect(kpsA, tileA)
      let idxB = kptIndicesInRect(kpsB, regionB)
      if (idxA.length < tileMinKps || idxB.length < tileMinKps) {
        skipped++
        continue
      }
      // Cap each side to the attention budget (indices are score-ordered, so a
      // prefix keeps the strongest).
      if (idxA.length > tileBudget) idxA = idxA.slice(0, tileBudget)
      if (idxB.length > tileBudget) idxB = idxB.slice(0, tileBudget)

      const spec = {
        kptsA: normalizeKpts(kpsA, wA, hA, { idx: idxA, turn: turnA, scaleOri }),
        kptsB: normalizeKpts(kpsB, wB, hB, { idx: idxB, turn: turnB, scaleOri }),
        descsA: sliceDescriptorRows(descA, idxA, dim),
        descsB: sliceDescriptorRows(descB, idxB, dim),
        nA: idxA.length,
        nB: idxB.length,
        dim,
        kw: scaleOri ? 4 : 2,
      }
      const { matches: tileMatches } = await run(spec, { first: consumeFirst() })
      // Remap tile-local indices back to full-array indices.
      for (const m of tileMatches) {
        if (m.score < minConf) continue
        all.push({ ia: idxA[m.ia], ib: idxB[m.ib], score: m.score })
      }
      onLog?.(
        `LightGlue tiled: tile ${ti + 1}/${plan.length} — ${idxA.length}×${idxB.length} kps ` +
          `→ ${tileMatches.length} matches`,
        'debug',
      )
    }

    // 6. Merge tile matches + the coarse H-inliers (so skipped tiles still
    // contribute), then enforce one-to-one. Chaining SfM tracks depends on this
    // dedupe + the index remap above — neither may be dropped.
    for (let i = 0; i < coarse.length; i++) {
      if (fit.inlierMask[i]) all.push(coarse[i])
    }
    const rawCount = all.length
    const matches = dedupeGuidedMatches(all)
    onLog?.(
      `LightGlue tiled: ${rawCount} raw → ${matches.length} after dedupe ` +
        `(${plan.length - skipped} tiles matched, ${skipped} skipped; coarse-only would have been ${coarse.length})`,
      'info',
    )
    return { matches }
  })
}
