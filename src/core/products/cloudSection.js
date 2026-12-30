// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Vertical section (cross-section) of a point cloud — pure, no
// Vue/Pinia/OPFS/DOM. Cuts a slab of `thickness` around a horizontal line a→b
// out of a flat cloud ({ count, pos:Float32Array|Float64Array(3N),
// col?:Uint8Array(3N) }, Z up) and expresses each kept point in profile
// coordinates:
//   station — horizontal distance along a→b from a (the projection onto the line)
//   offset  — signed perpendicular horizontal distance, positive LEFT of a→b
//   z       — unchanged height
// The slab is a rectangle: |offset| ≤ thickness/2 and 0 ≤ station ≤ |ab|; with
// `extend` the station bound is dropped (the infinite line, so station may be
// negative or past b). Output is sorted by station (ties by input order, so the
// result is deterministic) and the cloud and profile share that order.
// With a `frame` (a projection frame, frameSpec.js frameFromSpec: the project CRS of a
// georeferenced model, or the model's local frame, Z up), the line, the thickness
// and the profile are in that frame's coordinates (E/N/H); without one, in the
// cloud's own (an imported cloud, whose z is up). The kept points keep their own
// coordinates either way: the slice is a cloud of the project like its source.
// The caller decides what unit that is (Scale & units: never print a bare number).

import { writeDxf } from './dxf.js'
import { estimateSurfaceSpacing } from './cloudEdit.js'

// A frame's map as x' = M·x + c when it is affine (every local, scaled-local and plain
// similarity frame; not a georeference fitted in a local frame of a projected CRS,
// whose grid step is a map projection): one multiply per point instead of a closure
// call and three arrays. Probed at the unit vectors, so exact for an affine map.
function affineOf(frame) {
  if (!frame || frame.local) return null
  const c = frame.fromSfm([0, 0, 0])
  const cols = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ].map((e) => frame.fromSfm(e).map((v, k) => v - c[k]))
  // Row-major M: M[r][k] = cols[k][r].
  return { M: [0, 1, 2].map((r) => cols.map((col) => col[r])), c }
}

// (x, y, z) → frame coordinates, into `out`. Identity without a frame.
function frameMapper(frame) {
  if (!frame) {
    return (x, y, z, out) => {
      out[0] = x
      out[1] = y
      out[2] = z
    }
  }
  const aff = affineOf(frame)
  if (aff) {
    const [[m00, m01, m02], [m10, m11, m12], [m20, m21, m22]] = aff.M
    const [c0, c1, c2] = aff.c
    return (x, y, z, out) => {
      out[0] = m00 * x + m01 * y + m02 * z + c0
      out[1] = m10 * x + m11 * y + m12 * z + c1
      out[2] = m20 * x + m21 * y + m22 * z + c2
    }
  }
  return (x, y, z, out) => {
    const q = frame.fromSfm([x, y, z])
    out[0] = q[0]
    out[1] = q[1]
    out[2] = q[2]
  }
}

// The cloud's box in frame coordinates ({ minX … maxZ }, null for an empty cloud), for
// a default line and an auto thickness. A large cloud is sampled at an even stride
// (`maxSamples` points): enough for a box, and the dialog stays responsive.
export function sectionBounds(cloud, frame = null, maxSamples = 200_000) {
  const pos = cloud?.pos
  const n = pos ? (cloud.count ?? pos.length / 3) : 0
  if (!n) return null
  const map = frameMapper(frame)
  const step = Math.max(1, Math.ceil(n / maxSamples))
  const q = [0, 0, 0]
  const b = { minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity }
  for (let i = 0; i < n; i += step) {
    const x = pos[3 * i],
      y = pos[3 * i + 1],
      z = pos[3 * i + 2]
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue
    map(x, y, z, q)
    if (q[0] < b.minX) b.minX = q[0]
    if (q[0] > b.maxX) b.maxX = q[0]
    if (q[1] < b.minY) b.minY = q[1]
    if (q[1] > b.maxY) b.maxY = q[1]
    if (q[2] < b.minZ) b.minZ = q[2]
    if (q[2] > b.maxZ) b.maxZ = q[2]
  }
  return Number.isFinite(b.minX) ? b : null
}

// The line a section opens on: through the middle of the box, along its longer
// horizontal side, with the surface's point spacing for an auto thickness (3×). A
// section cuts a surface, so the spacing comes from its area, not the box's volume
// (several times too large on terrain). → { a, b, spacing } | null for no box.
export function defaultSectionLine(bounds, count) {
  if (!bounds) return null
  const r = (v) => Number(v.toFixed(3))
  const midX = (bounds.minX + bounds.maxX) / 2,
    midY = (bounds.minY + bounds.maxY) / 2
  const alongX = bounds.maxX - bounds.minX >= bounds.maxY - bounds.minY
  const line = alongX
    ? { a: [r(bounds.minX), r(midY)], b: [r(bounds.maxX), r(midY)] }
    : { a: [r(midX), r(bounds.minY)], b: [r(midX), r(bounds.maxY)] }
  return { ...line, spacing: estimateSurfaceSpacing(bounds, count) }
}

// sectionCloud(cloud, { a:[x,y], b:[x,y], thickness, extend = false, frame = null, unitLabel }, onLog)
//   → { cloud: { count, pos:Float64Array(3M), col:Uint8Array(3M)|null, nrm?, attributes? },
//       profile: { station, z, offset, x, y: Float64Array(M) }, length }
// profile.x / y / z are the kept points in frame coordinates (the cloud's own without one).
export function sectionCloud(cloud, { a, b, thickness, extend = false, frame = null, unitLabel = '' } = {}, onLog) {
  if (!a || !b) throw new Error('Section needs two line points a and b')
  if (!(Number.isFinite(thickness) && thickness > 0))
    throw new Error(`Section thickness must be a positive number (got ${thickness})`)
  const ax = a[0],
    ay = a[1]
  const dx = b[0] - ax,
    dy = b[1] - ay
  const length = Math.hypot(dx, dy)
  if (!(length > 0)) throw new Error('Section line has zero horizontal length (a and b coincide)')
  const ux = dx / length,
    uy = dy / length
  const nx = -uy,
    ny = ux // left normal of a→b
  const half = thickness / 2

  const pos = cloud?.pos
  const n = pos ? (cloud.count ?? pos.length / 3) : 0
  // Pass 1: select, recording station/offset of kept points.
  const keep = new Uint32Array(n)
  const st = new Float64Array(n)
  const of = new Float64Array(n)
  const fz = new Float64Array(n)
  const map = frameMapper(frame)
  const q = [0, 0, 0]
  let m = 0
  for (let i = 0; i < n; i++) {
    const x = pos[3 * i],
      y = pos[3 * i + 1],
      z = pos[3 * i + 2]
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue
    map(x, y, z, q)
    const px = q[0] - ax,
      py = q[1] - ay
    const s = px * ux + py * uy
    if (!extend && (s < 0 || s > length)) continue
    const o = px * nx + py * ny
    if (Math.abs(o) > half) continue
    keep[m] = i
    st[m] = s
    of[m] = o
    fz[m] = q[2]
    m++
  }

  // Sort kept slots by station (stable on input order).
  const order = new Uint32Array(m)
  for (let k = 0; k < m; k++) order[k] = k
  order.sort((p, q) => st[p] - st[q] || p - q)

  const outPos = new Float64Array(3 * m)
  const outCol = cloud?.col ? new Uint8Array(3 * m) : null
  const outNrm = cloud?.nrm ? new Float32Array(3 * m) : null
  // Scalar fields (classification, distance …) travel with their points.
  const fields = Object.entries(cloud?.attributes ?? {}).map(([name, a]) => [name, a, new a.constructor(m)])
  const station = new Float64Array(m),
    z = new Float64Array(m),
    offset = new Float64Array(m),
    px = new Float64Array(m),
    py = new Float64Array(m)
  for (let k = 0; k < m; k++) {
    const slot = order[k],
      i = keep[slot]
    outPos[3 * k] = pos[3 * i]
    outPos[3 * k + 1] = pos[3 * i + 1]
    outPos[3 * k + 2] = pos[3 * i + 2]
    if (outCol) {
      outCol[3 * k] = cloud.col[3 * i]
      outCol[3 * k + 1] = cloud.col[3 * i + 1]
      outCol[3 * k + 2] = cloud.col[3 * i + 2]
    }
    if (outNrm) {
      outNrm[3 * k] = cloud.nrm[3 * i]
      outNrm[3 * k + 1] = cloud.nrm[3 * i + 1]
      outNrm[3 * k + 2] = cloud.nrm[3 * i + 2]
    }
    for (const [, src, dst] of fields) dst[k] = src[i]
    station[k] = st[slot]
    z[k] = fz[slot]
    offset[k] = of[slot]
    // The frame position back from station and offset: exact, and no second map.
    px[k] = ax + st[slot] * ux + of[slot] * nx
    py[k] = ay + st[slot] * uy + of[slot] * ny
  }

  const num = (v) => v.toLocaleString('en', { maximumFractionDigits: 6, useGrouping: false })
  const unit = unitLabel ? ` ${unitLabel}` : ''
  onLog?.(
    `Section: ${m.toLocaleString('en')} of ${n.toLocaleString('en')} points within ±${num(half)}${unit} of ` +
      `${extend ? 'the line through' : 'the segment'} (${num(ax)}, ${num(ay)}) → (${num(b[0])}, ${num(b[1])}), ` +
      `length ${num(length)}${unit}`,
    m ? 'info' : 'warn',
    'Products',
  )
  const attributes = Object.fromEntries(fields.map(([name, , dst]) => [name, dst]))
  return {
    cloud: {
      count: m,
      pos: outPos,
      col: outCol,
      ...(outNrm ? { nrm: outNrm } : {}),
      ...(fields.length ? { attributes } : {}),
    },
    profile: { station, z, offset, x: px, y: py },
    length,
  }
}

// CSV: header `station,z,offset,x,y`, one row per point in station order; x / y in
// the section's frame (easting / northing in a georeferenced project).
export function sectionToCsv(section, { decimals = 3 } = {}) {
  const { station, z, offset, x, y } = section.profile
  const rows = ['station,z,offset,x,y']
  for (let k = 0; k < station.length; k++) {
    rows.push(
      `${station[k].toFixed(decimals)},${z[k].toFixed(decimals)},${offset[k].toFixed(decimals)},` +
        `${x[k].toFixed(decimals)},${y[k].toFixed(decimals)}`,
    )
  }
  return rows.join('\n') + '\n'
}

// DXF (R12) in 2D profile coordinates (x = station, y = z) on layer SECTION:
// POINT entities, or with `asPolyline` one polyline through the points in
// station order (falls back to points when fewer than two).
export function sectionToDxf(section, { asPolyline = false, precision } = {}) {
  const { station, z } = section.profile
  const layers = [{ name: 'SECTION', color: 7 }]
  const opts = precision != null ? { precision } : {}
  if (asPolyline && station.length >= 2) {
    const points = new Array(station.length)
    for (let k = 0; k < station.length; k++) points[k] = [station[k], z[k]]
    return writeDxf({ layers, polylines: [{ layer: 'SECTION', points, elevation: 0 }] }, opts)
  }
  const points = new Array(station.length)
  for (let k = 0; k < station.length; k++) points[k] = { layer: 'SECTION', x: station[k], y: z[k], z: 0 }
  return writeDxf({ layers, points }, opts)
}
