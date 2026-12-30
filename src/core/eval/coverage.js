// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Pure top-down coverage/overlap binning for the Quality Report ▸ Coverage section
// (PLAN-eval-quality-hub WS4). Answers "where is my survey thin" — bins tie points
// into an XY grid and reports, per cell, the point count and the MAX view count
// (how many images see that patch of ground; 2 = bare minimum, ≥3 comfortable).
//
// No Vue/Pinia/DOM. Points + camera centres in a chosen 2D frame (the caller picks
// SfM or the local-vertical georef frame and passes already-projected x,y), plain
// typed-array grid out — the section paints it to a canvas.

import { fillArray } from '../bigArray.js'
import { cameraCenter, estimateUpFromCameras } from '../sfm/geometry.js'

// points: SparsePoints (x, y are the planar coords; viewCount the views). cams: [{ x, y }] camera centres (same frame). opts:
//   { targetCells = 60 } — approx number of cells along the longer axis.
// → { cols, rows, cellSize, minX, minY, count:Uint32Array, maxViews:Uint16Array,
//     maxCount, cams:[{x,y}], bbox:{minX,minY,maxX,maxY} }
// count[r*cols+c] = tie points in the cell; maxViews = largest view count seen there.
export function coverageGrid(points, cams = [], opts = {}) {
  const targetCells = opts.targetCells || 60
  const pts = points
  if (!pts?.length) {
    return {
      cols: 0,
      rows: 0,
      cellSize: 0,
      minX: 0,
      minY: 0,
      count: new Uint32Array(0),
      maxViews: new Uint16Array(0),
      maxCount: 0,
      cams: cams.map((c) => ({ x: c.x, y: c.y })),
      bbox: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
    }
  }

  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity
  const n = pts.length
  for (let i = 0; i < n; i++) {
    const x = pts.x(i),
      y = pts.y(i)
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const spanX = Math.max(1e-9, maxX - minX)
  const spanY = Math.max(1e-9, maxY - minY)
  const cellSize = Math.max(spanX, spanY) / targetCells
  const cols = Math.max(1, Math.ceil(spanX / cellSize))
  const rows = Math.max(1, Math.ceil(spanY / cellSize))

  const count = new Uint32Array(cols * rows)
  const maxViews = new Uint16Array(cols * rows)
  let maxCount = 0
  for (let i = 0; i < n; i++) {
    const c = Math.min(cols - 1, Math.floor((pts.x(i) - minX) / cellSize))
    const r = Math.min(rows - 1, Math.floor((pts.y(i) - minY) / cellSize))
    const idx = r * cols + c
    count[idx]++
    if (count[idx] > maxCount) maxCount = count[idx]
    const v = pts.viewCount(i)
    if (v > maxViews[idx]) maxViews[idx] = v
  }

  return {
    cols,
    rows,
    cellSize,
    minX,
    minY,
    count,
    maxViews,
    maxCount,
    cams: cams.map((c) => ({ x: c.x, y: c.y })),
    bbox: { minX, minY, maxX, maxY },
  }
}

// Photo overlap for Quality Report ▸ Coverage (aerial projects): how many photos see each
// patch of ground, as Metashape's image-overlap map shows it. Unlike coverageGrid it counts
// photos, not tie points: a patch two photos cover and matching found nothing on still
// reads 2, and a long track from the next strip does not make a two-photo patch look like
// three. Where only two photos see the ground, the dense cloud has a single other view to
// confirm each depth.
//
// The ground is the tie points' surface: each cell's height is the median of the points
// in it, empty cells take their neighbours' (and, far from any point, the median of all).
// Each cell centre on that surface is projected into every photo, counted when it lands in
// front of the camera and inside its frame. The photo's lens is ignored (its distortion is
// folded into the keypoints; a few pixels at the frame's edge do not change a count).
//
// points: SparsePoints (x, y planar, z up). cameras: [{ R, t, K, width?, height? }] in the
// same frame (width / height default to twice the principal point).
// opts: { targetCells = 240 } along the longer axis.
// → { cols, rows, cellSize, minX, minY, views: Uint16Array (photos per cell), maxViews,
//     shares: { one, two, threePlus } (fractions of the cells at least one photo sees),
//     cams: [{ x, y }] }
export function overlapGrid(points, cameras, opts = {}) {
  const target = opts.targetCells || 240
  const n = points?.length ?? 0
  const cams = (cameras ?? []).filter((c) => c?.R && c?.t && c?.K)
  const empty = {
    cols: 0,
    rows: 0,
    cellSize: 0,
    minX: 0,
    minY: 0,
    views: new Uint16Array(0),
    maxViews: 0,
    shares: { one: 0, two: 0, threePlus: 0 },
    cams: [],
  }
  if (!n || !cams.length) return empty

  // The ground's extent: the tie points between their 0.5th and 99.5th percentile on
  // each axis (a few stray points far off must not stretch the map), grown by 5 %.
  const xs = new Float64Array(n),
    ys = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    xs[i] = points.x(i)
    ys[i] = points.y(i)
  }
  const sx = Float64Array.from(xs).sort(),
    sy = Float64Array.from(ys).sort()
  const q = (a, f) => a[Math.min(n - 1, Math.max(0, Math.floor(f * (n - 1))))]
  let minX = q(sx, 0.005),
    maxX = q(sx, 0.995),
    minY = q(sy, 0.005),
    maxY = q(sy, 0.995)
  const padX = 0.05 * Math.max(maxX - minX, 1e-9),
    padY = 0.05 * Math.max(maxY - minY, 1e-9)
  minX -= padX
  maxX += padX
  minY -= padY
  maxY += padY
  const cellSize = Math.max(maxX - minX, maxY - minY) / target
  const cols = Math.max(1, Math.ceil((maxX - minX) / cellSize)),
    rows = Math.max(1, Math.ceil((maxY - minY) / cellSize))
  const N = cols * rows

  // Ground height per cell: the median z of its points.
  const cellOf = new Int32Array(n)
  const counts = new Uint32Array(N)
  for (let i = 0; i < n; i++) {
    const c = Math.floor((xs[i] - minX) / cellSize),
      r = Math.floor((ys[i] - minY) / cellSize)
    cellOf[i] = c < 0 || c >= cols || r < 0 || r >= rows ? -1 : r * cols + c
    if (cellOf[i] >= 0) counts[cellOf[i]]++
  }
  const start = new Uint32Array(N + 1)
  for (let k = 0; k < N; k++) start[k + 1] = start[k] + counts[k]
  const zs = new Float64Array(start[N])
  const fill = start.slice(0, N)
  for (let i = 0; i < n; i++) if (cellOf[i] >= 0) zs[fill[cellOf[i]]++] = points.z(i)
  const ground = fillArray(new Float64Array(N), NaN)
  for (let k = 0; k < N; k++) {
    if (!counts[k]) continue
    const s = zs.subarray(start[k], start[k + 1]).sort()
    ground[k] = s[s.length >> 1]
  }
  const all = zs.slice().sort()
  const zMedian = all.length ? all[all.length >> 1] : 0
  // Empty cells: the mean of their filled neighbours, grown outwards a ring at a time.
  for (let pass = 0; pass < 8; pass++) {
    const next = ground.slice()
    let changed = false
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const k = r * cols + c
        if (!Number.isNaN(ground[k])) continue
        let sum = 0,
          m = 0
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const rr = r + dr,
              cc = c + dc
            if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) continue
            const g = ground[rr * cols + cc]
            if (!Number.isNaN(g)) {
              sum += g
              m++
            }
          }
        }
        if (m) {
          next[k] = sum / m
          changed = true
        }
      }
    }
    ground.set(next)
    if (!changed) break
  }
  for (let k = 0; k < N; k++) if (Number.isNaN(ground[k])) ground[k] = zMedian

  // Count the photos per cell. Each photo only tests the cells its frame can reach: its
  // corner rays met with the median ground plane give that box (grown by a quarter); a
  // photo whose corner rays miss the plane (looking at the horizon) tests every cell.
  const views = new Uint16Array(N)
  const centres = []
  for (const cam of cams) {
    const { R, t, K } = cam
    const w = cam.width ?? 2 * K.cx,
      h = cam.height ?? 2 * K.cy
    const C = [0, 1, 2].map((j) => -(R[0][j] * t[0] + R[1][j] * t[1] + R[2][j] * t[2]))
    centres.push({ x: C[0], y: C[1] })
    let c0 = 0,
      c1 = cols - 1,
      r0 = 0,
      r1 = rows - 1
    const hits = []
    for (const [u, v] of [
      [0, 0],
      [w, 0],
      [0, h],
      [w, h],
    ]) {
      const dc = [(u - K.cx) / K.fx, (v - K.cy) / K.fy, 1]
      const d = [0, 1, 2].map((j) => R[0][j] * dc[0] + R[1][j] * dc[1] + R[2][j] * dc[2])
      if (!(d[2] < -1e-9) || !(C[2] > zMedian)) break
      const s = (zMedian - C[2]) / d[2]
      hits.push([C[0] + s * d[0], C[1] + s * d[1]])
    }
    if (hits.length === 4) {
      let x0 = Infinity,
        x1 = -Infinity,
        y0 = Infinity,
        y1 = -Infinity
      for (const [x, y] of hits) {
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x)
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y)
      }
      const gx = 0.25 * (x1 - x0),
        gy = 0.25 * (y1 - y0)
      c0 = Math.max(0, Math.floor((x0 - gx - minX) / cellSize))
      c1 = Math.min(cols - 1, Math.floor((x1 + gx - minX) / cellSize))
      r0 = Math.max(0, Math.floor((y0 - gy - minY) / cellSize))
      r1 = Math.min(rows - 1, Math.floor((y1 + gy - minY) / cellSize))
    }
    for (let r = r0; r <= r1; r++) {
      const y = minY + (r + 0.5) * cellSize
      for (let c = c0; c <= c1; c++) {
        const k = r * cols + c
        const x = minX + (c + 0.5) * cellSize,
          z = ground[k]
        const zc = R[2][0] * x + R[2][1] * y + R[2][2] * z + t[2]
        if (!(zc > 1e-9)) continue
        const u = (K.fx * (R[0][0] * x + R[0][1] * y + R[0][2] * z + t[0])) / zc + K.cx
        if (u < 0 || u >= w) continue
        const v = (K.fy * (R[1][0] * x + R[1][1] * y + R[1][2] * z + t[1])) / zc + K.cy
        if (v < 0 || v >= h) continue
        if (views[k] < 65535) views[k]++
      }
    }
  }

  let seen = 0,
    one = 0,
    two = 0,
    maxViews = 0
  for (let k = 0; k < N; k++) {
    const v = views[k]
    if (!v) continue
    seen++
    if (v === 1) one++
    else if (v === 2) two++
    if (v > maxViews) maxViews = v
  }
  const share = (m) => (seen ? m / seen : 0)
  return {
    cols,
    rows,
    cellSize,
    minX,
    minY,
    views,
    maxViews,
    shares: { one: share(one), two: share(two), threePlus: share(seen - one - two) },
    cams: centres,
  }
}

// Coverage around an object (Quality Report ▸ Coverage, object projects), where a
// top-down map shows nothing of the sides: every direction seen from the object's centre,
// unrolled as a map (across: the way round, the cameras' mean direction in the middle;
// up: from straight below to straight above, the model's up from the cameras). The centre
// is where the cameras aim (aimPoint), else the tie points' median. Each tie point falls
// in the cell of its direction from the centre, which keeps its longest track,
// as coverageGrid does; each camera is placed at its own direction. A side no photo shows
// stays empty, one only two photos share is amber.
//
// points: SparsePoints. cameras: [{ R, t }]. up: the model's up ([x, y, z]), else the
// cameras' (estimateUpFromCameras). opts: { cols = 72, rows = 36 } (5° cells).
// → the shape coverageGrid returns, in cell units (cellSize 1, minX = minY = 0; row 0 is
//   straight below), plus `centre`, `up` and `sides`: { seen, good } the shares of the
//   directions (by solid angle) with a tie point, and with one seen in 3 or more photos.
export function aroundGrid(points, cameras, { up = null, cols = 72, rows = 36 } = {}) {
  const n = points?.length ?? 0
  const cams = (cameras ?? []).filter((c) => c?.R && c?.t)
  const N = cols * rows
  const empty = {
    cols: 0,
    rows: 0,
    cellSize: 1,
    minX: 0,
    minY: 0,
    count: new Uint32Array(0),
    maxViews: new Uint16Array(0),
    maxCount: 0,
    cams: [],
    centre: null,
    up: null,
    sides: { seen: 0, good: 0 },
  }
  const u = unit3(up ?? estimateUpFromCameras(cams))
  if (!n || !u) return empty
  const centres = cams.map(cameraCenter).filter(Boolean)
  const centre = aimPoint(cams, centres, points) ?? medianPoint(points)
  // The way round starts opposite the cameras' mean direction, so they sit in the middle.
  let mx = 0,
    my = 0,
    mz = 0
  for (const c of centres) {
    mx += c[0] - centre[0]
    my += c[1] - centre[1]
    mz += c[2] - centre[2]
  }
  const along = (v) => v[0] * u[0] + v[1] * u[1] + v[2] * u[2]
  const flat = (v) => {
    const k = along(v)
    return [v[0] - k * u[0], v[1] - k * u[1], v[2] - k * u[2]]
  }
  let e1 = unit3(flat([mx, my, mz]))
  if (!e1) e1 = unit3(flat(Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]))
  const e2 = [u[1] * e1[2] - u[2] * e1[1], u[2] * e1[0] - u[0] * e1[2], u[0] * e1[1] - u[1] * e1[0]]
  // Direction → (column, row) in cell units: azimuth 0 (the cameras) at the middle.
  const cell = (dx, dy, dz) => {
    const r = Math.hypot(dx, dy, dz)
    if (!(r > 0)) return null
    const a = Math.atan2(dx * e2[0] + dy * e2[1] + dz * e2[2], dx * e1[0] + dy * e1[1] + dz * e1[2])
    const el = Math.asin(Math.max(-1, Math.min(1, (dx * u[0] + dy * u[1] + dz * u[2]) / r)))
    return [((a / Math.PI + 1) / 2) * cols, (el / Math.PI + 0.5) * rows]
  }
  const count = new Uint32Array(N)
  const maxViews = new Uint16Array(N)
  let maxCount = 0
  for (let i = 0; i < n; i++) {
    const p = cell(points.x(i) - centre[0], points.y(i) - centre[1], points.z(i) - centre[2])
    if (!p) continue
    const k = Math.min(rows - 1, Math.floor(p[1])) * cols + Math.min(cols - 1, Math.floor(p[0]))
    if (++count[k] > maxCount) maxCount = count[k]
    const v = points.viewCount(i)
    if (v > maxViews[k]) maxViews[k] = v
  }
  // Shares of the whole sphere: a row's cells weigh by the solid angle of its band.
  let seen = 0,
    good = 0
  for (let r = 0; r < rows; r++) {
    const w = (Math.sin(((r + 1) / rows - 0.5) * Math.PI) - Math.sin((r / rows - 0.5) * Math.PI)) / (2 * cols)
    for (let c = 0; c < cols; c++) {
      const k = r * cols + c
      if (count[k]) seen += w
      if (maxViews[k] >= 3) good += w
    }
  }
  return {
    cols,
    rows,
    cellSize: 1,
    minX: 0,
    minY: 0,
    count,
    maxViews,
    maxCount,
    cams: centres
      .map((c) => cell(c[0] - centre[0], c[1] - centre[1], c[2] - centre[2]))
      .filter(Boolean)
      .map(([x, y]) => ({ x, y })),
    centre,
    up: u,
    sides: { seen, good },
  }
}

// The tie points' median on each axis (stray points do not move it).
function medianPoint(points) {
  const n = points.length
  const med = (get) => {
    const a = new Float64Array(n)
    for (let i = 0; i < n; i++) a[i] = get(i)
    return a.sort()[n >> 1]
  }
  return [med((i) => points.x(i)), med((i) => points.y(i)), med((i) => points.z(i))]
}

// Where the cameras aim: the point nearest to every optical axis (least squares). An
// object capture looks at its object, so this is its centre even when one side has no
// tie points, where their median would slide towards the side that has them. null when
// the axes do not converge (parallel, or the point lies outside the tie points' extent).
function aimPoint(cams, centres, points) {
  if (cams.length < 2 || centres.length !== cams.length) return null
  const A = [0, 0, 0, 0, 0, 0, 0, 0, 0],
    b = [0, 0, 0]
  cams.forEach((cam, k) => {
    const d = cam.R[2],
      c = centres[k]
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) {
        const m = (i === j ? 1 : 0) - d[i] * d[j]
        A[3 * i + j] += m
        b[i] += m * c[j]
      }
  })
  const det = (M) =>
    M[0] * (M[4] * M[8] - M[5] * M[7]) - M[1] * (M[3] * M[8] - M[5] * M[6]) + M[2] * (M[3] * M[7] - M[4] * M[6])
  const D = det(A)
  // Axes within a few degrees of parallel leave the system near singular.
  if (!(Math.abs(D) > 1e-3 * cams.length ** 3)) return null
  const p = [0, 1, 2].map((col) => det(A.map((v, i) => (i % 3 === col ? b[(i / 3) | 0] : v))) / D)
  // Inside the tie points' extent (1st–99th percentile per axis, grown by half).
  const n = points.length
  for (const [axis, get] of [
    [0, (i) => points.x(i)],
    [1, (i) => points.y(i)],
    [2, (i) => points.z(i)],
  ]) {
    const a = new Float64Array(n)
    for (let i = 0; i < n; i++) a[i] = get(i)
    a.sort()
    const lo = a[Math.floor(0.01 * (n - 1))],
      hi = a[Math.ceil(0.99 * (n - 1))],
      pad = 0.5 * (hi - lo)
    if (!(p[axis] >= lo - pad && p[axis] <= hi + pad)) return null
  }
  return p
}

function unit3(v) {
  if (!v) return null
  const l = Math.hypot(v[0], v[1], v[2])
  return l > 1e-12 ? [v[0] / l, v[1] / l, v[2] / l] : null
}
