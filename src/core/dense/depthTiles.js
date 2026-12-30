// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Tiled depth maps: a depth-map level too large for one kernel call (the GPU's texture
// side, the GPU's or WebAssembly's memory) runs as overlapping tiles, each its own small
// reference image. Pure geometry and plane copies; depthMap.js runs the tiles.
//
// A crop of a pinhole image is the same camera with the principal point shifted by the
// crop's origin (pixel centres at integer coordinates, geometry.js toScaledPx), so the
// kernels need no change. A source is cropped to the box its view of the tile's frustum
// projects to: the frustum between the run's depthMin and depthMax is a convex solid with
// eight corners (depth is z), the kernels clamp every hypothesis to that range, and a
// convex solid in front of a camera projects inside the box of its corners' projections.

// Tiles over a w×h plane: cores that split it evenly, each at most `tilePx` a side, and
// crops that reach `overlap` past the core on every side inside the plane. A tile's
// result is kept on its core only, so the window and the propagation near a crop's edge,
// which see less of the image, never reach the finished map. Returns
// [{ x0, y0, x1, y1, cx0, cy0, cx1, cy1 }] (crop and core, end exclusive), row by row.
export function planDepthTiles(w, h, tilePx, overlap = 0) {
  const nx = Math.max(1, Math.ceil(w / tilePx)),
    ny = Math.max(1, Math.ceil(h / tilePx))
  const ov = Math.max(0, Math.round(overlap))
  const tiles = []
  for (let j = 0; j < ny; j++) {
    const cy0 = Math.round((j * h) / ny),
      cy1 = Math.round(((j + 1) * h) / ny)
    for (let i = 0; i < nx; i++) {
      const cx0 = Math.round((i * w) / nx),
        cx1 = Math.round(((i + 1) * w) / nx)
      tiles.push({
        x0: Math.max(0, cx0 - ov),
        y0: Math.max(0, cy0 - ov),
        x1: Math.min(w, cx1 + ov),
        y1: Math.min(h, cy1 + ov),
        cx0,
        cy0,
        cx1,
        cy1,
      })
    }
  }
  return tiles
}

// The K of a crop starting at (x0, y0).
export function cropK(K, x0, y0) {
  return { ...K, cx: K.cx - x0, cy: K.cy - y0 }
}

// The box of a source image that can match the reference pixels of `rect` ({ x0, y0, x1,
// y1 }, end exclusive) at depths in [dMin, dMax]: the eight frustum corners projected with
// the source's K and its pose relative to the reference (R, t: X_src = R·X_ref + t), grown
// by `margin` px and clipped to the image. The whole image when a corner lies at or behind
// the source camera (the projection is not bounded there); null when the box misses the
// image (the source does not see the tile).
export function sourceCropRect({ refK, srcK, R, t, rect, dMin, dMax, srcW, srcH, margin = 0 }) {
  let u0 = Infinity,
    v0 = Infinity,
    u1 = -Infinity,
    v1 = -Infinity
  // Pixel edges of the rect: centres x0 … x1 − 1, so the outer edges at ∓½.
  const us = [rect.x0 - 0.5, rect.x1 - 0.5],
    vs = [rect.y0 - 0.5, rect.y1 - 0.5]
  for (const d of [dMin, dMax])
    for (const u of us)
      for (const v of vs) {
        const x = ((u - refK.cx) / refK.fx) * d,
          y = ((v - refK.cy) / refK.fy) * d,
          z = d
        const sx = R[0][0] * x + R[0][1] * y + R[0][2] * z + t[0]
        const sy = R[1][0] * x + R[1][1] * y + R[1][2] * z + t[1]
        const sz = R[2][0] * x + R[2][1] * y + R[2][2] * z + t[2]
        if (!(sz > 1e-9)) return { x0: 0, y0: 0, x1: srcW, y1: srcH }
        const pu = (srcK.fx * sx) / sz + srcK.cx,
          pv = (srcK.fy * sy) / sz + srcK.cy
        if (pu < u0) u0 = pu
        if (pu > u1) u1 = pu
        if (pv < v0) v0 = pv
        if (pv > v1) v1 = pv
      }
  const x0 = Math.max(0, Math.floor(u0 - margin)),
    y0 = Math.max(0, Math.floor(v0 - margin)),
    x1 = Math.min(srcW, Math.ceil(u1 + margin) + 1),
    y1 = Math.min(srcH, Math.ceil(v1 + margin) + 1)
  return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null
}

// A crop of a row-major plane of `w` columns and `ch` values a pixel, as a new array of
// the same type.
export function cropPlane(plane, w, rect, ch = 1) {
  const cw = rect.x1 - rect.x0,
    chh = rect.y1 - rect.y0
  const out = new plane.constructor(cw * chh * ch)
  for (let v = 0; v < chh; v++) {
    const from = ((rect.y0 + v) * w + rect.x0) * ch
    out.set(plane.subarray(from, from + cw * ch), v * cw * ch)
  }
  return out
}

// Copy a tile's result (a plane over its crop, `ch` values a pixel) into the full plane
// `dst` (`w` columns) on the tile's core only.
export function pasteCore(dst, w, part, tile, ch = 1) {
  const cw = tile.x1 - tile.x0
  const n = (tile.cx1 - tile.cx0) * ch
  for (let y = tile.cy0; y < tile.cy1; y++) {
    const from = ((y - tile.y0) * cw + (tile.cx0 - tile.x0)) * ch
    dst.set(part.subarray(from, from + n), (y * w + tile.cx0) * ch)
  }
}
