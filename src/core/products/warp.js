// Resampling a raster onto another grid — into another CRS, at another cell size, or
// both — pure: the caller supplies the two point transforms (proj4 in the export worker,
// workers/ops/export.js warpRaster; the identity for a cell size alone), so this module
// never loads a CRS. Used to export a DEM or orthophoto in a CRS or at a cell size other
// than the one it was built in (plan-dense-past-one-tab P5).
//
// Grids are pixel-is-area, as every computed raster: cell (col, row) covers
// [originX + col·gsd, originX + (col+1)·gsd] × [originY − (row+1)·gsd, originY − row·gsd],
// its centre half a cell in. Source positions below are in source PIXEL units with
// integer values at cell centres (u = (x − originX) / gsd − ½), which is what a
// bilinear sample needs.

import { unwrapLongitude } from '../longitude.js'

const EDGE_SAMPLES = 64

// Snapping a grid: its cell edges on whole multiples of the cell size, so grids from
// different runs or tools line up cell for cell. A coordinate is rounded to 15
// significant digits so 13,800,002 × 0.05 is written 690000.1, not 690000.1000000001.
const SNAP_TOL = 1e-6
const clean = (v) => Number(v.toPrecision(15))
// The cells of size `g` covering `extent`. The part of a cell this small is rounding, not
// ground: a coordinate of millions of metres holds about 1e-9 m (a snapped one 5e-9 m), which
// is millionths of a cell of a few millimetres and must not add a row or column.
const EXTENT_TOL = 1e-5
const cellsOver = (extent, g) => Math.max(1, Math.ceil(extent / g - EXTENT_TOL))
/** `v` moved to a whole multiple of `g`: down (`floor`) or up (`ceil`), a hair's
 *  tolerance kept so a coordinate already on one stays put. */
export function snapTo(v, g, dir) {
  const k = v / g
  const r = Math.round(k)
  return clean((Math.abs(k - r) < SNAP_TOL ? r : Math[dir](k)) * g)
}
/** Whether a grid's corner already lies on whole multiples of cell size `g` (its own
 *  when 0): then snapping changes nothing. */
export function gridAligned(geo, g = 0) {
  const c = g > 0 ? g : geo.gsd
  const on = (v) => Math.abs(v / c - Math.round(v / c)) < SNAP_TOL
  return on(geo.originX) && on(geo.originY)
}

/** The output grid for warping `src` ({ width, height, gsd, originX, originY }) with
 *  `forward(x, y) → [x, y]` (source CRS → target CRS): the bounding box of the source
 *  outline (each edge densified, so a curved edge still bounds), and a cell of the same
 *  ground size as the source's at its centre unless `gsd` is given; with `snap`, the box
 *  widened to whole multiples of the cell. Throws when the outline does not transform
 *  (outside the target CRS's domain). With `geographic` (the target is in degrees),
 *  longitudes are taken next to the centre's, so a raster across the 180° meridian gets
 *  a grid there (east past 180) rather than one around the globe. */
export function warpGrid(src, forward, { gsd = 0, snap = false, geographic = false } = {}) {
  const { width: W, height: H, gsd: g, originX: ox, originY: oy } = src
  const cx = ox + (W * g) / 2,
    cy = oy - (H * g) / 2
  const centreLon = geographic ? forward(cx, cy)[0] : 0
  const fwd = geographic
    ? (x, y) => {
        const [tx, ty] = forward(x, y)
        return [unwrapLongitude(tx, centreLon), ty]
      }
    : forward
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity
  const add = (x, y) => {
    const [tx, ty] = fwd(x, y)
    if (!Number.isFinite(tx) || !Number.isFinite(ty))
      throw new Error("the raster's outline lies outside the target CRS")
    if (tx < minX) minX = tx
    if (tx > maxX) maxX = tx
    if (ty < minY) minY = ty
    if (ty > maxY) maxY = ty
  }
  for (let k = 0; k <= EDGE_SAMPLES; k++) {
    const t = k / EDGE_SAMPLES
    add(ox + t * W * g, oy)
    add(ox + t * W * g, oy - H * g)
    add(ox, oy - t * H * g)
    add(ox + W * g, oy - t * H * g)
  }
  let cell = gsd
  if (!(cell > 0)) {
    // The source centre cell's image is a parallelogram; keep its area.
    const p0 = fwd(cx, cy),
      px = fwd(cx + g, cy),
      py = fwd(cx, cy - g)
    cell = Math.sqrt(Math.abs((px[0] - p0[0]) * (py[1] - p0[1]) - (px[1] - p0[1]) * (py[0] - p0[0])))
  }
  if (!(cell > 0)) throw new Error('the raster has no extent in the target CRS')
  if (snap) {
    minX = snapTo(minX, cell, 'floor')
    maxY = snapTo(maxY, cell, 'ceil')
    maxX = snapTo(maxX, cell, 'ceil')
    minY = snapTo(minY, cell, 'floor')
  }
  return {
    width: cellsOver(maxX - minX, cell),
    height: cellsOver(maxY - minY, cell),
    gsd: cell,
    originX: minX,
    originY: maxY,
  }
}

/** For the output cells [col0, col0+w) × [row0, row0+h) of grid `out`, where each lands
 *  in `src`, in source pixel units (NaN outside the inverse's domain). `inverse(x, y)`:
 *  target CRS → source CRS. The inverse runs on a lattice every `step` cells and is
 *  interpolated between; where that misses the exact position by more than `tol` px at
 *  a lattice cell's centre, the lattice is refined, down to every cell.
 *  → { sx: Float64Array, sy: Float64Array, step } */
export function warpSourceCoords(out, src, inverse, col0, row0, w, h, { step = 16, tol = 0.1 } = {}) {
  const exact = (c, r) => {
    const [x, y] = inverse(out.originX + (col0 + c + 0.5) * out.gsd, out.originY - (row0 + r + 0.5) * out.gsd)
    return [(x - src.originX) / src.gsd - 0.5, (src.originY - y) / src.gsd - 0.5]
  }
  for (let s = Math.max(1, Math.floor(step)); ; s = Math.max(1, s >> 1)) {
    const res = s === 1 ? null : latticeCoords(exact, w, h, s, tol)
    if (res) return { ...res, step: s }
    if (s === 1) {
      const sx = new Float64Array(w * h),
        sy = new Float64Array(w * h)
      for (let r = 0; r < h; r++)
        for (let c = 0; c < w; c++) {
          const [u, v] = exact(c, r)
          sx[r * w + c] = Number.isFinite(u) ? u : NaN
          sy[r * w + c] = Number.isFinite(v) ? v : NaN
        }
      return { sx, sy, step: 1 }
    }
  }
}

// Interpolated positions from a lattice every `s` cells (its last node on the last cell),
// or null when a lattice cell's centre is off by more than `tol` px (or a node failed).
function latticeCoords(exact, w, h, s, tol) {
  const nodes = (n) => {
    const a = []
    for (let i = 0; i < n - 1; i += s) a.push(i)
    a.push(n - 1)
    return a
  }
  const cs = nodes(w),
    rs = nodes(h),
    nx = cs.length
  const lu = new Float64Array(nx * rs.length),
    lv = new Float64Array(nx * rs.length)
  for (let j = 0; j < rs.length; j++)
    for (let i = 0; i < nx; i++) {
      const [u, v] = exact(cs[i], rs[j])
      if (!Number.isFinite(u) || !Number.isFinite(v)) return null
      lu[j * nx + i] = u
      lv[j * nx + i] = v
    }
  const at = (arr, i, j, fx, fy) => {
    const a = arr[j * nx + i],
      b = arr[j * nx + Math.min(i + 1, nx - 1)]
    const c = arr[Math.min(j + 1, rs.length - 1) * nx + i],
      d = arr[Math.min(j + 1, rs.length - 1) * nx + Math.min(i + 1, nx - 1)]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
  }
  const frac = (n, k) => {
    const span = n[k + 1] - n[k]
    return span > 0 ? span : 1
  }
  // The check: each lattice cell's centre, exact against interpolated.
  for (let j = 0; j < rs.length - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const c = (cs[i] + cs[i + 1]) / 2,
        r = (rs[j] + rs[j + 1]) / 2
      const [u, v] = exact(c, r)
      if (!Number.isFinite(u) || !Number.isFinite(v)) return null
      const fx = (c - cs[i]) / frac(cs, i),
        fy = (r - rs[j]) / frac(rs, j)
      if (Math.hypot(at(lu, i, j, fx, fy) - u, at(lv, i, j, fx, fy) - v) > tol) return null
    }
  const sx = new Float64Array(w * h),
    sy = new Float64Array(w * h)
  for (let j = 0, r = 0; r < h; r++) {
    while (j < rs.length - 2 && r >= rs[j + 1]) j++
    const fy = rs.length > 1 ? (r - rs[j]) / frac(rs, j) : 0
    for (let i = 0, c = 0; c < w; c++) {
      while (i < nx - 2 && c >= cs[i + 1]) i++
      const fx = nx > 1 ? (c - cs[i]) / frac(cs, i) : 0
      sx[r * w + c] = at(lu, i, j, fx, fy)
      sy[r * w + c] = at(lv, i, j, fx, fy)
    }
  }
  return { sx, sy }
}

/** The output grid of a raster resampled in its own CRS at cell size `gsd` (0 = its own):
 *  the same top-left corner, or with `snap` the one on whole multiples of the cell up and
 *  left of it, and as many cells as cover its extent (the last row and column may reach
 *  past it). → { width, height, gsd, originX, originY } */
export function regridGeometry(src, gsd = 0, { snap = false } = {}) {
  const g = gsd > 0 ? gsd : src.gsd
  const originX = snap ? snapTo(src.originX, g, 'floor') : src.originX
  const originY = snap ? snapTo(src.originY, g, 'ceil') : src.originY
  // The extent plus the corner's move, not the difference of two far corners: that would
  // bring the coordinates' rounding in.
  return {
    width: cellsOver(src.width * src.gsd + (src.originX - originX), g),
    height: cellsOver(src.height * src.gsd + (originY - src.originY), g),
    gsd: g,
    originX,
    originY,
  }
}

/** A smooth field sampled on a lattice over a grid, read between its nodes: `lattice` =
 *  { step, cols, rows, data } with node (i, j) at the grid's pixel (i·step, j·step) (pixel
 *  units, integers at cell centres, as the positions above); bilinear, held at the edge
 *  nodes. A height datum's shift is such a field: the geoid changes over kilometres. */
export function latticeAt(lattice, u, v) {
  const { step, cols, rows, data } = lattice
  const fu = Math.min(cols - 1, Math.max(0, u / step)),
    fv = Math.min(rows - 1, Math.max(0, v / step))
  const i = Math.min(cols - 2, Math.floor(fu)),
    j = Math.min(rows - 2, Math.floor(fv))
  if (i < 0 || j < 0) return data[Math.max(0, j) * cols + Math.max(0, i)] ?? 0
  const tx = fu - i,
    ty = fv - j
  const a = data[j * cols + i],
    b = data[j * cols + i + 1],
    c = data[(j + 1) * cols + i],
    d = data[(j + 1) * cols + i + 1]
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty
}

/** Which of a COG's levels to read for output cells `ratio` times the size of level 0's:
 *  the coarsest whose cells are no larger than the output's, so every output cell still
 *  covers at least one of them. `levels`: each level's { width, height }, level 0 first.
 *  A level halved by the WebSfM builders (floor of half) has cells exactly 2^L as large;
 *  any other is taken as covering the same extent. → { level, scale } (cell size / level 0's) */
export function overviewForRatio(levels, ratio) {
  const { width: W, height: H } = levels[0]
  let best = { level: 0, scale: 1 }
  for (let L = 1; L < levels.length; L++) {
    const { width: w, height: h } = levels[L]
    let scale
    if (w === Math.max(1, W >> L) && h === Math.max(1, H >> L)) scale = 2 ** L
    else {
      const sx = W / w,
        sy = H / h
      if (Math.abs(sx - sy) > 1e-3 * sx) continue
      scale = sx
    }
    if (scale <= ratio * (1 + 1e-9) && scale > best.scale) best = { level: L, scale }
  }
  return best
}

/** Each output cell's footprint in source pixels along the source's columns (`fu`) and
 *  rows (`fv`): the box around the parallelogram it maps onto, from its neighbours'
 *  positions in the `w` × `h` block (central differences, one-sided at the block's
 *  edges). `fallback` stands in where a neighbour is missing or off the CRS's domain.
 *  → { fu, fv, scale, reach }: `scale` the largest side of a square of the same area (a
 *  turned cell is no coarser), `reach` the largest box side. */
export function warpFootprints(sx, sy, w, h, fallback = 1) {
  const n = w * h
  const fu = new Float32Array(n),
    fv = new Float32Array(n)
  let scale = 0,
    reach = 0
  const diff = (arr, i, d, k, len) => {
    const lo = k > 0 ? i - d : i,
      hi = k < len - 1 ? i + d : i
    return hi === lo ? NaN : (arr[hi] - arr[lo]) / ((hi - lo) / d)
  }
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      const i = r * w + c
      const uc = diff(sx, i, 1, c, w),
        ur = diff(sx, i, w, r, h),
        vc = diff(sy, i, 1, c, w),
        vr = diff(sy, i, w, r, h)
      const a = Math.abs(uc) + Math.abs(ur),
        b = Math.abs(vc) + Math.abs(vr)
      const ok = Number.isFinite(a) && a > 0 && Number.isFinite(b) && b > 0
      fu[i] = ok ? a : fallback
      fv[i] = ok ? b : fallback
      const det = Math.sqrt(Math.abs(uc * vr - ur * vc))
      const s = ok && Number.isFinite(det) ? det : fallback
      if (s > scale) scale = s
      if (fu[i] > reach) reach = fu[i]
      if (fv[i] > reach) reach = fv[i]
    }
  return { fu, fv, scale, reach }
}

// Output cells coarser than the source's: each is the mean of the source's bilinear
// surface over the output cell's footprint, a box `f` source cells wide (bilinear's
// kernel convolved with the box, as gdalwarp widens its kernels when it downsamples).
// A plane stays on its plane, and the weights over all cells sum to one. Cells off the
// source or empty count as uncovered: an output cell is empty when they hold half its
// weight or more, so the raster's outline stays where it was.
// The integral of bilinear's unit tent up to `t`.
const tentCdf = (t) => (t <= -1 ? 0 : t <= 0 ? ((1 + t) * (1 + t)) / 2 : t < 1 ? 1 - ((1 - t) * (1 - t)) / 2 : 1)
// Source cell `c`'s weight in a box `f` wide centred on `u`.
const boxWeight = (c, u, f) => (tentCdf(u + f / 2 - c) - tentCdf(u - f / 2 - c)) / f
function boxSpan(u, f, n) {
  const half = f / 2 + 1
  return { c0: Math.max(0, Math.floor(u - half) + 1), c1: Math.min(n - 1, Math.ceil(u + half) - 1) }
}
/** The source cells beyond its footprint's box an output cell's mean reaches. */
export const boxPad = (reach) => Math.ceil(reach / 2) + 1

/** Sample a window of a Float32 height source (NaN = nodata; `ww` × `wh`, its top-left at
 *  source pixel `x0`, `y0`) as the mean over each output cell's footprint, into `out`.
 *  `fu`, `fv`: warpFootprints'. */
export function sampleHeightsFiltered(data, ww, wh, x0, y0, sx, sy, fu, fv, out) {
  const wx = [],
    wy = []
  for (let i = 0; i < sx.length; i++) {
    out[i] = NaN
    const u = sx[i] - x0,
      v = sy[i] - y0
    if (!Number.isFinite(u) || !Number.isFinite(v)) continue
    const cu = boxSpan(u, fu[i], ww),
      cv = boxSpan(v, fv[i], wh)
    for (let c = cu.c0; c <= cu.c1; c++) wx[c - cu.c0] = boxWeight(c, u, fu[i])
    for (let r = cv.c0; r <= cv.c1; r++) wy[r - cv.c0] = boxWeight(r, v, fv[i])
    let acc = 0,
      cov = 0
    for (let r = cv.c0; r <= cv.c1; r++) {
      const y = wy[r - cv.c0]
      if (y <= 0) continue
      const row = r * ww
      for (let c = cu.c0; c <= cu.c1; c++) {
        const wgt = wx[c - cu.c0] * y
        const z = data[row + c]
        if (wgt > 0 && Number.isFinite(z)) {
          acc += wgt * z
          cov += wgt
        }
      }
    }
    if (cov >= 0.5) out[i] = acc / cov
  }
}

/** The same for an RGBA source with a straight alpha band (0 = empty), into `out` (RGBA):
 *  the colour is the weighted mean of the opaque cells, opaque where they hold at least
 *  half the weight, else transparent. */
export function sampleRgbaFiltered(data, ww, wh, x0, y0, sx, sy, fu, fv, out) {
  const wx = [],
    wy = []
  for (let i = 0; i < sx.length; i++) {
    const o = i * 4
    out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0
    const u = sx[i] - x0,
      v = sy[i] - y0
    if (!Number.isFinite(u) || !Number.isFinite(v)) continue
    const cu = boxSpan(u, fu[i], ww),
      cv = boxSpan(v, fv[i], wh)
    for (let c = cu.c0; c <= cu.c1; c++) wx[c - cu.c0] = boxWeight(c, u, fu[i])
    for (let r = cv.c0; r <= cv.c1; r++) wy[r - cv.c0] = boxWeight(r, v, fv[i])
    let r0 = 0,
      g0 = 0,
      b0 = 0,
      cov = 0
    for (let r = cv.c0; r <= cv.c1; r++) {
      const y = wy[r - cv.c0]
      if (y <= 0) continue
      for (let c = cu.c0; c <= cu.c1; c++) {
        const wgt = wx[c - cu.c0] * y
        const k = (r * ww + c) * 4
        if (wgt <= 0 || !data[k + 3]) continue
        r0 += wgt * data[k]
        g0 += wgt * data[k + 1]
        b0 += wgt * data[k + 2]
        cov += wgt
      }
    }
    if (cov >= 0.5) {
      out[o] = r0 / cov
      out[o + 1] = g0 / cov
      out[o + 2] = b0 / cov
      out[o + 3] = 255
    }
  }
}

/** The source window [x0, x1) × [y0, y1) the positions reach (with the bilinear
 *  neighbour, or `pad` cells around each), clipped to the source; null when they reach
 *  none of it. */
export function sourceWindow(sx, sy, src, pad = 0) {
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity
  for (let i = 0; i < sx.length; i++) {
    const u = sx[i],
      v = sy[i]
    if (!(u >= -0.5 - pad && v >= -0.5 - pad && u <= src.width - 0.5 + pad && v <= src.height - 0.5 + pad)) continue
    if (u < x0) x0 = u
    if (u > x1) x1 = u
    if (v < y0) y0 = v
    if (v > y1) y1 = v
  }
  if (x0 > x1) return null
  const win = {
    x0: Math.max(0, Math.floor(x0 - pad)),
    y0: Math.max(0, Math.floor(y0 - pad)),
    x1: Math.min(src.width, Math.floor(x1 + pad) + 2),
    y1: Math.min(src.height, Math.floor(y1 + pad) + 2),
  }
  return win.x0 < win.x1 && win.y0 < win.y1 ? win : null
}

/** Sample a window of an RGBA source (`data`, `ww` × `wh`, its top-left at source pixel
 *  `x0`, `y0`) at the positions, into `out` (RGBA). Bilinear where all four neighbours
 *  are opaque, else the nearest cell's colour when it is opaque, else transparent;
 *  `nearest` samples the nearest cell everywhere. */
export function sampleRgbaWarp(data, ww, wh, x0, y0, sx, sy, out, { nearest = false } = {}) {
  for (let i = 0; i < sx.length; i++) {
    const o = i * 4
    out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0
    const u = sx[i] - x0,
      v = sy[i] - y0
    if (!(u >= -0.5 && v >= -0.5 && u <= ww - 0.5 && v <= wh - 0.5)) continue
    const ni = (Math.min(wh - 1, Math.max(0, Math.round(v))) * ww + Math.min(ww - 1, Math.max(0, Math.round(u)))) * 4
    const c0 = Math.max(0, Math.min(ww - 1, Math.floor(u))),
      r0 = Math.max(0, Math.min(wh - 1, Math.floor(v)))
    const c1 = Math.min(ww - 1, c0 + 1),
      r1 = Math.min(wh - 1, r0 + 1)
    const a = (r0 * ww + c0) * 4,
      b = (r0 * ww + c1) * 4,
      c = (r1 * ww + c0) * 4,
      d = (r1 * ww + c1) * 4
    if (!nearest && data[a + 3] && data[b + 3] && data[c + 3] && data[d + 3]) {
      const fx = Math.min(1, Math.max(0, u - c0)),
        fy = Math.min(1, Math.max(0, v - r0))
      for (let k = 0; k < 4; k++) {
        out[o + k] =
          (data[a + k] * (1 - fx) + data[b + k] * fx) * (1 - fy) + (data[c + k] * (1 - fx) + data[d + k] * fx) * fy
      }
    } else if (data[ni + 3]) {
      out[o] = data[ni]
      out[o + 1] = data[ni + 1]
      out[o + 2] = data[ni + 2]
      out[o + 3] = data[ni + 3]
    }
  }
}

/** The same for a Float32 height window (NaN = nodata): bilinear where all four
 *  neighbours have a height, else the nearest cell's height, else NaN. */
export function sampleHeightsWarp(data, ww, wh, x0, y0, sx, sy, out, { nearest = false } = {}) {
  for (let i = 0; i < sx.length; i++) {
    out[i] = NaN
    const u = sx[i] - x0,
      v = sy[i] - y0
    if (!(u >= -0.5 && v >= -0.5 && u <= ww - 0.5 && v <= wh - 0.5)) continue
    const n = data[Math.min(wh - 1, Math.max(0, Math.round(v))) * ww + Math.min(ww - 1, Math.max(0, Math.round(u)))]
    const c0 = Math.max(0, Math.min(ww - 1, Math.floor(u))),
      r0 = Math.max(0, Math.min(wh - 1, Math.floor(v)))
    const c1 = Math.min(ww - 1, c0 + 1),
      r1 = Math.min(wh - 1, r0 + 1)
    const a = data[r0 * ww + c0],
      b = data[r0 * ww + c1],
      c = data[r1 * ww + c0],
      d = data[r1 * ww + c1]
    if (!nearest && Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c) && Number.isFinite(d)) {
      const fx = Math.min(1, Math.max(0, u - c0)),
        fy = Math.min(1, Math.max(0, v - r0))
      out[i] = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
    } else if (Number.isFinite(n)) out[i] = n
  }
}
