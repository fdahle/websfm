// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Automatic fiducial detection on one film scan: the candidates for each slot, their
// check at full resolution, and the choice of one mark per slot.
//
// It needs no camera certificate and no hand-placed mark. What it relies on holds for
// the marks of nearly every survey camera:
//  - a fiducial (a dot, a cross, a ring, a ring with a cross) looks the same turned
//    by a half and by a quarter turn; text, terrain and the edges of the frame do not;
//  - it sits on plain film base (the black frame or clear film), not among terrain;
//  - opposite marks share a centre, and the corner marks form a rectangle.
// A scan's own pass is a first estimate. The flight (fiducialFlight.js) then fits
// every scan to the flight's common layout, learns each slot's mark from the scans
// themselves and searches again, which finds the faint marks this pass misses.
//
// Measured against reference marks (scripts/bench/fiducials/): Casa Grande 1978 raw
// (Wild RC10, 8 marks, 8 scans) and Iceland 1980 raw (4 corner marks, 8 scans) for
// development; Casa Grande 1990 raw (another camera, 10 scans) held out: every mark
// within 5 px after the flight stage, most within 1 px, none accepted wrong.
//
// Pure and worker-safe: images are `{ data: Float32Array, width, height }`, values
// 0..255. Marks are pixel-edge positions (the convention of every stored detection:
// pixel i spans [i, i + 1]).

import { slotsForPositions, slotUnitPoint } from './fiducialModel.js'

export const FIDUCIAL_AUTO_TUNING = {
  // Slots are searched within this share of the scan from its edges.
  bandFrac: 0.3,
  // Mark patch half-sizes as a share of the scan's long side: a mark spans about
  // 1–3 mm of a ~230 mm frame, so the same sizes suit any scan resolution.
  halfFracs: [0.003, 0.0045, 0.007],
  // The coarse symmetry map is computed on this grid of coarse pixels, then refined.
  coarseStride: 2,
  // A coarse candidate's patch must vary by at least this share of the scan's own
  // spread: flat film has a random symmetry.
  minContrast: 0.08,
  // How much a textured surround lowers a coarse candidate (a mark sits on plain film).
  isoWeight: 0.5,
  // Coarse pixels between two candidates of a slot.
  nmsPx: 5,
  // Candidates per slot checked at full resolution, and kept after the check.
  perSlot: 24,
  // Of those, how many are checked at every mark size (the rest at the middle one).
  fullCheck: 8,
  // The full-resolution centre search: ± this many coarse pixels around a candidate,
  // on a window reduced so the patch half-size is about searchHalf px.
  rangeCoarsePx: 4,
  searchHalf: 12,
  // 4-fold symmetry (the lower of the half- and quarter-turn ZNCC) a mark must reach.
  minSym: 0.5,
  // Opposite marks are at least this share of the scan apart, along their slot's
  // direction within maxAngleDeg (corner diagonals another 30° for the format), and
  // share a centre within tolFrac of the scan's long side.
  minPairFrac: 0.5,
  maxAngleDeg: 15,
  tolFrac: 0.004,
}

// ── small image helpers ───────────────────────────────────────────────────

function znccArrays(a, b) {
  const n = a.length
  let ma = 0,
    mb = 0
  for (let i = 0; i < n; i++) {
    ma += a[i]
    mb += b[i]
  }
  ma /= n
  mb /= n
  let sab = 0,
    saa = 0,
    sbb = 0
  for (let i = 0; i < n; i++) {
    const da = a[i] - ma,
      db = b[i] - mb
    sab += da * db
    saa += da * da
    sbb += db * db
  }
  return saa > 1e-9 && sbb > 1e-9 ? sab / Math.sqrt(saa * sbb) : 0
}

// The (2h+1)² patch of `g` centred on integer (cx, cy); null where it leaves the image.
function patchAt(g, cx, cy, h) {
  if (cx - h < 0 || cy - h < 0 || cx + h >= g.width || cy + h >= g.height) return null
  const s = 2 * h + 1,
    p = new Float32Array(s * s)
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) p[y * s + x] = g.data[(cy - h + y) * g.width + (cx - h + x)]
  return p
}

function rot90(p, s) {
  const q = new Float32Array(p.length)
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) q[x * s + (s - 1 - y)] = p[y * s + x]
  return q
}

function stdOf(p) {
  let m = 0
  for (const v of p) m += v
  m /= p.length
  let s = 0
  for (const v of p) s += (v - m) ** 2
  return Math.sqrt(s / p.length)
}

/** Box-reduce a gray image by an integer factor. */
export function reduceGray(g, f) {
  if (f <= 1) return g
  const w = Math.floor(g.width / f),
    h = Math.floor(g.height / f),
    d = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0
      for (let yy = 0; yy < f; yy++) for (let xx = 0; xx < f; xx++) s += g.data[(y * f + yy) * g.width + x * f + xx]
      d[y * w + x] = s / (f * f)
    }
  return { data: d, width: w, height: h }
}

/**
 * 4-fold point symmetry of the patch at (x, y): the lower of the half- and
 * quarter-turn ZNCC. A line or an edge is symmetric under a half turn only; a ring,
 * cross, dot or ring with a cross under both. → { q, s180, s90, std } or null.
 */
export function symmetryAt(g, x, y, h) {
  const p = patchAt(g, x, y, h)
  if (!p) return null
  const s = 2 * h + 1
  const s180 = znccArrays(p, p.slice().reverse()),
    s90 = znccArrays(p, rot90(p, s))
  return { q: Math.min(s180, s90), s180, s90, std: stdOf(p) }
}

// The most 4-fold-symmetric centre near (cx, cy), patch half-size h, within ±range.
function bestSymCentre(g, cx, cy, h, range) {
  let best = null
  for (let y = cy - range; y <= cy + range; y++)
    for (let x = cx - range; x <= cx + range; x++) {
      const r = symmetryAt(g, x, y, h)
      if (r && (!best || r.q > best.q)) best = { ...r, x, y }
    }
  return best
}

/**
 * An exact w×h window at (x0, y0) from a crop that keeps its window inside the scan
 * and reports where it put it (`originX/originY`, as workers/ops/detectBitmaps.js
 * cropGray does): what falls outside the scan repeats the nearest edge pixel.
 */
export function paddedCrop(crop, x0, y0, w, h) {
  const c = crop(x0, y0, w, h)
  const ox = c.originX ?? x0,
    oy = c.originY ?? y0
  if (ox === x0 && oy === y0 && c.width === w && c.height === h) return c
  const d = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const yy = Math.min(c.height - 1, Math.max(0, y0 + y - oy))
    for (let x = 0; x < w; x++) d[y * w + x] = c.data[yy * c.width + Math.min(c.width - 1, Math.max(0, x0 + x - ox))]
  }
  return { data: d, width: w, height: h }
}

// ── the coarse candidates ─────────────────────────────────────────────────

/** A slot's search region on an image of w × h: its corner or side of the edge band. */
export function slotRegion(slot, w, h, bandFrac = FIDUCIAL_AUTO_TUNING.bandFrac) {
  const u = slotUnitPoint(slot)
  const bx = bandFrac * w,
    by = bandFrac * h
  const xr = u.x === 0 ? [0, bx] : u.x === 1 ? [w - bx, w] : [0.5 * (w - bx), 0.5 * (w + bx)]
  const yr = u.y === 0 ? [0, by] : u.y === 1 ? [h - by, h] : [0.5 * (h - by), 0.5 * (h + by)]
  return {
    x0: Math.max(0, Math.floor(xr[0])),
    x1: Math.min(w - 1, Math.ceil(xr[1])),
    y0: Math.max(0, Math.floor(yr[0])),
    y1: Math.min(h - 1, Math.ceil(yr[1])),
  }
}

/**
 * Candidates per slot on the coarse image, ranked by 4-fold symmetry less a penalty
 * for a textured surround (the std of the ring between one and two half-sizes, over
 * the patch's own). → { slot: [{ x, y, r }] } in coarse pixels, best first.
 */
export function coarseCandidates(gray, slots, cfg = FIDUCIAL_AUTO_TUNING) {
  const { width: w, height: h } = gray
  let mean = 0
  for (const v of gray.data) mean += v
  mean /= gray.data.length
  let globalStd = 0
  for (const v of gray.data) globalStd += (v - mean) ** 2
  globalStd = Math.sqrt(globalStd / gray.data.length)
  // Summed-area tables of values and squares, for the surround's spread.
  const W1 = w + 1
  const S = new Float64Array(W1 * (h + 1)),
    S2 = new Float64Array(W1 * (h + 1))
  for (let y = 0; y < h; y++) {
    let a = 0,
      b = 0
    for (let x = 0; x < w; x++) {
      const v = gray.data[y * w + x]
      a += v
      b += v * v
      S[(y + 1) * W1 + x + 1] = S[y * W1 + x + 1] + a
      S2[(y + 1) * W1 + x + 1] = S2[y * W1 + x + 1] + b
    }
  }
  const box = (T, x0, y0, x1, y1) =>
    T[(y1 + 1) * W1 + x1 + 1] - T[y0 * W1 + x1 + 1] - T[(y1 + 1) * W1 + x0] + T[y0 * W1 + x0]
  const ringRatio = (x, y, hc, patchStd) => {
    const o = 2 * hc
    const x0 = Math.max(0, x - o),
      y0 = Math.max(0, y - o),
      x1 = Math.min(w - 1, x + o),
      y1 = Math.min(h - 1, y + o)
    const n = (x1 - x0 + 1) * (y1 - y0 + 1) - (2 * hc + 1) ** 2
    if (n <= 0) return 1
    const s = box(S, x0, y0, x1, y1) - box(S, x - hc, y - hc, x + hc, y + hc)
    const s2 = box(S2, x0, y0, x1, y1) - box(S2, x - hc, y - hc, x + hc, y + hc)
    const m = s / n
    return Math.sqrt(Math.max(0, s2 / n - m * m)) / Math.max(1e-6, patchStd)
  }
  const out = {}
  for (const slot of slots) {
    const R = slotRegion(slot, w, h, cfg.bandFrac)
    const peaks = []
    for (const hf of cfg.halfFracs) {
      const hc = Math.max(3, Math.round(hf * Math.max(w, h)))
      const score = (x, y) => {
        const r = symmetryAt(gray, x, y, hc)
        return r && r.std >= cfg.minContrast * globalStd
          ? r.q - cfg.isoWeight * Math.min(1, ringRatio(x, y, hc, r.std))
          : -2
      }
      // On a stride grid first, then each local maximum refined at stride 1.
      const st = cfg.coarseStride
      const gx0 = Math.max(hc, R.x0),
        gx1 = Math.min(w - 1 - hc, R.x1),
        gy0 = Math.max(hc, R.y0),
        gy1 = Math.min(h - 1 - hc, R.y1)
      const gw = Math.floor((gx1 - gx0) / st) + 1,
        gh = Math.floor((gy1 - gy0) / st) + 1
      if (gw < 3 || gh < 3) continue
      const qmap = new Float32Array(gw * gh)
      for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) qmap[j * gw + i] = score(gx0 + i * st, gy0 + j * st)
      for (let j = 1; j < gh - 1; j++)
        for (let i = 1; i < gw - 1; i++) {
          const v = qmap[j * gw + i]
          if (v <= -1) continue
          let isMax = true
          for (let dy = -1; dy <= 1 && isMax; dy++)
            for (let dx = -1; dx <= 1; dx++)
              if ((dx || dy) && qmap[(j + dy) * gw + i + dx] > v) {
                isMax = false
                break
              }
          if (!isMax) continue
          let best = { x: gx0 + i * st, y: gy0 + j * st, r: v }
          const cx = best.x,
            cy = best.y
          for (let dy = 1 - st; dy < st; dy++)
            for (let dx = 1 - st; dx < st; dx++) {
              const x = cx + dx,
                y = cy + dy
              if ((!dx && !dy) || x < gx0 || x > gx1 || y < gy0 || y > gy1) continue
              const q = score(x, y)
              if (q > best.r) best = { x, y, r: q }
            }
          peaks.push(best)
        }
    }
    peaks.sort((a, b) => b.r - a.r)
    const kept = []
    for (const p of peaks) {
      if (kept.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < cfg.nmsPx)) continue
      kept.push(p)
      if (kept.length >= cfg.perSlot * 2) break
    }
    out[slot] = kept
  }
  return out
}

// ── the check at full resolution ──────────────────────────────────────────

// One coarse candidate at one mark size: the most symmetric centre near it, found on a
// reduced window and refined at full resolution. `crop(x0, y0, w, h)` gives an exact
// window (paddedCrop). → { x, y (pixel-edge), q, s180, s90, std, half } or null.
function checkAt(reader, c, k, cfg) {
  const { scale } = reader
  const X = (c.x + 0.5) / scale - 0.5,
    Y = (c.y + 0.5) / scale - 0.5
  const half = Math.round(k * Math.max(reader.natW, reader.natH))
  const f = Math.max(1, Math.round(half / cfg.searchHalf))
  const range = Math.round(cfg.rangeCoarsePx / scale)
  const W = 2 * (half + range) + 2 * f + 3
  const x0 = Math.round(X) - (W >> 1),
    y0 = Math.round(Y) - (W >> 1)
  const win = reader.crop(x0, y0, W, W)
  const red = reduceGray(win, f)
  const c0 = bestSymCentre(
    red,
    red.width >> 1,
    red.height >> 1,
    Math.max(4, Math.round(half / f)),
    Math.ceil(range / f),
  )
  if (!c0) return null
  const c1 = bestSymCentre(win, c0.x * f + (f >> 1), c0.y * f + (f >> 1), half, f)
  return c1 ? { ...c1, x: x0 + c1.x + 0.5, y: y0 + c1.y + 0.5, half } : null
}

/**
 * Every candidate at the middle mark size; the best `fullCheck` of each slot then at
 * every size. reader = { scale, natW, natH, crop }. → { slot: [mark] } best first.
 */
export function checkCandidates(reader, cands, cfg = FIDUCIAL_AUTO_TUNING) {
  const sizes = cfg.halfFracs,
    mid = sizes[sizes.length >> 1]
  const out = {}
  for (const [slot, list] of Object.entries(cands)) {
    const first = []
    for (const c of list) {
      const r = checkAt(reader, c, mid, cfg)
      if (r) first.push({ ...r, slot, coarse: c })
    }
    first.sort((a, b) => b.q - a.q)
    const all = first.map((r, i) => {
      let best = r
      if (i < cfg.fullCheck)
        for (const k of sizes) {
          if (k === mid) continue
          const o = checkAt(reader, r.coarse, k, cfg)
          if (o && o.q > best.q) best = { ...o, slot, coarse: r.coarse }
        }
      return best
    })
    all.sort((a, b) => b.q - a.q)
    out[slot] = all.slice(0, cfg.perSlot)
  }
  return out
}

// ── one mark per slot ─────────────────────────────────────────────────────

const OPPOSITE = [
  ['corner-tl', 'corner-br'],
  ['corner-tr', 'corner-bl'],
  ['side-top', 'side-bottom'],
  ['side-left', 'side-right'],
]

/**
 * One candidate per slot, so that opposite marks share a centre: every opposite pair
 * of candidates votes a centre, and the centre with the strongest support wins (per
 * pair of slots its best agreeing pair). The two corner diagonals must be equally
 * long. `span` is the scan's long side. → { centre, marks: { slot: mark }, tol }.
 */
export function chooseLayout(checked, span, cfg = FIDUCIAL_AUTO_TUNING) {
  const pairs = []
  for (const [a, b] of OPPOSITE) {
    const A = (checked[a] || []).filter((c) => c.q >= cfg.minSym),
      B = (checked[b] || []).filter((c) => c.q >= cfg.minSym)
    const ua = slotUnitPoint(a),
      ub = slotUnitPoint(b)
    const want = Math.atan2(ub.y - ua.y, ub.x - ua.x)
    const diagonal = ua.x !== ub.x && ua.y !== ub.y
    const maxAng = ((diagonal ? 30 : 0) + cfg.maxAngleDeg) * (Math.PI / 180)
    for (const p of A)
      for (const q of B) {
        const dx = q.x - p.x,
          dy = q.y - p.y,
          d = Math.hypot(dx, dy)
        if (d < cfg.minPairFrac * span) continue
        let dAng = Math.abs(Math.atan2(dy, dx) - want)
        dAng = Math.min(dAng, 2 * Math.PI - dAng)
        if (dAng > maxAng) continue
        pairs.push({ a, b, p, q, cx: (p.x + q.x) / 2, cy: (p.y + q.y) / 2, score: p.q + q.q, d })
      }
  }
  const tol = Math.max(4, cfg.tolFrac * span)
  if (!pairs.length) return { centre: null, marks: {}, tol }
  let best = null
  for (const h of pairs) {
    const per = new Map()
    for (const p of pairs) {
      if (Math.hypot(p.cx - h.cx, p.cy - h.cy) > tol) continue
      if (!per.has(p.a) || per.get(p.a).score < p.score) per.set(p.a, p)
    }
    const d1 = per.get('corner-tl'),
      d2 = per.get('corner-tr')
    if (d1 && d2 && Math.abs(d1.d - d2.d) > 2 * tol) per.delete(d1.score >= d2.score ? 'corner-tr' : 'corner-tl')
    const total = [...per.values()].reduce((s, p) => s + p.score, 0) + per.size
    if (!best || total > best.total) best = { total, per, h }
  }
  const marks = {}
  for (const p of best.per.values()) {
    marks[p.a] = p.p
    marks[p.b] = p.q
  }
  return { centre: { x: best.h.cx, y: best.h.cy }, marks, tol }
}

/**
 * One scan end to end. reader = { coarse (gray), scale (coarse / native), natW, natH,
 * crop(x0, y0, w, h) → exact window }. → { marks: { slot: { x, y, q } }, requested }.
 */
export function detectScanFiducials(reader, { positions = 'corners+sides', cfg = FIDUCIAL_AUTO_TUNING } = {}) {
  const slots = slotsForPositions(positions)
  const cands = coarseCandidates(reader.coarse, slots, cfg)
  const checked = checkCandidates(reader, cands, cfg)
  const layout = chooseLayout(checked, Math.max(reader.natW, reader.natH), cfg)
  const marks = {}
  for (const [slot, m] of Object.entries(layout.marks)) marks[slot] = { x: m.x, y: m.y, q: m.q }
  return { marks, requested: slots.length }
}
