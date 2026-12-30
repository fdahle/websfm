// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { msg } from './i18n/msg.js'
import { clamp } from './stats.js'
import { RETRIEVAL_TUNING } from './tuning.js'
// Recommended settings (usability track U2).
//
// Turn a `DatasetProfile` (core/profile.js, U1) into derived pipeline settings —
// the "autos are good, experts keep every knob" model. Each derived
// knob is a `{ value, reason }` pair: U3 diffs these against `defaults.user.js` and
// shows a "recommended for this dataset" banner where they differ, with `reason` on
// hover. This is a PREFILL, never a hidden override — the user can always ignore it.
//
// Return shape mirrors `defaults.user.js` (detect / match / sfm / depthmap / fuse),
// but carries ONLY the knobs we can meaningfully derive from metadata; every knob
// not listed keeps its static default. Pure: plain data in, plain data out.
//
// A note on `detect`: `maxDim`/`tiling`/`tileSize` are shared by both detectors, but
// `maxKeypoints` is expressed in **SIFT** units (the default front end). SuperPoint's
// LightGlue attention is O(N²) and wants its own tight cap (~2048), so a consumer on
// the SuperPoint path should not apply `detect.maxKeypoints` verbatim — the reason
// string says so.

/** @typedef {import('./types').DatasetProfile} DatasetProfile */

const rec = (value, reason) => ({ value, reason })

// Matching can safely select proximity by default only when at least two loaded
// images have usable camera positions. Kept pure so the modal's automatic initial
// state and its availability gate share a directly testable rule.
// A set of video frames (profile kind 'video') starts on Sequential instead of
// Exhaustive: the frames are in capture order, and each overlaps its neighbours. A large
// set (more than RETRIEVAL_TUNING.autoAboveImages images with keypoints) starts on Similar
// images: exhaustive matching grows with the square of the count. Film scans too: their
// fiducials and data strip do not make them look alike once they are masked or few among
// the scene's features (a 258-scan TMA block registered more cameras than with any other
// pairing; CHANGELOG).
export function initialMatchStrategy(positionCount, { video = false, images = 0 } = {}) {
  if (Number(positionCount) >= 2) return 'preselect'
  if (video) return 'sequential'
  return Number(images) > RETRIEVAL_TUNING.autoAboveImages ? 'retrieval' : 'exhaustive'
}

// ── detect ──────────────────────────────────────────────────────────────────
function recommendDetect(p) {
  const out = {}

  if (p.maxDim != null) {
    // Detection at ~half the native long edge is the usual quality/speed sweet
    // spot; the clamp keeps a phone photo from running too small and a film scan
    // from running absurdly large (tiling handles the rest of the scan case).
    const v = clamp(Math.round(0.5 * p.maxDim), 1200, 3200)
    out.maxDim = rec(v, msg('recommend.detect.maxDim', { native: p.maxDim, lo: 1200, hi: 3200 }))
  }

  // SIFT keypoint budget scales inversely with set size: a few images need every
  // tie point; hundreds pay O(N²) matching, so keep the per-image cap modest.
  const kp = { small: 8000, medium: 5000, large: 4000 }[p.scale]
  out.maxKeypoints = rec(kp, msg('recommend.detect.maxKeypoints', { n: p.nImages, scale: p.scale }))

  // Very large scans (film) tile so a single detector pass isn't downscaled to
  // nothing — maxDim already clamped to 3200, so an 11 000 px scan would lose
  // detail without tiling.
  if (p.maxDim != null && p.maxDim > 6000) {
    out.tiling = rec('auto', msg('recommend.detect.tiling', { native: p.maxDim }))
    out.tileSize = rec(1536, msg('recommend.detect.tileSize'))
  }

  return out
}

// ── match ───────────────────────────────────────────────────────────────────
function recommendMatch(p) {
  const out = {}

  // Strategy (a top-level match-stage choice the modal emits: exhaustive |
  // sequential | preselect). Priors → prune pairs before the O(N²) match.
  if (p.hasPoses) {
    out.strategy = rec('preselect', msg('recommend.match.preselect'))
    out.preselectMethod = rec('position', msg('recommend.match.position'))
  } else if (p.kind === 'video') {
    // Frames extracted from a video are in capture order by construction, and the
    // keyframe selection spaced them so neighbours overlap — no naming guesswork.
    out.strategy = rec('sequential', msg('recommend.match.video'))
  } else if (p.nImages > RETRIEVAL_TUNING.autoAboveImages) {
    // A large set without positions: pairs by appearance. Unlike capture order (file
    // names), it needs no ordering and finds a second pass over the same place.
    out.strategy = rec(
      'retrieval',
      msg('recommend.match.retrieval', { n: p.nImages, pairs: (p.nImages * (p.nImages - 1)) / 2 }),
    )
  } else {
    out.strategy = rec('exhaustive', msg('recommend.match.exhaustive'))
  }

  return out
}

// ── sfm ─────────────────────────────────────────────────────────────────────
function recommendSfm(p) {
  // `refineIntrinsics: 'auto'` (the default) resolves per camera group in the run
  // (core/sfm/runRecord.js autoSelfCalRule): a group with a calibrated lens keeps it, the
  // others self-calibrate on the staged schedule; every group calibrated, or film
  // corrected through its reseau, solves nothing. Nothing to override: the reason says
  // what Auto will do here. Value equals the default, so U3's diff hides it unless the
  // user has changed it away from 'auto'.
  const n = p.calibratedSensors ?? (p.hasCalibratedDistortion ? 1 : 0)
  const of = p.sensorCount ?? n
  const reason = p.reseauCalibrated
    ? msg('recommend.sfm.reseau')
    : n && n >= of
      ? msg('recommend.sfm.allCalibrated')
      : n
        ? msg('recommend.sfm.someCalibrated', { n, of })
        : msg('recommend.sfm.none')
  return { refineIntrinsics: rec('auto', reason) }
}

// ── depthmap (dense Stage A) ──────────────────────────────────────────────────
function recommendDepthmap(p, budget) {
  const out = {}
  const memGB = budget && Number.isFinite(budget.deviceMemoryGB) ? budget.deviceMemoryGB : null

  let quality = 'medium'
  let reason = msg('recommend.depth.balanced')
  if (memGB != null && memGB < 4) {
    quality = 'low'
    reason = msg('recommend.depth.lowMemory', { gb: memGB })
  } else if (p.scale === 'large') {
    quality = 'low'
    reason = msg('recommend.depth.large', { n: p.nImages })
  } else if (memGB != null && memGB >= 8 && p.scale === 'small') {
    quality = 'high'
    reason = msg('recommend.depth.small', { gb: memGB })
  }
  out.quality = rec(quality, reason)
  return out
}

// ── fuse (dense Stage B) ──────────────────────────────────────────────────────
function recommendFuse() {
  // Fusion runs in `auto` mode by default (minViews from the map count, a fixed
  // loose cost gate), and the geometric-outlier gates are dataset-independent.
  // There is nothing to derive from metadata alone here.
  return {}
}

/**
 * Derive recommended settings from a dataset profile.
 *
 * @param {DatasetProfile} profile  from `profileDataset` (U1).
 * @param {{ deviceMemoryGB?: number, source?: string } | null} [budget]  optional
 *   hardware budget (C1). When absent, dense quality falls back to a size-based pick.
 * @returns {{ detect: object, match: object, sfm: object, depthmap: object, fuse: object }}
 *   Each stage is a map of knob → `{ value, reason }`; only derived knobs appear.
 */
export function recommendSettings(profile, budget = null) {
  if (!profile) return { detect: {}, match: {}, sfm: {}, depthmap: {}, fuse: {} }
  return {
    detect: recommendDetect(profile),
    match: recommendMatch(profile),
    sfm: recommendSfm(profile),
    depthmap: recommendDepthmap(profile, budget),
    fuse: recommendFuse(),
  }
}
