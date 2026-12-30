// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { gridToLocal, localToGrid, buildMetricFrame, precisionToLocal, NON_CONFORMAL_LIMIT } from './localFrame.js'
import { fitGeoreference, fitSimilarity, applySimilarity, frameFromSimilarity } from './georef.js'
import { geodeticToEcef } from './tiles3d.js'
import { ensureProjection, transform } from '../crs.js'

const rng = (seed) => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32
const rms = (pairs, sim) =>
  Math.sqrt(
    pairs.reduce((s, { src, dst }) => {
      const p = applySimilarity(sim, src)
      return s + (p[0] - dst[0]) ** 2 + (p[1] - dst[1]) ** 2 + (p[2] - dst[2]) ** 2
    }, 0) / pairs.length,
  )

// Error-free control on a real polar block: geodetic points → true Cartesian
// (ECEF, then an arbitrary similarity = the "SfM" frame) and → EPSG:3031 grid +
// ellipsoidal height (the surveyed coordinates). Any fit residual is model error.
async function polarBlock({ lat, extentM, reliefM, n = 40, seed = 3 }) {
  await ensureProjection('EPSG:3031')
  const r = rng(seed),
    dLat = extentM / 111000,
    dLon = extentM / (111000 * Math.cos((lat * Math.PI) / 180))
  const c = 0.3,
    s = Math.sin(0.4),
    co = Math.cos(0.4)
  return Array.from({ length: n }, () => {
    const la = lat + (r() - 0.5) * dLat,
      lo = 40 + (r() - 0.5) * dLon,
      h = 200 + r() * reliefM
    const e = geodeticToEcef(lo, la, h)
    const src = [c * (co * e[0] - s * e[1]) + 5, c * (s * e[0] + co * e[1]) - 7, c * e[2] + 11]
    const [x, y] = transform([lo, la], 'EPSG:4326', 'EPSG:3031')
    return { src, dst: [x, y, h] }
  })
}
const toLonLat = (xy) => transform(xy, 'EPSG:3031', 'EPSG:4326')

describe('local metric frame', () => {
  it('grid ↔ local are exact inverses', () => {
    const f = { e0: 1e6, n0: -2e6, k: 0.98, R: 6.36e6 }
    for (const p of [
      [1e6, -2e6, 0],
      [1.004e6, -1.997e6, 812.5],
    ]) {
      const back = localToGrid(gridToLocal(p, f), f)
      p.forEach((v, i) => expect(back[i]).toBeCloseTo(v, 6))
    }
  })

  it('measures the EPSG:3031 point scale factor', async () => {
    await ensureProjection('EPSG:3031')
    const [x, y] = transform([0, -80], 'EPSG:4326', 'EPSG:3031')
    expect(buildMetricFrame(toLonLat, x, y).k).toBeCloseTo(0.98021, 4)
    expect(buildMetricFrame(toLonLat, 0, 0).k).toBeCloseTo(0.97277, 4) // the pole
  })

  it('tells a non-conformal CRS from a conformal one', async () => {
    await ensureProjection('EPSG:3031')
    await ensureProjection('EPSG:3857')
    const [x, y] = transform([0, -80], 'EPSG:4326', 'EPSG:3031')
    expect(buildMetricFrame(toLonLat, x, y).anisotropy).toBeLessThan(NON_CONFORMAL_LIMIT / 100)
    // Web Mercator on the ellipsoid: east and north scale differ by ~0.67 % at the equator.
    const merc = (xy) => transform(xy, 'EPSG:3857', 'EPSG:4326')
    const [mx, my] = transform([10, 0], 'EPSG:4326', 'EPSG:3857')
    expect(buildMetricFrame(merc, mx, my).anisotropy).toBeGreaterThan(0.005)
  })

  it('scales a precision matrix into the frame (σ_ground = σ_grid / k)', () => {
    const P = precisionToLocal(
      [
        [1, 0, 0],
        [0, 4, 0],
        [0, 0, 9],
      ],
      { k: 0.5 },
    )
    expect(P).toEqual([
      [0.25, 0, 0],
      [0, 1, 0],
      [0, 0, 9],
    ])
  })

  for (const site of [
    { lat: -80, extentM: 6000, reliefM: 400 },
    { lat: -85, extentM: 10000, reliefM: 1000 },
  ]) {
    it(`fits error-free polar control to centimetres (${site.lat}°, ${site.extentM / 1000} km)`, async () => {
      const pairs = await polarBlock(site)
      const cx = pairs.reduce((s, p) => s + p.dst[0], 0) / pairs.length
      const cy = pairs.reduce((s, p) => s + p.dst[1], 0) / pairs.length
      const local = buildMetricFrame(toLonLat, cx, cy)
      const fit = fitGeoreference(pairs, local)
      expect(rms(pairs, fit)).toBeLessThan(0.01)
      // The grid fit this replaces leaves metres of pure model error.
      expect(rms(pairs, fitSimilarity(pairs))).toBeGreaterThan(1)
      // The product frame inverts it exactly.
      const frame = frameFromSimilarity(fit, 'EPSG:3031')
      const back = frame.toSfm(frame.fromSfm(pairs[0].src))
      back.forEach((v, i) => expect(v).toBeCloseTo(pairs[0].src[i], 6))
    })
  }

  // A large block in UTM, off the central meridian: every point's true position from
  // ECEF. A Cartesian frame keeps every distance; the closed form alone stretches with
  // the cube of the distance (1 m at 50 km).
  const utm = (xy) => transform(xy, 'EPSG:32627', 'EPSG:4326')
  async function utmBlock(radiusM, heights) {
    await ensureProjection('EPSG:32627')
    const e0 = 616800,
      n0 = 7060000,
      pts = []
    for (let a = -1; a <= 1; a += 0.25)
      for (let b = -1; b <= 1; b += 0.25) {
        const g = [e0 + a * radiusM, n0 + b * radiusM, heights[pts.length % heights.length]]
        const [lo, la] = utm(g)
        pts.push({ g, X: geodeticToEcef(lo, la, g[2]) })
      }
    return { e0, n0, pts }
  }
  const worstDistanceError = (pts, f) => {
    const L = pts.map((p) => gridToLocal(p.g, f))
    let worst = 0
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++) {
        const a = pts[i].X,
          b = pts[j].X
        const dT = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
        const dL = Math.hypot(L[i][0] - L[j][0], L[i][1] - L[j][1], L[i][2] - L[j][2])
        worst = Math.max(worst, Math.abs(dT - dL))
      }
    return worst
  }

  for (const radiusM of [5000, 50000, 120000]) {
    it(`is Cartesian to the millimetre over ±${radiusM / 1000} km (UTM, heights to 7 km)`, async () => {
      const { e0, n0, pts } = await utmBlock(radiusM, [0, 900, 6800])
      const f = buildMetricFrame(utm, e0, n0, { radius: radiusM })
      expect(f.fit).toBeTruthy()
      expect(worstDistanceError(pts, f)).toBeLessThan(0.001)
      for (const p of pts) {
        const back = localToGrid(gridToLocal(p.g, f), f)
        p.g.forEach((v, i) => expect(Math.abs(back[i] - v)).toBeLessThan(1e-6))
      }
      if (radiusM >= 50000) expect(worstDistanceError(pts, buildMetricFrame(utm, e0, n0))).toBeGreaterThan(0.5)
    })
  }

  it('keeps a frame without a fit (no extent, or saved before) as it was', async () => {
    await ensureProjection('EPSG:32627')
    const f = buildMetricFrame(utm, 616800, 7060000)
    expect(f.fit).toBeUndefined()
    // The second-order term's imaginary part is ~1e-9: it must not cancel to zero.
    const g = [621800, 7060001, 500]
    const back = localToGrid(gridToLocal(g, f), f)
    g.forEach((v, i) => expect(Math.abs(back[i] - v)).toBeLessThan(1e-8))
  })

  it('fits error-free control over a 100 km film block to centimetres', async () => {
    const { e0, n0, pts } = await utmBlock(50000, [0, 400, 900])
    const c = 0.01,
      s = Math.sin(0.7),
      co = Math.cos(0.7)
    const pairs = pts.map(({ g, X }) => ({
      src: [c * (co * X[0] - s * X[1]) + 3, c * (s * X[0] + co * X[1]) - 2, c * X[2] + 1],
      dst: g,
    }))
    const fit = fitGeoreference(pairs, buildMetricFrame(utm, e0, n0, { radius: 50000 }))
    expect(rms(pairs, fit)).toBeLessThan(0.01)
    // The closed form alone leaves decimetres of model error at this size.
    expect(rms(pairs, fitGeoreference(pairs, buildMetricFrame(utm, e0, n0)))).toBeGreaterThan(0.1)
  })
})
