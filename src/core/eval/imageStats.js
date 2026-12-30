// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Pure per-image residual statistics for Evaluate ▸ Image Errors
// (PLAN-eval-views step 3). Cameras + points in, one row per registered camera out
// — uuids in, uuids out (name joins happen in the modal, keeping core pure).

import { projectPoint } from '../sfm/geometry.js'
import { SPARSE_REPORT_TUNING } from '../tuning.js'
import { isImageEnabled } from '../imageEnabled.js'

// One entry per camera in `cameras`, including registered cameras with zero
// surviving observations (nObs 0, rms/median/max null — do not drop them, "this
// image registered but has no tracks" is itself a signal). For each observation
// (a view with a pixel) of a camera, projects the point and measures the pixel residual.
// Sorting the result by rmsPx desc names the cameras poisoning the reconstruction —
// the whole point of the view.
export function perImageResiduals(cameras, points) {
  const acc = new Map() // uuid → number[]
  for (const uuid of cameras.keys()) acc.set(uuid, [])

  for (let i = 0, n = points?.length ?? 0; i < n; i++) {
    const x = points.x(i),
      y = points.y(i),
      z = points.z(i)
    points.forEachPixel(i, (uuid, px, py) => {
      const cam = cameras.get(uuid)
      if (!cam) return // observation of an image not in this model
      const proj = projectPoint(cam, x, y, z)
      if (proj) acc.get(uuid).push(Math.hypot(proj.u - px, proj.v - py))
    })
  }

  const out = []
  for (const [uuid, res] of acc) {
    const nObs = res.length
    if (!nObs) {
      out.push({ uuid, nObs: 0, rmsPx: null, medianPx: null, maxPx: null })
      continue
    }
    res.sort((a, b) => a - b)
    const rms = Math.sqrt(res.reduce((a, b) => a + b * b, 0) / nObs)
    out.push({ uuid, nObs, rmsPx: rms, medianPx: res[nObs >> 1], maxPx: res[nObs - 1] })
  }
  return out
}

// Why an image failed to register: the first reason the cheap facts we have
// explain, most fundamental first, so a user can act on it. No keypoints can't match;
// a few can, seldom enough; a photo no other photo matched can't be placed; one only
// matched to photos that formed a second sparse model, or a group the main block
// never reached, is with them; one matched into the main block but not placed had
// too few of its matches fit the solved cameras.
//
// `facts`: { disabled (left out by the user), kpCount, degree (accepted pairs),
// componentIndex (its match-graph component's rank, 0 = largest; null when it has
// none), masked (the photo has a mask), otherModel (the name of the secondary sparse
// model it is in, or null) } — leftOutPhotos gathers them.
//
// unregisteredReasonKind → { kind, n?, name?, masked? } or null when no fact is known
// (the Quality Report's words: quality.sparse.reason.<kind>, and .hint.<kind> for what
// to do); unregisteredReason → the English label the digest writes.
export function unregisteredReasonKind({
  disabled = false,
  kpCount,
  degree,
  componentIndex,
  masked = false,
  otherModel = null,
} = {}) {
  const m = masked ? 'yes' : 'no'
  if (disabled) return { kind: 'disabled' }
  if (kpCount != null && kpCount === 0) return { kind: 'noFeatures', masked: m }
  if (kpCount != null && kpCount < SPARSE_REPORT_TUNING.fewKeypoints)
    return { kind: 'fewFeatures', n: kpCount, masked: m }
  if (degree != null && degree === 0) return { kind: 'noPairs', masked: m }
  if (otherModel) return { kind: 'otherModel', name: otherModel }
  if (componentIndex != null && componentIndex > 0) return { kind: 'disconnected', n: componentIndex + 1 }
  if (degree != null && degree > 0) return { kind: 'notPlaced', n: degree }
  return null
}

export function unregisteredReason(facts = {}) {
  const r = unregisteredReasonKind(facts)
  if (!r) return null
  if (r.kind === 'disabled') return 'disabled'
  if (r.kind === 'noFeatures') return 'no features'
  if (r.kind === 'fewFeatures') return `few features (${r.n.toLocaleString('en')})`
  if (r.kind === 'noPairs') return 'no accepted pairs'
  if (r.kind === 'otherModel') return `in "${r.name}"`
  if (r.kind === 'disconnected') return `disconnected (component ${r.n})`
  return `not placed (${r.n.toLocaleString('en')} accepted ${r.n === 1 ? 'pair' : 'pairs'})`
}

/**
 * The photos not in the sparse model, each with the facts its reason is read from.
 * @param {Array<{ uuid:string, id?:any, name:string, kpCount?:number|null, mask?:any, enabled?:boolean }>} images
 * @param {{ inModel: { has(uuid:string): boolean }, graph?: { degrees: Map, componentIndex: Map }|null,
 *   otherModel?: Map<string,string> }} ctx  the main model's cameras, the match graph
 *   (core/eval/matchGraph.js; null before matching), and secondaryModelOf's map
 * @returns {Array<{ uuid:string, id:any, name:string, facts:object }>}
 */
export function leftOutPhotos(images, { inModel, graph = null, otherModel = null }) {
  return (images ?? [])
    .filter((im) => !inModel.has(im.uuid))
    .map((im) => ({
      uuid: im.uuid,
      id: im.id,
      name: im.name,
      facts: {
        disabled: !isImageEnabled(im),
        kpCount: im.kpCount ?? null,
        degree: graph?.degrees?.get(im.uuid) ?? 0,
        componentIndex: graph?.componentIndex?.get(im.uuid) ?? null,
        masked: !!im.mask,
        otherModel: otherModel?.get(im.uuid) ?? null,
      },
    }))
}

/**
 * uuid → the name of the secondary sparse model (a group of photos solved apart
 * from the main model) that holds its camera.
 * @param {Array<{ kind:string, secondary?:boolean, name:string, cameras?:Map<string,any> }>} clouds
 */
export function secondaryModelOf(clouds) {
  const out = new Map()
  for (const c of clouds ?? []) {
    if (c?.kind !== 'sparse' || !c.secondary || !c.cameras) continue
    for (const uuid of c.cameras.keys()) if (!out.has(uuid)) out.set(uuid, c.name)
  }
  return out
}

/**
 * How many left-out photos each reason explains, for the line a Sparse Model run
 * logs: [{ kind, count }] most common first, ties in the order the rule tests them.
 * Photos no fact explains count under 'unknown'.
 * @param {Array<object>} factsList one `facts` per left-out photo
 */
export function unregisteredReasonCounts(factsList) {
  const order = [
    'disabled',
    'noFeatures',
    'fewFeatures',
    'noPairs',
    'otherModel',
    'disconnected',
    'notPlaced',
    'unknown',
  ]
  const counts = new Map()
  for (const f of factsList) {
    const k = unregisteredReasonKind(f)?.kind ?? 'unknown'
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  return [...counts]
    .map(([kind, count]) => ({ kind, count }))
    .sort((a, b) => b.count - a.count || order.indexOf(a.kind) - order.indexOf(b.kind))
}

// Per-observation reprojection residual vectors for one image (WS3 residual overlay).
// For every point observed in `uuid`, returns the observation pixel and the vector
// from the projected 3D point TO the observation (du,dv = obs − projection). A radial
// pattern = distortion misfit, a coherent translation = bad pose, random speckle =
// fine. Empty when the camera is absent.
//
// Both endpoints are computed in the **BA pinhole frame** (distortion folded out; for
// a film sensor, the canonical fiducial frame), which is NOT the frame the viewer
// displays. Pass `toScan` — `core/sfm/displayFrame.js` `makeCanonicalToScan` for this
// image — to map the drawn positions back onto the raw image; without it a calibrated
// lens draws its arrows off by the distortion and a film scan by the whole
// scan→canonical affine. `mag` deliberately stays the pinhole-frame length: it is the
// reprojection error every other view reports, and re-measuring it in scan pixels
// would make the overlay disagree with the tables.
export function imageResidualVectors(cam, points, uuid, toScan = null) {
  if (!cam) return []
  const out = []
  if (!points?.length) return out
  // The camera's own views via the per-camera index, not a scan of every track.
  const { vx, vy } = points
  if (!vx) return out
  points.forEachPointOf(uuid, (i, k) => {
    const ox = vx[k],
      oy = vy[k]
    if (!Number.isFinite(ox)) return
    const proj = projectPoint(cam, points.x(i), points.y(i), points.z(i))
    if (!proj) return
    const du = ox - proj.u
    const dv = oy - proj.v
    const mag = Math.hypot(du, dv)
    if (!toScan) {
      out.push({ px: ox, py: oy, du, dv, mag })
      return
    }
    // Map both endpoints, then re-derive the vector: the transform is not a pure
    // translation, so mapping the tail and reusing (du,dv) would skew the arrow.
    const a = toScan(ox, oy)
    const b = toScan(proj.u, proj.v)
    out.push({ px: a.x, py: a.y, du: a.x - b.x, dv: a.y - b.y, mag })
  })
  return out
}

const COUNT_LABELS = {
  disabled: 'disabled',
  noFeatures: 'no features',
  fewFeatures: 'too few features',
  noPairs: 'no accepted pairs',
  otherModel: 'in a separate sparse model',
  disconnected: 'matched only to a separate group of photos',
  notPlaced: 'matched, but not placed',
  unknown: 'reason not known',
}

/**
 * The English line a Sparse Model run logs about the photos it left out ("12 of 80
 * photos are not in the sparse model: 8 no accepted pairs, 4 too few features"), or
 * null when it left none out. Logs stay in English (docs/conventions.md ▸ The console).
 * @param {Array<object>} factsList one `facts` per left-out photo (leftOutPhotos)
 * @param {number} total the photos the run was given
 */
export function leftOutSummary(factsList, total) {
  if (!factsList?.length) return null
  const parts = unregisteredReasonCounts(factsList).map(
    ({ kind, count }) => `${count.toLocaleString('en')} ${COUNT_LABELS[kind]}`,
  )
  const n = factsList.length
  return (
    `${n.toLocaleString('en')} of ${total.toLocaleString('en')} photos ${n === 1 ? 'is' : 'are'} not in the sparse model: ` +
    `${parts.join(', ')}. Evaluate ▸ Quality Report ▸ Sparse lists each photo and what to try.`
  )
}
