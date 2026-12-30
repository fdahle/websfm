// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// One raster to its SIFT features: the crate's flat buffer read into a feature bundle, the
// mask and the cap, the second look at a faint image, and the typed arrays that are kept.
// Shared by the detect worker (workers/ops/keypoints.js) and the websfm-core package.
//
// A feature bundle is { count, descLen, ms, at(i) → { x, y, scale, response }, desc(i) →
// the descriptor row, diag }, in the detector's raster pixels. A learned detector makes
// the same bundle, so packFeatures serves both.

import { detectSift } from './sift.js'
import { capOrder, capBoundary } from './keypointCap.js'
import { faintRetry } from './faintRetry.js'
import { KP_STRIDE } from './keypoints.js'
import { unturnPoint } from './turn.js'
import { fromScaledPx } from '../sfm/geometry.js'
import { quantileNearest } from '../stats.js'

// Must match STRIDE in crates/sift/src/lib.rs: [x, y, scale, response, angle, d0..d127]
const STRIDE = 133
export const SIFT_DESC_LEN = 128

// Percentile helper over a value array (sorted ascending in place by caller).
export const percentile = (sorted, q) => (sorted.length ? quantileNearest(sorted, q) : 0)

// SIFT detector → a uniform feature bundle :
// count, per-keypoint accessors, a descriptor-row view, and detector-specific diag.
// UNCAPPED: the cap is a selection rule (core/features/keypointCap.js) applied by
// the caller after masking and, when tiled, after the seam merge. The crate builds
// every descriptor before truncating anyway, so this costs only the copy out.
export async function runSift(data, width, height, { contrastThreshold, maxOrientations, subpixel }) {
  const { flat, ms } = await detectSift(data, width, height, {
    contrastThreshold,
    maxKeypoints: 0,
    maxOrientations,
    subpixel,
  })

  // Layout: STRIDE floats per keypoint [x,y,scale,response,angle,d0..d127], then two
  // trailing scalars — rawFound (survivors of near-duplicate suppression) and
  // suppressed. Empty (degenerate input) ⇒ 0.
  const suppressed = flat.length >= 2 ? flat[flat.length - 1] : 0
  const n = flat.length >= 2 ? Math.floor((flat.length - 2) / STRIDE) : 0
  return {
    descLen: SIFT_DESC_LEN,
    ms,
    count: n,
    at: (i) => ({
      x: flat[i * STRIDE],
      y: flat[i * STRIDE + 1],
      scale: flat[i * STRIDE + 2],
      response: flat[i * STRIDE + 3],
    }),
    desc: (i) => flat.subarray(i * STRIDE + 5, i * STRIDE + 5 + SIFT_DESC_LEN),
    diag: { rawFound: n, suppressed },
  }
}

// Mask, then cap, an uncapped SIFT bundle. Masking first means masked regions
// never take cap slots (a masked film border can otherwise eat ~20 % of them).
function capSift(bundle, { maxKeypoints, capRule, maskLut, width, height }) {
  const items = []
  const src = []
  let maskedPreCap = 0
  for (let i = 0; i < bundle.count; i++) {
    const f = bundle.at(i)
    if (maskLut) {
      const px = Math.min(width - 1, Math.max(0, Math.round(f.x)))
      const py = Math.min(height - 1, Math.max(0, Math.round(f.y)))
      if (maskLut[py * width + px]) {
        maskedPreCap++
        continue
      }
    }
    items.push(f)
    src.push(i)
  }
  const keep = capOrder(items, maxKeypoints, capRule)
  const { minResponse, minScale } = capBoundary(items, keep)
  const keptResp = keep.map((k) => items[k].response).sort((a, b) => a - b)
  return {
    descLen: bundle.descLen,
    ms: bundle.ms,
    count: keep.length,
    at: (i) => items[keep[i]],
    desc: (i) => bundle.desc(src[keep[i]]),
    diag: {
      ...bundle.diag,
      maskedPreCap,
      capRule,
      capHit: maxKeypoints > 0 && items.length > maxKeypoints,
      minResponse,
      minScale,
      respP50: percentile(keptResp, 0.5),
      respP95: percentile(keptResp, 0.95),
    },
  }
}

// SIFT on one raster, capped; a faint image is detected again at a lower contrast
// threshold (core/features/faintRetry.js) and keeps the second set if it is larger.
export async function siftWithRetry(
  data,
  width,
  height,
  { contrastThreshold, maxOrientations, subpixel, faintRetry: enabled, ...cap },
) {
  const opts = { ...cap, width, height }
  const first = capSift(await runSift(data, width, height, { contrastThreshold, maxOrientations, subpixel }), opts)
  const retry = faintRetry(first.count, { contrastThreshold, maxKeypoints: cap.maxKeypoints, enabled })
  if (!retry) return first
  const second = capSift(
    await runSift(data, width, height, { contrastThreshold: retry.contrast, maxOrientations, subpixel }),
    opts,
  )
  if (second.count <= first.count) return first
  second.ms += first.ms
  second.diag = { ...second.diag, faintRetry: { ...retry, before: first.count } }
  return second
}

/**
 * The typed arrays a photo's features are kept as, in its own native pixels.
 * @param {object} feats the feature bundle
 * @param {object} raster
 * @param {ArrayLike<number>} raster.data RGBA, as the detector read it (turned)
 * @param {number} raster.width
 * @param {number} raster.height
 * @param {number} raster.detectWidth the raster's size before the turn
 * @param {number} raster.detectHeight
 * @param {number} raster.sx detection px per native px, per axis
 * @param {number} raster.sy
 * @param {number} raster.scale the nominal factor (keypoint sizes)
 * @param {number} [raster.turn] clockwise quarter turns (turn.js)
 * @param {Uint8Array|null} [raster.maskLut] 1 = masked, per raster pixel
 * @returns {{ keypoints: { data: Float32Array, rgb: Uint8Array }, descriptors: Float32Array, kept: number }}
 */
export function packFeatures(
  feats,
  { data, width, height, detectWidth, detectHeight, sx, sy, scale, turn = 0, maskLut = null },
) {
  // Keypoints leave as the typed layout the store keeps (core/features/keypoints.js),
  // never one object per keypoint. Upper bounds, trimmed to the kept count below.
  const kpBuf = new Float32Array(feats.count * KP_STRIDE)
  const rgbBuf = new Uint8Array(feats.count * 3)
  const descBuf = new Float32Array(feats.count * feats.descLen)
  let kept = 0
  for (let i = 0; i < feats.count; i++) {
    const { x: dx, y: dy, scale: kscale, response } = feats.at(i)
    // Sample the source RGB at the keypoint (detect-space pixel) so the sparse
    // cloud can be coloured later. Clamp to the raster bounds; single-pixel
    // nearest sample is plenty for per-track median aggregation.
    const px = Math.min(width - 1, Math.max(0, Math.round(dx)))
    const py = Math.min(height - 1, Math.max(0, Math.round(dy)))
    if (maskLut && maskLut[py * width + px]) continue
    const o = (py * width + px) * 4
    const k = kept * KP_STRIDE
    // Out of the turned frame into the photo's own detect pixels, then back to native
    // pixels, centre-aligned (core/sfm/geometry.js fromScaledPx), per axis with the
    // factor the resize actually used (rounded raster size).
    const [ux, uy] = unturnPoint(dx, dy, detectWidth, detectHeight, turn)
    kpBuf[k] = fromScaledPx(ux, sx)
    kpBuf[k + 1] = fromScaledPx(uy, sy)
    kpBuf[k + 2] = ux / detectWidth
    kpBuf[k + 3] = uy / detectHeight
    kpBuf[k + 4] = kscale / scale
    kpBuf[k + 5] = response
    rgbBuf[3 * kept] = data[o]
    rgbBuf[3 * kept + 1] = data[o + 1]
    rgbBuf[3 * kept + 2] = data[o + 2]
    descBuf.set(feats.desc(i), kept * feats.descLen)
    kept++
  }
  // Trim to the kept keypoints (copy so the transferred buffer is exactly sized).
  const floatDesc = kept === feats.count ? descBuf : descBuf.slice(0, kept * feats.descLen)
  const keypoints = {
    data: kept === feats.count ? kpBuf : kpBuf.slice(0, kept * KP_STRIDE),
    rgb: kept === feats.count ? rgbBuf : rgbBuf.slice(0, kept * 3),
  }
  return { keypoints, descriptors: floatDesc, kept }
}
