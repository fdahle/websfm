// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Planar priors for PatchMatch (ACMP: Xu & Tao, AAAI 2020). After the photometric sweeps,
// the credible pixels of a depth map — the cheapest of each grid cell, if its cost is
// below `maxCost` — are triangulated in the image (Delaunay), and every triangle's three
// points span a plane. Each pixel inside a triangle gets that plane's depth on its ray and
// its normal as a prior: a textureless wall between textured edges is spanned by large
// triangles, whose planes tell PatchMatch where the wall is. The prior enters the cost in
// mvs.rs / patchmatch.wgsl (see there); this module only builds it. Pure.

import Delaunator from 'delaunator'

/**
 * @param {{ depth: Float32Array, cost: Float32Array, width: number, height: number }} dm
 *   the first-pass map (a hole has depth ≤ 0)
 * @param {{ fx: number, fy: number, cx: number, cy: number }} K  the map's intrinsics
 * @param {{ grid?: number, maxCost?: number, minCosNormal?: number }} [opts]
 *   grid: support cell size in px; maxCost: the credibility threshold (ACMP 0.1);
 *   minCosNormal: a triangle whose plane meets the viewing ray more obliquely than this
 *   (|cos|) is dropped — near-grazing planes come from points on two different surfaces.
 * @returns {{ depth: Float32Array, normal: Float32Array, support: number, triangles: number, covered: number }}
 *   depth: the prior depth per pixel (0 = none); normal: 3 per pixel, camera frame, facing
 *   the camera (n_z < 0); covered: pixels with a prior.
 */
export function buildPlanarPrior(dm, K, opts = {}) {
  return drawPlanarPrior(planarSupport(dm, K, opts), { x0: 0, y0: 0, x1: dm.width, y1: dm.height })
}

// Steps 1 and 2 over the whole map: the support points and their triangulation, a few
// bytes per grid cell. A tiled depth map (depthMap.js) draws the prior tile by tile from
// them (drawPlanarPrior), so a textureless area cut by a tile's edge is still spanned from
// its far side, as in a map run whole.
export function planarSupport(dm, K, { grid = 5, maxCost = 0.1, minCosNormal = 0.1 } = {}) {
  const { width: w, height: h, depth, cost } = dm
  // 1. Support points: per grid cell, the credible pixel with the lowest cost.
  const pts = []
  for (let by = 0; by < h; by += grid) {
    for (let bx = 0; bx < w; bx += grid) {
      let best = -1,
        bestC = maxCost
      for (let y = by; y < Math.min(h, by + grid); y++) {
        for (let x = bx; x < Math.min(w, bx + grid); x++) {
          const i = y * w + x
          if (depth[i] > 0 && cost[i] < bestC) {
            bestC = cost[i]
            best = i
          }
        }
      }
      if (best >= 0) pts.push(best)
    }
  }
  const base = { K, w, h, minCosNormal, support: pts.length }
  if (pts.length < 3) return { ...base, coords: null, P: null, tri: null }
  const coords = new Float64Array(2 * pts.length)
  const P = new Float64Array(3 * pts.length) // the support points in the camera frame
  pts.forEach((i, k) => {
    const u = i % w,
      v = (i / w) | 0,
      d = depth[i]
    coords[2 * k] = u
    coords[2 * k + 1] = v
    P[3 * k] = ((u - K.cx) / K.fx) * d
    P[3 * k + 1] = ((v - K.cy) / K.fy) * d
    P[3 * k + 2] = d
  })
  // 2. Delaunay in the image.
  return { ...base, coords, P, tri: new Delaunator(coords).triangles }
}

// Step 3 over `rect` ({ x0, y0, x1, y1 } of the map, end exclusive): one plane per
// triangle, rasterised into planes of the rect's size. The whole map's rect gives what
// buildPlanarPrior returns.
export function drawPlanarPrior(sup, rect) {
  const { K, minCosNormal, coords, P, tri, support } = sup
  const rw = rect.x1 - rect.x0,
    rh = rect.y1 - rect.y0
  const outDepth = new Float32Array(rw * rh)
  const outNormal = new Float32Array(3 * rw * rh)
  if (!tri) return { depth: outDepth, normal: outNormal, support, triangles: 0, covered: 0 }
  let triangles = 0,
    covered = 0
  for (let t = 0; t < tri.length; t += 3) {
    const [a, b, c] = [tri[t], tri[t + 1], tri[t + 2]]
    // Image bounding box of the triangle, then barycentric inside test per pixel.
    const xs = [coords[2 * a], coords[2 * b], coords[2 * c]],
      ys = [coords[2 * a + 1], coords[2 * b + 1], coords[2 * c + 1]]
    const ya = Math.max(rect.y0, Math.floor(Math.min(...ys))),
      yb = Math.min(rect.y1 - 1, Math.ceil(Math.max(...ys)))
    const xa = Math.max(rect.x0, Math.floor(Math.min(...xs))),
      xb = Math.min(rect.x1 - 1, Math.ceil(Math.max(...xs)))
    if (ya > yb || xa > xb) continue
    const e1 = [P[3 * b] - P[3 * a], P[3 * b + 1] - P[3 * a + 1], P[3 * b + 2] - P[3 * a + 2]]
    const e2 = [P[3 * c] - P[3 * a], P[3 * c + 1] - P[3 * a + 1], P[3 * c + 2] - P[3 * a + 2]]
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
    const len = Math.hypot(n[0], n[1], n[2])
    if (!(len > 1e-12)) continue
    n = n.map((x) => x / len)
    if (n[2] > 0) n = n.map((x) => -x) // face the camera
    const off = n[0] * P[3 * a] + n[1] * P[3 * a + 1] + n[2] * P[3 * a + 2] // n·X = off
    const det = (xs[1] - xs[0]) * (ys[2] - ys[0]) - (xs[2] - xs[0]) * (ys[1] - ys[0])
    if (Math.abs(det) < 1e-9) continue
    let used = false
    for (let y = ya; y <= yb; y++) {
      for (let x = xa; x <= xb; x++) {
        const l1 = ((x - xs[0]) * (ys[2] - ys[0]) - (xs[2] - xs[0]) * (y - ys[0])) / det
        const l2 = ((xs[1] - xs[0]) * (y - ys[0]) - (x - xs[0]) * (ys[1] - ys[0])) / det
        if (l1 < -1e-9 || l2 < -1e-9 || l1 + l2 > 1 + 1e-9) continue
        // The pixel's ray r = ((x − cx)/fx, (y − cy)/fy, 1) meets the plane at depth off / (n·r).
        const r = [(x - K.cx) / K.fx, (y - K.cy) / K.fy, 1]
        const nr = n[0] * r[0] + n[1] * r[1] + n[2] * r[2]
        if (Math.abs(nr) / Math.hypot(r[0], r[1], r[2]) < minCosNormal) continue
        const d = off / nr
        if (!(d > 0)) continue
        const i = (y - rect.y0) * rw + (x - rect.x0)
        if (!(outDepth[i] > 0)) covered++
        outDepth[i] = d
        outNormal[3 * i] = n[0]
        outNormal[3 * i + 1] = n[1]
        outNormal[3 * i + 2] = n[2]
        used = true
      }
    }
    if (used) triangles++
  }
  return { depth: outDepth, normal: outNormal, support, triangles, covered }
}
