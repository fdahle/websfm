// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Raster resampling into the pinhole frame the whole pipeline computes in. Pure —
// no Vue/Pinia/OPFS/DOM, so the worker and the tests run the same code.
//
// websfm folds distortion out of the *keypoints* once at ingest, so the sparse
// model is already pinhole; the stored image pixels are not. Two consumers need
// the pixels moved to match:
//   • dense MVS  — its reference rasters must live in the sparse cloud's frame;
//   • undistorted image export — the handoff to COLMAP `image_undistorter`
//     consumers (OpenMVS, MVE, MVS-Texturing), which want pinhole images + a
//     PINHOLE camera model.
// Both get the *sample map* from core/sfm/displayFrame.js `makeSampleMap` (one
// composition, one place) and the *resampling* from here.
//
// Direction matters: the map runs output → source (an ideal pinhole pixel → the
// pixel the lens/scanner actually recorded), which is what lets the output grid be
// filled with no gaps. Inverting it per pixel would leave holes.

import { undistortNormalized } from '../sfm/distortion.js'
import { RASTER_TUNING } from '../tuning.js'

// Bilinear-sample an RGBA buffer at (x,y), clamping to the edge. Writes 4 bytes
// into `out` at `oi`. Clamping (rather than a border colour) is what makes the
// `validSampleRect` crop the only place border policy is decided.
export function sampleRgbaBilinear(data, w, h, x, y, out, oi) {
  const x0 = Math.max(0, Math.min(w - 1, Math.floor(x)))
  const y0 = Math.max(0, Math.min(h - 1, Math.floor(y)))
  const x1 = Math.min(w - 1, x0 + 1),
    y1 = Math.min(h - 1, y0 + 1)
  const fx = x - x0,
    fy = y - y0
  const i00 = (y0 * w + x0) * 4,
    i10 = (y0 * w + x1) * 4
  const i01 = (y1 * w + x0) * 4,
    i11 = (y1 * w + x1) * 4
  for (let c = 0; c < 4; c++) {
    const top = data[i00 + c] * (1 - fx) + data[i10 + c] * fx
    const bot = data[i01 + c] * (1 - fx) + data[i11 + c] * fx
    out[oi + c] = top * (1 - fy) + bot * fy
  }
}

// The same for packed RGB (3 bytes a pixel): the same three values, writing 3.
export function sampleRgbBilinear(data, w, h, x, y, out, oi) {
  const x0 = Math.max(0, Math.min(w - 1, Math.floor(x)))
  const y0 = Math.max(0, Math.min(h - 1, Math.floor(y)))
  const x1 = Math.min(w - 1, x0 + 1),
    y1 = Math.min(h - 1, y0 + 1)
  const fx = x - x0,
    fy = y - y0
  const i00 = (y0 * w + x0) * 3,
    i10 = (y0 * w + x1) * 3
  const i01 = (y1 * w + x0) * 3,
    i11 = (y1 * w + x1) * 3
  for (let c = 0; c < 3; c++) {
    const top = data[i00 + c] * (1 - fx) + data[i10 + c] * fx
    const bot = data[i01 + c] * (1 - fx) + data[i11 + c] * fx
    out[oi + c] = top * (1 - fy) + bot * fy
  }
}

// RGBA → packed RGB in the same memory, the buffer then cut to its new length (moved,
// so `rgba` is spent). A decoded photo held for sampling needs no alpha: a quarter less.
export function packRgb(rgba) {
  const n = rgba.length >> 2
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const o = 3 * i
    rgba[o] = rgba[j]
    rgba[o + 1] = rgba[j + 1]
    rgba[o + 2] = rgba[j + 2]
  }
  const whole = rgba.byteOffset === 0 && rgba.byteLength === rgba.buffer.byteLength
  const buf =
    whole && rgba.buffer.transfer
      ? rgba.buffer.transfer(3 * n)
      : rgba.buffer.slice(rgba.byteOffset, rgba.byteOffset + 3 * n)
  return new Uint8ClampedArray(buf)
}

// Resample an RGBA source into an ow×oh output grid through `map` (output px →
// source px). A null map means the identity, i.e. the source is already in the
// output frame — returned as-is when the sizes agree, so the common
// no-distortion case costs nothing.
// The sample map row by row: `row(v, xs, ys)` fills the source position of every pixel
// of output row v. A lens, a fiducial frame or a refraction model moves the samples
// smoothly, so the map is evaluated on a grid of nodes every `step` pixels and
// interpolated between them, at a small share of the cost of calling it for each pixel
// (a film scan's chain was most of a depth run's raster preparation). Each cell is checked
// where interpolation strays most, its centre and the middle of its edges: a cell off by
// more than `tol` pixels there, or with a corner the map cannot place, is computed pixel
// by pixel. A null map is the identity.
export function rowSampler(
  map,
  ow,
  oh,
  { step = RASTER_TUNING.resampleGridStep, tol = RASTER_TUNING.resampleGridTolPx } = {},
) {
  if (!map) {
    return (v, xs, ys) => {
      for (let u = 0; u < ow; u++) {
        xs[u] = u
        ys[u] = v
      }
    }
  }
  const exactRow = (v, xs, ys, u0 = 0, u1 = ow) => {
    for (let u = u0; u < u1; u++) {
      const s = map(u, v)
      xs[u] = s.x
      ys[u] = s.y
    }
  }
  if (!(step > 1) || ow < 2 || oh < 2) return exactRow
  // Node coordinates along each axis: every `step` pixels and the last pixel.
  const nodes = (n) => {
    const out = []
    for (let i = 0; i < n - 1; i += step) out.push(i)
    out.push(n - 1)
    return out
  }
  const gx = nodes(ow),
    gy = nodes(oh)
  const nx = gx.length,
    ny = gy.length
  const NX = new Float64Array(nx * ny),
    NY = new Float64Array(nx * ny)
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const s = map(gx[i], gy[j])
      NX[j * nx + i] = s.x
      NY[j * nx + i] = s.y
    }
  }
  // Cells computed exactly (1): a corner off the map's domain, or the map off by more than
  // `tol` at the cell's centre or the middle of an edge. Bilinear interpolation strays
  // most there: at the centre where the map bends the same way along both axes, at the
  // edges where it bends opposite ways (which cancel at the centre).
  // Within half the tolerance there: elsewhere in the cell the error is not quite zero
  // where the checks see none (a fisheye canvas strayed 1% past `tol` at the full one).
  const off = (u, v, ix, iy) => {
    const s = map(u, v)
    return !(Math.hypot(s.x - ix, s.y - iy) <= 0.5 * tol)
  }
  const midX = (i) => 0.5 * (gx[i] + gx[i + 1]),
    midY = (j) => 0.5 * (gy[j] + gy[j + 1])
  // The middle of each horizontal edge (between nodes i, i+1 of row j) and each vertical
  // one (between rows j, j+1 at node i): off or not, shared by the cells on either side.
  const hOff = new Uint8Array(ny * (nx - 1)),
    vOff = new Uint8Array((ny - 1) * nx)
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i
      hOff[j * (nx - 1) + i] = off(midX(i), gy[j], 0.5 * (NX[a] + NX[a + 1]), 0.5 * (NY[a] + NY[a + 1]))
    }
  }
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * nx + i
      vOff[j * nx + i] = off(gx[i], midY(j), 0.5 * (NX[a] + NX[a + nx]), 0.5 * (NY[a] + NY[a + nx]))
    }
  }
  const exact = new Uint8Array((nx - 1) * (ny - 1))
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i,
        b = a + 1,
        c = a + nx,
        d = c + 1
      exact[j * (nx - 1) + i] =
        hOff[j * (nx - 1) + i] ||
        hOff[(j + 1) * (nx - 1) + i] ||
        vOff[j * nx + i] ||
        vOff[j * nx + i + 1] ||
        off(midX(i), midY(j), 0.25 * (NX[a] + NX[b] + NX[c] + NX[d]), 0.25 * (NY[a] + NY[b] + NY[c] + NY[d]))
          ? 1
          : 0
    }
  }
  return (v, xs, ys) => {
    // Nodes sit every `step` rows, so the row's cell is v / step (the last one may be shorter).
    const j = Math.min(ny - 2, Math.floor(v / step))
    const fy = (v - gy[j]) / (gy[j + 1] - gy[j])
    for (let i = 0; i < nx - 1; i++) {
      const u0 = gx[i],
        u1 = i === nx - 2 ? ow : gx[i + 1]
      if (exact[j * (nx - 1) + i]) {
        exactRow(v, xs, ys, u0, u1)
        continue
      }
      const a = j * nx + i,
        c = a + nx
      const lx = NX[a] + (NX[c] - NX[a]) * fy,
        ly = NY[a] + (NY[c] - NY[a]) * fy
      const rx = NX[a + 1] + (NX[c + 1] - NX[a + 1]) * fy,
        ry = NY[a + 1] + (NY[c + 1] - NY[a + 1]) * fy
      const w = gx[i + 1] - u0
      const dx = (rx - lx) / w,
        dy = (ry - ly) / w
      for (let u = u0; u < u1; u++) {
        const t = u - u0
        xs[u] = lx + dx * t
        ys[u] = ly + dy * t
      }
    }
  }
}

// Bilinear resampling of a raster of `nc` interleaved 8-bit channels into an ow×oh grid
// through `map` (output px → source px), clamping to the edge. With `marked`, a pixel
// whose sample falls off the source is left 0 and set in `outside`.
function resampleChannels(data, nc, sw, sh, map, ow, oh, marked) {
  const out = new Uint8ClampedArray(ow * oh * nc)
  const outside = marked ? new Uint8Array(ow * oh) : null
  let nOutside = 0
  const row = rowSampler(map, ow, oh)
  const xs = new Float64Array(ow),
    ys = new Float64Array(ow)
  for (let v = 0; v < oh; v++) {
    row(v, xs, ys)
    for (let u = 0; u < ow; u++) {
      const x = xs[u],
        y = ys[u]
      const i = v * ow + u
      // eslint-disable-next-line no-self-compare
      if (marked && (!(x >= -0.5 && y >= -0.5 && x <= sw - 0.5 && y <= sh - 0.5) || x !== x)) {
        outside[i] = 1
        nOutside++
        continue
      }
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(x)))
      const y0 = Math.max(0, Math.min(sh - 1, Math.floor(y)))
      const x1 = Math.min(sw - 1, x0 + 1),
        y1 = Math.min(sh - 1, y0 + 1)
      const fx = x - x0,
        fy = y - y0
      const i00 = (y0 * sw + x0) * nc,
        i10 = (y0 * sw + x1) * nc
      const i01 = (y1 * sw + x0) * nc,
        i11 = (y1 * sw + x1) * nc
      const oi = i * nc
      for (let k = 0; k < nc; k++) {
        const top = data[i00 + k] * (1 - fx) + data[i10 + k] * fx
        const bot = data[i01 + k] * (1 - fx) + data[i11 + k] * fx
        out[oi + k] = top * (1 - fy) + bot * fy
      }
    }
  }
  return { data: out, outside: nOutside ? outside : null }
}

// Resample an RGBA source into an ow×oh output grid through `map` (output px →
// source px). A null map means the identity, i.e. the source is already in the
// output frame — returned as-is when the sizes agree, so the common
// no-distortion case costs nothing.
export function resampleRgba(src, map, ow, oh) {
  const { data, width: sw, height: sh } = src
  if (!map && ow === sw && oh === sh) return data
  return resampleChannels(data, 4, sw, sh, map, ow, oh, false).data
}

// The same for one 8-bit channel (a greyscale scan held as its grey plane): each value
// is the one resampleRgba gives each colour of the same grey.
export function resampleGrey(channel, sw, sh, map, ow, oh) {
  if (!map && ow === sw && oh === sh) return channel
  return new Uint8Array(resampleChannels(channel, 1, sw, sh, map, ow, oh, false).data.buffer)
}

// Same map, nearest sample, for a boolean mask LUT — so a mask built in the
// distorted/scan frame lines up with the now-undistorted raster. Bilinear on a
// boolean would invent half-masked pixels at every edge.
export function resampleMaskLut(lut, sw, sh, map, ow, oh) {
  if (!map && ow === sw && oh === sh) return lut
  const out = new Uint8Array(ow * oh)
  const row = rowSampler(map, ow, oh)
  const xs = new Float64Array(ow),
    ys = new Float64Array(ow)
  for (let v = 0; v < oh; v++) {
    row(v, xs, ys)
    for (let u = 0; u < ow; u++) {
      const su = Math.max(0, Math.min(sw - 1, Math.round(xs[u])))
      const sv = Math.max(0, Math.min(sh - 1, Math.round(ys[u])))
      out[v * ow + u] = lut[sv * sw + su]
    }
  }
  return out
}

// The output grid for one image, in its pinhole/canonical frame.
//   • film scan → the sensor's canonical frame (the frame the shared K is defined
//     in; the scan raster's own size is irrelevant and usually much larger);
//   • everything else → the native image size, since distortion removal is a
//     warp within the same frame.
// `scale` shrinks the grid (dense works at a reduced resolution); export uses 1.
export function pinholeFrameSize({ meta = null, fiducial = null, scale = 1 } = {}) {
  const w = fiducial?.frame ? fiducial.frame.width : (meta?.width ?? 0)
  const h = fiducial?.frame ? fiducial.frame.height : (meta?.height ?? 0)
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  }
}

// Largest axis-aligned rectangle of the output grid whose every pixel samples
// *inside* the source — COLMAP `image_undistorter`'s `blank_pixels=0` behaviour.
// Outside it, `sampleRgbaBilinear`'s edge clamp would smear the border pixel
// across the invalid margin, which reads as real image content to a downstream
// matcher.
//
// Shrinks the four edges instead of building a validity mask: a mask over a
// 100 MP scan is 100 MB, and only the border ever decides the answer.
//
// Each pass shrinks **only the worst edge** — the one with the most invalid
// pixels — never all four at once. An invalid *corner* invalidates two edges but
// is fixed by retreating either one, so shrinking both costs a row and a column
// that were otherwise fine; and because shrinking is monotone, that loss can't be
// undone later. Retreating one edge per pass and re-measuring is what makes the
// result the tight inset rather than roughly twice it.
//
// Returns null when nothing is valid.
export function validSampleRect(map, ow, oh, sw, sh, { maxPasses = 100000 } = {}) {
  if (!map) return { x: 0, y: 0, width: ow, height: oh }
  const inside = (u, v) => {
    const s = map(u, v)
    return s.x >= 0 && s.y >= 0 && s.x <= sw - 1 && s.y <= sh - 1
  }
  const rowBad = (v, x0, x1) => {
    let n = 0
    for (let u = x0; u <= x1; u++) if (!inside(u, v)) n++
    return n
  }
  const colBad = (u, y0, y1) => {
    let n = 0
    for (let v = y0; v <= y1; v++) if (!inside(u, v)) n++
    return n
  }

  let x0 = 0,
    y0 = 0,
    x1 = ow - 1,
    y1 = oh - 1
  for (let pass = 0; pass < maxPasses; pass++) {
    if (x1 <= x0 || y1 <= y0) return null
    const bad = [
      rowBad(y0, x0, x1), // 0: top
      rowBad(y1, x0, x1), // 1: bottom
      colBad(x0, y0, y1), // 2: left
      colBad(x1, y0, y1), // 3: right
    ]
    let worst = 0
    for (let i = 1; i < 4; i++) if (bad[i] > bad[worst]) worst = i
    if (bad[worst] === 0) return { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }
    if (worst === 0) y0++
    else if (worst === 1) y1--
    else if (worst === 2) x0++
    else x1--
  }
  return null
}

// Cut a rect out of an RGBA buffer. Returns the buffer untouched when the rect is
// the whole image.
export function cropRgba(data, ow, oh, rect) {
  const { x, y, width, height } = rect
  if (x === 0 && y === 0 && width === ow && height === oh) return data
  const out = new Uint8ClampedArray(width * height * 4)
  for (let v = 0; v < height; v++) {
    const srcOff = ((y + v) * ow + x) * 4
    out.set(data.subarray(srcOff, srcOff + width * 4), v * width * 4)
  }
  return out
}

// Cropping moves the image origin, so the principal point moves with it. The
// focal length does not — a crop changes the field of view, not the scale.
export function shiftPrincipalPoint(K, rect) {
  return { fx: K.fx, fy: K.fy, cx: K.cx - rect.x, cy: K.cy - rect.y }
}

// ── Fisheye: a wider pinhole canvas for dense ────────────────────────────────
// A fisheye's pinhole image at its own size holds only the middle of its field: the
// recorded radius θ·f becomes f·tan θ, so the frame edge moves outwards. Dense resamples
// it onto a canvas grown on each side far enough to hold the recorded field along the
// image axes, up to FISHEYE_DENSE_MAX_DEG off-axis — beyond that a pinhole pixel spans
// so little of the photo (1/cos²θ) that matching it is mostly interpolation. The
// canvas keeps K's focal; only the principal point moves (by dx, dy).
export const FISHEYE_DENSE_MAX_DEG = 60

// { width, height, dx, dy } in K's full-resolution pixel frame (pixel centres at
// integers, so the photo spans [−½, width − ½]), or null when the lens is no fisheye
// or the photo already fits its own frame. `width`/`height` are the photo's.
export function fisheyeCanvas(K, dist, width, height, maxDeg = FISHEYE_DENSE_MAX_DEG) {
  if (!dist?.fisheye || !K || !(width > 0 && height > 0)) return null
  const cap = Math.tan((maxDeg * Math.PI) / 180)
  // Recorded half-extent (px from the principal point) → pinhole half-extent.
  const reach = (px, f) => {
    if (!(px > 0)) return 0
    const [t] = undistortNormalized(px / f, 0, dist)
    return f * (Number.isFinite(t) && t > 0 ? Math.min(t, cap) : cap)
  }
  const grow = (pinhole, recorded) => Math.max(0, Math.ceil(pinhole - recorded))
  const left = K.cx + 0.5,
    right = width - 0.5 - K.cx
  const top = K.cy + 0.5,
    bottom = height - 0.5 - K.cy
  const dx = grow(reach(left, K.fx), left),
    dxR = grow(reach(right, K.fx), right)
  const dy = grow(reach(top, K.fy), top),
    dyB = grow(reach(bottom, K.fy), bottom)
  if (!(dx || dxR || dy || dyB)) return null
  return { width: width + dx + dxR, height: height + dy + dyB, dx, dy }
}

// resampleRgba for a grid that may reach past the source: also returns `outside`, a
// 0/1 LUT of the output pixels whose sample falls off the photo (edge clamping would
// otherwise smear its border across them — content a matcher would believe).
export function resampleRgbaMarked(src, map, ow, oh) {
  const { data, width: sw, height: sh } = src
  return resampleChannels(data, 4, sw, sh, map, ow, oh, true)
}

// The same for one 8-bit channel (resampleGrey).
export function resampleGreyMarked(channel, sw, sh, map, ow, oh) {
  const r = resampleChannels(channel, 1, sw, sh, map, ow, oh, true)
  return { data: new Uint8Array(r.data.buffer), outside: r.outside }
}
