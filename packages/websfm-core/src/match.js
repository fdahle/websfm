// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { MATCH_DEFAULTS } from '../../../src/core/defaults.user.js'
import { MATCH_TUNING } from '../../../src/core/tuning.js'
import { matchDescriptors } from '../../../src/core/features/bruteforce.js'
import { Keypoints } from '../../../src/core/features/keypoints.js'
import { canonicalizeMatches, siblingCanonicalMap } from '../../../src/core/features/orientationSiblings.js'
import {
  SUBSET_GATE_SIZE_DEFAULTS,
  pickSpreadIndices,
  resolveSubsetGateSize,
  sliceDescriptorRows,
  subsetGateSceneScale,
} from '../../../src/core/features/subsetGate.js'
import { SIFT_DESC_LEN } from '../../../src/core/features/siftFeatures.js'
import { verifyPointPairs } from '../../../src/core/features/verify.js'
import { makeVerifyMapper } from '../../../src/core/features/verifyFrame.js'
import { verifyPair } from '../../../src/core/features/verifyPair.js'
import { distortionOf } from '../../../src/core/sfm/distortion.js'
import { resolveK } from '../../../src/core/sfm/reconstruction.js'
import { cameraInput } from './camera.js'

// The caller's option names → the app's settings.
function settingsOf(o) {
  const own = {
    ratioThreshold: o.ratioThreshold,
    crossCheck: o.crossCheck,
    minMatches: o.minMatches,
    minInlierRatio: o.minInlierRatio,
    ransacThreshPx: o.ransacThresholdPx,
    verifier: o.verifier,
  }
  return {
    ...MATCH_DEFAULTS,
    ...MATCH_TUNING,
    ...Object.fromEntries(Object.entries(own).filter(([, v]) => v !== undefined)),
  }
}

const keypointsOf = (f, what) => {
  if (!(f?.keypoints instanceof Float32Array))
    throw new TypeError(`${what} has no keypoints: pass what detect() returned`)
  return new Keypoints(f.keypoints, f.colors ?? null)
}

const descriptorsOf = (f, n, what) => {
  const size = f.descriptorSize ?? SIFT_DESC_LEN
  if (f.descriptors?.length !== n * size) throw new TypeError(`${what} needs ${size} descriptor values per keypoint`)
  return f.descriptors
}

const detectorOf = (f) => f.detector ?? 'sift'

/** Two photos' keypoints and descriptors, checked: found by one detector. */
export function featuresOf(a, b) {
  const kpsA = keypointsOf(a, 'The first photo'),
    kpsB = keypointsOf(b, 'The second photo')
  if (detectorOf(a) !== detectorOf(b))
    throw new TypeError(`Features of ${detectorOf(a)} and ${detectorOf(b)} cannot be matched with each other`)
  return {
    kpsA,
    kpsB,
    descA: descriptorsOf(a, kpsA.length, 'The first photo'),
    descB: descriptorsOf(b, kpsB.length, 'The second photo'),
    dim: a.descriptorSize ?? SIFT_DESC_LEN,
  }
}

// The lens a photo's putatives are straightened with before the epipolar fit; null: none known.
function mapperOf(camera, features) {
  // A film camera's lens holds in the film's frame, which only the solve knows.
  if (!camera || camera.film) return null
  const { meta, sensor } = cameraInput(camera, features.width, features.height)
  const dist = distortionOf(sensor)
  return dist ? makeVerifyMapper(resolveK(meta, sensor), dist) : null
}

const rejected = (reason, putatives) => ({
  status: 'rejected',
  reason,
  matches: new Uint32Array(0),
  F: null,
  inliers: 0,
  putatives,
})

async function judge(a, b, kpsA, kpsB, raw, settings, options) {
  if (raw.length < Math.min(settings.rawSkipFloor, settings.minMatches))
    return rejected(`only ${raw.length} matches before verification`, raw.length)
  const { result, verdict } = await verifyPair(
    {
      kpsA,
      kpsB,
      raw,
      imageA: a,
      imageB: b,
      mapA: mapperOf(options.cameraA, a),
      mapB: mapperOf(options.cameraB, b),
    },
    settings,
    verifyPointPairs,
  )
  if (!verdict.accept && !verdict.weak) return rejected(verdict.reason, raw.length)
  const matches = new Uint32Array(2 * result.inlierCount)
  let n = 0
  for (let i = 0; i < raw.length; i++) {
    if (!(result.inlierMask[i] > 0.5)) continue
    matches[n++] = raw[i].ia
    matches[n++] = raw[i].ib
  }
  return {
    status: verdict.accept ? 'accepted' : 'weak',
    reason: verdict.reason,
    matches,
    F: result.F,
    inliers: result.inlierCount,
    putatives: raw.length,
  }
}

/**
 * Match two photos' features and verify the matches, as Match Features does for a pair.
 * `search(descA, descB, options, kind)` finds the nearest neighbours: on the CPU here, on
 * the GPU in gpu.js; kind is 'full', or 'gate' for the sample of `quickReject`.
 */
export async function matchWith(search, a, b, options = {}) {
  const settings = settingsOf(options)
  const { kpsA, kpsB, descA, descB, dim } = featuresOf(a, b)
  if (!kpsA.length || !kpsB.length) return noKeypoints()
  const nearest = { ratioThreshold: settings.ratioThreshold, crossCheck: settings.crossCheck, dim }

  if (options.quickReject) {
    // The app's subset gate (core/features/subsetGate.js) at the size an aerial project
    // samples, the more careful one.
    const k = subsetGateSceneScale('aerial')
    const { fraction, minSize, maxSize } = SUBSET_GATE_SIZE_DEFAULTS
    const sizes = { fraction: k * fraction, minSize: k * minSize, maxSize: k * maxSize }
    const sample = (kps, desc) => {
      const { size } = resolveSubsetGateSize(kps.length, kps.length, sizes)
      return kps.length > size * 1.5 ? sliceDescriptorRows(desc, pickSpreadIndices(kps, size), dim) : null
    }
    const sA = sample(kpsA, descA),
      sB = sample(kpsB, descB)
    if (sA && sB) {
      const { count } = await search(sA, sB, nearest, 'gate')
      if (count < settings.subsetGateThreshold)
        return rejected(`only ${count} matches between a sample of the keypoints`, count)
    }
  }

  const { matches } = await search(descA, descB, nearest, 'full')
  return judgeFound(a, b, kpsA, kpsB, matches, settings, options)
}

const judgeFound = (a, b, kpsA, kpsB, matches, settings, options) =>
  judge(
    a,
    b,
    kpsA,
    kpsB,
    canonicalizeMatches(matches, siblingCanonicalMap(kpsA), siblingCanonicalMap(kpsB)).matches,
    settings,
    options,
  )

/** Verify what LightGlue found ([{ ia, ib, score }]), by the rules the app has for it. */
export const judgeLightGlue = (a, b, kpsA, kpsB, matches, options) =>
  judgeFound(a, b, kpsA, kpsB, matches, { ...settingsOf(options), matcher: 'lightglue' }, options)

export const noKeypoints = () => rejected('a photo has no keypoints', 0)

export const match = (a, b, options) => matchWith(matchDescriptors, a, b, options)

/** Verify matches another matcher found: `pairs` is [a0, b0, a1, b1, …]. */
export async function verify(a, b, pairs, options = {}) {
  const kpsA = keypointsOf(a, 'The first photo'),
    kpsB = keypointsOf(b, 'The second photo')
  if (!pairs || pairs.length % 2) throw new TypeError('verify needs matches as [a0, b0, a1, b1, …]')
  const raw = []
  for (let i = 0; i < pairs.length; i += 2) {
    const ia = pairs[i],
      ib = pairs[i + 1]
    if (!(ia < kpsA.length && ib < kpsB.length))
      throw new RangeError(`Match ${i / 2} names a keypoint that is not there`)
    raw.push({ ia, ib })
  }
  return judge(a, b, kpsA, kpsB, raw, settingsOf(options), options)
}
