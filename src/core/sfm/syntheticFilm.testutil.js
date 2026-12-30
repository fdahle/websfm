// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A synthetic scan of an aerial film frame, for the fiducial detection tests: a
// textured photograph (fields and noise) inside a dark camera frame, light ring-with-
// cross marks in the frame at the four corners and the four mid-sides, and a data strip
// of light digit-like blocks on the left border (the distractor the old detector took
// for a mark). Marks are pixel-edge positions, as the detector reports them.
import { mulberry32 } from './syntheticScene.testutil.js'

/**
 * opts: { W, H, seed, shift: [dx, dy], rotDeg, faint: [slots] (drawn at 15 % contrast),
 * dusty: [slots] (a bright speck on the mark's ring), missing: [slots] (not drawn) }. → { gray: { data, width, height }, marks: { slot: [x, y] } }
 */
export function syntheticFilmScan({
  W = 3000,
  H = 2900,
  seed = 1,
  shift = [0, 0],
  rotDeg = 0,
  faint = [],
  dusty = [],
  missing = [],
} = {}) {
  const rnd = mulberry32(seed)
  const data = new Float32Array(W * H)
  const span = Math.max(W, H)
  const cx0 = W / 2 + shift[0],
    cy0 = H / 2 + shift[1]
  const th = (rotDeg * Math.PI) / 180,
    c = Math.cos(th),
    s = Math.sin(th)
  // Film frame coordinates (u, v, origin at the frame centre) → scan pixel centres.
  const toScan = (u, v) => [cx0 + c * u - s * v, cy0 + s * u + c * v]
  const toFilm = (x, y) => {
    const dx = x - cx0,
      dy = y - cy0
    return [c * dx + s * dy, -s * dx + c * dy]
  }
  const half = 0.4 * span // the photograph's half size
  const markOff = 0.43 * span // corner and side marks, from the centre
  const ringR = 0.004 * span,
    stroke = Math.max(2, Math.round(0.0008 * span)),
    arm = 0.01 * span
  // Fields: a coarse grid of random grey levels, plus pixel noise.
  const cell = Math.round(0.03 * span)
  const fields = new Float32Array(64 * 64).map(() => 90 + 120 * rnd())
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const [u, v] = toFilm(x + 0.5, y + 0.5)
      let g
      if (Math.abs(u) < half && Math.abs(v) < half) {
        const fi = Math.floor((u + half) / cell) & 63,
          fj = Math.floor((v + half) / cell) & 63
        g = fields[fj * 64 + fi] + 25 * (rnd() - 0.5)
      } else g = 18 + 6 * (rnd() - 0.5)
      data[y * W + x] = g
    }
  const marks = {}
  const place = {
    'corner-tl': [-markOff, -markOff],
    'corner-tr': [markOff, -markOff],
    'corner-br': [markOff, markOff],
    'corner-bl': [-markOff, markOff],
    'side-top': [0, -markOff],
    'side-right': [markOff, 0],
    'side-bottom': [0, markOff],
    'side-left': [-markOff, 0],
  }
  for (const [slot, [u0, v0]] of Object.entries(place)) {
    if (missing.includes(slot)) continue
    const [mx, my] = toScan(u0, v0) // the mark's centre, continuous scan coordinates
    marks[slot] = [mx, my]
    const level = faint.includes(slot) ? 18 + 0.15 * 200 : 220
    const diag = slot.startsWith('corner')
    const R = Math.ceil(arm + 2 * stroke)
    for (let y = Math.floor(my - R); y <= Math.ceil(my + R); y++)
      for (let x = Math.floor(mx - R); x <= Math.ceil(mx + R); x++) {
        if (x < 0 || y < 0 || x >= W || y >= H) continue
        const [du, dv] = toFilm(x + 0.5, y + 0.5).map((t, i) => t - [u0, v0][i])
        const [a, b] = diag ? [(du + dv) / Math.SQRT2, (du - dv) / Math.SQRT2] : [du, dv]
        const d = Math.hypot(du, dv)
        const onRing = Math.abs(d - ringR) <= stroke / 2
        const onCross = d <= arm && (Math.abs(a) <= stroke / 2 || Math.abs(b) <= stroke / 2)
        if (onRing || onCross) data[y * W + x] = level
        // Dust: a bright speck on the ring, breaking the mark's symmetry.
        if (dusty.includes(slot) && Math.hypot(du - 1.2 * ringR, dv - 0.6 * ringR) <= 0.8 * ringR) data[y * W + x] = 250
      }
  }
  // The data strip: digit-like blocks (light strokes on the dark frame) on the left.
  const strip = toScan(-0.46 * span, -0.2 * span)
  const dh = 0.012 * span,
    dw = 0.007 * span
  for (let k = 0; k < 6; k++) {
    const x0 = Math.round(strip[0] - dw / 2),
      y0 = Math.round(strip[1] + k * 1.6 * dh)
    const segs = [
      [0, 0, dw, stroke],
      [0, 0, stroke, dh / 2],
      [0, dh / 2, dw, stroke],
      [dw - stroke, dh / 2, stroke, dh / 2],
      [0, dh, dw, stroke],
    ].filter(() => rnd() > 0.2)
    for (const [sx, sy, sw, sh] of segs)
      for (let y = y0 + sy; y < y0 + sy + sh; y++)
        for (let x = x0 + sx; x < x0 + sx + sw; x++)
          if (x >= 0 && y >= 0 && x < W && y < H) data[Math.round(y) * W + Math.round(x)] = 200
  }
  // The scanner's own blur: a 3 × 3 box, twice (a real stroke is never a hard 2 px line).
  for (let pass = 0; pass < 2; pass++) {
    const src = data.slice()
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        let t = 0
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) t += src[(y + dy) * W + x + dx]
        data[y * W + x] = t / 9
      }
  }
  return { gray: { data, width: W, height: H }, marks }
}

/** A reader over a synthetic scan, as the worker builds one: a box-filtered coarse copy. */
export function syntheticReader(gray, maxDim = 768) {
  const { data, width: W, height: H } = gray
  const scale = Math.min(1, maxDim / Math.max(W, H))
  const w = Math.round(W * scale),
    h = Math.round(H * scale)
  const coarse = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const ya = Math.floor(y / scale),
      yb = Math.max(ya + 1, Math.min(H, Math.floor((y + 1) / scale)))
    for (let x = 0; x < w; x++) {
      const xa = Math.floor(x / scale),
        xb = Math.max(xa + 1, Math.min(W, Math.floor((x + 1) / scale)))
      let s = 0
      for (let yy = ya; yy < yb; yy++) for (let xx = xa; xx < xb; xx++) s += data[yy * W + xx]
      coarse[y * w + x] = s / ((yb - ya) * (xb - xa))
    }
  }
  const crop = (x0, y0, cw, ch) => {
    const d = new Float32Array(cw * ch)
    for (let y = 0; y < ch; y++) {
      const yy = Math.min(H - 1, Math.max(0, y0 + y))
      for (let x = 0; x < cw; x++) d[y * cw + x] = data[yy * W + Math.min(W - 1, Math.max(0, x0 + x))]
    }
    return { data: d, width: cw, height: ch }
  }
  return { coarse: { data: coarse, width: w, height: h }, scale, natW: W, natH: H, crop }
}
