// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Look through a photo's camera (Viewer3D.vue ▸ double-click a camera): where the 3D
// view's camera goes, and where on screen the photo lies over the model. Pure.
//
// A registered camera is R (world → camera rows: x right, y down, z forward), t, and
// K { fx, fy, cx, cy } in pixels of the photo, w × h. The view stands at the camera's
// centre and looks along its axis, its up the photo's "up" (−y). The view's vertical
// field of view stays as it is when the whole photo fits in it; a photo wider or
// taller than the view gets a wider field, with a little room round it. The photo is
// then a box on screen with the principal point at the view's centre. Lens distortion
// is not taken out: near the photo's edges the model and the photo may part a little.

const MARGIN = 1.04

// → { position, target, up, fov (degrees), box: { left, top, width, height } in CSS px }.
// `depth`: how far ahead the orbit centre goes, in model units.
export function lookThroughView({ R, t, K }, w, h, view, { fov = 60, depth = 1 } = {}) {
  const C = [0, 1, 2].map((k) => -(R[0][k] * t[0] + R[1][k] * t[1] + R[2][k] * t[2]))
  const z = R[2]
  const up = [-R[1][0], -R[1][1], -R[1][2]]
  // How far the photo reaches from its principal point, as tangents of the angle.
  const tanUp = K.cy / K.fy,
    tanDown = (h - K.cy) / K.fy
  const tanLeft = K.cx / K.fx,
    tanRight = (w - K.cx) / K.fx
  const aspect = view.width / view.height
  // The view's half-height tangent the photo needs: its taller half, or its wider half
  // over the view's aspect.
  const need = Math.max(tanUp, tanDown, Math.max(tanLeft, tanRight) / aspect) * MARGIN
  const tanHalf = Math.max(Math.tan(((fov / 2) * Math.PI) / 180), need)
  const outFov = (2 * Math.atan(tanHalf) * 180) / Math.PI
  // Screen pixels per unit of tangent.
  const f = view.height / 2 / tanHalf
  const box = {
    left: view.width / 2 - f * tanLeft,
    top: view.height / 2 - f * tanUp,
    width: f * (tanLeft + tanRight),
    height: f * (tanUp + tanDown),
  }
  return {
    position: C,
    target: [C[0] + z[0] * depth, C[1] + z[1] * depth, C[2] + z[2] * depth],
    up,
    fov: outFov,
    box,
  }
}
