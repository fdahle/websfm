// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { expect, it } from 'vitest'
import {
  referenceGcpCandidates,
  spreadCandidates,
  candidateCoverage,
  blockExtent,
  coverageGaps,
  coverageWarning,
  referenceSigma,
  pixelSizeAt,
  referencePick,
} from './referenceGcps.js'
import { polygonAreaTest } from '../products/vectorLayers.js'
import { SparsePoints } from './sparsePoints.js'
function fixture() {
  return {
    points: SparsePoints.fromRecords([
      {
        x: 20.5,
        y: 69.5,
        z: 0,
        viewsPx: new Map([
          ['a', [11, 12]],
          ['b', [13, 14]],
        ]),
      },
    ]),
    images: [
      { uuid: 'a', name: 'a.jpg', toScan: (x, y) => ({ x: x + 100, y: y + 200 }) },
      { uuid: 'b', name: 'b.jpg' },
    ],
    ortho: {
      width: 100,
      height: 100,
      originX: 0,
      originY: 100,
      gsd: 1,
      frame: { kind: 'local', origin: [0, 0, 0], east: [1, 0, 0], north: [0, 1, 0], up: [0, 0, 1] },
    },
    reference: { width: 100, height: 100, geoTransform: { originX: 1000, originY: 2000, scaleX: 2, scaleY: -2 } },
    // Native pixel-edge coordinates: the track sits at ortho (20.5, 30.5), ½ px from the match.
    matches: [{ a: [20, 30], b: [25, 35], tile: 0, residual: 0.25 }],
    tiles: [{ H: [1, 0, 5, 0, 1, 5, 0, 0, 1], inliers: 30, ratio: 1 }],
  }
}
it('maps a verified local match to reference coordinates and original photo measurements', () => {
  const result = referenceGcpCandidates(fixture())
  expect(result).toHaveLength(1)
  // Reference pixel (25.5, 35.5) on a 2-unit grid at (1000, 2000).
  expect(result[0]).toMatchObject({
    x: 1051,
    y: 1929,
    z: null,
    reference: [25.5, 35.5],
    residual: 0.25,
    residualRefPx: 0.25,
    observations: [
      { imageName: 'a.jpg', px: 111, py: 212 },
      { imageName: 'b.jpg', px: 13.5, py: 14.5 },
    ],
  }) // b: no mapper, so only the mark-convention half pixel
  expect(result[0].offsetPx).toBeCloseTo(Math.SQRT1_2, 9)
  expect(result[0].confidence).toBeCloseTo(Math.exp(-0.5 * 0.0625) * 0.8, 9) // two-photo track
})
it('never invents image observations or accepts distant tracks', () => {
  const f = fixture()
  f.images.pop()
  expect(referenceGcpCandidates(f)).toEqual([])
  f.images.push({ uuid: 'b', name: 'b.jpg' })
  f.matches[0].a = [70, 80]
  expect(referenceGcpCandidates(f)).toEqual([])
})
it('reads the distance gate in working pixels: a 4× finer ortho widens it 4×', () => {
  const f = fixture()
  f.matches[0].a = [17, 30] // 3.5 ortho px from the track
  expect(referenceGcpCandidates(f)).toEqual([])
  expect(referenceGcpCandidates({ ...f, kl: 4 })).toHaveLength(1)
})
it('spreads candidates over the block before taking a second one from a cell', () => {
  const at = (x, y, confidence) => ({ local: [x, y], confidence })
  // Ten strong matches in one corner, one weaker in each other quadrant.
  const pool = [
    ...Array.from({ length: 10 }, (_, i) => at(10 + 30 * i, 10, 0.9)),
    at(900, 100, 0.4),
    at(100, 900, 0.3),
    at(900, 900, 0.2),
  ]
  const chosen = spreadCandidates(pool, 1000, 1000, { limit: 4, minSeparation: 24 })
  expect(chosen.map((c) => c.local)).toEqual([
    [10, 10],
    [900, 100],
    [100, 900],
    [900, 900],
  ])
  expect(candidateCoverage(chosen, 1000, 1000)).toMatchObject({ cells: 4, of: 16 })
  expect(candidateCoverage(chosen, 1000, 1000).hull).toBeCloseTo(0.712, 9) // shoelace over the four corners
})
// A block of 90 × 90 ortho px with a track every 10 px (SfM y up, ortho v = 100 − y),
// each seen in two photos.
function gridBlock() {
  const records = []
  for (let y = 10; y <= 90; y += 10)
    for (let x = 10; x <= 90; x += 10)
      records.push({
        x,
        y,
        z: 0,
        viewsPx: new Map([
          ['a', [x, y]],
          ['b', [x + 1, y]],
        ]),
      })
  const f = fixture()
  return {
    ...f,
    points: SparsePoints.fromRecords(records),
    tiles: [{ H: [1, 0, 0, 0, 1, 0, 0, 0, 1], inliers: 30, ratio: 1 }],
  }
}
it('searches a part of the block left without control again, with the wider gate', () => {
  const f = gridBlock()
  // Western matches sit on a track; the eastern one 3 px from the nearest (gate 2 px).
  f.matches = [
    { a: [10, 10], b: [10, 10], tile: 0, residual: 0.1 },
    { a: [10, 50], b: [10, 50], tile: 0, residual: 0.1 },
    { a: [10, 90], b: [10, 90], tile: 0, residual: 0.1 },
    { a: [87, 50], b: [87, 50], tile: 0, residual: 0.1 },
  ]
  const off = referenceGcpCandidates({ ...f, gapMaxDistance: 0 })
  expect(off.map((c) => c.local)).toEqual(expect.not.arrayContaining([[90, 50]]))
  expect(off).toHaveLength(3)
  const on = referenceGcpCandidates(f)
  const east = on.find((c) => c.local[0] === 90 && c.local[1] === 50)
  expect(east).toMatchObject({ widened: true })
  expect(east.offsetPx).toBeCloseTo(3, 9)
  // The track's reference position is the match moved by its offset under the tile model.
  expect(east.reference).toEqual([90, 50])
  expect(on.filter((c) => c.widened)).toHaveLength(1)
  // A part that already holds a candidate takes no widened one, however close.
  f.matches.push({ a: [15, 10], b: [15, 10], tile: 0, residual: 0.1 })
  expect(
    referenceGcpCandidates(f)
      .filter((c) => c.widened)
      .map((c) => c.local),
  ).toEqual([[90, 50]])
})
it('takes at most a few widened candidates from one tile', () => {
  // Tracks every 40 px over a 400 px ortho; the west column's matches sit on tracks, the
  // east's six all come from tile 1, each 3 px from its track (gate 2 px).
  const records = []
  for (let y = 20; y < 400; y += 40)
    for (let x = 20; x < 400; x += 40)
      records.push({
        x,
        y,
        z: 0,
        viewsPx: new Map([
          ['a', [x, y]],
          ['b', [x + 1, y]],
        ]),
      })
  const f = fixture()
  const block = {
    ...f,
    points: SparsePoints.fromRecords(records),
    ortho: { ...f.ortho, width: 400, height: 400, originY: 400 },
    reference: { ...f.reference, width: 400, height: 400 },
    tiles: [
      { H: [1, 0, 0, 0, 1, 0, 0, 0, 1], inliers: 30, ratio: 1 },
      { H: [1, 0, 0, 0, 1, 0, 0, 0, 1], inliers: 30, ratio: 1 },
    ],
    matches: [
      ...[20, 180, 380].map((v) => ({ a: [20, 400 - v], b: [20, 400 - v], tile: 0, residual: 0.1 })),
      ...[20, 100, 180, 260, 340, 60].map((v, i) => ({
        a: [i < 5 ? 337 : 377, 400 - v],
        b: [i < 5 ? 337 : 377, 400 - v],
        tile: 1,
        residual: [0.1, 0.11, 0.12, 0.13, 0.14, 0.15][i],
      })),
    ],
  }
  const all = referenceGcpCandidates({ ...block, gapPerTile: Infinity, limit: 100 }).filter((c) => c.widened)
  expect(all).toHaveLength(6)
  const capped = referenceGcpCandidates({ ...block, gapPerTile: 3, limit: 100 }).filter((c) => c.widened)
  expect(capped).toHaveLength(3)
  expect(capped.every((c) => c.tile === 1)).toBe(true)
  // The tile's best: the three smallest residuals.
  expect(capped.map((c) => c.residual).sort()).toEqual([0.1, 0.11, 0.12])
})
it('searches the edge of the block again where its control stops short of it', () => {
  const f = gridBlock()
  // Control in every part of the block, the east third's only at its inner edge (u 70 of
  // a block 10–90); the match at the north-east corner sits 3 px from its track (gate 2 px).
  f.matches = [10, 50, 90].flatMap((v) => [
    { a: [10, v], b: [10, v], tile: 0, residual: 0.1 },
    { a: [40, v], b: [40, v], tile: 0, residual: 0.1 },
  ])
  for (const v of [30, 50, 70]) f.matches.push({ a: [70, v], b: [70, v], tile: 0, residual: 0.1 })
  f.matches.push({ a: [87, 10], b: [87, 10], tile: 0, residual: 0.1 })
  // The parts alone are all held: no second search.
  const parts = referenceGcpCandidates({ ...f, gapEdge: 0 })
  expect(parts.some((c) => c.widened)).toBe(false)
  // The east band (the outer 15 % of the block, u ≥ 78) holds none: searched again.
  const banded = referenceGcpCandidates(f)
  expect(banded.filter((c) => c.widened).map((c) => c.local)).toEqual([[90, 10]])
})
it('keeps candidates off the stable ground only in a part of the block with none on it', () => {
  const f = gridBlock()
  f.matches = [
    { a: [10, 10], b: [10, 10], tile: 0, residual: 0.1 },
    { a: [10, 50], b: [10, 50], tile: 0, residual: 0.1 },
    { a: [10, 90], b: [10, 90], tile: 0, residual: 0.1 },
    { a: [90, 50], b: [90, 50], tile: 0, residual: 0.1 },
  ]
  // Reference x = 1000 + 2 px: the stable ground ends before the block's eastern third.
  const westOnly = (x) => x < 1120
  const kept = referenceGcpCandidates({ ...f, accept: westOnly })
  expect(kept).toHaveLength(4)
  const east = kept.filter((c) => c.offStable)
  expect(east.map((c) => c.local)).toEqual([[90, 50]]) // once, though both passes turned it down
  expect(kept.filter((c) => !c.offStable).every((c) => c.local[0] === 10)).toBe(true)
  // Once the east holds a candidate on stable ground, the one off it stays out.
  f.matches.push({ a: [70, 50], b: [70, 50], tile: 0, residual: 0.1 })
  const held = referenceGcpCandidates({ ...f, accept: (x) => westOnly(x) || x === 1140 })
  expect(held.some((c) => c.offStable)).toBe(false)
  expect(held.map((c) => c.local)).toContainEqual([70, 50])
})
it('finds the block from its tracks and names the parts without control', () => {
  const uv = Array.from({ length: 200 }, (_, i) => [10 + (i % 20) * 4, 10 + Math.floor(i / 20) * 8])
  uv.push([5000, 5000]) // one stray point does not widen the block
  const extent = blockExtent(uv)
  expect(extent).toMatchObject({ x0: 10, y0: 10 })
  expect(extent.x1).toBeLessThan(100)
  expect(blockExtent(uv.slice(0, 5))).toBeNull()
  const at = (u, v) => ({ local: [u, v] })
  const box = { x0: 0, y0: 0, x1: 90, y1: 90 }
  // Control in the west and the centre only.
  const gaps = coverageGaps([at(5, 5), at(5, 45), at(5, 85), at(45, 45)], box)
  expect(gaps.map((g) => g.name)).toEqual(['north', 'north-east', 'east', 'south', 'south-east'])
  expect(coverageGaps([at(85, 45)], box).find((g) => g.name === 'east')).toBeUndefined()
  expect(coverageWarning(gaps)).toMatch(/^No control in 5 of the block's 9 parts: the block may tilt/)
  expect(
    coverageWarning(coverageGaps([at(5, 5), at(5, 45), at(5, 85), at(45, 5), at(45, 45), at(45, 85)], box)),
  ).toMatch(/^No control in the north-east, east and south-east of the block:/)
  expect(coverageWarning([])).toBeNull()
  expect(coverageGaps([at(5, 5)], null)).toEqual([])
  // Every part held, the east third only at its inner edge: no gap among the parts, but
  // with bands 15 % deep the east side's three stretches (u ≥ 76.5) have no control.
  const inner = [5, 45, 85].flatMap((v) => [at(5, v), at(45, v), at(62, v)])
  expect(coverageGaps(inner, box)).toEqual([])
  const banded = coverageGaps(inner, box, 3, 0.15)
  expect(banded.map((g) => [g.key, g.name])).toEqual([
    ['e0', 'far north-east'],
    ['e1', 'far east'],
    ['e2', 'far south-east'],
  ])
  expect(coverageWarning(banded)).toMatch(
    /^No control in the far north-east, far east and far south-east of the block:/,
  )
  // A point past the block's edge holds the band at that edge.
  expect(coverageGaps([...inner, at(95, 45)], box, 3, 0.15).map((g) => g.key)).toEqual(['e0', 'e2'])
  // A band whose part is a gap itself is not named twice.
  expect(coverageGaps([at(5, 5), at(5, 45), at(5, 85), at(45, 45)], box, 3, 0.15).map((g) => g.name)).toEqual([
    'north',
    'north-east',
    'east',
    'south',
    'south-east',
  ])
  // Unnamed (not 3×3), cells and bands are counted apart.
  expect(coverageWarning([{ key: '0,0' }, { key: 'e1', band: 'e' }], 4)).toMatch(
    /^No control in 1 of the block's 16 parts and along 1 of the 16 stretches of its edge:/,
  )
})
it('takes planimetric accuracy from the pixel size unless the reference declares its own', () => {
  expect(referenceSigma({ gsd: 0.5 })).toBe(0.5)
  expect(referenceSigma({ gsd: 0.5, residualPx: 3 })).toBe(1.5)
  expect(referenceSigma({ gsd: 0.5, residualPx: 3, declared: 2 })).toBeCloseTo(2.5, 12)
  expect(referenceSigma({ gsd: 0 })).toBeNull()
  // A 2-unit grid into a CRS that doubles lengths: 4 project units per pixel.
  expect(pixelSizeAt(fixture().reference, 10, 10, ([x, y]) => [2 * x, 2 * y])).toBe(4)
})
it('reads a pick off a reference: position in project units, σ from the pixel as drawn', () => {
  const ref = fixture().reference,
    toProject = ([x, y]) => [x + 100, y - 100]
  // Pixel (10, 20)'s centre on a 2-unit grid at (1000, 2000).
  expect(referencePick(ref, 10.5, 20.5, { toProject })).toEqual({ x: 1121, y: 1859, gsd: 2, sigma: 2 })
  // Only a 4× downsampled preview on screen: a click is good to 4 native pixels.
  expect(referencePick(ref, 10.5, 20.5, { toProject, displayFactor: 4 }).sigma).toBe(8)
  // A declared 6-unit accuracy dominates and the click adds in quadrature.
  expect(referencePick(ref, 10.5, 20.5, { toProject, displayFactor: 4, declared: 6 }).sigma).toBeCloseTo(10, 12)
})
it('measures σ in metres for a geographic project', () => {
  // A 0.001° grid at 60° S: one pixel is 111.32 m north–south and half that east–west.
  const ref = { geoTransform: { originX: 10, originY: -60, scaleX: 0.001, scaleY: -0.001 } },
    toProject = (p) => p
  const pick = referencePick(ref, 0.5, 0.5, { toProject, geographic: true })
  expect(pick.x).toBeCloseTo(10.0005, 12)
  expect(pick.gsd).toBeCloseTo((111.32 + 111.32 * Math.cos((-60.0005 * Math.PI) / 180)) / 2, 6)
})
it('keeps only candidates the area test accepts (stable ground)', () => {
  // The candidate lands at reference (1051, 1929).
  expect(referenceGcpCandidates({ ...fixture(), accept: (x, y) => x > 1100 })).toEqual([])
  expect(referenceGcpCandidates({ ...fixture(), accept: (x, y) => x > 1000 && y < 2000 })).toHaveLength(1)
})
it('tests points against polygons with holes', () => {
  const square = (x0, y0, s) => [
    [x0, y0],
    [x0 + s, y0],
    [x0 + s, y0 + s],
    [x0, y0 + s],
  ]
  const inside = polygonAreaTest([[square(0, 0, 10), square(4, 4, 2)], [square(20, 0, 5)]])
  expect(inside(1, 1)).toBe(true)
  expect(inside(5, 5)).toBe(false) // in the hole
  expect(inside(22, 2)).toBe(true)
  expect(inside(15, 2)).toBe(false)
})
