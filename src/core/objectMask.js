// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Masks ▸ Object (composables/useObjectMask.js): the object a capture is about stays
// unmasked and everything around it is masked. A segmentation model (core/segment/sam2.js)
// is prompted with one point on the object in each photo: the photo's centre (a turntable,
// the object centred) or the point the cameras of the sparse model look at, projected into
// the photo (a camera moved around a still object). This module holds the pure parts: that
// point, and the segment turned into a mask of the rest. No Vue, no DOM.
import { dilateMask } from './maskContent.js'
import { projectWithDepth } from './sfm/geometry.js'
import { OBJECT_MASK_TUNING as T } from './tuning.js'

// A camera's centre (−Rᵀt) and viewing direction (Rᵀ·[0,0,1], the third row of R).
function centreAndAxis({ R, t }) {
  return {
    c: [0, 1, 2].map((i) => -(R[0][i] * t[0] + R[1][i] * t[1] + R[2][i] * t[2])),
    d: [R[2][0], R[2][1], R[2][2]],
  }
}

const det3 = (a) =>
  a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) -
  a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) +
  a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0])

/**
 * The point the cameras look at: the least-squares point nearest every camera's viewing
 * axis, Σ (I − d dᵀ)(p − c) = 0. `cameras`: [{ R, t }] (world → camera, as the sparse
 * model holds them). → [x, y, z], or null when the cameras do not converge on one point:
 * fewer than three, axes nearly parallel (a nadir block, a camera turned on a tripod), or
 * the point behind too many of them.
 */
export function convergencePoint(cameras) {
  const cams = (cameras ?? []).filter((c) => c?.R && c?.t).map(centreAndAxis)
  if (cams.length < 3) return null
  const A = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ]
  const b = [0, 0, 0]
  for (const { c, d } of cams) {
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const m = (i === j ? 1 : 0) - d[i] * d[j]
        A[i][j] += m
        b[i] += m * c[j]
      }
    }
  }
  // Each term (I − d dᵀ) has eigenvalues 1, 1, 0, so A's trace is 2n; a determinant far
  // below (trace/3)³ means one direction is barely constrained: the axes run parallel.
  const D = det3(A)
  const scale = ((2 * cams.length) / 3) ** 3
  if (!(Math.abs(D) > T.minSpread * scale)) return null
  const col = (k) => A.map((row, i) => row.map((v, j) => (j === k ? b[i] : v)))
  const p = [0, 1, 2].map((k) => det3(col(k)) / D)
  if (!p.every(Number.isFinite)) return null
  let ahead = 0
  for (const { c, d } of cams) if ((p[0] - c[0]) * d[0] + (p[1] - c[1]) * d[1] + (p[2] - c[2]) * d[2] > 0) ahead++
  return ahead >= T.minAhead * cams.length ? p : null
}

/**
 * The segment `seg` (1 on the object, a w×h raster) as the mask of everything else:
 * the object grown by `grow` px, then inverted. → { mask, share } with `share` the part
 * of the raster the object covers before it is grown, or { mask: null, share, reason }
 * when the segment is no object: 'small' below OBJECT_MASK_TUNING.minShare, 'large'
 * above maxShare (the model took the background, or the whole photo).
 */
export function backgroundMask(seg, w, h, grow = 0) {
  const n = w * h
  let on = 0
  for (let i = 0; i < n; i++) if (seg[i]) on++
  const share = n ? on / n : 0
  if (share < T.minShare) return { mask: null, share, reason: 'small' }
  if (share > T.maxShare) return { mask: null, share, reason: 'large' }
  const grown = dilateMask(seg, w, h, Math.max(0, Math.round(grow)))
  const mask = new Uint8Array(n)
  for (let i = 0; i < n; i++) mask[i] = grown[i] ? 0 : 1
  return { mask, share }
}

/**
 * Where the point `p` (world, [x, y, z]) lies in a photo of `w`×`h` px seen by `cam`
 * ({ R, t, K }): the pinhole pixel taken back to the photo's own by `toScan` (the
 * distortion and a film scan's frame: core/sfm/displayFrame.js makeCanonicalToScan; null
 * for none). → { x, y }, or { reason } when the point is 'behind' the camera or
 * 'outside' the photo.
 */
export function promptIn(cam, p, toScan, w, h) {
  const q = projectWithDepth(cam, p[0], p[1], p[2])
  if (!q) return { reason: 'behind' }
  const { x, y } = toScan ? toScan(q.u, q.v) : { x: q.u, y: q.v }
  if (!(x >= 0 && y >= 0 && x < w && y < h)) return { reason: 'outside' }
  return { x, y }
}
