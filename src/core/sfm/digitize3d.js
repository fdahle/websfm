// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// 3D lines and polygons drawn in the photos (Tools ▸ Measure ▸ Digitize 3D). Pure, no
// Vue/Pinia/OPFS/DOM.
//
// A line is what the user clicked and nothing else:
//   { id, name, kind: 'line' | 'polygon', vertices: [{ id, marks: [{ imageId, px, py }] }] }
// with the marks in the pixels of the photo as it was clicked (the GCP marks' convention,
// displayFrame.js). Its 3D positions are never stored: they are triangulated from the
// marks through the current cameras, so a new bundle adjustment or a new georeference
// moves the line with the model.
//
// The marks go into each camera's pinhole frame first (lens distortion, film frame,
// refraction, half pixel) and everything shown comes back through the same chain, so a
// wide lens or a film scan needs no approximation: an aiming line is a curve there.
//
// The triangulation keeps every mark (no outlier rejection), unlike the GCP guide: the
// position shown is the one exported, and a misclick has to show in its residual.

import { triangulateGcp } from './gcpTriangulation.js'
import { fundamentalFromCams, epipolarLine, clipLineToRect } from './gcpGuides.js'
import { cameraCenter, projectWithDepth, rowCamera, triangulationAngle } from './geometry.js'
import { FISHEYE_MAX_RAY_DEG } from './distortion.js'
import { makePinholeToMark, makeScanToPinhole } from './displayFrame.js'
import { DIGITIZE3D_TUNING } from '../tuning.js'

export const LINE3D_KINDS = ['line', 'polygon']
/** The vertices a line or polygon needs before it has a shape. */
export const MIN_VERTICES = { line: 2, polygon: 3 }

const text = (v) => (typeof v === 'string' ? v.trim() : '')
const isMark = (m) => m?.imageId != null && Number.isFinite(m.px) && Number.isFinite(m.py)

/** Stored lines (`vectors3d.json`), as the store holds them: whole ones only, one mark per photo and vertex. */
export function normalizeLines3d(stored) {
  const list = Array.isArray(stored) ? stored : (stored?.lines ?? [])
  if (!Array.isArray(list)) return []
  return list
    .filter((l) => l && typeof l.id === 'string')
    .map((l, i) => ({
      id: l.id,
      name: text(l.name) || `Line ${i + 1}`,
      kind: l.kind === 'polygon' ? 'polygon' : 'line',
      vertices: (Array.isArray(l.vertices) ? l.vertices : [])
        .filter((v) => v && typeof v.id === 'string')
        .map((v) => {
          const byImage = new Map()
          for (const m of Array.isArray(v.marks) ? v.marks : [])
            if (isMark(m)) byImage.set(m.imageId, { imageId: m.imageId, px: m.px, py: m.py })
          return { id: v.id, marks: [...byImage.values()] }
        }),
    }))
}

/**
 * The photos a line can be drawn in: those with a camera in the sparse model.
 *   images      [{ id, uuid, name, meta: { width, height } }]
 *   cameras     Map uuid → { R, t, K, rs? }
 *   frameModel  image → { dist, selfCal, fiducial, refraction, filmMissing } or null
 * → Map imageId → { id, name, cam, width, height, toPinhole, toMark }. A film photo
 * without its frame is left out: its marks have no place in the camera.
 */
export function digitizeViews({ images = [], cameras, frameModel = null }) {
  const out = new Map()
  for (const im of images) {
    const cam = cameras?.get(im.uuid)
    if (!cam?.K) continue
    const lens = frameModel?.(im) ?? {}
    if (lens.filmMissing) continue
    out.set(im.id, {
      id: im.id,
      name: im.name,
      cam,
      width: im.meta?.width ?? null,
      height: im.meta?.height ?? null,
      toPinhole: makeScanToPinhole({ K: cam.K, ...lens }),
      toMark: makePinholeToMark({ K: cam.K, ...lens }),
    })
  }
  return out
}

// A vertex's marks in the cameras' pinhole frame; a mark past a fisheye's edge has none.
function pinholeMarks(vertex, views) {
  return (vertex?.marks ?? []).flatMap((m) => {
    const v = views.get(m.imageId)
    if (!v || !isMark(m)) return []
    const p = v.toPinhole(m.px, m.py)
    return Number.isFinite(p.x) && Number.isFinite(p.y) ? [{ imageId: m.imageId, px: p.x, py: p.y }] : []
  })
}

/**
 * One vertex from its marks.
 * → { id, marks, seen, state, xyz, rmsPx, angleDeg, residuals }
 *   marks   marks the user placed; `seen` those in photos the model has a camera for
 *   state   'none' (no usable mark) | 'one' (one photo) | 'solved' | 'weak' (the photos
 *           look from nearly the same direction, or the marks disagree) | 'failed'
 *           (the rays do not meet in front of the photos)
 *   xyz     the position in the model's frame, or null
 *   residuals  [{ imageId, reprojPx }], each mark against the position
 */
export async function solveVertex(vertex, views) {
  const marks = pinholeMarks(vertex, views)
  const base = {
    id: vertex.id,
    marks: vertex.marks?.length ?? 0,
    seen: marks.length,
    state: marks.length ? 'one' : 'none',
    xyz: null,
    rmsPx: null,
    angleDeg: null,
    residuals: [],
  }
  if (marks.length < 2) return base
  const tri = await triangulateGcp(marks, new Map(marks.map((m) => [m.imageId, views.get(m.imageId).cam])))
  const inFront =
    tri &&
    [tri.x, tri.y, tri.z].every(Number.isFinite) &&
    marks.every((m) => projectWithDepth(views.get(m.imageId).cam, tri.x, tri.y, tri.z))
  if (!inFront) return { ...base, state: 'failed' }
  const centres = marks.map((m) => cameraCenter(rowCamera(views.get(m.imageId).cam, m.py, m.px)))
  let angleDeg = 0
  for (let i = 0; i < centres.length; i++)
    for (let j = i + 1; j < centres.length; j++)
      angleDeg = Math.max(angleDeg, triangulationAngle(centres[i], centres[j], tri))
  const residuals = tri.perViewReprojPx.map(({ imageId, reprojPx }) => ({ imageId, reprojPx }))
  const rmsPx = Math.sqrt(residuals.reduce((s, r) => s + r.reprojPx ** 2, 0) / residuals.length)
  const weak = angleDeg < DIGITIZE3D_TUNING.minAngleDeg || rmsPx > DIGITIZE3D_TUNING.maxRmsPx
  return { ...base, state: weak ? 'weak' : 'solved', xyz: [tri.x, tri.y, tri.z], rmsPx, angleDeg, residuals }
}

/** Every line's vertices: [{ id, name, kind, vertices: solveVertex[] , solved }]. */
export async function solveLines3d(lines, views) {
  const out = []
  for (const l of lines ?? []) {
    const vertices = []
    for (const v of l.vertices) vertices.push(await solveVertex(v, views))
    out.push({ id: l.id, name: l.name, kind: l.kind, vertices, solved: vertices.filter((v) => v.xyz).length })
  }
  return out
}

// ── In a photo ────────────────────────────────────────────────────────────────

const inside = (view, x, y, pad = 0) =>
  !(view.width > 0 && view.height > 0) || (x >= -pad && y >= -pad && x <= view.width + pad && y <= view.height + pad)

// The part of the pinhole plane the photo covers, from its border: with a lens bag the
// photo's edge is a curve there. A fisheye's is cut at the angle its keypoints are.
function pinholeExtent(view) {
  const { K } = view.cam
  const W = view.width ?? 2 * K.cx,
    H = view.height ?? 2 * K.cy
  const reach = Math.tan((FISHEYE_MAX_RAY_DEG * Math.PI) / 180)
  const x0 = K.cx - reach * K.fx,
    x1 = K.cx + reach * K.fx,
    y0 = K.cy - reach * K.fy,
    y1 = K.cy + reach * K.fy
  const box = [Infinity, Infinity, -Infinity, -Infinity]
  const n = 8
  for (let i = 0; i <= n; i++) {
    const f = i / n
    for (const [px, py] of [
      [f * W, 0],
      [f * W, H],
      [0, f * H],
      [W, f * H],
    ]) {
      const p = view.toPinhole(px, py)
      const x = Number.isFinite(p.x) ? Math.min(Math.max(p.x, x0), x1) : px < K.cx ? x0 : x1
      const y = Number.isFinite(p.y) ? Math.min(Math.max(p.y, y0), y1) : py < K.cy ? y0 : y1
      box[0] = Math.min(box[0], x)
      box[1] = Math.min(box[1], y)
      box[2] = Math.max(box[2], x)
      box[3] = Math.max(box[3], y)
    }
  }
  return box
}

/**
 * Where a vertex marked in one other photo can be in this one: the epipolar line, as the
 * photo shows it. → [[x, y], …][] in the photo's pixels (one path, or a few where a strong
 * lens takes the line out of the picture and back), or [] when it misses the photo.
 */
export function aimingPaths(mark, views, target, { steps = 48 } = {}) {
  const from = views.get(mark.imageId)
  if (!from || !target || from === target) return []
  const p = from.toPinhole(mark.px, mark.py)
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return []
  const source = rowCamera(from.cam, p.y, p.x)
  const line = epipolarLine(fundamentalFromCams(source, target.cam), p.x, p.y)
  if (!line) return []
  const [x0, y0, x1, y1] = pinholeExtent(target)
  // clipLineToRect takes a rectangle at the origin.
  const [a, b, c] = line
  const ends = clipLineToRect([a, b, c + a * x0 + b * y0], x1 - x0, y1 - y0)
  if (!ends) return []
  const paths = []
  let path = null
  for (let i = 0; i <= steps; i++) {
    const f = i / steps
    const q = target.toMark(x0 + ends[0].x + f * (ends[1].x - ends[0].x), y0 + ends[0].y + f * (ends[1].y - ends[0].y))
    // One sample past the border is kept, so the line reaches the picture's edge.
    const ok = Number.isFinite(q.x) && Number.isFinite(q.y) && inside(target, q.x, q.y, 0.05 * (target.width ?? 0))
    if (!ok) {
      path = null
      continue
    }
    if (!path) paths.push((path = []))
    path.push([q.x, q.y])
  }
  return paths.filter((s) => s.length > 1)
}

/** Where a model position lies in a photo, in its pixels: [x, y], or null behind the camera or outside the photo. */
export function placeInPhoto(xyz, view) {
  if (!xyz || !view) return null
  const p = projectWithDepth(view.cam, xyz[0], xyz[1], xyz[2])
  if (!p) return null
  // A lens polynomial folds back past the photo's edge, so a far-off point could land
  // inside it: judge the pinhole pixel against the photo's extent too.
  const [x0, y0, x1, y1] = pinholeExtent(view)
  if (p.u < x0 || p.u > x1 || p.v < y0 || p.v > y1) return null
  const m = view.toMark(p.u, p.v)
  return Number.isFinite(m.x) && Number.isFinite(m.y) && inside(view, m.x, m.y) ? [m.x, m.y] : null
}

/**
 * What one photo shows of the lines. → [{ id, name, kind, vertices: [{ id, state, mark:
 * [x, y] | null, at: [x, y] | null, aim: paths, residualPx }] }] — `mark` where it was
 * clicked in this photo, `at` where its 3D position falls. `aim` only for `aimFor` (a
 * vertex id), marked in one photo and not in this one. `edges`: [{ path, in3d }] between
 * neighbouring vertices, the 3D edge as the lens bends it where both have a position
 * (`in3d`), else a straight line between their marks.
 */
export function linesInPhoto(lines, solved, views, imageId, { aimFor = null } = {}) {
  const view = views.get(imageId)
  if (!view) return []
  const byId = new Map(solved.map((s) => [s.id, new Map(s.vertices.map((v) => [v.id, v]))]))
  return lines.map((l) => {
    const vertices = l.vertices.map((v) => {
      const s = byId.get(l.id)?.get(v.id) ?? null
      const mark = v.marks.find((m) => m.imageId === imageId) ?? null
      const sources = v.marks.filter((m) => m.imageId !== imageId && views.has(m.imageId))
      return {
        id: v.id,
        state: s?.state ?? 'none',
        mark: mark ? [mark.px, mark.py] : null,
        at: placeInPhoto(s?.xyz, view),
        aim: v.id === aimFor && !mark && !s?.xyz && sources.length ? aimingPaths(sources[0], views, view) : [],
        residualPx: s?.residuals.find((r) => r.imageId === imageId)?.reprojPx ?? null,
      }
    })
    const xyz = l.vertices.map((v) => byId.get(l.id)?.get(v.id)?.xyz ?? null)
    const edges = []
    for (let i = l.kind === 'polygon' && vertices.length > 2 ? 0 : 1; i < vertices.length; i++) {
      const j = (i || vertices.length) - 1
      if (xyz[i] && xyz[j]) edges.push(...edgeInPhoto(xyz[j], xyz[i], view).map((path) => ({ path, in3d: true })))
      else {
        const a = vertices[j].mark ?? vertices[j].at,
          b = vertices[i].mark ?? vertices[i].at
        if (a && b) edges.push({ path: [a, b], in3d: false })
      }
    }
    return { id: l.id, name: l.name, kind: l.kind, vertices, edges }
  })
}

// A 3D edge as the photo shows it: sampled, so it follows the lens and stops where it
// leaves the photo or passes behind the camera. → paths, [] when it is out of sight.
function edgeInPhoto(a, b, view, steps = 16) {
  const paths = []
  let path = null
  for (let i = 0; i <= steps; i++) {
    const f = i / steps
    const p = placeInPhoto(
      a.map((v, k) => v + f * (b[k] - v)),
      view,
    )
    if (!p) path = null
    else if (path) path.push(p)
    else paths.push((path = [p]))
  }
  return paths.filter((s) => s.length > 1)
}

// ── The next photo to mark in ─────────────────────────────────────────────────

/**
 * A rough position for a vertex marked in one photo: on its ray, at the depth of the
 * model's points around it. `points` is the sparse cloud's positions (x, y, z, …), read
 * with a stride. Only for choosing photos, never shown or exported. → [x, y, z] | null
 */
export function guessPosition(vertex, views, points) {
  const [m] = pinholeMarks(vertex, views)
  if (!m || !(points?.length >= 3)) return null
  const { cam } = views.get(m.imageId)
  const n = Math.floor(points.length / 3)
  const stride = Math.max(1, Math.floor(n / DIGITIZE3D_TUNING.depthSamplePoints))
  const near = [] // the nearest few in the photo, as [distance², depth]
  const keep = 9
  for (let i = 0; i < n; i += stride) {
    const p = projectWithDepth(cam, points[3 * i], points[3 * i + 1], points[3 * i + 2])
    if (!p) continue
    const d = (p.u - m.px) ** 2 + (p.v - m.py) ** 2
    if (near.length === keep && d >= near[keep - 1][0]) continue
    near.push([d, p.depth])
    near.sort((a, b) => a[0] - b[0])
    if (near.length > keep) near.pop()
  }
  if (!near.length) return null
  const depth = near.map((v) => v[1]).sort((a, b) => a - b)[near.length >> 1]
  const { R, t, K } = rowCamera(cam, m.py, m.px)
  const c = [((m.px - K.cx) / K.fx) * depth - t[0], ((m.py - K.cy) / K.fy) * depth - t[1], depth - t[2]]
  return [0, 1, 2].map((j) => R[0][j] * c[0] + R[1][j] * c[1] + R[2][j] * c[2])
}

/**
 * The photos to mark a vertex in next, best first: those that should show it and are not
 * marked yet, preferring a good angle to the photos that are (steep enough to fix the
 * depth, not so steep that the edge looks different) and a place away from the border.
 * → [{ imageId, name, angleDeg, at: [x, y] }]
 */
export function nextPhotos(vertex, views, position) {
  if (!position) return []
  const p = { x: position[0], y: position[1], z: position[2] }
  const marked = (vertex.marks ?? []).filter((m) => views.has(m.imageId))
  const centres = marked.map((m) => cameraCenter(views.get(m.imageId).cam))
  const done = new Set(marked.map((m) => m.imageId))
  const good = DIGITIZE3D_TUNING.goodAngleDeg
  const out = []
  for (const v of views.values()) {
    if (done.has(v.id)) continue
    const at = placeInPhoto(position, v)
    if (!at) continue
    const C = cameraCenter(v.cam)
    const angleDeg = centres.length ? Math.min(...centres.map((c) => triangulationAngle(c, C, p))) : good
    const angle = angleDeg < good ? angleDeg / good : Math.max(0, 1 - (angleDeg - good) / (90 - good))
    const W = v.width ?? 2 * v.cam.K.cx,
      H = v.height ?? 2 * v.cam.K.cy
    const edge = Math.max(Math.abs((2 * at[0]) / W - 1), Math.abs((2 * at[1]) / H - 1))
    out.push({ imageId: v.id, name: v.name, angleDeg, at, score: angle * (1 - 0.6 * edge ** 4) })
  }
  return out.sort((a, b) => b.score - a.score || a.name?.localeCompare?.(b.name) || 0).map(({ score: _, ...r }) => r)
}

// ── Two photos side by side ───────────────────────────────────────────────────

/**
 * How far to turn `to` on screen, in clockwise degrees (−180…180], so that what is up in
 * `from` at a model position is up in it too. Within `turnSnapDeg` of a quarter turn it is
 * that quarter turn, which keeps the photo's borders straight. 0 when either does not see it.
 */
export function turnToMatch(xyz, from, to) {
  if (!xyz || !from || !to) return 0
  const depth = projectWithDepth(from.cam, ...xyz)?.depth
  const a = projectWithDepth(to.cam, ...xyz)
  if (!depth || !a) return 0
  // A short step up in `from`'s picture: against its camera's y axis.
  const step = depth * 0.01
  const b = projectWithDepth(to.cam, ...xyz.map((v, i) => v - step * from.cam.R[1][i]))
  if (!b || Math.hypot(b.u - a.u, b.v - a.v) < 1e-9) return 0
  const deg = (-Math.atan2(b.u - a.u, a.v - b.v) * 180) / Math.PI
  const quarter = Math.round(deg / 90) * 90
  const turn = Math.abs(deg - quarter) <= DIGITIZE3D_TUNING.turnSnapDeg ? quarter : deg
  return turn <= -180 ? turn + 360 : turn + 0
}

/** How many times larger `to` records what lies at a model position than `from` does (1 when unknown). */
export function sizeRatio(xyz, from, to) {
  const a = xyz && from && projectWithDepth(from.cam, ...xyz)
  const b = xyz && to && projectWithDepth(to.cam, ...xyz)
  return a && b ? to.cam.K.fx / b.depth / (from.cam.K.fx / a.depth) : 1
}

// ── In the ground's frame ─────────────────────────────────────────────────────

/** The positions of a solved line's vertices that have one, through `place` ([x, y, z] → [x, y, z]). */
export const linePositions = (solvedLine, place = (p) => p) =>
  solvedLine.vertices.filter((v) => v.xyz).map((v) => place(v.xyz))

/** Whether a solved line has enough positions to be drawn or written. */
export const hasShape = (solvedLine) => solvedLine.solved >= MIN_VERTICES[solvedLine.kind]

/** The length along a path of 3D positions; a polygon's goes round. */
export function pathLength3d(positions, closed = false) {
  let sum = 0
  for (let i = closed ? 0 : 1; i < positions.length; i++) {
    const a = positions[(i || positions.length) - 1],
      b = positions[i]
    sum += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
  }
  return positions.length > 1 ? sum : 0
}

/** The id of the vector set the lines make (below); it is in no store. */
export const LINES3D_SET = 'lines3d'

/**
 * The lines as a vector set, shaped as the footprints store's are, with a height at every
 * point: what the map draws, the web page takes and the vector writers write
 * (io/geojson.js polygonSetToGeoJson, io/kml.js). Lines without enough positions are left
 * out, and so is a vertex without one.
 *   place   model [x, y, z] → the set's frame (the project CRS, or a local frame)
 * → { set, left: lines left out, missing: vertices left out of the lines in the set }
 */
export function digitizedSet(solved, { place, name = '' } = {}) {
  let left = 0,
    missing = 0
  const footprints = []
  for (const l of solved) {
    if (!hasShape(l)) {
      left++
      continue
    }
    missing += l.vertices.length - l.solved
    const path = linePositions(l, place)
    const used = l.vertices.filter((v) => v.xyz)
    footprints.push({
      id: l.id,
      name: l.name,
      measured: {
        vertices: used.length,
        rms_px: Number(Math.sqrt(used.reduce((s, v) => s + v.rmsPx ** 2, 0) / used.length).toFixed(3)),
        min_angle_deg: Number(Math.min(...used.map((v) => v.angleDeg)).toFixed(2)),
      },
      ...(l.kind === 'polygon' ? { rings: [[...path, [...path[0]]]] } : { lines: [path], level: null }),
    })
  }
  return { set: { id: LINES3D_SET, name, source: 'digitized', kind: 'lines', footprints }, left, missing }
}
