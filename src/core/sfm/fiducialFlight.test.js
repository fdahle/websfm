// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import {
  acceptHit,
  applySimilarity,
  exemplarFromPatches,
  fitToLayout,
  flightLayout,
  invertSimilarity,
  markPatch,
  runFlight,
  searchExemplar,
  similarityFit,
} from './fiducialFlight.js'
import { detectScanFiducials } from './fiducialAuto.js'
import { syntheticFilmScan, syntheticReader } from './syntheticFilm.testutil.js'

const CANON = {
  'corner-tl': [1000, 1000],
  'corner-tr': [9000, 1000],
  'corner-br': [9000, 9000],
  'corner-bl': [1000, 9000],
}
// A scan's marks: the layout under a small similarity (shift, turn, scale).
function scanMarks(T, { drop = [], move = {} } = {}) {
  const marks = {}
  for (const [k, c] of Object.entries(CANON)) {
    if (drop.includes(k)) continue
    const [x, y] = applySimilarity(T, c)
    marks[k] = { x: x + (move[k]?.[0] ?? 0), y: y + (move[k]?.[1] ?? 0), q: 0.9 }
  }
  return { marks }
}
const sim = (deg, scale, tx, ty) => {
  const t = (deg * Math.PI) / 180
  return { a: scale * Math.cos(t), b: scale * Math.sin(t), tx, ty }
}

describe('similarityFit', () => {
  it('recovers a known shift, turn and scale, and inverts it', () => {
    const T = sim(0.7, 1.002, 35, -20)
    const src = Object.values(CANON)
    const fit = similarityFit(
      src,
      src.map((p) => applySimilarity(T, p)),
    )
    for (const k of ['a', 'b', 'tx', 'ty']) expect(fit[k]).toBeCloseTo(T[k], 6)
    const back = applySimilarity(invertSimilarity(fit), applySimilarity(fit, [123, 456]))
    expect(back[0]).toBeCloseTo(123, 6)
    expect(back[1]).toBeCloseTo(456, 6)
  })
})

describe('fitToLayout', () => {
  it('leaves out a mark off the layout and keeps the rest', () => {
    const s = scanMarks(sim(0.2, 1, 10, 5), { move: { 'corner-br': [300, 0] } })
    const f = fitToLayout(s.marks, CANON, 3)
    expect(f.inliers.sort()).toEqual(['corner-bl', 'corner-tl', 'corner-tr'])
  })
})

describe('flightLayout', () => {
  it('drops a two-mark fit unlike the flight (two wrong marks fit exactly)', () => {
    const perScan = [
      scanMarks(sim(0.1, 1, 12, -8)),
      scanMarks(sim(-0.2, 1.001, -30, 15)),
      scanMarks(sim(0.05, 0.999, 4, 22)),
      // Two marks only, both wrong: tl on a data-strip dial, br on terrain.
      { marks: { 'corner-tl': { x: 2010, y: 150, q: 1 }, 'corner-br': { x: 10690, y: 9120, q: 0.7 } } },
    ]
    const L = flightLayout(perScan, 10000)
    expect(L.fits.slice(0, 3).every(Boolean)).toBe(true)
    expect(L.fits[3]).toBeNull()
    for (const [k, c] of Object.entries(CANON)) {
      const p = applySimilarity(invertSimilarity(L.fits[0].T), applySimilarity(sim(0.1, 1, 12, -8), c))
      expect(Math.hypot(p[0] - L.canon[k][0], p[1] - L.canon[k][1]), k).toBeLessThan(0.01)
    }
  })

  it('needs a scan with three marks', () => {
    expect(flightLayout([scanMarks(sim(0, 1, 0, 0), { drop: ['corner-tl', 'corner-tr'] })], 10000)).toBeNull()
  })
})

describe('acceptHit', () => {
  const search = { px: 500, py: 500, placed: true }
  it('takes a strong match anywhere, a fair one only where a sound fit puts it', () => {
    expect(acceptHit({ x: 530, y: 500, score: 0.7 }, search, 10)).toBe(true)
    expect(acceptHit({ x: 505, y: 500, score: 0.45 }, search, 10)).toBe(true)
    expect(acceptHit({ x: 530, y: 500, score: 0.45 }, search, 10)).toBe(false)
    expect(acceptHit({ x: 505, y: 500, score: 0.45 }, { ...search, placed: false }, 10)).toBe(false)
  })
})

describe('searchExemplar', () => {
  it('finds a mark to sub-pixel from an exemplar cut elsewhere', () => {
    const { gray, marks } = syntheticFilmScan({ seed: 7, W: 2000, H: 1940 })
    const r = syntheticReader(gray, 512)
    const p = marks['corner-tl']
    const ex = exemplarFromPatches([markPatch(r.crop, p[0], p[1], 14)])
    const q = marks['corner-br']
    const hit = searchExemplar(r.crop, ex, [q[0] + 9, q[1] - 7], 20)
    // tl and br are the same mark turned by a half turn: an X is the same both ways.
    expect(Math.hypot(hit.x - q[0], hit.y - q[1])).toBeLessThan(1)
    expect(hit.score).toBeGreaterThan(0.8)
  })
})

describe('runFlight', () => {
  it('finds a mark the first pass misses (dust on it) from the rest of the flight', () => {
    const scans = [
      syntheticFilmScan({ seed: 11, W: 2000, H: 1940, shift: [10, -6] }),
      syntheticFilmScan({ seed: 12, W: 2000, H: 1940, shift: [-14, 9], rotDeg: 0.3 }),
      syntheticFilmScan({ seed: 13, W: 2000, H: 1940, shift: [5, 12] }),
      syntheticFilmScan({ seed: 14, W: 2000, H: 1940, shift: [-8, -3], dusty: ['corner-tr'] }),
    ]
    const readers = scans.map((s) => syntheticReader(s.gray, 512))
    // The first pass for real on the dusty scan; the others' (cost only, tested in
    // fiducialAuto.test.js) as their true corners.
    const corners = (m) => Object.fromEntries(Object.entries(m).filter(([k]) => k.startsWith('corner')))
    const perScan = readers.map((r, i) =>
      i === 3
        ? { marks: detectScanFiducials(r, { positions: 'corners' }).marks }
        : {
            marks: Object.fromEntries(
              Object.entries(corners(scans[i].marks)).map(([k, [x, y]]) => [k, { x, y, q: 0.9 }]),
            ),
          },
    )
    const out = runFlight({
      perScan,
      slots: ['corner-tl', 'corner-tr', 'corner-br', 'corner-bl'],
      span: 2000,
      readPatches: async (i, pts, h) => pts.map((p) => markPatch(readers[i].crop, p.x, p.y, h)),
      search: async (i, items) =>
        items.map((it) => ({
          slot: it.slot,
          ...searchExemplar(readers[i].crop, it.exemplar, [it.px, it.py], it.radius),
        })),
    })
    // The first pass alone misses the dusty mark (else this test proves nothing).
    const tr = perScan[3].marks['corner-tr'],
      truth = scans[3].marks['corner-tr']
    expect(!tr || Math.hypot(tr.x - truth[0], tr.y - truth[1]) > 5).toBe(true)
    return out.then((r) => {
      for (const [i, s] of scans.entries())
        for (const [slot, p] of Object.entries(s.marks)) {
          if (!slot.startsWith('corner')) continue
          const m = r.marks[i][slot]
          expect(m, `scan ${i} ${slot}`).toBeTruthy()
          expect(Math.hypot(m.x - p[0], m.y - p[1]), `scan ${i} ${slot}`).toBeLessThan(1.5)
        }
    })
  })
})
