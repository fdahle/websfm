// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import {
  refractivity,
  refractionK,
  bendOfTrue,
  bendOfRecorded,
  apparentDirection,
  trueDirection,
  addRefraction,
  removeRefraction,
  refractionShiftPx,
  refractionWarps,
} from './refraction.js'

const deg = Math.PI / 180
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const norm = (a) => {
  const l = Math.hypot(...a)
  return a.map((v) => v / l)
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const angle = (a, b) => Math.acos(Math.min(1, Math.max(-1, dot(norm(a), norm(b)))))
const warp = (cameraM, groundM, up = [0, 0, 1]) => ({ up, k: refractionK(cameraM, groundM), cameraM, groundM })

// Snell's law through the same atmosphere in spherical layers, integrated numerically
// by a route that shares nothing with the module but the refractive index: the ray
// leaving the camera at nadir angle θ is stepped down along its path (Euler steps of a
// few metres, the direction turned by the gradient of n), and the straight line from
// the camera to where it meets the ground is measured. Truth for every angle.
const R_E = 6371008.8
function tracedRay(H, h, theta) {
  // 2D: Earth's centre at the origin, the camera at (0, R + H), down = (0, −1).
  let x = 0,
    y = R_E + H
  let dx = Math.sin(theta),
    dy = -Math.cos(theta)
  const ds = 2
  const n = (r) => 1 + refractivity(r - R_E)
  for (let i = 0; i < 2e6; i++) {
    const r = Math.hypot(x, y)
    if (r <= R_E + h) break
    // d(n·t)/ds = ∇n: the direction turns toward the denser air below.
    const g = (n(r + 0.5) - n(r - 0.5)) / 1 // dn/dr
    const nr = n(r)
    const gx = (g * x) / r,
      gy = (g * y) / r
    // Remove the part of ∇n along the ray, turn by the rest.
    const along = gx * dx + gy * dy
    dx += ((gx - along * dx) / nr) * ds
    dy += ((gy - along * dy) / nr) * ds
    const l = Math.hypot(dx, dy)
    dx /= l
    dy /= l
    x += dx * ds
    y += dy * ds
  }
  const alpha = Math.atan2(x, R_E + H - y)
  return { alpha, bend: theta - alpha }
}

// A camera looking `tiltDeg` off the nadir, heading `yawDeg`: world → camera rotation
// (OpenCV axes: x right, y down, z forward), world z up.
function cameraR(tiltDeg, yawDeg = 0) {
  const t = tiltDeg * deg,
    y = yawDeg * deg
  const fwd = [Math.sin(t) * -Math.sin(y), Math.sin(t) * Math.cos(y), -Math.cos(t)]
  const side = cross(fwd, [0, 0, 1])
  const right = Math.hypot(...side) < 1e-12 ? [Math.cos(y), Math.sin(y), 0] : norm(side)
  const down = cross(fwd, right)
  return [right, down, fwd]
}
const mulRv = (R, v) => [dot(R[0], v), dot(R[1], v), dot(R[2], v)]

describe('refraction: the standard atmosphere', () => {
  it('has the refractive index of dry air for visible light at sea level', () => {
    // Edlén's formula at 550 nm, 15 °C, 1013.25 hPa: n − 1 = 2.778e-4.
    expect(refractivity(0)).toBeCloseTo(2.778e-4, 6)
    // It falls with the air's density: about a third left at 9 km.
    expect(refractivity(9000) / refractivity(0)).toBeGreaterThan(0.3)
    expect(refractivity(9000) / refractivity(0)).toBeLessThan(0.4)
  })

  it("agrees with Bertram's published K for aerial heights over sea-level ground", () => {
    // Bertram (Manual of Photogrammetry): K = 2410·H/(H² − 6H + 250) µrad, H in km.
    for (const H of [5, 6.8, 9, 12]) {
      const bertram = ((2410 * H) / (H * H - 6 * H + 250)) * 1e-6
      expect(Math.abs(refractionK(H * 1000, 0) / bertram - 1)).toBeLessThan(0.06)
    }
  })

  it('is nothing for a camera on or below the ground and grows with the height above it', () => {
    expect(refractionK(100, 100)).toBe(0)
    expect(refractionK(50, 100)).toBe(0)
    expect(refractionK(400, 100)).toBeLessThan(refractionK(1100, 100))
    expect(refractionK(1100, 100)).toBeLessThan(refractionK(7100, 100))
  })
})

describe('refraction: the bend of a ray', () => {
  it("matches Snell's law traced through spherical layers, from the vertical to near the horizon", () => {
    for (const [H, h] of [
      [6800, 200],
      [3000, 1000],
    ]) {
      const w = warp(H, h)
      for (const thDeg of [10, 45, 70, 80, 84, 87]) {
        const ray = tracedRay(H, h, thDeg * deg)
        expect(Math.abs(bendOfRecorded(w, thDeg * deg) / ray.bend - 1)).toBeLessThan(0.01)
        expect(Math.abs(bendOfTrue(w, ray.alpha) / ray.bend - 1)).toBeLessThan(0.01)
      }
    }
  }, 60_000)

  it('is K·tan α near the vertical, where flat layers hold', () => {
    const w = warp(6800, 200)
    for (const a of [5, 20, 40, 60]) expect(bendOfTrue(w, a * deg) / (w.k * Math.tan(a * deg))).toBeCloseTo(1, 2)
  })

  it('bends each ray in its vertical plane, away from the nadir', () => {
    // A camera looking down and to one side; every ray below the horizon.
    const w = warp(6000, 0, norm([0.1, -0.3, -0.9]))
    for (const d of [
      [0.1, 0.2, 1],
      [-0.6, 0.4, 1],
      [1.2, -0.9, 1],
    ]) {
      const a = Math.acos(-dot(norm(d), w.up))
      const r = apparentDirection(d, w)
      expect(Math.abs(dot(cross(norm(d), r), w.up) / Math.sin(angle(d, r)))).toBeLessThan(1e-6)
      expect(Math.acos(-dot(r, w.up)) - a).toBeCloseTo(bendOfTrue(w, a), 10)
      expect(Math.acos(-dot(r, w.up))).toBeGreaterThan(a)
    }
  })

  it('is the classical K·(r + r³/f²) outward from the centre of a vertical photo', () => {
    const K = { fx: 6000, fy: 6000, cx: 4000, cy: 4000 }
    const w = warp(7000, 0, [0, 0, -1]) // the camera looks straight down
    for (const r of [500, 1500, 3000, 4000]) {
      const p = addRefraction(K.cx + r * 0.6, K.cy + r * 0.8, K, w)
      const dr = Math.hypot(p.x - K.cx, p.y - K.cy) - r
      expect(dr / (w.k * (r + (r * r * r) / (K.fx * K.fx)))).toBeCloseTo(1, 2)
      // Radial, outward.
      expect(Math.abs((p.x - K.cx) * 0.8 - (p.y - K.cy) * 0.6)).toBeLessThan(1e-6)
    }
  })

  it("gives an oblique photo the bend of each ray's angle from the vertical, not of its distance from the centre", () => {
    const K = { fx: 5000, fy: 5000, cx: 3000, cy: 2000 }
    const tilted = cameraR(45)
    const w = warp(6000, 0, mulRv(tilted, [0, 0, 1]))
    // The nadir pixel (straight down) does not move; the frame centre (45°) does.
    const nadir = mulRv(tilted, [0, 0, -1])
    const nu = K.fx * (nadir[0] / nadir[2]) + K.cx,
      nv = K.fy * (nadir[1] / nadir[2]) + K.cy
    const pn = addRefraction(nu, nv, K, w)
    expect(Math.hypot(pn.x - nu, pn.y - nv)).toBeLessThan(1e-6)
    const pc = addRefraction(K.cx, K.cy, K, w)
    expect(Math.hypot(pc.x - K.cx, pc.y - K.cy) / K.fx).toBeCloseTo(bendOfTrue(w, 45 * deg), 8)
    // Of the top and bottom edges, the one whose rays lie farther from the vertical bends more.
    const top = addRefraction(K.cx, 0, K, w),
      bottom = addRefraction(K.cx, 2 * K.cy, K, w)
    const sTop = Math.hypot(top.x - K.cx, top.y),
      sBottom = Math.hypot(bottom.x - K.cx, bottom.y - 2 * K.cy)
    const aTop = Math.acos(-dot(norm([0, -K.cy / K.fy, 1]), w.up)),
      aBottom = Math.acos(-dot(norm([0, K.cy / K.fy, 1]), w.up))
    expect(Math.sign(sTop - sBottom)).toBe(Math.sign(aTop - aBottom))
  })

  it('is the same for a camera turned about the vertical', () => {
    const K = { fx: 4000, fy: 4000, cx: 2000, cy: 1500 }
    const shifts = [0, 70, 200].map((yaw) =>
      refractionShiftPx(warp(5000, 0, mulRv(cameraR(50, yaw), [0, 0, 1])), K, 4000, 3000),
    )
    expect(shifts[1]).toBeCloseTo(shifts[0], 9)
    expect(shifts[2]).toBeCloseTo(shifts[0], 9)
  })

  it('goes both ways exactly, with the horizon and the sky in the frame', () => {
    const K = { fx: 3000, fy: 3000, cx: 3000, cy: 2000 }
    // A low oblique: the frame centre 75° from the vertical, the top rows above the horizon.
    const w = warp(6800, 200, mulRv(cameraR(75), [0, 0, 1]))
    let worst = 0
    for (let u = 0; u <= 6000; u += 300)
      for (let v = 0; v <= 4000; v += 200) {
        const p = addRefraction(u, v, K, w)
        expect(Number.isFinite(p.x)).toBe(true)
        const q = removeRefraction(p.x, p.y, K, w)
        worst = Math.max(worst, Math.hypot(q.x - u, q.y - v))
      }
    expect(worst).toBeLessThan(1e-6)
    // Past the ray that grazes the ground a ray keeps that ray's bend: finite, continuous.
    const d = [Math.sin(95 * deg), 0, -Math.cos(95 * deg)]
    const e = trueDirection(apparentDirection(d, warp(6800, 200)), warp(6800, 200))
    expect(Math.hypot(d[0] - e[0], d[1] - e[1], d[2] - e[2])).toBeLessThan(1e-12)
    expect(bendOfTrue(warp(6800, 200), 95 * deg)).toBeCloseTo(bendOfTrue(warp(6800, 200), 89.99 * deg), 12)
  })
})

describe('refraction: each camera of a placed model', () => {
  // A model whose frame is the survey frame scaled by 1/100 and turned 30° about z.
  const c = Math.cos(30 * deg),
    s = Math.sin(30 * deg)
  const F = [
    [c, -s, 0],
    [s, c, 0],
    [0, 0, 1],
  ]
  const fit = { scale: 100, R: F, t: [0, 0, 0] }
  const K = { fx: 7000, fy: 7000, cx: 5000, cy: 5000 }
  // A camera at survey (0, 0, Hs): its centre in the model is Fᵀ·(S/100).
  const camAt = (Hs, R) => {
    const Cm = [0, 1, 2].map((j) => (F[2][j] * Hs) / 100)
    return { R, t: mulRv(R, Cm).map((v) => -v), K }
  }
  // Survey-frame rotation → model-frame rotation: R_model = R_survey · F.
  const inModel = (Rs) => Rs.map((row) => [0, 1, 2].map((j) => row[0] * F[0][j] + row[1] * F[1][j] + row[2] * F[2][j]))

  it('reads the vertical and the heights from the survey frame', () => {
    const Rs = cameraR(35, 10)
    const warps = refractionWarps({
      cameras: new Map([['a', camAt(6800, inModel(Rs))]]),
      fit,
      groundHeights: new Map([['a', 200]]),
      earthRadius: 6.371e6,
    })
    const w = warps.get('a')
    expect(w.k).toBeCloseTo(refractionK(6800, 200), 12)
    expect(w.cameraM).toBeCloseTo(6800, 6)
    expect(w.groundM).toBe(200)
    // The vertical in the camera frame is the survey's up seen by the camera.
    const want = mulRv(Rs, [0, 0, 1])
    for (let i = 0; i < 3; i++) expect(w.up[i]).toBeCloseTo(want[i], 9)
  })

  it('leaves a drone photo as it is and reads feet as feet', () => {
    const Rs = cameraR(0)
    const warps = refractionWarps({
      cameras: new Map([
        ['drone', camAt(120, inModel(Rs))],
        ['plane', camAt(7000 / 0.3048, inModel(Rs))],
      ]),
      fit,
      groundHeights: new Map([
        ['drone', 20],
        ['plane', 0],
      ]),
      earthRadius: 6.371e6 / 0.3048,
      metresPerUnit: 0.3048,
      minShiftPx: 0.05,
    })
    expect(warps.has('drone')).toBe(false)
    expect(warps.get('plane').cameraM).toBeCloseTo(7000, 3)
    expect(warps.get('plane').k).toBeCloseTo(refractionK(7000, 0), 12)
  })
})
