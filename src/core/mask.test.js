// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import {
  maskLookupFromRgba,
  normalizeMaskPixels,
  paintBorderExclude,
  paintPolygonsExclude,
  invertMaskPixels,
  anyExcluded,
  hasMaskTransparency,
  maskStorageSize,
  scaleBorderSides,
  upsampleLookupNearest,
  unionMaskPixels,
  paintLayerPixels,
  composeMaskPixels,
  MASK_LARGE_LONG_SIDE,
} from './mask.js'

// Build a flat RGBA buffer (Uint8ClampedArray-like) of w*h pixels from a list
// of [r,g,b,a] tuples.
function rgba(pixels) {
  const d = new Uint8Array(pixels.length * 4)
  pixels.forEach((p, i) => {
    d[i * 4] = p[0]
    d[i * 4 + 1] = p[1]
    d[i * 4 + 2] = p[2]
    d[i * 4 + 3] = p[3]
  })
  return d
}

describe('maskLookupFromRgba', () => {
  it('marks opaque pixels masked and transparent pixels kept', () => {
    const data = rgba([
      [255, 0, 0, 255], // opaque red → masked
      [0, 0, 0, 0], // transparent → kept
      [255, 0, 0, 128], // alpha just over threshold → masked
      [10, 10, 10, 100], // alpha under threshold → kept
    ])
    expect(Array.from(maskLookupFromRgba(data, 4, 1))).toEqual([1, 0, 1, 0])
  })
})

describe('normalizeMaskPixels', () => {
  it('turns bright or opaque source pixels into opaque red, others transparent', () => {
    const data = rgba([
      [255, 255, 255, 255], // bright + opaque → excluded
      [0, 0, 0, 255], // dark but opaque → excluded
      [0, 0, 0, 0], // dark + transparent → kept
      [200, 200, 200, 0], // bright but transparent → excluded (lum>127)
    ])
    normalizeMaskPixels(data)
    expect(Array.from(data)).toEqual([255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 0, 0, 255, 0, 0, 255])
  })

  it('is idempotent on an already-normalized mask', () => {
    const data = rgba([
      [255, 0, 0, 255],
      [0, 0, 0, 0],
    ])
    normalizeMaskPixels(data)
    const once = Array.from(data)
    normalizeMaskPixels(data)
    expect(Array.from(data)).toEqual(once)
  })
})

describe('normalizeMaskPixels: files without transparency', () => {
  it('masks BLACK and keeps white when every pixel is opaque (JPEG, plain B/W PNG)', () => {
    const data = rgba([
      [0, 0, 0, 255], // black → excluded
      [255, 255, 255, 255], // white → kept
      [40, 40, 40, 255], // dark grey → excluded
      [200, 200, 200, 255], // light grey → kept
    ])
    normalizeMaskPixels(data)
    expect(Array.from(maskLookupFromRgba(data, 4, 1))).toEqual([1, 0, 1, 0])
  })

  it('an all-white opaque file masks nothing, an all-black one everything', () => {
    const white = normalizeMaskPixels(
      rgba([
        [255, 255, 255, 255],
        [255, 255, 255, 255],
      ]),
    )
    expect(anyExcluded(white)).toBe(false)
    const black = normalizeMaskPixels(
      rgba([
        [0, 0, 0, 255],
        [0, 0, 0, 255],
      ]),
    )
    expect(Array.from(maskLookupFromRgba(black, 2, 1))).toEqual([1, 1])
  })

  it('reads a 0/1 file (a boolean raster) with 1 as white', () => {
    const data = rgba([
      [0, 0, 0, 255],
      [1, 1, 1, 255],
      [1, 1, 1, 255],
    ])
    normalizeMaskPixels(data)
    expect(Array.from(maskLookupFromRgba(data, 3, 1))).toEqual([1, 0, 0])
  })

  it("one transparent pixel switches to the alpha rule (the app's own masks round-trip)", () => {
    const data = rgba([
      [255, 255, 255, 255],
      [0, 0, 0, 0],
      [255, 0, 0, 255],
    ])
    normalizeMaskPixels(data)
    expect(Array.from(maskLookupFromRgba(data, 3, 1))).toEqual([1, 0, 1])
  })

  it('a fully masked stored mask (all red, so opaque everywhere) stays fully masked', () => {
    const data = rgba([
      [255, 0, 0, 255],
      [255, 0, 0, 255],
    ])
    normalizeMaskPixels(data)
    expect(Array.from(maskLookupFromRgba(data, 2, 1))).toEqual([1, 1])
  })

  it('hasMaskTransparency asks for a pixel the alpha rule would keep', () => {
    expect(
      hasMaskTransparency(
        rgba([
          [0, 0, 0, 255],
          [9, 9, 9, 200],
        ]),
      ),
    ).toBe(false)
    expect(
      hasMaskTransparency(
        rgba([
          [0, 0, 0, 255],
          [9, 9, 9, 127],
        ]),
      ),
    ).toBe(true)
  })
})

describe('maskStorageSize', () => {
  it('is the native size for an image a canvas can hold', () => {
    expect(maskStorageSize(6000, 4000)).toEqual({ w: 6000, h: 4000, scale: 1 })
  })
  it('is reduced to the display width for a very large scan', () => {
    const s = maskStorageSize(65700, 32900)
    expect(s.w).toBe(MASK_LARGE_LONG_SIDE)
    expect(s.h).toBe(4102)
    expect(s.scale).toBeCloseTo(8192 / 65700, 12)
  })
})

describe('scaleBorderSides', () => {
  it('rounds margins up so the band still covers the requested native px', () => {
    expect(scaleBorderSides({ top: 40, left: 1, right: 0 }, 0.125)).toEqual({ top: 5, right: 0, bottom: 0, left: 1 })
  })
  it('passes margins through at scale 1', () => {
    const sides = { top: 3 }
    expect(scaleBorderSides(sides, 1)).toBe(sides)
  })
})

describe('upsampleLookupNearest', () => {
  it('repeats each source cell over its block', () => {
    const lut = Uint8Array.from([1, 0, 0, 1]) // 2×2
    expect(Array.from(upsampleLookupNearest(lut, 2, 2, 4, 2))).toEqual([1, 1, 0, 0, 0, 0, 1, 1])
  })
})

describe('anyExcluded', () => {
  it('is false for an all-transparent (empty) mask', () => {
    expect(
      anyExcluded(
        rgba([
          [0, 0, 0, 0],
          [255, 0, 0, 0],
          [10, 10, 10, 100],
        ]),
      ),
    ).toBe(false)
  })
  it('is true when at least one pixel is opaque', () => {
    expect(
      anyExcluded(
        rgba([
          [0, 0, 0, 0],
          [255, 0, 0, 255],
        ]),
      ),
    ).toBe(true)
  })
})

describe('invertMaskPixels', () => {
  it('swaps excluded and kept pixels and returns the new excluded count', () => {
    const data = rgba([
      [255, 0, 0, 255], // excluded → kept
      [0, 0, 0, 0], // kept → excluded
      [255, 0, 0, 128], // alpha just over threshold → kept
      [10, 10, 10, 100], // partial alpha under threshold (brush AA edge) → excluded
    ])
    const excluded = invertMaskPixels(data)
    expect(excluded).toBe(2)
    expect(Array.from(maskLookupFromRgba(data, 4, 1))).toEqual([0, 1, 0, 1])
  })

  it('double inversion restores the lookup (normalized input)', () => {
    const data = rgba([
      [255, 0, 0, 255],
      [0, 0, 0, 0],
      [255, 0, 0, 255],
    ])
    const before = Array.from(maskLookupFromRgba(data, 3, 1))
    invertMaskPixels(data)
    invertMaskPixels(data)
    expect(Array.from(maskLookupFromRgba(data, 3, 1))).toEqual(before)
  })

  it('returns 0 when inverting a fully-excluded mask (caller can drop it)', () => {
    const data = rgba([
      [255, 0, 0, 255],
      [255, 0, 0, 255],
    ])
    expect(invertMaskPixels(data)).toBe(0)
  })
})

describe('paintBorderExclude', () => {
  // Fill w*h pixels with a recognizable sentinel so "untouched" is checkable.
  const filled = (w, h) => {
    const d = new Uint8Array(w * h * 4)
    d.fill(9)
    return d
  }
  const pixel = (d, w, x, y) => Array.from(d.slice((y * w + x) * 4, (y * w + x) * 4 + 4))
  const RED = [255, 0, 0, 255]

  it('excludes the requested per-side margins and leaves the interior untouched', () => {
    const w = 5,
      h = 4
    const d = filled(w, h)
    paintBorderExclude(d, w, h, { top: 1, bottom: 1, left: 2, right: 1 })

    // Interior is x in [2,3], y in [1,2] → untouched sentinel.
    expect(pixel(d, w, 2, 1)).toEqual([9, 9, 9, 9])
    expect(pixel(d, w, 3, 2)).toEqual([9, 9, 9, 9])
    // Border samples on each side → red-exclude.
    expect(pixel(d, w, 0, 0)).toEqual(RED) // top-left corner
    expect(pixel(d, w, 2, 0)).toEqual(RED) // top band
    expect(pixel(d, w, 2, 3)).toEqual(RED) // bottom band
    expect(pixel(d, w, 1, 1)).toEqual(RED) // left band
    expect(pixel(d, w, 4, 1)).toEqual(RED) // right band
  })

  it('clamps margins to half each dimension (no wrap)', () => {
    const w = 4,
      h = 4
    const d = filled(w, h)
    // left/right each ≥ w/2 → clamped to 2, together covering the full width.
    paintBorderExclude(d, w, h, { left: 10, right: 10 })
    for (let i = 0; i < w * h; i++) {
      expect(Array.from(d.slice(i * 4, i * 4 + 4))).toEqual(RED)
    }
  })

  it('is a no-op with zero margins', () => {
    const w = 3,
      h = 3
    const d = filled(w, h)
    paintBorderExclude(d, w, h, {})
    expect(Array.from(d)).toEqual(Array.from(filled(w, h)))
  })
})

describe('unionMaskPixels', () => {
  it('excludes a pixel excluded in either mask', () => {
    const data = rgba([
      [255, 0, 0, 255],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ])
    const base = rgba([
      [0, 0, 0, 0],
      [255, 0, 0, 255],
      [0, 0, 0, 0],
    ])
    unionMaskPixels(data, base)
    expect(Array.from(maskLookupFromRgba(data, 3, 1))).toEqual([1, 1, 0])
  })
})

describe('paintPolygonsExclude', () => {
  it('excludes the pixels whose centres lie inside a polygon, at the stored scale', () => {
    const w = 10,
      h = 6
    const data = new Uint8Array(w * h * 4)
    // A 4 × 2 px box from (2, 1) to (6, 3) in native px, stored at scale 1.
    paintPolygonsExclude(
      data,
      w,
      h,
      [
        [
          [2, 1],
          [6, 1],
          [6, 3],
          [2, 3],
        ],
      ],
      1,
    )
    const masked = []
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] === 255) masked.push([x, y])
    expect(masked).toHaveLength(8)
    expect(masked[0]).toEqual([2, 1])
    expect(masked[7]).toEqual([5, 2])
    expect(Array.from(data.slice((1 * w + 2) * 4, (1 * w + 2) * 4 + 4))).toEqual([255, 0, 0, 255])
  })

  it('fills a turned box and scales native polygons to a reduced mask', () => {
    const w = 20,
      h = 20
    const data = new Uint8Array(w * h * 4)
    // A diamond of native radius 16 around (20, 20), stored at half scale: radius 8 around (10, 10).
    const diamond = [
      [20, 4],
      [36, 20],
      [20, 36],
      [4, 20],
    ]
    paintPolygonsExclude(data, w, h, [diamond], 0.5)
    const at = (x, y) => data[(y * w + x) * 4 + 3] === 255
    expect(at(10, 10)).toBe(true)
    expect(at(10, 3)).toBe(true)
    expect(at(3, 3)).toBe(false)
    expect(at(17, 10)).toBe(true)
    expect(at(18, 10)).toBe(false)
  })
})

describe('mask layers (base, painted layer, the mask they make)', () => {
  const R = [255, 0, 0, 255]
  const O = [0, 0, 0, 0]
  const masked = (d) => Array.from({ length: d.length / 4 }, (_, i) => d[i * 4 + 3] > 127)

  it('paints out what the mask adds and paints in what it takes from the base', () => {
    const base = rgba([R, R, O, O])
    const mask = rgba([R, O, R, O])
    const out = new Uint8Array(16)
    expect(paintLayerPixels(mask, base, out)).toEqual({ out: 1, in: 1 })
    // pixel 1: kept by hand (green); pixel 2: masked by hand (red); 0 and 3: nothing
    expect(Array.from(out.slice(4, 8))).toEqual([0, 255, 0, 255])
    expect(Array.from(out.slice(8, 12))).toEqual([255, 0, 0, 255])
    expect(out[3]).toBe(0)
    expect(out[15]).toBe(0)
  })

  it('composing the base with the layer painted on it gives back the painted mask', () => {
    // Random masks: the round trip is the property the editor relies on.
    let seed = 7
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 1
    for (let trial = 0; trial < 20; trial++) {
      const n = 64
      const pick = () => rgba(Array.from({ length: n }, () => (rnd() < 0.4 ? R : O)))
      const base = trial % 5 === 0 ? null : pick()
      const mask = pick()
      const paint = new Uint8Array(n * 4)
      paintLayerPixels(mask, base, paint)
      const composed = base ? Uint8Array.from(base) : new Uint8Array(n * 4)
      composeMaskPixels(composed, paint)
      expect(masked(composed)).toEqual(masked(mask))
    }
  })

  it('keeps the painting when the base changes underneath it', () => {
    // Painted out at 0, painted in at 1; a new base masks 1 and 3.
    const paint = rgba([R, [0, 255, 0, 255], O, O])
    const next = rgba([O, R, O, R])
    expect(composeMaskPixels(next, paint)).toBe(2)
    expect(masked(next)).toEqual([true, false, false, true])
  })

  it('no painted layer leaves the base as it is; no base is the painting alone', () => {
    const base = rgba([R, O])
    expect(composeMaskPixels(base, null)).toBe(1)
    expect(masked(base)).toEqual([true, false])
    const none = new Uint8Array(8)
    expect(composeMaskPixels(none, rgba([O, R]))).toBe(1)
    expect(masked(none)).toEqual([false, true])
  })
})
