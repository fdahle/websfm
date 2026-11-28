import { pluralize } from './textFormat.js'
import { clamp } from './stats.js'
import { RETRIEVAL_TUNING } from './tuning.js'
// Recommended settings (usability track U2).
//
// Turn a `DatasetProfile` (core/profile.js, U1) into derived pipeline settings —
// the "autos are good, experts keep every knob" model (see TODO ▸ U). Each derived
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
    out.maxDim = rec(v, `Half of the native ${p.maxDim} px long edge, clamped to [1200, 3200].`)
  }

  // SIFT keypoint budget scales inversely with set size: a few images need every
  // tie point; hundreds pay O(N²) matching, so keep the per-image cap modest.
  const kp = { small: 8000, medium: 5000, large: 4000 }[p.scale]
  out.maxKeypoints = rec(
    kp,
    `${pluralize(p.nImages, 'image')} (${p.scale} set) — SIFT budget; the learned detectors keep their own ~2048 cap.`,
  )

  // Very large scans (film) tile so a single detector pass isn't downscaled to
  // nothing — maxDim already clamped to 3200, so an 11 000 px scan would lose
  // detail without tiling.
  if (p.maxDim != null && p.maxDim > 6000) {
    out.tiling = rec(
      'auto',
      `Native long edge ${p.maxDim} px > 6000 — automatic tiled detection preserves fine keypoints a single downscaled pass would miss.`,
    )
    out.tileSize = rec(1536, 'Larger tiles than the 1024 default for a high-resolution scan.')
  }

  return out
}

// ── match ───────────────────────────────────────────────────────────────────
function recommendMatch(p) {
  const out = {}

  // Strategy (a top-level match-stage choice the modal emits: exhaustive |
  // sequential | preselect). Priors → prune pairs before the O(N²) match.
  if (p.hasPoses) {
    out.strategy = rec('preselect', 'Camera positions present — preselect by proximity instead of matching all pairs.')
    out.preselectMethod = rec('position', 'Nearest-camera preselection from the available positions.')
  } else if (p.kind === 'video') {
    // Frames extracted from a video are in capture order by construction, and the
    // keyframe selection spaced them so neighbours overlap — no naming guesswork.
    out.strategy = rec(
      'sequential',
      'Frames extracted from a video, in capture order — match each to the next few; enable loop closure if the video returns to where it started.',
    )
  } else if (p.nImages > RETRIEVAL_TUNING.autoAboveImages) {
    // A large set without positions: pairs by appearance. Unlike capture order (file
    // names), it needs no ordering and finds a second pass over the same place.
    out.strategy = rec(
      'retrieval',
      `${pluralize(p.nImages, 'image')} without camera positions — match each with the images that look most like it instead of all ${(p.nImages * (p.nImages - 1)) / 2} pairs.`,
    )
  } else {
    out.strategy = rec(
      'exhaustive',
      'No motion priors — match all pairs so no loop closure is missed (the subset gate still skips non-overlapping pairs cheaply).',
    )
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
    ? 'film corrected through its reseau keeps its certificate: nothing is self-calibrated.'
    : n && n >= of
      ? 'every camera group has a calibrated lens, which is kept: nothing is self-calibrated.'
      : n
        ? `${n} of ${of} camera groups have a calibrated lens and keep it; the others solve focal length and lens distortion, more terms as the model grows.`
        : 'no calibrated lens: focal length and lens distortion are solved per camera group, more terms as the model grows.'
  return { refineIntrinsics: rec('auto', reason) }
}

// ── depthmap (dense Stage A) ──────────────────────────────────────────────────
function recommendDepthmap(p, budget) {
  const out = {}
  const memGB = budget && Number.isFinite(budget.deviceMemoryGB) ? budget.deviceMemoryGB : null

  let quality = 'medium'
  let reason = 'Balanced ¼-native default.'
  if (memGB != null && memGB < 4) {
    quality = 'low'
    reason = `Low device memory (~${memGB} GB) — ⅛-native depth maps to stay within budget.`
  } else if (p.scale === 'large') {
    quality = 'low'
    reason = `Large set (${p.nImages} images) — ⅛-native keeps Stage A tractable; raise it for a subset.`
  } else if (memGB != null && memGB >= 8 && p.scale === 'small') {
    quality = 'high'
    reason = `Small set with ample memory (~${memGB} GB) — ½-native depth maps for a denser cloud.`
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
