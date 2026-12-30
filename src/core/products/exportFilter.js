// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Which points a point-cloud export writes (Export Point Cloud ▸ Points): every class
// but the ones unticked, and, when asked, only those inside the reconstruction Region.
// Pure; the subset itself is cloudEdit.js selectPoints.

import { regionContains } from './region.js'
import { selectPoints } from './cloudEdit.js'

/**
 * The keep-mask of a flat cloud ({ count, pos, attributes? }) for an export, or null when
 * every point is written. `excludeClasses`: LAS class values to leave out (points without
 * a classification are never left out by class); `region`: a normalized Region box in
 * the cloud's own (model) frame, or null.
 * @returns {{ keep: Uint8Array, kept: number, byClass: number, byRegion: number } | null}
 */
export function exportKeepMask(cloud, { excludeClasses = [], region = null } = {}) {
  const n = cloud.count ?? cloud.pos.length / 3
  const cls = excludeClasses.length ? cloud.attributes?.classification : null
  if (!cls && !region) return null
  const out = new Set(excludeClasses)
  const keep = new Uint8Array(n)
  let kept = 0,
    byClass = 0,
    byRegion = 0
  const p = cloud.pos
  for (let i = 0; i < n; i++) {
    if (cls && out.has(cls[i])) {
      byClass++
      continue
    }
    if (region && !regionContains(region, p[i * 3], p[i * 3 + 1], p[i * 3 + 2])) {
      byRegion++
      continue
    }
    keep[i] = 1
    kept++
  }
  return { keep, kept, byClass, byRegion }
}

/**
 * One batch of points ({ count, pos, col?, attributes? }, a streamed cloud's octree node)
 * cut to what the filters keep: the batch itself when all stay, a new one when some go,
 * null when none stay. `tally` ({ read, byClass, byRegion }) counts as it goes.
 */
export function keptPoints(pts, filter, tally) {
  tally.read += pts.count
  const mask = filter ? exportKeepMask(pts, filter) : null
  if (!mask || mask.kept === pts.count) return pts
  tally.byClass += mask.byClass
  tally.byRegion += mask.byRegion
  return mask.kept ? selectPoints(pts, mask.keep, mask.kept) : null
}

/** A fresh tally for keptPoints. */
export const newTally = () => ({ read: 0, byClass: 0, byRegion: 0 })

/**
 * The points of a flat cloud ({ count, pos, attributes? }) inside the Region, in all and
 * by LAS class, so the export dialog can say what a choice of classes keeps without
 * another pass. → { inside, byClass: Map<class, count> } (byClass empty without a
 * classification).
 */
export function regionClassCounts(cloud, region) {
  const n = cloud.count ?? cloud.pos.length / 3
  const cls = cloud.attributes?.classification ?? null
  const byClass = new Map()
  const p = cloud.pos
  let inside = 0
  for (let i = 0; i < n; i++) {
    if (!regionContains(region, p[i * 3], p[i * 3 + 1], p[i * 3 + 2])) continue
    inside++
    if (cls) byClass.set(cls[i], (byClass.get(cls[i]) ?? 0) + 1)
  }
  return { inside, byClass }
}

/** How many of the counted points (regionClassCounts) the unticked classes leave. */
export function keptInRegion(counts, excludeClasses = []) {
  if (!counts.byClass.size) return counts.inside
  let kept = 0
  for (const [value, n] of counts.byClass) if (!excludeClasses.includes(value)) kept += n
  return kept
}
