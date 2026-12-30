// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { layoutMatchGraph, layoutEdges, alignPositions, LAYOUT_UNIT } from './matchGraphLayout.js'

// Synthetic blocks with known camera positions: the layout by matches alone must keep
// each photo next to the photos that are its neighbours on the ground.

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Pairs between photos closer than `reach`, with fewer inliers farther apart, plus
// `weak` × n random pairs with 15–40 inliers, as exhaustive matching leaves them.
function graphFrom(P, reach, weak, seed = 7) {
  const r = rng(seed)
  const edges = []
  for (let i = 0; i < P.length; i++) {
    for (let j = i + 1; j < P.length; j++) {
      const d = Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1])
      if (d <= reach) edges.push({ a: i, b: j, weight: Math.round(800 * (1 - d / (reach * 1.15)) * (0.7 + 0.6 * r())) })
    }
  }
  for (let k = 0; k < weak * P.length; k++) {
    const a = Math.floor(r() * P.length),
      b = Math.floor(r() * P.length)
    if (a !== b) edges.push({ a, b, weight: 15 + Math.floor(r() * 25) })
  }
  return edges
}

const grid = (cols, rows) => {
  const P = []
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) P.push([i, j * 1.4])
  return P
}
const pts = (L) => Array.from(L.x, (x, i) => [x, L.y[i]])

function knn(X, i, K) {
  const d = []
  for (let j = 0; j < X.length; j++) if (j !== i) d.push([Math.hypot(X[i][0] - X[j][0], X[i][1] - X[j][1]), j])
  d.sort((p, q) => p[0] - q[0] || p[1] - q[1])
  return d.slice(0, K).map((p) => p[1])
}
// Share of each photo's K true nearest neighbours that are among its K nearest on screen.
function preservation(P, X, K = 6) {
  let sum = 0
  for (let i = 0; i < P.length; i++) {
    const truth = new Set(knn(P, i, K))
    sum += knn(X, i, K).filter((j) => truth.has(j)).length / K
  }
  return sum / P.length
}

describe('match graph layout by matches alone', () => {
  it('keeps a flight grid in shape, weak pairs from exhaustive matching included', () => {
    for (const [cols, rows] of [
      [12, 10],
      [30, 20],
    ]) {
      const P = grid(cols, rows)
      const L = layoutMatchGraph({ n: P.length, edges: graphFrom(P, 2.3, 1) })
      expect(preservation(P, pts(L))).toBeGreaterThan(0.75)
    }
  })

  it('unfolds a long strip and a ring of photos around an object', () => {
    const strip = Array.from({ length: 300 }, (_, i) => [i * 0.5, Math.sin(i / 25) * 6])
    const ring = Array.from({ length: 72 }, (_, i) => [
      Math.cos((2 * Math.PI * i) / 72) * 20,
      Math.sin((2 * Math.PI * i) / 72) * 20,
    ])
    for (const [P, reach] of [
      [strip, 2.1],
      [ring, 6],
    ]) {
      const L = layoutMatchGraph({ n: P.length, edges: graphFrom(P, reach, 0.5) })
      expect(preservation(P, pts(L))).toBeGreaterThan(0.9)
    }
  })

  it('gives the same picture every time', () => {
    const P = grid(10, 8)
    const edges = graphFrom(P, 2.3, 1)
    const a = layoutMatchGraph({ n: P.length, edges })
    const b = layoutMatchGraph({ n: P.length, edges })
    expect(Array.from(b.x)).toEqual(Array.from(a.x))
    expect(Array.from(b.y)).toEqual(Array.from(a.y))
  })

  it('sets separate groups of photos side by side, without overlap', () => {
    const A = grid(10, 8)
    const B = grid(5, 4)
    const edges = [
      ...graphFrom(A, 2.3, 0),
      ...graphFrom(B, 2.3, 0).map((e) => ({ ...e, a: e.a + A.length, b: e.b + A.length })),
    ]
    const L = layoutMatchGraph({ n: A.length + B.length, edges: [...edges, { a: 999, b: 0, weight: 50 }] })
    const box = (from, to) => {
      const xs = Array.from(L.x.slice(from, to)),
        ys = Array.from(L.y.slice(from, to))
      return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
    }
    const a = box(0, A.length),
      b = box(A.length, A.length + B.length)
    const overlap = a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
    expect(overlap).toBe(false)
    expect(preservation(A, pts(L).slice(0, A.length))).toBeGreaterThan(0.75)
  })

  it('places a lone photo and an empty graph', () => {
    expect(layoutMatchGraph({ n: 0 }).x.length).toBe(0)
    const L = layoutMatchGraph({ n: 1 })
    expect([L.x[0], L.y[0]]).toEqual([0, 0])
  })
})

describe('the pairs that shape the layout', () => {
  it("keeps a photo's strong pairs, and of the weak ones only the strongest link between groups", () => {
    const edges = [
      { a: 0, b: 1, weight: 500 },
      { a: 0, b: 2, weight: 400 },
      { a: 1, b: 2, weight: 450 },
      { a: 3, b: 4, weight: 300 },
      // Two weak pairs join {0, 1, 2} and {3, 4}: the stronger keeps them one group.
      { a: 0, b: 3, weight: 30 },
      { a: 1, b: 4, weight: 25 },
    ]
    const kept = layoutEdges(5, edges).map((e) => `${e.a}-${e.b}`)
    expect(kept).toEqual(expect.arrayContaining(['0-1', '0-2', '1-2', '3-4', '0-3']))
    expect(kept).not.toContain('1-4')
  })

  it('draws a stronger pair shorter than a weaker one', () => {
    const kept = layoutEdges(3, [
      { a: 0, b: 1, weight: 900 },
      { a: 1, b: 2, weight: 200 },
      { a: 0, b: 2, weight: 300 },
    ])
    const len = Object.fromEntries(kept.map((e) => [`${e.a}-${e.b}`, e.len]))
    expect(len['0-1']).toBeLessThan(len['0-2'])
    expect(len['0-2']).toBeLessThan(len['1-2'])
  })
})

describe('match graph layout from positions', () => {
  const P = grid(8, 6)
  const edges = graphFrom(P, 2.3, 0)
  const positions = P.map(([x, y], i) => (i % 5 === 2 ? null : { x: 1000 + x * 30, y: 5000 + y * 30 }))

  it('pins each photo at its position, north up, one scale for all', () => {
    const L = layoutMatchGraph({ n: P.length, edges, positions })
    const pinned = positions.map((p, i) => (p ? i : -1)).filter((i) => i >= 0)
    expect(pinned.every((i) => L.pinned[i])).toBe(true)
    const [i0, i1, i2] = [pinned[0], pinned[1], pinned.at(-1)]
    const s = (L.x[i1] - L.x[i0]) / (positions[i1].x - positions[i0].x)
    expect(s).toBeGreaterThan(0)
    // The same scale everywhere, and y flipped: north is up on a canvas.
    expect(L.x[i2] - L.x[i0]).toBeCloseTo(s * (positions[i2].x - positions[i0].x), 6)
    expect(L.y[i2] - L.y[i0]).toBeCloseTo(-s * (positions[i2].y - positions[i0].y), 6)
  })

  it('places a photo without a position among the photos it matches', () => {
    const L = layoutMatchGraph({ n: P.length, edges, positions })
    for (let i = 0; i < P.length; i++) {
      if (positions[i]) continue
      expect(L.pinned[i]).toBe(0)
      const nb = edges.filter((e) => e.a === i || e.b === i).map((e) => (e.a === i ? e.b : e.a))
      const mx = nb.reduce((s, j) => s + L.x[j], 0) / nb.length
      const my = nb.reduce((s, j) => s + L.y[j], 0) / nb.length
      expect(Math.hypot(L.x[i] - mx, L.y[i] - my)).toBeLessThan(1.5 * LAYOUT_UNIT)
    }
  })

  it('sets a group with no position below the positioned photos', () => {
    const extra = grid(3, 3)
    const n = P.length + extra.length
    const all = [...edges, ...graphFrom(extra, 2.3, 0).map((e) => ({ ...e, a: e.a + P.length, b: e.b + P.length }))]
    const L = layoutMatchGraph({ n, edges: all, positions: [...positions, ...extra.map(() => null)] })
    const placedBottom = Math.max(...Array.from(L.y.slice(0, P.length)))
    for (let i = P.length; i < n; i++) expect(L.y[i]).toBeGreaterThan(placedBottom)
  })
})

describe('turning the model to the camera positions', () => {
  // The model's frame: a known rotation, scale and shift of the ground positions.
  const ground = { a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, c: { x: 10, y: 5 }, d: { x: 2, y: 8 } }
  const angle = 1.1,
    k = 0.03
  const model = Object.fromEntries(
    Object.entries(ground).map(([key, p]) => [
      key,
      {
        x: k * (Math.cos(angle) * p.x - Math.sin(angle) * p.y) + 7,
        y: k * (Math.sin(angle) * p.x + Math.cos(angle) * p.y) - 3,
      },
    ]),
  )

  it('recovers the positions exactly from a turned, scaled and shifted copy', () => {
    const out = alignPositions(model, ground)
    for (const key of Object.keys(ground)) {
      expect(out[key].x).toBeCloseTo(ground[key].x, 9)
      expect(out[key].y).toBeCloseTo(ground[key].y, 9)
    }
  })

  it('fits on the shared photos and carries the others along', () => {
    const { d, ...reference } = ground
    const out = alignPositions(model, reference)
    expect(out.d.x).toBeCloseTo(d.x, 9)
    expect(out.d.y).toBeCloseTo(d.y, 9)
  })

  it('leaves the model as it is with fewer than two shared photos', () => {
    expect(alignPositions(model, { a: ground.a })).toBe(model)
    expect(alignPositions(model, {})).toBe(model)
  })
})
