// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// One image pair's putative matches through geometric verification and the acceptance
// gate: which matches are inliers of a fundamental matrix, and whether the pair is
// accepted, kept as a weak bridge or rejected (pairGate.js). Shared by the match store
// (which runs `verify` in a worker) and the websfm-core package.

import { MATCH_TUNING } from '../tuning.js'
import { pairScaleContext, resolveScaledPx } from '../scaleContext.js'
import { inlierSpread, packMatchedPoints, qualityOrder } from './verify.js'
import { expandInlierMask, mapVerifyPoints } from './verifyFrame.js'
import { evaluatePairAcceptance, inlierConfidenceMedian } from './pairGate.js'

/**
 * @param {object} pair
 * @param {import('./keypoints.js').Keypoints} pair.kpsA native px
 * @param {import('./keypoints.js').Keypoints} pair.kpsB
 * @param {{ia: number, ib: number, dist?: number, score?: number}[]} pair.raw putatives
 * @param {{detectScale?: number}} pair.imageA what each image was detected at (scaleContext.js)
 * @param {{detectScale?: number}} pair.imageB
 * @param {Function|null} [pair.mapA] the image's pinhole-frame mapper (verifyFrame.js)
 * @param {Function|null} [pair.mapB]
 * @param {object} settings MATCH_DEFAULTS with MATCH_TUNING, the caller's on top
 * @param {(ptsA: Float32Array, ptsB: Float32Array, options: object) => Promise<object|null>} verify
 *   verify.js verifyPointPairs, here or in a worker
 * @returns {Promise<{result: object|null, spread: object|null, verdict: object, ransacPx: number, scaleCtx: object}>}
 *   `result.inlierMask` is row for row with `raw`
 */
export async function verifyPair({ kpsA, kpsB, raw, imageA, imageB, mapA = null, mapB = null }, settings, verify) {
  // The RANSAC gate is in DETECTION pixels, but kpsA/kpsB are in native
  // pixels (detect.js maps them back), so resolve it against this pair's
  // detection scale. Per pair, not per run: two images may have been detected
  // at different scales, and the coarser one sets the epipolar noise floor.
  // Both at full resolution ⇒ factor 1 ⇒ the configured value, unchanged.
  const scaleCtx = pairScaleContext(imageA, imageB)
  const ransacPx = resolveScaledPx(settings.ransacThreshPx, scaleCtx)
  // A fisheye image verifies in its pinhole frame (core/features/verifyFrame.js);
  // `keep` maps the verified rows back to `raw` when off-axis putatives were left out.
  const packed = packMatchedPoints(kpsA, kpsB, raw)
  const { ptsA, ptsB, keep } = mapVerifyPoints(packed.ptsA, packed.ptsB, mapA, mapB)
  const verified = await verify(ptsA, ptsB, {
    ransacThreshPx: ransacPx,
    maxIters: settings.maxIters,
    verifier: settings.verifier,
    // Skip H-RANSAC on pairs below the hard acceptance floor: they're rejected
    // regardless of H, so the H/F degeneracy label is never consulted (see
    // verify_matches_hf). minMatches is the one un-overridable accept gate.
    hSkipBelow: settings.minMatches,
    // Uniform sampling unless MATCH_TUNING.prosacSampling (best first, PROSAC):
    // see its note for why it is off.
    order: MATCH_TUNING.prosacSampling ? qualityOrder(raw, keep) : null,
  })
  const result =
    verified && keep ? { ...verified, inlierMask: expandInlierMask(verified.inlierMask, keep, raw.length) } : verified
  // Classify via the pure gate (core/features/pairGate.js): accept / weak / reject.
  const spread = result ? inlierSpread(kpsA, kpsB, raw, result.inlierMask) : null
  // LightGlue scores its matches: the inliers' median confidence exposes repeated
  // structure matched to the wrong stretch (core/features/pairGate.js).
  const confMedian = result && settings.matcher === 'lightglue' ? inlierConfidenceMedian(raw, result.inlierMask) : null
  const verdict = evaluatePairAcceptance({ result, rawCount: raw.length, spread, settings, confMedian })
  return { result, spread, verdict, ransacPx, scaleCtx }
}
