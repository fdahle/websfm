// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The image-residual vector field of one camera group (Quality Report ▸ Calibration and
// the exported report): every observation of the group's photos, binned over the image,
// the mean residual of each cell drawn as an arrow. A swirl or a radial pattern is lens
// distortion the solved model did not take up; arrows all one way, a principal point
// or a scan frame off; short random arrows, a lens that fits. Pure: cameras and points
// in, a field and its SVG out.
//
// Residuals are measured as imageStats.js imageResidualVectors measures them, in the
// bundle adjustment's frame (distortion folded out; a film scan's canonical frame), so
// the cells span the extent of the observations there, not the raw scan.

import { projectPoint } from '../sfm/geometry.js'

export const FIELD_COLUMNS = 16
// A cell with fewer observations than this draws no arrow: its mean is noise.
export const FIELD_MIN_OBS = 5

/**
 * @param cameras Map uuid → camera (the model's)
 * @param points SparsePoints (forEachPointOf, vx, vy)
 * @param uuids the group's photos
 * @returns {null | { x0, y0, w, h, cols, rows, cells: [{ i, j, du, dv, n }], nObs, magnify }}
 *   null when the group has too few observations for one cell. `magnify`: how many
 *   times the arrows are drawn enlarged (a round number), so the longest arrows reach
 *   about a cell.
 */
export function residualField(cameras, points, uuids, { cols = FIELD_COLUMNS, minObs = FIELD_MIN_OBS } = {}) {
  const vx = points?.vx,
    vy = points?.vy
  if (!vx || !points.forEachPointOf) return null
  let cap = 4096,
    n = 0
  let obs = new Float64Array(4 * cap)
  for (const uuid of uuids) {
    const cam = cameras.get(uuid)
    if (!cam) continue
    points.forEachPointOf(uuid, (i, k) => {
      const ox = vx[k],
        oy = vy[k]
      if (!Number.isFinite(ox) || !Number.isFinite(oy)) return
      const proj = projectPoint(cam, points.x(i), points.y(i), points.z(i))
      if (!proj) return
      if (n === cap) {
        const grown = new Float64Array(4 * (cap *= 2))
        grown.set(obs)
        obs = grown
      }
      obs.set([ox, oy, ox - proj.u, oy - proj.v], 4 * n++)
    })
  }
  if (n < minObs) return null
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  for (let o = 0; o < n; o++) {
    const x = obs[4 * o],
      y = obs[4 * o + 1]
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  const w = Math.max(1e-9, x1 - x0),
    h = Math.max(1e-9, y1 - y0)
  const rows = Math.max(1, Math.round((cols * h) / w))
  const sum = new Float64Array(3 * cols * rows)
  for (let o = 0; o < n; o++) {
    const i = Math.min(cols - 1, Math.floor(((obs[4 * o] - x0) / w) * cols))
    const j = Math.min(rows - 1, Math.floor(((obs[4 * o + 1] - y0) / h) * rows))
    const c = 3 * (j * cols + i)
    sum[c] += obs[4 * o + 2]
    sum[c + 1] += obs[4 * o + 3]
    sum[c + 2]++
  }
  const cells = []
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const c = 3 * (j * cols + i),
        cn = sum[c + 2]
      if (cn >= minObs) cells.push({ i, j, du: sum[c] / cn, dv: sum[c + 1] / cn, n: cn })
    }
  if (!cells.length) return null
  // The longest arrows (95th percentile, so one cell does not set the scale) about a cell.
  const mags = cells.map((c) => Math.hypot(c.du, c.dv)).sort((a, b) => a - b)
  const top = mags[Math.min(mags.length - 1, Math.floor(0.95 * mags.length))]
  const magnify = roundDown(top > 0 ? (0.9 * (w / cols)) / top : 1)
  return { x0, y0, w, h, cols, rows, cells, nObs: n, magnify }
}

// 1, 2 or 5 × 10^k, at most v (and at least 1).
function roundDown(v) {
  if (!(v > 1)) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  const m = v / p
  return (m >= 5 ? 5 : m >= 2 ? 2 : 1) * p
}

/**
 * The field as an inline SVG (no text, no scripts: numbers only), `width` wide.
 * The image frame, a faint grid of the cells, and an arrow from each cell's centre.
 */
export function residualFieldSvg(field, { width = 320, colour = '#d0482a', frame = '#8888' } = {}) {
  const k = width / field.w
  const height = Math.max(1, Math.round(field.h * k))
  const cw = width / field.cols,
    ch = height / field.rows
  const f = (v) => v.toFixed(1)
  const arrows = field.cells
    .map(({ i, j, du, dv }) => {
      const x = (i + 0.5) * cw,
        y = (j + 0.5) * ch
      const ax = du * field.magnify * k,
        ay = dv * field.magnify * k
      const len = Math.hypot(ax, ay)
      if (len < 0.5) return `<circle cx="${f(x)}" cy="${f(y)}" r="0.8"/>`
      const ex = x + ax,
        ey = y + ay
      // The head: two short strokes back from the tip, 25° either side.
      const hl = Math.min(4, 0.4 * len),
        a = Math.atan2(ay, ax)
      const h1 = [ex - hl * Math.cos(a - 0.44), ey - hl * Math.sin(a - 0.44)]
      const h2 = [ex - hl * Math.cos(a + 0.44), ey - hl * Math.sin(a + 0.44)]
      return `<path d="M${f(x)} ${f(y)}L${f(ex)} ${f(ey)}M${f(h1[0])} ${f(h1[1])}L${f(ex)} ${f(ey)}L${f(h2[0])} ${f(h2[1])}"/>`
    })
    .join('')
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">` +
    `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" fill="none" stroke="${frame}"/>` +
    `<g fill="${colour}" stroke="${colour}" stroke-width="1.2" stroke-linecap="round">${arrows}</g></svg>`
  )
}
