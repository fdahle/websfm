// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import initRecon from '../../wasm/reconstruction/reconstruction.js'
import { cameraCentre, crossRays, placeAlongRay, placeFromPartners, rotationAngleDeg } from './relativePlacement.js'
import { mulberry32 } from './syntheticScene.testutil.js'

// recoverPose runs in the reconstruction WASM: load it from disk (no fetch in Node).
beforeAll(async () => {
  await initRecon({
    module_or_path: await readFile(
      fileURLToPath(new URL('../../wasm/reconstruction/reconstruction_bg.wasm', import.meta.url)),
    ),
  })
})

const K = { fx: 1500, fy: 1500, cx: 1000, cy: 1000 }
// A nadir camera at centre C (x, y, height z), turned by yaw (deg) about the vertical:
// camera x along the yawed x axis, camera z looking down.
function nadir([x, y, z], yawDeg = 0, tiltDeg = 0) {
  const a = (yawDeg * Math.PI) / 180,
    b = (tiltDeg * Math.PI) / 180
  // Rows: the camera axes in world coordinates (x right, y down the image, z down).
  const R0 = [
    [Math.cos(a), Math.sin(a), 0],
    [Math.sin(a), -Math.cos(a), 0],
    [0, 0, -1],
  ]
  const Rt = [
    [1, 0, 0],
    [0, Math.cos(b), -Math.sin(b)],
    [0, Math.sin(b), Math.cos(b)],
  ]
  const R = Rt.map((r) => [0, 1, 2].map((j) => r[0] * R0[0][j] + r[1] * R0[1][j] + r[2] * R0[2][j]))
  const t = R.map((r) => -(r[0] * x + r[1] * y + r[2] * z))
  return { R, t, K }
}
function project(cam, P) {
  const c = cam.R.map((r, i) => r[0] * P[0] + r[1] * P[1] + r[2] * P[2] + cam.t[i])
  if (c[2] <= 0) return null
  const u = K.fx * (c[0] / c[2]) + K.cx,
    v = K.fy * (c[1] / c[2]) + K.cy
  return u >= 0 && v >= 0 && u < 2000 && v < 2000 ? { x: u, y: v } : null
}
// Nearly flat ground with a little relief, the case where a pair's essential matrix has a
// planar twin; 0.3 px noise on the matches.
function matches(camA, camB, seed) {
  const rnd = mulberry32(seed)
  const reg = [],
    neu = []
  for (let i = 0; i < 4000; i++) {
    const P = [(rnd() - 0.5) * 3000, (rnd() - 0.5) * 3000, 15 * Math.sin(i) + 5 * rnd()]
    const a = project(camA, P),
      b = project(camB, P)
    if (!a || !b) continue
    const n = () => (rnd() - 0.5) * 0.6
    reg.push({ x: a.x + n(), y: a.y + n() })
    neu.push({ x: b.x + n(), y: b.y + n() })
  }
  return { reg, neu }
}

describe('crossRays', () => {
  it('finds where two rays cross and how wide', () => {
    const r = crossRays([
      { C: [0, 0, 0], d: [1, 0, 0] },
      { C: [5, -5, 0], d: [0, 1, 0] },
    ])
    expect(r.X.map((v) => +v.toFixed(9))).toEqual([5, 0, 0])
    expect(r.maxAngleDeg).toBeCloseTo(90, 6)
    expect(r.along).toEqual([5, 5])
  })
})

describe('placeFromPartners', () => {
  // Strip end: the new photo N follows A in its strip and overlaps B of the next strip.
  const A = nadir([0, 0, 3000], 0, 0.8)
  const B = nadir([300, 1200, 3010], 0, -0.5)
  const N = nadir([900, 150, 2990], 1.5, 0.4)
  const partner = (cam, seed) => {
    const m = matches(cam, N, seed)
    return { cam, ptsReg: m.reg, ptsNew: m.neu }
  }

  it('places a photo from two partners in different strips, rotation and position', async () => {
    const r = await placeFromPartners([partner(A, 1), partner(B, 2)], K)
    expect(r.ok, r.reason).toBe(true)
    expect(rotationAngleDeg(r.R, N.R)).toBeLessThan(0.2)
    const c = cameraCentre(r),
      truth = cameraCentre(N)
    expect(Math.hypot(c[0] - truth[0], c[1] - truth[1], c[2] - truth[2])).toBeLessThan(15)
    expect(r.partners).toBe(2)
  })

  // Rays along one line leave the position along it open, whether they point the same way
  // (both partners behind the photo) or at each other (one behind, one ahead).
  it.each([
    ['behind it', -900],
    ['on both its sides', 1800],
  ])('refuses partners on one line with the photo, %s', async (_, x) => {
    const A1 = nadir([0, 0, 3000], 0, 0.3)
    const A2 = nadir([x, 0, 3000], 0.5, 0.2)
    const Nline = nadir([900, 0, 3000], 0, 0)
    const p = (cam, seed) => {
      const m = matches(cam, Nline, seed)
      return { cam, ptsReg: m.reg, ptsNew: m.neu }
    }
    const r = await placeFromPartners([p(A1, 3), p(A2, 4)], K)
    expect(r.ok).toBe(false)
    expect(r.reason).toMatch(/rays cross at/)
  })

  it('needs two partners', async () => {
    const r = await placeFromPartners([partner(A, 5)], K)
    expect(r).toMatchObject({ ok: false })
    expect(r.reason).toMatch(/2 are needed/)
  })
})

describe('placement from one partner and anchors', () => {
  const A = nadir([0, 0, 3000], 0, 0.8)
  const N = nadir([900, 150, 2990], 1.5, 0.4)
  // Anchors: ground points the new photo sees, with their model coordinates.
  const anchorsOf = (cam, pts) => pts.map((X) => ({ X, ...project(cam, X) })).filter((a) => Number.isFinite(a.x))
  const ground = [
    [700, 100, 10],
    [1100, -200, 5],
    [900, 500, 20],
    [600, -400, 0],
  ]

  it('fixes the distance along the ray from three or more agreeing anchors', () => {
    const C = cameraCentre(A),
      Cn = cameraCentre(N)
    const d = Cn.map((v, i) => v - C[i])
    const n = Math.hypot(...d)
    const r = placeAlongRay([{ R: N.R, C, d: d.map((v) => v / n) }], anchorsOf(N, ground), K)
    const c = cameraCentre(r)
    expect(Math.hypot(c[0] - Cn[0], c[1] - Cn[1], c[2] - Cn[2])).toBeLessThan(0.5)
    expect(r.inliers).toBe(4)
  })

  it('places a photo with one partner when anchors fix the scale, and not without them', async () => {
    const m = matches(A, N, 7)
    const partners = [{ cam: A, ptsReg: m.reg, ptsNew: m.neu }]
    const r = await placeFromPartners(partners, K, {}, anchorsOf(N, ground))
    expect(r.ok, r.reason).toBe(true)
    const c = cameraCentre(r),
      truth = cameraCentre(N)
    expect(Math.hypot(c[0] - truth[0], c[1] - truth[1], c[2] - truth[2])).toBeLessThan(15)
    expect((await placeFromPartners(partners, K, {}, [])).ok).toBe(false)
  })
})
