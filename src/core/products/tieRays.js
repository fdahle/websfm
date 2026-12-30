// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The rays of one tie point (View ▸ 3D, Alt+click a tie point): the cameras that see it
// and the widest angle between its rays, the strength of its intersection. Pure.

/**
 * The cameras that see sparse point `i`, each once, in the order of its views.
 * @param {{ vstart: Uint32Array, vcam: ArrayLike<number>, viewUuids: string[] }} points
 * @returns {string[]} camera uuids
 */
export function pointCameras(points, i) {
  const out = []
  const seen = new Set()
  for (let k = points.vstart[i], end = points.vstart[i + 1]; k < end; k++) {
    const uuid = points.viewUuids[points.vcam[k]]
    if (uuid == null || seen.has(uuid)) continue
    seen.add(uuid)
    out.push(uuid)
  }
  return out
}

/**
 * The widest angle, in degrees, between the rays from `point` to the `centres`: 0 with
 * fewer than two. A narrow widest angle (a few degrees) is a weak intersection, whose
 * depth is poorly fixed.
 * @param {number[]} point [x, y, z]
 * @param {number[][]} centres [[x, y, z], …]
 */
export function widestRayAngle(point, centres) {
  const dirs = []
  for (const c of centres) {
    const d = [c[0] - point[0], c[1] - point[1], c[2] - point[2]]
    const n = Math.hypot(d[0], d[1], d[2])
    if (n > 0) dirs.push([d[0] / n, d[1] / n, d[2] / n])
  }
  let minDot = 1
  for (let a = 0; a < dirs.length; a++)
    for (let b = a + 1; b < dirs.length; b++) {
      const dot = dirs[a][0] * dirs[b][0] + dirs[a][1] * dirs[b][1] + dirs[a][2] * dirs[b][2]
      if (dot < minDot) minDot = dot
    }
  return (Math.acos(Math.max(-1, Math.min(1, minDot))) * 180) / Math.PI
}
