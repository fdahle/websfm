// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The flight stage of automatic fiducial detection: every scan of one camera shows
// the same marks in the same layout, up to the small shift, rotation and scale of film
// placement and scanning. So:
//  1. a common layout from the scans' own first-pass marks (fiducialAuto.js): each
//     scan fitted by a similarity, the marks off the fit left out, the per-slot
//     medians as the layout;
//  2. each slot's exemplar: the mean of its best agreeing marks, cut from the scans
//     themselves (normalised to zero mean, unit variance);
//  3. on every scan, each slot searched by ZNCC with its exemplar where the scan's fit
//     (or, without one, the flight's raster position) puts it, and the result checked
//     against the layout again.
// A mark that recurs at the same place on every frame is a fiducial; dust, text and
// terrain don't recur. Same idea as hist_sfm2's fiducial_detector (consensus.py), whose
// TMA results it reproduces in kind.
//
// Pure: the reads (patches, search windows) are the caller's, through `crop`.

import { matchZNCC, subpixelPeak } from './fiducialDetect.js'
import { median } from '../stats.js'

export const FIDUCIAL_FLIGHT_TUNING = {
  // A mark off its scan's fitted layout by more than this share of the scan's long side
  // is an outlier (the layout tolerance; never under 3 px).
  layoutTolFrac: 0.002,
  // A scan's fit must look like the flight's median fit: scale within maxScaleDev,
  // rotation within maxRotDeg, shift within maxShiftFrac of the long side. A two-mark
  // fit is exact whatever the marks are, so this is the only check it gets.
  maxScaleDev: 0.01,
  maxRotDeg: 1,
  maxShiftFrac: 0.05,
  // Exemplar half-size (share of the long side, ~1.6 mm of a 230 mm frame) and how many
  // agreeing marks are averaged into it.
  exemplarHalfFrac: 0.007,
  exemplarCount: 8,
  // Search radius when the scan's own marks place a slot, and when only the flight's
  // raster position does (share of the long side).
  searchFracFitted: 0.004,
  searchFracRaster: 0.03,
  // ZNCC a mark must reach anywhere in its window, or right where a fit on three or more
  // marks puts it (within twice the layout tolerance): two cues, either suffices.
  minScore: 0.6,
  minScorePlaced: 0.4,
}

// ── similarity transforms: x' = a·x − b·y + tx, y' = b·x + a·y + ty ─────────

/** Least-squares 2D similarity mapping src points onto dst points; null for < 2. */
export function similarityFit(src, dst) {
  const n = src.length
  if (n < 2) return null
  let mx = 0,
    my = 0,
    nx = 0,
    ny = 0
  for (let i = 0; i < n; i++) {
    mx += src[i][0]
    my += src[i][1]
    nx += dst[i][0]
    ny += dst[i][1]
  }
  mx /= n
  my /= n
  nx /= n
  ny /= n
  let sxx = 0,
    sab = 0,
    sba = 0
  for (let i = 0; i < n; i++) {
    const x = src[i][0] - mx,
      y = src[i][1] - my,
      u = dst[i][0] - nx,
      v = dst[i][1] - ny
    sxx += x * x + y * y
    sab += x * u + y * v
    sba += x * v - y * u
  }
  if (!(sxx > 0)) return null
  const a = sab / sxx,
    b = sba / sxx
  return { a, b, tx: nx - (a * mx - b * my), ty: ny - (b * mx + a * my) }
}

export const applySimilarity = (T, [x, y]) => [T.a * x - T.b * y + T.tx, T.b * x + T.a * y + T.ty]

export function invertSimilarity(T) {
  const d = T.a * T.a + T.b * T.b
  const a = T.a / d,
    b = -T.b / d
  return { a, b, tx: -(a * T.tx - b * T.ty), ty: -(b * T.tx + a * T.ty) }
}

/**
 * Fit `marks` ({ slot: { x, y } }) to the layout `canon` ({ slot: [x, y] }), dropping
 * the worst mark while one is off by more than `tol` (needs ≥ 3 marks to judge).
 * → { T, inliers } or null.
 */
export function fitToLayout(marks, canon, tol) {
  let inliers = Object.keys(marks).filter((k) => canon[k] && !marks[k].rejected)
  if (inliers.length < 2) return null
  const fit = (keys) =>
    similarityFit(
      keys.map((k) => canon[k]),
      keys.map((k) => [marks[k].x, marks[k].y]),
    )
  let T = fit(inliers)
  while (T && inliers.length >= 3) {
    let worst = null
    for (const k of inliers) {
      const p = applySimilarity(T, canon[k])
      const e = Math.hypot(p[0] - marks[k].x, p[1] - marks[k].y)
      if (!worst || e > worst.e) worst = { k, e }
    }
    if (worst.e <= tol) break
    inliers = inliers.filter((k) => k !== worst.k)
    T = fit(inliers)
  }
  return T && inliers.length >= 2 ? { T, inliers } : null
}

/**
 * The flight's common layout from each scan's first-pass marks. perScan = [{ marks:
 * { slot: { x, y, q } } }], span = the scans' long side. → { canon: { slot: [x, y] }
 * (in the best-equipped scan's frame), fits: [{ T (canon → scan), inliers } | null],
 * tol } or null when no scan has three marks.
 */
export function flightLayout(perScan, span, cfg = FIDUCIAL_FLIGHT_TUNING) {
  const tol = Math.max(3, cfg.layoutTolFrac * span)
  const count = (s) => Object.keys(s.marks).length
  const ref = perScan.filter((s) => count(s) >= 3).sort((p, q) => count(q) - count(p))[0]
  if (!ref) return null
  let canon = Object.fromEntries(Object.entries(ref.marks).map(([k, m]) => [k, [m.x, m.y]]))
  let fits = []
  for (let it = 0; it < 4; it++) {
    const acc = {}
    fits = perScan.map((s) => {
      const f = fitToLayout(s.marks, canon, tol)
      if (!f) return null
      const Ti = invertSimilarity(f.T)
      for (const k of f.inliers) (acc[k] ??= []).push(applySimilarity(Ti, [s.marks[k].x, s.marks[k].y]))
      return f
    })
    const next = { ...canon }
    for (const [k, pts] of Object.entries(acc))
      if (pts.length >= 2) next[k] = [median(pts.map((p) => p[0])), median(pts.map((p) => p[1]))]
    // A slot the reference scan lacked: from any fitted scan that has it.
    perScan.forEach((s, i) => {
      if (!fits[i]) return
      const Ti = invertSimilarity(fits[i].T)
      for (const [k, m] of Object.entries(s.marks)) if (!next[k]) next[k] = applySimilarity(Ti, [m.x, m.y])
    })
    canon = next
  }
  // A fit unlike the flight's (scale, rotation, shift) is dropped.
  const good = fits.filter((f) => f && f.inliers.length >= 3)
  if (good.length >= 2) {
    const sc = (f) => Math.hypot(f.T.a, f.T.b),
      rot = (f) => Math.atan2(f.T.b, f.T.a)
    const mS = median(good.map(sc)),
      mR = median(good.map(rot)),
      mX = median(good.map((f) => f.T.tx)),
      mY = median(good.map((f) => f.T.ty))
    fits = fits.map((f) =>
      f &&
      Math.abs(sc(f) / mS - 1) <= cfg.maxScaleDev &&
      Math.abs(rot(f) - mR) <= cfg.maxRotDeg * (Math.PI / 180) &&
      Math.hypot(f.T.tx - mX, f.T.ty - mY) <= cfg.maxShiftFrac * span
        ? f
        : null,
    )
  }
  return { canon, fits, tol }
}

/** Where each slot sits on the raster across the flight (median of the fitted scans). */
export function rasterPositions(layout) {
  const out = {}
  for (const [slot, c] of Object.entries(layout.canon)) {
    const pts = layout.fits.filter(Boolean).map((f) => applySimilarity(f.T, c))
    if (pts.length) out[slot] = [median(pts.map((p) => p[0])), median(pts.map((p) => p[1]))]
  }
  return out
}

/**
 * Each slot's donors: its agreeing marks, best first, at most exemplarCount.
 * → { slot: [{ scan, x, y }] }
 */
export function exemplarDonors(perScan, layout, cfg = FIDUCIAL_FLIGHT_TUNING) {
  const out = {}
  for (const slot of Object.keys(layout.canon)) {
    const d = []
    perScan.forEach((s, i) => {
      if (layout.fits[i]?.inliers.includes(slot)) d.push({ scan: i, ...s.marks[slot] })
    })
    d.sort((p, q) => (q.q ?? 0) - (p.q ?? 0))
    if (d.length) out[slot] = d.slice(0, cfg.exemplarCount).map(({ scan, x, y }) => ({ scan, x, y }))
  }
  return out
}

/** The exemplar half-size for scans of long side `span`. */
export const exemplarHalf = (span, cfg = FIDUCIAL_FLIGHT_TUNING) => Math.max(8, Math.round(cfg.exemplarHalfFrac * span))

/**
 * The (2h+1)² patch around a mark (pixel-edge x, y) from `crop` (exact windows).
 */
export function markPatch(crop, x, y, h) {
  const s = 2 * h + 1
  return crop(Math.round(x - 0.5) - h, Math.round(y - 0.5) - h, s, s).data
}

/** The mean of patches, each normalised to zero mean and unit variance. → { data, size } */
export function exemplarFromPatches(patches) {
  const n = patches[0].length,
    size = Math.round(Math.sqrt(n)),
    acc = new Float32Array(n)
  for (const p of patches) {
    let m = 0
    for (const v of p) m += v
    m /= n
    let sd = 0
    for (const v of p) sd += (v - m) ** 2
    sd = Math.sqrt(sd / n) || 1
    for (let j = 0; j < n; j++) acc[j] += (p[j] - m) / sd
  }
  return { data: acc, size }
}

function reducePatch(p, f) {
  const w = Math.floor(p.size / f),
    d = new Float32Array(w * w)
  for (let y = 0; y < w; y++)
    for (let x = 0; x < w; x++) {
      let s = 0
      for (let yy = 0; yy < f; yy++) for (let xx = 0; xx < f; xx++) s += p.data[(y * f + yy) * p.size + x * f + xx]
      d[y * w + x] = s / (f * f)
    }
  return { data: d, size: w, width: w, height: w }
}

/**
 * Search the exemplar within `radius` px of `pred` (pixel-edge): ZNCC on a reduced
 * window first when the radius is large, then at full resolution with a sub-pixel
 * peak. → { x, y (pixel-edge), score }.
 */
export function searchExemplar(crop, exemplar, pred, radius) {
  const h = (exemplar.size - 1) >> 1
  const f = Math.max(1, Math.floor(radius / 24))
  const W = 2 * (radius + h) + 2 * f + 3
  const x0 = Math.round(pred[0] - 0.5) - (W >> 1),
    y0 = Math.round(pred[1] - 0.5) - (W >> 1)
  const win = crop(x0, y0, W, W)
  let cx = W >> 1,
    cy = W >> 1
  if (f > 1) {
    const red = reducePatch({ data: win.data, size: W }, f),
      tp = reducePatch(exemplar, f)
    const th = (tp.size - 1) >> 1,
      c = (W >> 1) / f,
      r = radius / f
    const hit = matchZNCC(
      red,
      tp,
      Math.max(th, c - r),
      Math.max(th, c - r),
      Math.min(red.width - 1 - th, c + r),
      Math.min(red.height - 1 - th, c + r),
    )
    cx = hit.x * f + (f >> 1)
    cy = hit.y * f + (f >> 1)
  }
  const rr = f > 1 ? f + 1 : radius
  const hit = matchZNCC(
    win,
    exemplar,
    Math.max(h, cx - rr),
    Math.max(h, cy - rr),
    Math.min(W - 1 - h, cx + rr),
    Math.min(W - 1 - h, cy + rr),
  )
  const sub = subpixelPeak(win, exemplar, hit.x, hit.y)
  return { x: x0 + sub.x + 0.5, y: y0 + sub.y + 0.5, score: hit.score }
}

/**
 * Where to search each slot on scan i: its fit's prediction (tight radius) or the
 * flight's raster position (wide). → [{ slot, px, py, radius, placed }]
 */
export function slotSearches(layout, fit, raster, slots, span, cfg = FIDUCIAL_FLIGHT_TUNING) {
  const out = []
  for (const slot of slots) {
    const c = layout.canon[slot]
    if (!c) continue
    const p = fit ? applySimilarity(fit.T, c) : raster[slot]
    if (!p) continue
    out.push({
      slot,
      px: p[0],
      py: p[1],
      radius: Math.round((fit ? cfg.searchFracFitted : cfg.searchFracRaster) * span),
      placed: !!fit && fit.inliers.length >= 3,
    })
  }
  return out
}

/** Whether a search hit counts: a strong match, or a fair one where a sound fit puts it. */
export function acceptHit(hit, search, tol, cfg = FIDUCIAL_FLIGHT_TUNING) {
  if (hit.score >= cfg.minScore) return true
  return search.placed && hit.score >= cfg.minScorePlaced && Math.hypot(hit.x - search.px, hit.y - search.py) <= 2 * tol
}

/**
 * The marks of one scan that agree with the layout: refit on all, drop the worst
 * while one is off by more than twice the tolerance. → { slot: mark } (agreeing only)
 */
export function agreeingMarks(marks, canon, tol) {
  const f = fitToLayout(marks, canon, 2 * tol)
  if (!f) return marks // fewer than three: nothing to judge them by
  return Object.fromEntries(f.inliers.map((k) => [k, marks[k]]))
}

/**
 * The whole flight stage over injected reads, so the app (worker ops) and the bench
 * (files in Node) run the same steps:
 *   readPatches(scan, [{ x, y }], h) → [Float32Array] (each (2h+1)², at the marks)
 *   search(scan, [{ slot, exemplar, px, py, radius }]) → [{ slot, x, y, score }]
 * perScan = [{ marks }] from detectScanFiducials, slots = the slots asked for, span =
 * the scans' long side. Scans are searched `concurrency` at a time.
 * → { layout, exemplars: { slot: donors }, marks: [{ slot: { x, y, score } }],
 *     missing: [{ slot: { px, py } }] } (missing: where the layout puts a slot not
 * found), or { error } when no scan had three marks.
 */
export async function runFlight({
  perScan,
  slots,
  span,
  readPatches,
  search,
  concurrency = 1,
  cfg = FIDUCIAL_FLIGHT_TUNING,
}) {
  const layout = flightLayout(perScan, span, cfg)
  if (!layout) return { error: 'no scan had three marks' }
  const h = exemplarHalf(span, cfg)
  const exemplars = {},
    donorCount = {}
  for (const [slot, donors] of Object.entries(exemplarDonors(perScan, layout, cfg))) {
    const byScan = new Map()
    for (const d of donors) (byScan.get(d.scan) ?? byScan.set(d.scan, []).get(d.scan)).push(d)
    const patches = []
    for (const [scan, pts] of byScan) patches.push(...(await readPatches(scan, pts, h)))
    if (patches.length) {
      exemplars[slot] = exemplarFromPatches(patches)
      donorCount[slot] = patches.length
    }
  }
  const raster = rasterPositions(layout)
  const marks = new Array(perScan.length),
    missing = new Array(perScan.length)
  const one = async (i) => {
    let fit = layout.fits[i]
    let found = {}
    for (let pass = 0; pass < 2; pass++) {
      // Second pass: a scan placed by the flight's raster positions is fitted on what the
      // first pass found, and its missing slots are searched again in the tight window.
      if (pass === 1) {
        const have = Object.keys(found)
        if (fit || have.length < 3 || have.length === slots.length) break
        fit = fitToLayout(found, layout.canon, layout.tol)
        if (!fit) break
      }
      const todo = slotSearches(layout, fit, raster, slots, span, cfg).filter(
        (s) => exemplars[s.slot] && !found[s.slot],
      )
      if (!todo.length) continue
      const hits = await search(
        i,
        todo.map((s) => ({ slot: s.slot, exemplar: exemplars[s.slot], px: s.px, py: s.py, radius: s.radius })),
      )
      for (const hit of hits) {
        const s = todo.find((t) => t.slot === hit.slot)
        if (s && acceptHit(hit, s, layout.tol, cfg)) found[hit.slot] = hit
      }
      found = agreeingMarks(found, layout.canon, layout.tol)
    }
    marks[i] = found
    const f = fitToLayout(found, layout.canon, layout.tol) ?? layout.fits[i]
    missing[i] = Object.fromEntries(
      slotSearches(layout, f, raster, slots, span, cfg)
        .filter((s) => !found[s.slot])
        .map((s) => [s.slot, { px: s.px, py: s.py }]),
    )
  }
  let next = 0
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(concurrency, perScan.length)) }, async () => {
      while (next < perScan.length) await one(next++)
    }),
  )
  return { layout, exemplars: donorCount, marks, missing }
}
