// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { sectionCloud, sectionBounds, defaultSectionLine, sectionToCsv, sectionToDxf } from './cloudSection.js'
import { makeFrame, frameFromScaledLocal } from './projection.js'

function flatCloud(points, withColor = true) {
  const pos = new Float64Array(points.length * 3)
  const col = withColor ? new Uint8Array(points.length * 3) : null
  points.forEach(([x, y, z], i) => {
    pos[3 * i] = x
    pos[3 * i + 1] = y
    pos[3 * i + 2] = z
    if (col) col[3 * i] = i % 256
  })
  return { count: points.length, pos, col }
}

// Plane z = 0.5·x on a 1-unit lattice, x ∈ [0, 20], y ∈ [-5, 5], shuffled.
function planeCloud() {
  const pts = []
  for (let x = 0; x <= 20; x++) for (let y = -5; y <= 5; y++) pts.push([x + 1000, y + 2000, 0.5 * x])
  for (let i = pts.length - 1; i > 0; i--) {
    const j = (i * 7919) % (i + 1)
    ;[pts[i], pts[j]] = [pts[j], pts[i]]
  }
  return flatCloud(pts)
}

describe('sectionCloud', () => {
  it('slices along x: station = x − ax, z on the plane, sorted by station', () => {
    const cloud = planeCloud()
    const logs = []
    const s = sectionCloud(cloud, { a: [1002, 2000], b: [1015, 2000], thickness: 0.5 }, (m) => logs.push(m))
    expect(s.length).toBeCloseTo(13)
    expect(s.cloud.count).toBe(14) // x = 1002 … 1015, y = 2000 only
    for (let k = 0; k < s.cloud.count; k++) {
      const x = s.cloud.pos[3 * k]
      expect(s.profile.station[k]).toBeCloseTo(x - 1002, 9)
      expect(s.profile.z[k]).toBeCloseTo(0.5 * (x - 1000), 9)
      expect(s.profile.offset[k]).toBeCloseTo(0, 9)
      if (k) expect(s.profile.station[k]).toBeGreaterThanOrEqual(s.profile.station[k - 1])
    }
    expect(s.cloud.pos).toBeInstanceOf(Float64Array)
    expect(s.cloud.col).toBeInstanceOf(Uint8Array)
    expect(logs[0]).toMatch(/Section: 14 of 231 points/)
  })

  it('keeps colours aligned with the reordered points', () => {
    const cloud = planeCloud()
    const s = sectionCloud(cloud, { a: [1000, 2000], b: [1020, 2000], thickness: 0.5 })
    for (let k = 0; k < s.cloud.count; k++) {
      const x = s.cloud.pos[3 * k],
        y = s.cloud.pos[3 * k + 1]
      let src = -1
      for (let i = 0; i < cloud.count; i++) if (cloud.pos[3 * i] === x && cloud.pos[3 * i + 1] === y) src = i
      expect(s.cloud.col[3 * k]).toBe(cloud.col[3 * src])
    }
  })

  it('carries normals and scalar fields with their points', () => {
    const cloud = planeCloud()
    const cls = Uint8Array.from({ length: cloud.count }, (_, i) => i % 7)
    const nrm = Float32Array.from({ length: 3 * cloud.count }, (_, j) => (j % 3 === 2 ? 1 : (j / 3) % 1))
    const s = sectionCloud(
      { ...cloud, nrm, attributes: { classification: cls } },
      { a: [1000, 2000], b: [1020, 2000], thickness: 0.5 },
    )
    expect(s.cloud.count).toBeGreaterThan(0)
    for (let k = 0; k < s.cloud.count; k++) {
      let src = -1
      for (let i = 0; i < cloud.count; i++)
        if (cloud.pos[3 * i] === s.cloud.pos[3 * k] && cloud.pos[3 * i + 1] === s.cloud.pos[3 * k + 1]) src = i
      expect(s.cloud.attributes.classification[k]).toBe(cls[src])
      expect(s.cloud.nrm[3 * k + 2]).toBe(1)
    }
  })

  it('thickness widens the slab symmetrically', () => {
    const cloud = planeCloud()
    const s = sectionCloud(cloud, { a: [1000, 2000], b: [1020, 2000], thickness: 4.2 })
    expect(s.cloud.count).toBe(21 * 5) // y offsets −2 … 2
    for (let k = 0; k < s.cloud.count; k++) expect(Math.abs(s.profile.offset[k])).toBeLessThanOrEqual(2.1)
  })

  it('offset is positive to the left of a→b', () => {
    const cloud = flatCloud([
      [0, 1, 0],
      [0, -1, 0],
      [5, 1, 0],
    ])
    const east = sectionCloud(cloud, { a: [-1, 0], b: [10, 0], thickness: 4 })
    // Heading east, +y is left.
    expect(Array.from(east.profile.offset)).toEqual([1, -1, 1])
    const west = sectionCloud(cloud, { a: [10, 0], b: [-1, 0], thickness: 4 })
    expect(Array.from(west.profile.offset)).toEqual([-1, -1, 1]) // sorted: x=5 first, then the x=0 pair in input order
    expect(Array.from(west.profile.station)).toEqual([5, 10, 10])
  })

  it('extend drops the station bound (infinite line)', () => {
    const cloud = planeCloud()
    const seg = sectionCloud(cloud, { a: [1005, 2000], b: [1010, 2000], thickness: 0.5 })
    const ext = sectionCloud(cloud, { a: [1005, 2000], b: [1010, 2000], thickness: 0.5, extend: true })
    expect(seg.cloud.count).toBe(6)
    expect(ext.cloud.count).toBe(21)
    expect(ext.profile.station[0]).toBeCloseTo(-5)
    expect(ext.profile.station[20]).toBeCloseTo(15)
  })

  it('works on a diagonal line', () => {
    const cloud = flatCloud([
      [3, 3, 7],
      [3.1, 2.9, 1],
      [1, 5, 2],
    ])
    const s = sectionCloud(cloud, { a: [0, 0], b: [10, 10], thickness: 1 })
    expect(s.cloud.count).toBe(2)
    expect(s.profile.station[0]).toBeCloseTo(3 * Math.SQRT2, 9)
    expect(Math.abs(s.profile.offset[1])).toBeCloseTo(0.1 * Math.SQRT2, 9)
  })

  it('handles empty results, uncoloured and Float32 clouds, and bad input', () => {
    const cloud = planeCloud()
    const logs = []
    const none = sectionCloud(cloud, { a: [0, 0], b: [1, 0], thickness: 1 }, (m, level) => logs.push(level))
    expect(none.cloud.count).toBe(0)
    expect(none.profile.station).toHaveLength(0)
    expect(logs).toEqual(['warn'])

    const f32 = { count: 2, pos: new Float32Array([0, 0, 1, 1, 0, 2]), col: null }
    const s = sectionCloud(f32, { a: [0, 0], b: [2, 0], thickness: 1 })
    expect(s.cloud.col).toBeNull()
    expect(s.cloud.pos).toBeInstanceOf(Float64Array)
    expect(Array.from(s.profile.z)).toEqual([1, 2])

    expect(() => sectionCloud(cloud, { a: [0, 0], b: [0, 0], thickness: 1 })).toThrow(/zero/)
    expect(() => sectionCloud(cloud, { a: [0, 0], b: [1, 0], thickness: 0 })).toThrow(/thickness/)
  })

  it('does not mutate the input cloud', () => {
    const cloud = planeCloud()
    const pos = Float64Array.from(cloud.pos),
      col = Uint8Array.from(cloud.col)
    sectionCloud(cloud, { a: [1000, 2000], b: [1020, 2000], thickness: 3 })
    expect(cloud.pos).toEqual(pos)
    expect(cloud.col).toEqual(col)
  })
})

describe('sectionToCsv', () => {
  it('writes a header and one row per point in station order', () => {
    const s = sectionCloud(planeCloud(), { a: [1000, 2000], b: [1003, 2000], thickness: 0.5 })
    const csv = sectionToCsv(s)
    const rows = csv.trimEnd().split('\n')
    expect(rows[0]).toBe('station,z,offset,x,y')
    expect(rows).toHaveLength(5)
    expect(rows[2]).toBe('1.000,0.500,0.000,1001.000,2000.000')
    expect(sectionToCsv(s, { decimals: 1 }).split('\n')[1]).toBe('0.0,0.0,0.0,1000.0,2000.0')
    expect(sectionToCsv(sectionCloud(planeCloud(), { a: [0, 0], b: [1, 0], thickness: 1 }))).toBe(
      'station,z,offset,x,y\n',
    )
  })
})

describe('sectionToDxf', () => {
  const s = sectionCloud(planeCloud(), { a: [1000, 2000], b: [1020, 2000], thickness: 0.5 })
  const entities = (text, name) => {
    const lines = text.split('\n')
    return lines.filter((l, i) => l === name && lines[i - 1].trim() === '0').length
  }
  it('writes POINT entities in (station, z) on layer SECTION', () => {
    const text = sectionToDxf(s)
    expect(entities(text, 'POINT')).toBe(21)
    expect(entities(text, 'POLYLINE')).toBe(0)
    expect(text).toContain('\nSECTION\n')
    expect(text).toContain('\n20.0\n') // last station
    expect(text).toContain('\n10.0\n') // its z
    expect(text).not.toContain('\n1020.0\n') // not world x
  })
  it('writes one polyline when asked', () => {
    const text = sectionToDxf(s, { asPolyline: true })
    expect(entities(text, 'POLYLINE')).toBe(1)
    expect(entities(text, 'VERTEX')).toBe(21)
    expect(entities(text, 'POINT')).toBe(0)
  })
})

// A model whose SfM frame has +Y up (as a photo-based model often has): the local
// frame maps SfM (x, y, z) to E = x − 10, N = −(z − 20), H = y − 30.
function yUpFrame() {
  return makeFrame({ origin: [10, 30, 20], east: [1, 0, 0], north: [0, 0, -1], up: [0, 1, 0] })
}
// The plane cloud placed in that SfM frame: frame coordinates (E, N, H) → SfM.
function inSfm(cloud, frame) {
  const pos = new Float64Array(cloud.pos.length)
  for (let i = 0; i < cloud.count; i++) {
    const p = frame.toSfm([cloud.pos[3 * i], cloud.pos[3 * i + 1], cloud.pos[3 * i + 2]])
    pos.set(p, 3 * i)
  }
  return { ...cloud, pos }
}

describe('sectionCloud in a frame', () => {
  it('cuts in frame coordinates and keeps the points in their own', () => {
    const frame = yUpFrame()
    const flat = planeCloud()
    const sfm = inSfm(flat, frame)
    const opts = { a: [1002, 2000], b: [1015, 2000], thickness: 0.5 }
    const ref = sectionCloud(flat, opts)
    const s = sectionCloud(sfm, { ...opts, frame })
    expect(s.cloud.count).toBe(ref.cloud.count)
    for (let k = 0; k < s.cloud.count; k++) {
      expect(s.profile.station[k]).toBeCloseTo(ref.profile.station[k], 9)
      expect(s.profile.z[k]).toBeCloseTo(ref.profile.z[k], 9)
      expect(s.profile.x[k]).toBeCloseTo(ref.profile.x[k], 9)
      expect(s.profile.y[k]).toBeCloseTo(ref.profile.y[k], 9)
      // The slice point is the SfM point, untouched.
      const back = frame.fromSfm([s.cloud.pos[3 * k], s.cloud.pos[3 * k + 1], s.cloud.pos[3 * k + 2]])
      expect(back[0]).toBeCloseTo(s.profile.x[k], 9)
      expect(back[2]).toBeCloseTo(s.profile.z[k], 9)
    }
    // Without the frame the same SfM cloud is cut in its own (Y-up) axes: nothing on that line.
    expect(sectionCloud(sfm, opts).cloud.count).toBe(0)
  })

  it("a non-affine frame (fromSfm alone) gives the affine path's result", () => {
    const frame = yUpFrame()
    const sfm = inSfm(planeCloud(), frame)
    // `local` marks a frame whose map is not affine: the per-point path runs.
    const viaClosure = { fromSfm: frame.fromSfm, local: { any: true } }
    const opts = { a: [1000, 1995], b: [1020, 2005], thickness: 1.2 }
    const a = sectionCloud(sfm, { ...opts, frame })
    const b = sectionCloud(sfm, { ...opts, frame: viaClosure })
    expect(b.cloud.count).toBe(a.cloud.count)
    expect(a.cloud.count).toBeGreaterThan(0)
    for (let k = 0; k < a.cloud.count; k++) expect(b.profile.station[k]).toBeCloseTo(a.profile.station[k], 9)
  })

  it("takes the line and thickness in the frame's scaled units", () => {
    const base = yUpFrame()
    const frame = frameFromScaledLocal(base, 2) // 1 model unit = 2 m
    const sfm = inSfm(planeCloud(), base)
    // x = 1002 … 1015 model units is 2004 … 2030 m; the y = 2000 row is N = 4000 m.
    const s = sectionCloud(sfm, { a: [2004, 4000], b: [2030, 4000], thickness: 1, frame })
    expect(s.cloud.count).toBe(14)
    expect(s.length).toBeCloseTo(26)
    expect(s.profile.station[13]).toBeCloseTo(26, 9)
    expect(s.profile.z[0]).toBeCloseTo(2 * 0.5 * 2, 9) // x = 1002: H = 1 model unit = 2 m
  })

  it('writes the CSV x, y in frame coordinates', () => {
    const frame = yUpFrame()
    const s = sectionCloud(inSfm(planeCloud(), frame), { a: [1002, 2000], b: [1003, 2000], thickness: 0.5, frame })
    expect(sectionToCsv(s, { decimals: 1 }).split('\n')[1]).toBe('0.0,1.0,0.0,1002.0,2000.0')
  })
})

describe('sectionBounds', () => {
  it('is the box in frame coordinates, sampled on a large cloud', () => {
    const frame = yUpFrame()
    const flat = planeCloud()
    const b = sectionBounds(inSfm(flat, frame), frame)
    expect(b.minX).toBeCloseTo(1000, 9)
    expect(b.maxX).toBeCloseTo(1020, 9)
    expect(b.minY).toBeCloseTo(1995, 9)
    expect(b.maxY).toBeCloseTo(2005, 9)
    expect(b.maxZ).toBeCloseTo(10, 9)
    const sampled = sectionBounds(flat, null, 20)
    expect(sampled.minX).toBeGreaterThanOrEqual(1000)
    expect(sampled.maxX).toBeLessThanOrEqual(1020)
    expect(sectionBounds({ count: 0, pos: new Float64Array(0) })).toBeNull()
  })
})

describe('defaultSectionLine', () => {
  it('runs through the middle along the longer horizontal side', () => {
    const wide = defaultSectionLine({ minX: 0, maxX: 20, minY: -5, maxY: 5, minZ: 0, maxZ: 1 }, 231)
    expect(wide.a).toEqual([0, 0])
    expect(wide.b).toEqual([20, 0])
    // 20 × 10 surface with 231 points: about 0.93 apart.
    expect(wide.spacing).toBeCloseTo(Math.sqrt(200 / 231), 9)
    const tall = defaultSectionLine({ minX: 0, maxX: 2, minY: 10, maxY: 30, minZ: 0, maxZ: 1 }, 100)
    expect(tall.a).toEqual([1, 10])
    expect(tall.b).toEqual([1, 30])
    expect(defaultSectionLine(null, 10)).toBeNull()
  })
})
