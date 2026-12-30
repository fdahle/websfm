// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { chooseLayout, detectScanFiducials, paddedCrop, symmetryAt } from './fiducialAuto.js'
import { syntheticFilmScan, syntheticReader } from './syntheticFilm.testutil.js'

const err = (m, p) => Math.hypot(m.x - p[0], m.y - p[1])

describe('symmetryAt', () => {
  it('scores a ring with a cross high, and an edge or a stroke low', () => {
    const s = 41,
      h = 20
    const img = (f) => {
      const d = new Float32Array(s * s)
      for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) d[y * s + x] = f(x - h, y - h)
      return { data: d, width: s, height: s }
    }
    const ring = img((u, v) => (Math.abs(Math.hypot(u, v) - 9) < 1.5 || Math.abs(u) < 1 || Math.abs(v) < 1 ? 200 : 20))
    const edge = img((u) => (u < 0 ? 20 : 200))
    const line = img((u) => (Math.abs(u) < 1.5 ? 200 : 20)) // symmetric under a half turn only
    const digit = img((u, v) =>
      (v < -5 && v > -8 && u > -6 && u < 6) || (u > -6 && u < -3 && v < 0 && v > -8) ? 200 : 20,
    )
    expect(symmetryAt(ring, h, h, h).q).toBeGreaterThan(0.9)
    expect(symmetryAt(edge, h, h, h).q).toBeLessThan(0)
    expect(symmetryAt(line, h, h, h).s180).toBeGreaterThan(0.9)
    expect(symmetryAt(line, h, h, h).q).toBeLessThan(0.2)
    expect(symmetryAt(digit, h, h, h).q).toBeLessThan(0.3)
  })
})

describe('paddedCrop', () => {
  it('returns the window asked for, repeating edge pixels a clamping crop leaves out', () => {
    const W = 5,
      data = Float32Array.from({ length: 25 }, (_, i) => i)
    // A crop that keeps its window inside the image and reports where (cropGray).
    const crop = (x0, y0, w, h) => {
      const x = Math.max(0, Math.min(W - w, x0)),
        y = Math.max(0, Math.min(W - h, y0))
      const d = new Float32Array(w * h)
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) d[j * w + i] = data[(y + j) * W + x + i]
      return { data: d, width: w, height: h, originX: x, originY: y }
    }
    const c = paddedCrop(crop, -1, -1, 3, 3)
    expect([...c.data]).toEqual([0, 0, 1, 0, 0, 1, 5, 5, 6])
  })
})

describe('detectScanFiducials', () => {
  it('finds the eight marks of a film scan, not the data strip beside them', () => {
    const { gray, marks } = syntheticFilmScan({ seed: 3, W: 2000, H: 1940 })
    const r = detectScanFiducials(syntheticReader(gray, 512), { positions: 'corners+sides' })
    expect(Object.keys(r.marks).sort()).toEqual(Object.keys(marks).sort())
    for (const [slot, p] of Object.entries(marks)) expect(err(r.marks[slot], p), slot).toBeLessThan(1.5)
  })

  it('still finds them on a scan shifted and turned on the platen', () => {
    const { gray, marks } = syntheticFilmScan({ seed: 4, W: 2000, H: 1940, shift: [-40, 30], rotDeg: 0.6 })
    const r = detectScanFiducials(syntheticReader(gray, 512), { positions: 'corners+sides' })
    for (const [slot, p] of Object.entries(marks)) expect(err(r.marks[slot], p), slot).toBeLessThan(1.5)
  })

  it('looks for the slots asked for only', () => {
    const { gray } = syntheticFilmScan({ seed: 5, W: 2000, H: 1940 })
    const r = detectScanFiducials(syntheticReader(gray, 512), { positions: 'corners' })
    expect(Object.keys(r.marks).sort()).toEqual(['corner-bl', 'corner-br', 'corner-tl', 'corner-tr'])
    expect(r.requested).toBe(4)
  })
})

describe('chooseLayout', () => {
  const m = (x, y, q = 0.9) => ({ x, y, q })
  it('keeps the pairs that share a centre, not a stronger pair elsewhere', () => {
    const checked = {
      'corner-tl': [m(100, 100), m(400, 300, 0.99)],
      'corner-br': [m(9900, 9900), m(9000, 9400, 0.99)],
      'corner-tr': [m(9900, 100)],
      'corner-bl': [m(100, 9900)],
    }
    const r = chooseLayout(checked, 10000)
    expect(r.marks['corner-tl']).toEqual(checked['corner-tl'][0])
    expect(r.marks['corner-br']).toEqual(checked['corner-br'][0])
    expect(r.centre).toEqual({ x: 5000, y: 5000 })
  })

  it('drops a corner pair whose diagonal is not as long as the other', () => {
    const checked = {
      'corner-tl': [m(100, 100)],
      'corner-br': [m(9900, 9900)],
      'corner-tr': [m(9000, 1000, 0.6)], // same centre, but a shorter diagonal
      'corner-bl': [m(1000, 9000, 0.6)],
    }
    const r = chooseLayout(checked, 10000)
    expect(Object.keys(r.marks).sort()).toEqual(['corner-br', 'corner-tl'])
  })
})
