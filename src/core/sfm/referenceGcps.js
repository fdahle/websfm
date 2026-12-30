// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { makeFrame, frameFromScaledLocal } from '../products/projection.js'
import { frameFromSimilarity } from '../products/georef.js'
import { applyHomography } from '../features/guidedTiles.js'
import { pixelToWorld } from '../io/rasterSample.js'
import { centreToMarkPx } from './displayFrame.js'
import { matchConfidence, blockParts, partHolds, emptyParts } from './referenceMatch.js'
import { METRES_PER_DEGREE } from '../constants.js'
import { FIND_GCPS_TUNING } from '../tuning.js'

// The orthophoto's coordinate frame (SfM ↔ its map coordinates), from its record.
export function orthoFrame(ortho) {
  const spec = ortho.frame
  if (!spec) throw new Error('Rebuild the orthophoto to record its coordinate frame')
  let frame
  if (spec.kind === 'similarity') frame = frameFromSimilarity(spec, spec.crs, spec)
  else {
    if (!spec.origin || !spec.east || !spec.north || !spec.up) throw new Error('Orthophoto frame is incomplete')
    frame = makeFrame(spec)
    if (spec.kind === 'scaled-local') frame = frameFromScaledLocal(frame, spec.scale)
  }
  if (!frame) throw new Error('Invalid orthophoto scale')
  return frame
}

/**
 * Candidate controls from the matcher's result (workers/ops/referenceGcps.js).
 * Each candidate is an existing measured sparse track whose ortho position lies
 * within `maxDistance` working pixels of a verified match — the photo marks are
 * the track's own measurements, never invented. Its reference position is the
 * matched reference feature moved by the track's offset from it under that
 * tile's homography, so the local model only carries the last pixel or two.
 *
 * Candidates are spread over the block: the best (by matchConfidence) in each
 * cell of a √limit × √limit grid first, then the next best anywhere at least
 * 24 working px from the rest. Coordinates are in the reference CRS; `residual`
 * is the anchoring match's distance from its tile model in working pixels (the
 * coarser native resolution of the two rasters), `residualRefPx` the same in
 * reference pixels.
 *
 * A part of the block (a cell of a `gapGrid` × `gapGrid` grid over its sparse
 * tracks, or a band `gapEdge` deep along a side: blockParts) that holds no candidate
 * after that is searched again with the wider gate `gapMaxDistance`; those candidates
 * carry `widened: true`, at most `gapPerTile` from any one tile.
 *
 * match: { a, b, tile, residual } native pixel-edge coordinates (ortho a,
 * reference b); tiles[k]: { H, inliers, ratio }; kl/kr: native px per working px.
 * `accept(x, y)` (reference CRS), when given, keeps only candidates it accepts —
 * stable ground — before the spread, so the grid fills from accepted candidates.
 * A part of the block still without control after both passes takes the candidates
 * `accept` turned down there (`offStable: true`): control on changed ground holds a
 * side of the block better than none, which lets it tilt.
 */
export function referenceGcpCandidates({
  points,
  images,
  ortho,
  reference,
  matches,
  tiles,
  kl = 1,
  kr = 1,
  maxDistance = 2,
  limit = 30,
  accept = null,
  gapGrid = FIND_GCPS_TUNING.gapGrid,
  gapMaxDistance = FIND_GCPS_TUNING.gapMaxDistance,
  gapEdge = FIND_GCPS_TUNING.gapEdge,
  gapPerTile = FIND_GCPS_TUNING.gapPerTile,
}) {
  const frame = orthoFrame(ortho)
  const imageByUuid = new Map(images.map((image) => [image.uuid, image]))
  const cell = Math.max(maxDistance, gapMaxDistance) * kl
  const bins = new Map(),
    key = (x, y) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`
  const inOrtho = []
  for (let index = 0; index < points.length; index++) {
    const [x, y] = frame.fromSfm(points.xyz(index))
    // Native pixel-edge position in the ortho (the GeoTIFF convention the matches use).
    const u = (x - ortho.originX) / ortho.gsd,
      v = (ortho.originY - y) / ortho.gsd
    if (u < 0 || v < 0 || u >= ortho.width || v >= ortho.height) continue
    const k = key(u, v)
    if (!bins.has(k)) bins.set(k, [])
    bins.get(k).push({ index, u, v })
    inOrtho.push([u, v])
  }
  const pool = [],
    used = new Set(),
    declined = []
  const sorted = [...matches].sort((p, q) => p.residual - q.residual)
  // Widened candidates each tile has given: one tile's homography is one model, so its
  // matches near tracks in an empty part would otherwise all come in, a clump that pulls
  // the adjustment towards that tile's error. The best by residual come first.
  const widenedOf = new Map()
  // One pass: each match takes the nearest unused track within `radius` ortho px.
  const collect = (radius, inside = () => true, widened = false) => {
    for (const match of sorted) {
      if (!inside(match.a)) continue
      if (widened && (widenedOf.get(match.tile) ?? 0) >= gapPerTile) continue
      let nearest = null,
        best = radius ** 2
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          for (const p of bins.get(key(match.a[0] + dx * cell, match.a[1] + dy * cell)) || []) {
            const d = (p.u - match.a[0]) ** 2 + (p.v - match.a[1]) ** 2
            if (d < best && !used.has(p.index)) {
              nearest = p
              best = d
            }
          }
        }
      if (!nearest) continue
      const observations = trackObservations(points, nearest.index, imageByUuid)
      if (observations.length < 2) continue
      const tile = tiles[match.tile]
      const mapped = applyHomography(tile.H, nearest.u, nearest.v),
        base = applyHomography(tile.H, ...match.a)
      const referencePixel = [match.b[0] + mapped[0] - base[0], match.b[1] + mapped[1] - base[1]]
      const { width, height } = reference
      if (
        !referencePixel.every(Number.isFinite) ||
        referencePixel[0] < 0 ||
        referencePixel[1] < 0 ||
        (width && referencePixel[0] >= width) ||
        (height && referencePixel[1] >= height)
      )
        continue
      const world = pixelToWorld(reference, ...referencePixel)
      const off = accept && !accept(world.x, world.y)
      if (!off) used.add(nearest.index)
      if (!off && widened) widenedOf.set(match.tile, (widenedOf.get(match.tile) ?? 0) + 1)
      ;(off ? declined : pool).push({
        pointIndex: nearest.index,
        x: world.x,
        y: world.y,
        z: null,
        observations,
        local: [nearest.u, nearest.v],
        reference: referencePixel,
        tile: match.tile,
        offsetPx: Math.sqrt(best) / kl,
        residual: match.residual,
        residualRefPx: match.residual * kr,
        ...(widened ? { widened: true } : {}),
        ...(off ? { offStable: true } : {}),
        confidence: matchConfidence({
          ratio: tile.ratio,
          inliers: tile.inliers,
          residual: match.residual,
          observations: observations.length,
        }),
      })
    }
  }
  collect(maxDistance * kl)
  // A part of the block left without a candidate (sparse tracks rarely fall within a
  // pixel or two of a match) is searched again with the wider gate: the tile's own
  // homography carries the track's offset from the match, accurate over a few pixels.
  const extent = blockExtent(inOrtho),
    within = (gap) => (p) => partHolds(gap, extent, p)
  // One pass over every empty part, the matches best first, so each tile's cap keeps its best.
  if (gapMaxDistance > maxDistance) {
    const gaps = coverageGaps(pool, extent, gapGrid, gapEdge)
    if (gaps.length) collect(gapMaxDistance * kl, (p) => gaps.some((gap) => within(gap)(p)), true)
  }
  // Parts still empty take what the stable-ground test turned down there, one
  // candidate per track (the same track may have been declined in both passes).
  if (declined.length)
    for (const gap of coverageGaps(pool, extent, gapGrid, gapEdge))
      for (const c of declined)
        if (within(gap)(c.local) && !used.has(c.pointIndex)) {
          used.add(c.pointIndex)
          pool.push(c)
        }
  return spreadCandidates(pool, ortho.width, ortho.height, { limit, minSeparation: 24 * kl })
}

/**
 * The block's extent in ortho pixels, from its sparse tracks' positions ([u, v]):
 * the 1st to 99th percentile in each axis, so a few stray points don't widen it.
 * Null with too few points to tell.
 */
export function blockExtent(uv, { trim = 0.01 } = {}) {
  if (uv.length < 10) return null
  const xs = uv.map((p) => p[0]).sort((a, b) => a - b),
    ys = uv.map((p) => p[1]).sort((a, b) => a - b)
  const at = (arr, q) => arr[Math.min(arr.length - 1, Math.max(0, Math.round(q * (arr.length - 1))))]
  const e = { x0: at(xs, trim), x1: at(xs, 1 - trim), y0: at(ys, trim), y1: at(ys, 1 - trim) }
  return e.x1 > e.x0 && e.y1 > e.y0 ? e : null
}

// The block's extent (blockExtent) from a sparse cloud's points, in the ortho's pixels.
export function blockExtentOf(points, ortho) {
  const frame = orthoFrame(ortho)
  const uv = []
  for (let index = 0; index < points.length; index++) {
    const [x, y] = frame.fromSfm(points.xyz(index))
    const u = (x - ortho.originX) / ortho.gsd,
      v = (ortho.originY - y) / ortho.gsd
    if (u >= 0 && v >= 0 && u < ortho.width && v < ortho.height) uv.push([u, v])
  }
  return blockExtent(uv)
}

/**
 * The log's warning for parts of the block without control (coverageGaps), or null.
 * Names the parts on a 3×3 grid ("the east and far south-east"), else counts them.
 */
export function coverageWarning(gaps, grid = 3) {
  if (!gaps.length) return null
  const named = gaps.every((g) => g.name)
  const names = [...new Set(gaps.map((g) => g.name))]
  const cells = gaps.filter((g) => !g.band).length,
    bands = gaps.length - cells
  const counted = [
    cells ? `in ${cells} of the block's ${grid * grid} parts` : null,
    bands ? `along ${bands} of the ${4 * grid} stretches of its edge` : null,
  ]
    .filter(Boolean)
    .join(' and ')
  const where =
    named && names.length <= 4
      ? `in the ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]} of the block`
      : counted
  return (
    `No control ${where}: the block may tilt or bend there. ` +
    'Mark GCPs there by hand, or search a reference that covers that part'
  )
}

/**
 * The parts of the block (blockParts over `extent`, ortho px: `grid` × `grid` cells,
 * and bands `edge` deep along its sides) that hold no candidate (`local` [u, v]): the
 * control there is extrapolated, and the block may tilt or bend.
 * → [{ key, i, j, band, x0, y0, x1, y1, name }] (names on a 3×3 grid).
 */
export function coverageGaps(candidates, extent, grid = 3, edge = 0) {
  return emptyParts(
    blockParts(extent, grid, edge),
    extent,
    candidates.map((c) => c.local),
  )
}

// A sparse track's photo measurements as marks ({ imageName, px, py }): back to the
// click convention (displayFrame.js makePinholeToMark; without a mapper, just the
// half-pixel shift). `imageByUuid`: uuid → { name, toScan? }.
export function trackObservations(points, index, imageByUuid) {
  const observations = []
  points.forEachPixel(index, (uuid, mx, my) => {
    const image = imageByUuid.get(uuid)
    if (!image || !Number.isFinite(my)) return
    const pixel = image.toScan ? image.toScan(mx, my) : { x: centreToMarkPx(mx), y: centreToMarkPx(my) }
    if (!Number.isFinite(pixel.x) || !Number.isFinite(pixel.y)) return
    observations.push({ imageName: image.name, px: pixel.x, py: pixel.y })
  })
  return observations
}

export function spreadCandidates(pool, width, height, { limit = 30, minSeparation = 24 } = {}) {
  const g = Math.max(1, Math.round(Math.sqrt(limit)))
  const byConfidence = [...pool].sort((p, q) => q.confidence - p.confidence)
  const cellOf = (c) =>
    Math.min(g - 1, Math.floor((c.local[0] / width) * g)) + g * Math.min(g - 1, Math.floor((c.local[1] / height) * g))
  const chosen = [],
    cells = new Set()
  const far = (c) => chosen.every((o) => Math.hypot(o.local[0] - c.local[0], o.local[1] - c.local[1]) >= minSeparation)
  for (const c of byConfidence)
    if (!cells.has(cellOf(c)) && far(c)) {
      cells.add(cellOf(c))
      chosen.push(c)
    }
  for (const c of byConfidence) if (chosen.length < limit && !chosen.includes(c) && far(c)) chosen.push(c)
  return chosen.slice(0, limit).sort((p, q) => q.confidence - p.confidence)
}

// How much of the block the candidates span: the occupied share of a 4×4 grid
// over the ortho and their convex hull's share of its area. Control bunched in
// one corner fits a similarity there and extrapolates everywhere else.
export function candidateCoverage(candidates, width, height) {
  const cells = new Set(
    candidates.map(
      (c) => Math.min(3, Math.floor((c.local[0] / width) * 4)) + 4 * Math.min(3, Math.floor((c.local[1] / height) * 4)),
    ),
  )
  return { cells: cells.size, of: 16, hull: hullArea(candidates.map((c) => c.local)) / (width * height) }
}

function hullArea(pts) {
  if (pts.length < 3) return 0
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list) => {
    const h = []
    for (const q of list) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop()
      h.push(q)
    }
    h.pop()
    return h
  }
  const hull = [...half(p), ...half([...p].reverse())]
  let a = 0
  for (let i = 0; i < hull.length; i++) {
    const [x0, y0] = hull[i],
      [x1, y1] = hull[(i + 1) % hull.length]
    a += x0 * y1 - x1 * y0
  }
  return Math.abs(a) / 2
}

/**
 * Planimetric 1σ of a position read off a reference raster, in the units of
 * `gsd` (its pixel size measured in the project CRS). With a declared absolute
 * accuracy of the reference, that and the pick's own error (`residualPx`
 * reference pixels) add in quadrature; without one the pixel size is the floor
 * — a feature cannot be located better than a pixel of an ortho whose own
 * geolocation is undeclared, and a match that sits r px off its model is r px.
 */
export function referenceSigma({ gsd, residualPx = 0, declared = null }) {
  if (!(gsd > 0)) return null
  return declared > 0 ? Math.hypot(declared, gsd * residualPx) : gsd * Math.max(1, residualPx)
}

// The reference's pixel size at a native pixel, in project units: the mean
// length of one pixel step along each axis after `toProject` (reference CRS →
// project CRS). Exact for geographic references, feet, and grid scale factors.
export function pixelSizeAt(reference, col, row, toProject) {
  const at = (c, r) => {
    const w = pixelToWorld(reference, c, r)
    return toProject([w.x, w.y])
  }
  const p = at(col, row),
    px = at(col + 1, row),
    py = at(col, row + 1)
  return (Math.hypot(px[0] - p[0], px[1] - p[1]) + Math.hypot(py[0] - p[0], py[1] - p[1])) / 2
}

/**
 * A GCP's ground position read off a reference raster (A-5): the native
 * pixel-edge point (col, row) in project coordinates, with its planimetric σ in
 * GCP accuracy units — project units, but metres when the project CRS is
 * `geographic` (useGcpsStore addGcps), measured in a local frame at the pick. A
 * pick is good to one displayed pixel, so `displayFactor` (native pixels per
 * pixel on screen, > 1 when only a downsampled preview is drawn) widens σ; the
 * reference's declared horizontal accuracy (`declared`, same units) adds in
 * quadrature. → { x, y, gsd, sigma }; x/y NaN when the point cannot be transformed.
 */
export function referencePick(
  reference,
  col,
  row,
  { toProject, geographic = false, declared = null, displayFactor = 1 },
) {
  const world = pixelToWorld(reference, col, row)
  const [x, y] = toProject([world.x, world.y])
  const k = METRES_PER_DEGREE,
    cosLat = Math.cos((y * Math.PI) / 180)
  const toAccuracy = geographic
    ? (p) => {
        const [lon, lat] = toProject(p)
        return [(lon - x) * k * cosLat, (lat - y) * k]
      }
    : toProject
  const gsd = pixelSizeAt(reference, col, row, toAccuracy)
  return { x, y, gsd, sigma: referenceSigma({ gsd, residualPx: displayFactor, declared }) }
}
