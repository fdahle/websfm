// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Masks ▸ Colour and Flat areas: masks from what a photo shows. A colour key masks
// the pixels near one colour or past a brightness cut (a black or white scanner bed,
// blown-out highlights, a backdrop); the flat-area rule masks where the photo has no
// texture (sky in an oblique, open water, plain snow), which gives no stable keypoints
// and is where false matches on glint and gradient noise come from. Both work on the
// photo reduced to CONTENT_MASK_TUNING.maxDim px, so a flat area is judged alike on a
// 12 MP photo and a gigapixel scan; the caller scales the mask up. Pure: RGBA in, a
// 0/1 mask out.
//
// A raw threshold mask is noisy, so each rule opens and closes it (drops specks, fills
// pinholes), fills holes and drops islands smaller than `minShare` of the photo,
// keeps by default only the areas that touch the photo's edge (a sky, a backdrop and a
// scanner bed do; a shadow or a smooth wall inside the scene does not), and grows what
// is left by the margin asked for.

import { CONTENT_MASK_TUNING as T } from './tuning.js'

// ── Binary morphology on a w×h 0/1 Uint8Array, square window of radius r ──

// One pass of a running-count filter along rows (`horiz`) or columns: out = 1 where the
// window holds at least `need(len)` ones, `len` the window clipped to the raster.
function windowPass(src, w, h, r, horiz, all) {
  const out = new Uint8Array(w * h)
  const n = horiz ? w : h,
    lines = horiz ? h : w
  const step = horiz ? 1 : w
  for (let l = 0; l < lines; l++) {
    const base = horiz ? l * w : l
    let count = 0
    // Window [i - r, i + r]: prime with [0, r - 1], then slide.
    for (let j = 0; j < Math.min(r, n); j++) count += src[base + j * step]
    for (let i = 0; i < n; i++) {
      const add = i + r,
        drop = i - r - 1
      if (add < n) count += src[base + add * step]
      if (drop >= 0) count -= src[base + drop * step]
      const len = Math.min(n - 1, i + r) - Math.max(0, i - r) + 1
      out[base + i * step] = all ? (count === len ? 1 : 0) : count > 0 ? 1 : 0
    }
  }
  return out
}

/** Grow the set pixels by r (square window). */
export function dilateMask(m, w, h, r) {
  if (r <= 0) return m.slice()
  return windowPass(windowPass(m, w, h, r, true, false), w, h, r, false, false)
}

/** Shrink the set pixels by r (square window); the raster's edge does not erode. */
export function erodeMask(m, w, h, r) {
  if (r <= 0) return m.slice()
  return windowPass(windowPass(m, w, h, r, true, true), w, h, r, false, true)
}

/**
 * Open (drop specks narrower than 2r), then close (fill gaps narrower than 2r). Opening
 * first keeps dense speckle (dark grain, glints) from being closed into one area.
 */
export function openClose(m, w, h, r) {
  if (r <= 0) return m.slice()
  const opened = dilateMask(erodeMask(m, w, h, r), w, h, r)
  return erodeMask(dilateMask(opened, w, h, r), w, h, r)
}

// The 4-connected components of the pixels equal to `value`: a label per pixel (0 for
// the other value, else 1 + the component's index) and each component's size.
function labelComponents(m, w, h, value) {
  const labels = new Int32Array(w * h)
  const stack = new Int32Array(w * h)
  const sizes = []
  for (let s = 0; s < w * h; s++) {
    if (labels[s] || m[s] !== value) continue
    const id = sizes.length + 1
    let top = 0,
      size = 0
    stack[top++] = s
    labels[s] = id
    while (top) {
      const p = stack[--top]
      size++
      const x = p % w
      if (x > 0 && !labels[p - 1] && m[p - 1] === value) ((labels[p - 1] = id), (stack[top++] = p - 1))
      if (x < w - 1 && !labels[p + 1] && m[p + 1] === value) ((labels[p + 1] = id), (stack[top++] = p + 1))
      if (p >= w && !labels[p - w] && m[p - w] === value) ((labels[p - w] = id), (stack[top++] = p - w))
      if (p + w < w * h && !labels[p + w] && m[p + w] === value) ((labels[p + w] = id), (stack[top++] = p + w))
    }
    sizes.push(size)
  }
  return { labels, sizes }
}

/** Keep only the set areas that touch the raster's edge. */
export function keepEdgeConnected(m, w, h) {
  const out = new Uint8Array(w * h)
  const stack = new Int32Array(w * h)
  let top = 0
  const seed = (p) => {
    if (m[p] && !out[p]) ((out[p] = 1), (stack[top++] = p))
  }
  for (let x = 0; x < w; x++) (seed(x), seed((h - 1) * w + x))
  for (let y = 0; y < h; y++) (seed(y * w), seed(y * w + w - 1))
  while (top) {
    const p = stack[--top]
    const x = p % w
    if (x > 0) seed(p - 1)
    if (x < w - 1) seed(p + 1)
    if (p >= w) seed(p - w)
    if (p + w < w * h) seed(p + w)
  }
  return out
}

/**
 * Drop set islands smaller than `minPx` and fill holes smaller than `minPx` (a cloud's
 * few textured pixels in a flat sky, a speck of grit on a white bed).
 */
export function dropSmall(m, w, h, minPx) {
  if (minPx <= 1) return m.slice()
  const out = m.slice()
  for (const value of [1, 0]) {
    const { labels, sizes } = labelComponents(out, w, h, value)
    for (let i = 0; i < w * h; i++) {
      const l = labels[i]
      if (l && sizes[l - 1] < minPx) out[i] = 1 - value
    }
  }
  return out
}

// ── The rules' raw masks ──

/** '#rrggbb' → [r, g, b]; null for anything else. */
export function parseHexColour(s) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(s ?? '').trim())
  if (!m) return null
  const v = parseInt(m[1], 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}

/**
 * The pixels a colour key takes. `mode`: 'dark' (brightness at most `tolerance` of
 * white), 'bright' (at least 1 − `tolerance`), or 'pick' (every channel within
 * `tolerance` × 255 of `colour`, [r, g, b]). `tolerance`: 0…1.
 */
export function colourKeyMask(rgba, w, h, { mode, colour = null, tolerance }) {
  const out = new Uint8Array(w * h)
  const tol = Math.max(0, Math.min(1, tolerance)) * 255
  if (mode === 'pick') {
    if (!colour) return out
    const [cr, cg, cb] = colour
    for (let i = 0, o = 0; i < w * h; i++, o += 4) {
      const d = Math.max(Math.abs(rgba[o] - cr), Math.abs(rgba[o + 1] - cg), Math.abs(rgba[o + 2] - cb))
      out[i] = d <= tol ? 1 : 0
    }
    return out
  }
  const cut = mode === 'bright' ? 255 - tol : tol
  for (let i = 0, o = 0; i < w * h; i++, o += 4) {
    const lum = rgba[o] * 0.299 + rgba[o + 1] * 0.587 + rgba[o + 2] * 0.114
    out[i] = (mode === 'bright' ? lum >= cut : lum <= cut) ? 1 : 0
  }
  return out
}

// Mean of a Float32 raster over a (2r+1)² window, clipped at the edges (separable).
function boxMean(src, w, h, r) {
  const tmp = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    let s = 0
    const row = y * w
    for (let x = 0; x < Math.min(r, w); x++) s += src[row + x]
    for (let x = 0; x < w; x++) {
      if (x + r < w) s += src[row + x + r]
      if (x - r - 1 >= 0) s -= src[row + x - r - 1]
      tmp[row + x] = s / (Math.min(w - 1, x + r) - Math.max(0, x - r) + 1)
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0
    for (let y = 0; y < Math.min(r, h); y++) s += tmp[y * w + x]
    for (let y = 0; y < h; y++) {
      if (y + r < h) s += tmp[(y + r) * w + x]
      if (y - r - 1 >= 0) s -= tmp[(y - r - 1) * w + x]
      out[y * w + x] = s / (Math.min(h - 1, y + r) - Math.max(0, y - r) + 1)
    }
  }
  return out
}

/**
 * The local texture of a grey raster: the mean grey-level step between neighbouring
 * pixels (after a light blur that takes out sensor noise and film grain) over a window
 * of radius `window`. Grey levels on the 0…255 scale.
 */
export function textureMap(gray, w, h, { window = T.window, blur = T.blur } = {}) {
  const g = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) g[i] = gray[i]
  const smooth = blur > 0 ? boxMean(g, w, h, blur) : g
  const grad = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const gx = (smooth[y * w + Math.min(w - 1, x + 1)] - smooth[y * w + Math.max(0, x - 1)]) / 2
      const gy = (smooth[Math.min(h - 1, y + 1) * w + x] - smooth[Math.max(0, y - 1) * w + x]) / 2
      grad[i] = Math.abs(gx) + Math.abs(gy)
    }
  }
  return boxMean(grad, w, h, window)
}

/** The pixels whose local texture (textureMap) is below `threshold` grey levels. */
export function lowTextureMask(gray, w, h, { threshold, window = T.window, blur = T.blur }) {
  const tex = textureMap(gray, w, h, { window, blur })
  const out = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) out[i] = tex[i] < threshold ? 1 : 0
  return out
}

// A rule's raw mask cleaned: smoothed, small islands and holes settled, kept to the
// areas touching the edge when asked, and grown by `growPx` raster px.
function cleanUp(raw, w, h, { edgeOnly, growPx }) {
  let m = openClose(raw, w, h, T.smooth)
  m = dropSmall(m, w, h, Math.round(T.minShare * w * h))
  if (edgeOnly) m = keepEdgeConnected(m, w, h)
  return dilateMask(m, w, h, Math.max(0, Math.round(growPx)))
}

const shareOf = (m) => {
  let n = 0
  for (let i = 0; i < m.length; i++) n += m[i]
  return m.length ? n / m.length : 0
}

/**
 * Masks' content rules on one reduced photo (`rgba`, w×h; `scale`: raster px per
 * native px, to turn the native growth into raster px).
 *   colour: null | { mode: 'dark' | 'bright' | 'pick', colour: '#rrggbb', tolerance (%),
 *                    edgeOnly, grow (native px) }
 *   flat:   null | { threshold (grey levels), edgeOnly, grow (native px) }
 * → { mask (w×h 0/1, the union), colourShare, flatShare, share } (shares of the photo).
 */
export function contentMask(rgba, w, h, { colour = null, flat = null } = {}, scale = 1) {
  const mask = new Uint8Array(w * h)
  let colourShare = 0,
    flatShare = 0
  if (colour) {
    const raw = colourKeyMask(rgba, w, h, {
      mode: colour.mode,
      colour: parseHexColour(colour.colour),
      tolerance: colour.tolerance / 100,
    })
    const m = cleanUp(raw, w, h, { edgeOnly: colour.edgeOnly, growPx: colour.grow * scale })
    colourShare = shareOf(m)
    for (let i = 0; i < m.length; i++) mask[i] |= m[i]
  }
  if (flat) {
    const gray = new Uint8Array(w * h)
    for (let i = 0, o = 0; i < w * h; i++, o += 4)
      gray[i] = (rgba[o] * 0.299 + rgba[o + 1] * 0.587 + rgba[o + 2] * 0.114) | 0
    const raw = lowTextureMask(gray, w, h, { threshold: flat.threshold })
    const m = cleanUp(raw, w, h, { edgeOnly: flat.edgeOnly, growPx: flat.grow * scale })
    flatShare = shareOf(m)
    for (let i = 0; i < m.length; i++) mask[i] |= m[i]
  }
  return { mask, colourShare, flatShare, share: shareOf(mask) }
}

/**
 * The coarse mask as RGBA for the mask canvas (utils/maskCanvas.js maskFromSource):
 * excluded pixels opaque red, the rest transparent, the app's mask convention.
 */
export function coarseMaskRgba(mask, w, h) {
  const rgba = new Uint8ClampedArray(w * h * 4)
  for (let i = 0, o = 0; i < w * h; i++, o += 4) {
    if (!mask[i]) continue
    rgba[o] = 255
    rgba[o + 3] = 255
  }
  return rgba
}
