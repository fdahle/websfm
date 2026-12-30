// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { matchDescriptors } from '../../core/features/bruteforce.js'
import { asKeypoints } from '../../core/features/keypoints.js'
import { matchLightGlue, matchLightGlueTiled } from '../../core/features/lightglue.js'
import { matchFlexGlue, flexGlueInput } from '../../core/features/flexglue.js'
import { verifyMatches, verifyPointPairs } from '../../core/features/verify.js'
import { trainCodebook, vladEncode, topKSimilar, diverseSimilar } from '../../core/features/retrieval.js'
import { beginGpuMatchRun, endGpuMatchRun, matchDescriptorsGpu } from '../gpu/matchGpu.js'

// Matching + geometric-verification ops. They work on already-detected keypoints and
// descriptors; only FlexGlue reads pixels (`rasterize`, compute.worker.js), to describe a
// photo it has not seen this run.
export function makeMatchOps({ rasterize } = {}) {
  async function match([descA, descB, options = {}]) {
    return { result: await matchDescriptors(descA, descB, options) }
  }

  // WebGPU brute-force backend (workers/gpu/matchGpu.js). The client pins all three
  // ops to one worker — the per-run descriptor cache lives in that worker's device.
  async function matchGpuBegin([opts = {}]) {
    return { result: await beginGpuMatchRun(opts) }
  }
  async function matchGpuEnd([opts = {}]) {
    return { result: endGpuMatchRun(opts) }
  }
  // One pair on the GPU. The run's first pair of each kind is checked against the WASM
  // matcher on another worker meanwhile (stores/matching/gpuMatchRun.js).
  async function matchGpu([args = {}]) {
    return { result: await matchDescriptorsGpu(args) }
  }

  // LightGlue joint matcher (ONNX). Unlike `match`, it needs both keypoint sets +
  // image sizes (attention input + internal coord normalization), so it takes one
  // args object. Streams first-run init/backend log lines like SuperPoint.
  async function matchLightGluePair([args = {}], { emit } = {}) {
    // Thread the log level (default 'info') so per-pair timing can land at 'debug'.
    const onLog = emit ? (msg, level) => emit('log', [msg, level]) : undefined
    // One op name, one pinned worker: route to the coarse-to-fine tiled variant
    // when the caller asked for it, else the plain capped match.
    const fn = args.tiled ? matchLightGlueTiled : matchLightGlue
    // Keypoints arrive structured-cloned ({ data, rgb }: the class does not survive).
    return { result: await fn({ ...args, kpsA: asKeypoints(args.kpsA), kpsB: asKeypoints(args.kpsB), onLog }) }
  }

  // FlexGlue (core/features/flexglue.js): `a`/`b` carry each photo's cache key, compute
  // source, size, turn and keypoints; a photo not in the feature cache is read here at up
  // to `decodeMaxDim` px and shrunk to the descriptor's view.
  async function matchFlexGluePair([args = {}], { emit } = {}) {
    const onLog = emit ? (msg, level) => emit('log', [msg, level]) : undefined
    const loadInput = async (side) => {
      const img = args[side]
      const raster = await rasterize(img.source, args.decodeMaxDim ?? 4096, { channel: true })
      return flexGlueInput(raster, { natW: img.natW, natH: img.natH, turn: img.turn ?? 0 })
    }
    return { result: await matchFlexGlue({ ...args, loadInput, onLog }) }
  }

  async function verify([kpsA, kpsB, matches, options = {}]) {
    const res = await verifyMatches(asKeypoints(kpsA), asKeypoints(kpsB), matches, options)
    if (!res) return { result: null }
    // res.inlierMask is a fresh Float32Array → transfer it back.
    return { result: res, transfer: [res.inlierMask.buffer] }
  }

  // Packed form used by the match store: only the putatives' coordinates cross
  // postMessage (transferred), never the two whole keypoint arrays.
  async function verifyPoints([ptsA, ptsB, options = {}]) {
    const res = await verifyPointPairs(ptsA, ptsB, options)
    if (!res) return { result: null }
    return { result: res, transfer: [res.inlierMask.buffer] }
  }

  // Image retrieval (Pairing ▸ Similar images, core/features/retrieval.js): the codebook
  // from the run's sampled descriptors, one photo's VLAD vector, and the k most similar
  // photos for a block of rows (the vectors come shared where the page allows it).
  async function retrievalCodebook([samples, dim, opts = {}]) {
    const r = trainCodebook(samples, dim, opts)
    return { result: r, transfer: [r.codebook] }
  }
  async function retrievalEncode([desc, dim, codebook, words]) {
    const v = vladEncode(desc, dim, codebook, words)
    return { result: v, transfer: [v] }
  }
  async function retrievalTopK([vectors, len, k, from, to, extra = 0, pool = 0]) {
    if (extra > 0) {
      const r = diverseSimilar(vectors, len, k, extra, pool, from, to)
      return { result: r, transfer: [r.index] }
    }
    const r = topKSimilar(vectors, len, k, from, to)
    return { result: r, transfer: [r.index, r.score] }
  }

  return {
    verifyPoints,
    match,
    matchGpuBegin,
    matchGpu,
    matchGpuEnd,
    matchLightGlue: matchLightGluePair,
    matchFlexGlue: matchFlexGluePair,
    verify,
    retrievalCodebook,
    retrievalEncode,
    retrievalTopK,
  }
}
