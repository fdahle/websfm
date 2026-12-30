// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A camera move of the 3D view (Viewer3D.vue: the view presets, Reset View, a saved
// view, a double-click's new orbit centre, looking through a photo's camera) glides
// instead of jumping, so the eye keeps track of where it went. Pure: plain [x, y, z]
// arrays in and out, so the path is tested.
//
// The camera swings about the target rather than travelling in a straight line: a
// straight line from the top view to the bottom one would pass through the model.
// The direction from the target turns along the great circle (a half turn goes over
// the side the camera's up points to), the distance changes by the same factor each
// step (a long zoom does not rush its last part), the target and the up blend.

export const CAMERA_MOVE_MS = 550

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const len = (a) => Math.sqrt(dot(a, a))
const lerp = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
const norm = (a) => {
  const l = len(a)
  return l > 0 ? scale(a, 1 / l) : [0, 0, 0]
}

export function easeInOutCubic(k) {
  return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2
}

// The unit vector a fraction k of the way from unit a to unit b along the great
// circle. Opposite vectors have no one circle: the turn goes through `via` (any
// vector not along a), as a half turn about the axis a × via.
export function slerpDir(a, b, k, via = [0, 0, 1]) {
  const c = Math.max(-1, Math.min(1, dot(a, b)))
  const angle = Math.acos(c)
  if (angle < 1e-6) return [...b]
  let ortho
  if (Math.PI - angle < 1e-4) {
    // The part of `via` square to a; another axis when via lies along a.
    let v = sub(via, scale(a, dot(via, a)))
    if (len(v) < 1e-6) v = sub([1, 0, 0], scale(a, a[0]))
    if (len(v) < 1e-6) v = sub([0, 1, 0], scale(a, a[1]))
    ortho = norm(v)
  } else {
    ortho = norm(sub(b, scale(a, c)))
  }
  const t = angle * k
  return add(scale(a, Math.cos(t)), scale(ortho, Math.sin(t)))
}

// The camera a fraction k (0…1, already eased) of the way from `from` to `to`, each
// { position, target, up }.
export function cameraMoveAt(from, to, k) {
  if (k <= 0) return { position: [...from.position], target: [...from.target], up: [...from.up] }
  if (k >= 1) return { position: [...to.position], target: [...to.target], up: [...to.up] }
  const target = lerp(from.target, to.target, k)
  const o0 = sub(from.position, from.target)
  const o1 = sub(to.position, to.target)
  const d0 = len(o0),
    d1 = len(o1)
  const dist = d0 > 0 && d1 > 0 ? d0 * Math.pow(d1 / d0, k) : d0 + (d1 - d0) * k
  const dir = d0 > 0 && d1 > 0 ? slerpDir(norm(o0), norm(o1), k, from.up) : norm(lerp(o0, o1, k))
  let up = norm(lerp(from.up, to.up, k))
  // Ups that cancel halfway (a preset that turns the view upside down): turn the up
  // the way the camera turns instead.
  if (len(lerp(from.up, to.up, k)) < 1e-3) up = slerpDir(norm(from.up), norm(to.up), k, dir)
  return { position: add(target, scale(dir, dist)), target, up }
}
