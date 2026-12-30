// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A source mask as the PatchMatch kernel reads it (patchmatch.wgsl maskHit).
//
// A tap is rejected when any of the four source texels its bilinear sample weighs is
// masked (mvs.rs mask_hit). Read as four texture loads a tap, that test cost the kernel
// as much as the matching itself on every photo whose undistorted corners fall off the
// photo, which is most photos. Two things make it nearly free with the same answer:
//
//   • texels: texel (x, y) is set when any of (x, y), (x+1, y), (x, y+1), (x+1, y+1) is
//     masked, the +1 clamped to the last column and row as the kernel clamps it, so one
//     load at the floor of the sample point stands for the four;
//   • clear: the largest rectangle of `texels` [x0, x1] × [y0, y1] (inclusive, floor
//     coordinates) with no texel set, so a tap whose floor lands inside it needs no load
//     at all. The mask of a lens or a film frame sits at the edges, so most taps do.
//
// `mask`: a 0/1 (or any truthy) value per source pixel, row-major, w × h.
// Returns { texels: Uint8Array of 0/255, clear: [x0, y0, x1, y1] } (x0 > x1 when there is
// no clear rectangle).
export function maskTexels(mask, w, h) {
  const texels = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const y1 = Math.min(y + 1, h - 1)
    for (let x = 0; x < w; x++) {
      const x1 = Math.min(x + 1, w - 1)
      if (mask[y * w + x] || mask[y * w + x1] || mask[y1 * w + x] || mask[y1 * w + x1]) texels[y * w + x] = 255
    }
  }
  return { texels, clear: clearRect(texels, w, h) }
}

// The largest rectangle free of set texels (by area: taps spread over the source, so
// area is the share of them that need no load), row by row as the largest rectangle under
// a histogram of clear run lengths. O(w·h) with one stack.
function clearRect(texels, w, h) {
  const heights = new Int32Array(w)
  const stack = new Int32Array(w + 1)
  let best = 0,
    rect = [1, 0, 0, 0]
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) heights[x] = texels[y * w + x] ? 0 : heights[x] + 1
    let top = 0
    for (let x = 0; x <= w; x++) {
      const hx = x < w ? heights[x] : 0
      while (top > 0 && heights[stack[top - 1]] >= hx) {
        const hh = heights[stack[--top]]
        const left = top > 0 ? stack[top - 1] + 1 : 0
        if (hh * (x - left) > best) {
          best = hh * (x - left)
          rect = [left, y - hh + 1, x - 1, y]
        }
      }
      stack[top++] = x
    }
  }
  return rect
}
