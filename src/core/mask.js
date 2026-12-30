// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Mask helpers shared by the compute worker (consuming masks during SIFT/MVS),
// the Mask Manager modal, and the image viewer's inline import.
//
// Convention: a mask marks the pixels to EXCLUDE. Stored masks are PNGs where
// excluded pixels are opaque red (255,0,0,255) and kept pixels are fully
// transparent (alpha 0). So "is this pixel masked?" reduces to an alpha test.
// `normalizeMaskPixels` converts an arbitrary imported image into that form, so
// every stored mask is uniform (see there for the import rule).
//
// Resolution: a mask is stored at the image's own size, except for a very large
// scan (one stored as a tiled pyramid, core/io/rasterPyramid.js), whose native size
// is past what a canvas can hold. Its mask is stored reduced (`maskStorageSize`).
// That is safe because every consumer rasterizes a mask to the size it works at
// (`buildMaskLookup`), never assuming the PNG is image-sized.
//
// Pure: the pixel rules only. Decoding, drawing and encoding masks (canvases) is
// utils/maskCanvas.js.

import { needsPyramid } from './io/rasterPyramid.js'

// Build a flat 0/1 "is-masked" lookup (length w*h) from RGBA pixel data of a
// normalized mask. Masked == opaque. Used by the worker to drop keypoints/depth.
export function maskLookupFromRgba(data, w, h) {
  const out = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) out[i] = data[i * 4 + 3] > 127 ? 1 : 0
  return out
}

// Does an imported image carry transparency that means something: at least one
// pixel the alpha rule would keep (alpha ≤ 127)? A JPEG, or a PNG saved without an
// alpha channel, is opaque everywhere, and the alpha rule would mask all of it.
export function hasMaskTransparency(data) {
  for (let i = 3; i < data.length; i += 4) if (data[i] <= 127) return true
  return false
}

// Normalize arbitrary RGBA in place to the red-exclude / transparent-keep
// convention. Two rules, chosen per file:
//   • With transparency (hasMaskTransparency): a source pixel that is bright OR
//     opaque becomes excluded; transparent dark pixels are kept. The app's own
//     masks (red on transparent) round-trip through this rule unchanged.
//   • Opaque everywhere (JPEG, plain black-and-white PNG): by brightness, BLACK
//     (luminance < 128) is excluded and white is kept, as in Metashape and COLMAP
//     mask files. An all-red stored mask (fully masked, so no transparency) is dark
//     and stays fully masked. A 0/1 file (every channel ≤ 1, as numpy and GDAL
//     write a boolean raster) is read the same way with 1 as white.
export function normalizeMaskPixels(data) {
  const byAlpha = hasMaskTransparency(data)
  const cut = !byAlpha && isZeroOneMask(data) ? 0.5 : 128
  for (let i = 0; i < data.length; i += 4) {
    const lum = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114
    const excluded = byAlpha ? lum > 127 || data[i + 3] > 127 : lum < cut
    if (excluded) {
      data[i] = 255
      data[i + 1] = 0
      data[i + 2] = 0
      data[i + 3] = 255
    } else {
      data[i + 3] = 0
    }
  }
  return data
}

// Is every colour channel 0 or 1 (a boolean raster saved as 8-bit)?
export function isZeroOneMask(data) {
  for (let i = 0; i < data.length; i += 4) if (data[i] > 1 || data[i + 1] > 1 || data[i + 2] > 1) return false
  return true
}

// Union of two normalized masks of the same size, into `data`: a pixel excluded in
// `base` becomes excluded. Merging an imported mask into the image's own.
export function unionMaskPixels(data, base) {
  for (let i = 0; i < data.length; i += 4) {
    if (base[i + 3] > 127) {
      data[i] = 255
      data[i + 1] = 0
      data[i + 2] = 0
      data[i + 3] = 255
    }
  }
  return data
}

// Does an RGBA buffer contain any excluded (opaque, alpha > 127) pixel? Used to
// detect when an erase has removed the last of a mask so it can be dropped
// rather than persisted as an all-transparent PNG. Mirrors the alpha test in
// maskLookupFromRgba.
export function anyExcluded(data) {
  for (let i = 3; i < data.length; i += 4) if (data[i] > 127) return true
  return false
}

// Invert a normalized mask in place: excluded pixels (opaque, alpha > 127)
// become kept (transparent), kept pixels become excluded (opaque red). Returns
// the number of excluded pixels AFTER inversion so callers can tell an
// all-clear result (0) from a mask worth keeping.
export function invertMaskPixels(data) {
  let excluded = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] > 127) {
      data[i + 3] = 0
    } else {
      data[i] = 255
      data[i + 1] = 0
      data[i + 2] = 0
      data[i + 3] = 255
      excluded++
    }
  }
  return excluded
}

// ── Layers ────────────────────────────────────────────────────────────────────
// A photo's mask is two layers and the mask they make:
//   • the base: what rules (Masks ▸ Rules) and mask files made, in the exclude
//     convention above;
//   • the painted layer: the hand edits on top of it, a PNG of its own where an
//     opaque red pixel (255,0,0) was painted out by hand and an opaque green one
//     (0,255,0) was painted back in (kept), transparent where the hand did nothing.
// The mask the pipeline reads is (base ∪ painted out) ∖ painted in. Rules or files run
// again replace or add to the base, and the painting stays on top. The editor paints
// the mask itself; the painted layer is what differs from the base (paintLayerPixels).

const PAINT_OUT = 1
const PAINT_IN = 2

// What a painted-layer pixel says: 0 nothing, PAINT_OUT or PAINT_IN.
function paintAt(paint, i) {
  if (paint[i + 3] <= 127) return 0
  return paint[i + 1] > paint[i] ? PAINT_IN : PAINT_OUT
}

/**
 * The painted layer that turns `base` into `mask` (both normalized RGBA of one size;
 * `base` null for none), into `out` (same length; may be `mask` itself). A pixel masked
 * in `mask` and not in `base` is painted out, one masked in `base` and not in `mask`
 * painted in. → { out: count painted out, in: count painted in }.
 */
export function paintLayerPixels(mask, base, out = new Uint8ClampedArray(mask.length)) {
  let nOut = 0
  let nIn = 0
  for (let i = 0; i < mask.length; i += 4) {
    const m = mask[i + 3] > 127
    const b = !!base && base[i + 3] > 127
    if (m && !b) {
      out[i] = 255
      out[i + 1] = 0
      out[i + 2] = 0
      out[i + 3] = 255
      nOut++
    } else if (b && !m) {
      out[i] = 0
      out[i + 1] = 255
      out[i + 2] = 0
      out[i + 3] = 255
      nIn++
    } else {
      out[i] = 0
      out[i + 1] = 0
      out[i + 2] = 0
      out[i + 3] = 0
    }
  }
  return { out: nOut, in: nIn }
}

/**
 * The mask a base and a painted layer make, into `data` (the base's normalized RGBA, or
 * a zeroed buffer for no base), in place: painted out → excluded, painted in → kept.
 * `paint` null leaves the base as it is. → the number of excluded pixels.
 */
export function composeMaskPixels(data, paint) {
  let excluded = 0
  for (let i = 0; i < data.length; i += 4) {
    const p = paint ? paintAt(paint, i) : 0
    const on = p === PAINT_OUT || (p !== PAINT_IN && data[i + 3] > 127)
    if (on) {
      data[i] = 255
      data[i + 1] = 0
      data[i + 2] = 0
      data[i + 3] = 255
      excluded++
    } else data[i + 3] = 0
  }
  return excluded
}

// Paint the outer border of an RGBA buffer to the red-exclude convention. `sides`
// gives the per-edge margin in pixels (top/right/bottom/left, default 0). Margins
// are clamped to half the corresponding dimension, so a side ≥ w/2 (or h/2) simply
// masks everything inward rather than wrapping. Mutates and returns `data`.
// Pure: the unit-testable core of the Auto-Mask "border" strategy.
export function paintBorderExclude(data, w, h, { top = 0, right = 0, bottom = 0, left = 0 } = {}) {
  const t = Math.max(0, Math.min(Math.round(top), Math.floor(h / 2)))
  const b = Math.max(0, Math.min(Math.round(bottom), Math.floor(h / 2)))
  const l = Math.max(0, Math.min(Math.round(left), Math.floor(w / 2)))
  const r = Math.max(0, Math.min(Math.round(right), Math.floor(w / 2)))
  for (let y = 0; y < h; y++) {
    const inV = y >= t && y < h - b // inside the top/bottom bands?
    for (let x = 0; x < w; x++) {
      if (inV && x >= l && x < w - r) continue // interior — leave untouched
      const o = (y * w + x) * 4
      data[o] = 255
      data[o + 1] = 0
      data[o + 2] = 0
      data[o + 3] = 255
    }
  }
  return data
}

// Paint convex polygons (native px, scaled by the stored mask's `scale`) excluded
// into RGBA `data` of a w×h mask: every pixel whose centre lies inside one. Masks ▸
// Text draws its text boxes with it (core/ocr/textMask.js gives them padded).
export function paintPolygonsExclude(data, w, h, polygons, scale = 1) {
  for (const poly of polygons) {
    const pts = poly.map(([x, y]) => [x * scale, y * scale])
    let ymin = Infinity,
      ymax = -Infinity
    for (const [, y] of pts) {
      if (y < ymin) ymin = y
      if (y > ymax) ymax = y
    }
    const r0 = Math.max(0, Math.ceil(ymin - 0.5)),
      r1 = Math.min(h - 1, Math.floor(ymax - 0.5))
    for (let row = r0; row <= r1; row++) {
      const yc = row + 0.5
      let xl = Infinity,
        xr = -Infinity
      for (let i = 0; i < pts.length; i++) {
        const [ax, ay] = pts[i],
          [bx, by] = pts[(i + 1) % pts.length]
        if ((ay <= yc && by >= yc) || (by <= yc && ay >= yc)) {
          const x = ay === by ? Math.min(ax, bx) : ax + ((yc - ay) * (bx - ax)) / (by - ay)
          const x2 = ay === by ? Math.max(ax, bx) : x
          if (x < xl) xl = x
          if (x2 > xr) xr = x2
        }
      }
      const c0 = Math.max(0, Math.ceil(xl - 0.5)),
        c1 = Math.min(w - 1, Math.floor(xr - 0.5))
      for (let col = c0; col <= c1; col++) {
        const o = (row * w + col) * 4
        data[o] = 255
        data[o + 1] = 0
        data[o + 2] = 0
        data[o + 3] = 255
      }
    }
  }
  return data
}

// The size a mask for a w×h image is stored at. Native, except for an image past
// the canvas limit (needsPyramid — where no native-size canvas can exist): then
// reduced so its long side is MASK_LARGE_LONG_SIDE (the cap on such an image's
// display copy, so the viewer never shows it coarser than the mask). Returns { w, h, scale } (scale = stored / native, ≤ 1).
export const MASK_LARGE_LONG_SIDE = 8192
export function maskStorageSize(w, h) {
  if (!needsPyramid(w, h)) return { w, h, scale: 1 }
  const scale = MASK_LARGE_LONG_SIDE / Math.max(w, h)
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)), scale }
}

// Per-side border margins (native px) at a stored mask's `scale`, rounded UP so a
// reduced mask still covers at least the requested band.
export function scaleBorderSides(sides, scale) {
  if (scale === 1) return sides
  const out = {}
  for (const k of ['top', 'right', 'bottom', 'left']) out[k] = Math.ceil((sides[k] ?? 0) * scale)
  return out
}

// Nearest-neighbour upsample of a 0/1 lookup from sw×sh to w×h. Lets buildMaskLookup
// (utils/maskCanvas.js) serve a working size past the canvas limit from a smaller raster.
export function upsampleLookupNearest(lut, sw, sh, w, h) {
  const out = new Uint8Array(w * h)
  const xs = new Uint32Array(w)
  for (let x = 0; x < w; x++) xs[x] = Math.min(sw - 1, Math.floor(((x + 0.5) * sw) / w))
  for (let y = 0; y < h; y++) {
    const row = Math.min(sh - 1, Math.floor(((y + 0.5) * sh) / h)) * sw
    const o = y * w
    for (let x = 0; x < w; x++) out[o + x] = lut[row + xs[x]]
  }
  return out
}
