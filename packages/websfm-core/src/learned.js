// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The package's entry websfm-core/learned: the learned detectors (ALIKED, DISK, SuperPoint)
// and LightGlue. ONNX Runtime and the weights are the caller's: the package ships neither.
import { LIGHTGLUE_DEFAULTS, runDetector } from './learnedRun.js'
import { releaseDetector } from '../../../src/core/features/learnedDetect.js'
import { LEARNED_DETECTORS, SIFT_LIGHTGLUE } from '../../../src/core/features/learnedDetectors.js'
import { matchLightGlue, matchLightGlueTiled, releaseLightGlue } from '../../../src/core/features/lightglue.js'
import { useOrt } from '../../../src/core/features/ort.js'
import { featuresOf, judgeLightGlue, noKeypoints } from './match.js'

let models = 0

// Every model gets a name of its own, so two sets of weights never share a session.
function opened({ ort, model, gpu = false, executionProviders }, what) {
  if (typeof ort?.InferenceSession?.create !== 'function' || typeof ort.Tensor !== 'function')
    throw new TypeError(`${what} needs ort: the onnxruntime-web or onnxruntime-node module`)
  if (!(model instanceof ArrayBuffer || ArrayBuffer.isView(model)))
    throw new TypeError(`${what} needs model: the bytes of its ONNX file`)
  useOrt(ort, { gpu, executionProviders })
  return { model, modelKey: `websfm-core-${++models}` }
}

const lines =
  (onLog) =>
  (message, level = 'info') =>
    onLog?.({ level, message })

/** A learned detector: { detect(photo, options), close() }. */
export function createDetector({ detector = 'aliked', onLog, ...options } = {}) {
  if (!Object.hasOwn(LEARNED_DETECTORS, detector))
    throw new RangeError(`Unknown detector "${detector}": use ${Object.keys(LEARNED_DETECTORS).join(', ')}`)
  const own = opened(options, 'createDetector')
  // A session runs one photo at a time.
  let last = Promise.resolve()
  const next = (run) => {
    const result = last.then(run)
    last = result.catch(() => {})
    return result
  }
  return {
    detector,
    detect: (photo, o = {}) => next(() => runDetector(detector, photo, { ...o, ...own }, onLog)),
    close: () => next(() => releaseDetector(own.modelKey)),
  }
}

/** LightGlue for the features of one detector: { match(a, b, options), close() }. */
export function createLightGlue({ detector = 'aliked', onLog, ...options } = {}) {
  if (detector !== 'sift' && !Object.hasOwn(LEARNED_DETECTORS, detector))
    throw new RangeError(`There is no LightGlue for "${detector}"`)
  const own = opened(options, 'createLightGlue')
  return {
    detector,
    async match(a, b, o = {}) {
      const { kpsA, kpsB, descA, descB } = featuresOf(a, b)
      if ((a.detector ?? 'sift') !== detector)
        throw new TypeError(`This LightGlue matches features of ${detector}, not of ${a.detector ?? 'sift'}`)
      if (!kpsA.length || !kpsB.length) return noKeypoints()
      const { maxKeypoints = LIGHTGLUE_DEFAULTS.maxKeypoints, tiled = false } = o
      const { matches } = await (tiled ? matchLightGlueTiled : matchLightGlue)({
        ...LIGHTGLUE_DEFAULTS,
        ...own,
        kpsA,
        kpsB,
        descA,
        descB,
        wA: a.width,
        hA: a.height,
        wB: b.width,
        hB: b.height,
        turnA: a.turn ?? 0,
        turnB: b.turn ?? 0,
        scaleOri: detector === 'sift' && SIFT_LIGHTGLUE.scaleOri,
        maxKeypoints,
        useGpu: !!options.gpu,
        onLog: lines(onLog),
      })
      return judgeLightGlue(a, b, kpsA, kpsB, matches, o)
    },
    close: () => releaseLightGlue(own.modelKey),
  }
}
