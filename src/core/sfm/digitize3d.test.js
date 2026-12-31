// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import initRecon from '../../wasm/reconstruction/reconstruction.js'
import {
  aimingPaths,
  digitizedSet,
  digitizeViews,
  guessPosition,
  linesInPhoto,
  nextPhotos,
  normalizeLines3d,
  pathLength3d,
  placeInPhoto,
  sizeRatio,
  solveLines3d,
  solveVertex,
  turnToMatch,
} from './digitize3d.js'
import { polygonSetToGeoJson } from '../io/geojson.js'
import { vectorSetToKml } from '../io/kml.js'

beforeAll(async () => {
  const url = new URL('../../wasm/reconstruction/reconstruction_bg.wasm', import.meta.url)
  await initRecon({ module_or_path: await readFile(fileURLToPath(url)) })
})

const K = { fx: 1000, fy: 1000, cx: 500, cy: 400 }
const rotY = (deg) => {
  const a = (deg * Math.PI) / 180
  return [
    [Math.cos(a), 0, Math.sin(a)],
    [0, 1, 0],
    [-Math.sin(a), 0, Math.cos(a)],
  ]
}
const camAt = (C, R) => ({ R, t: R.map((r) => -(r[0] * C[0] + r[1] * C[1] + r[2] * C[2])), K })
const CAMS = {
  a: camAt([0, 0, 0], rotY(0)),
  b: camAt([1.4, 0.1, 0], rotY(12)),
  c: camAt([0.5, 0.9, -0.2], rotY(4)),
  d: camAt([0.02, 0, 0], rotY(0)), // nearly where `a` stands
}
const X = [0.35, -0.25, 5]

// The mark a photo records of a position, by the camera model written out here: pinhole,
// Brown k1 and k2, pixel centres to pixel edges (the half pixel).
function record(cam, [x, y, z], lens = {}) {
  const c = cam.R.map((r, i) => r[0] * x + r[1] * y + r[2] * z + cam.t[i])
  const u = c[0] / c[2],
    v = c[1] / c[2],
    r2 = u * u + v * v
  const f = 1 + (lens.k1 ?? 0) * r2 + (lens.k2 ?? 0) * r2 * r2
  return [K.fx * u * f + K.cx + 0.5, K.fy * v * f + K.cy + 0.5]
}
const views = (lens = null) =>
  digitizeViews({
    images: Object.keys(CAMS).map((id) => ({
      id,
      uuid: `u-${id}`,
      name: `${id}.jpg`,
      meta: { width: 1000, height: 800 },
    })),
    cameras: new Map(Object.entries(CAMS).map(([id, cam]) => [`u-${id}`, cam])),
    frameModel: lens ? () => ({ dist: { k1: 0, k2: 0, k3: 0, p1: 0, p2: 0, ...lens } }) : null,
  })
const mark = (id, P = X, lens) => {
  const [px, py] = record(CAMS[id], P, lens)
  return { imageId: id, px, py }
}
const near = (p, q, tol) => p.forEach((v, i) => expect(Math.abs(v - q[i])).toBeLessThan(tol))
const LENS = { k1: -0.22, k2: 0.04 }

describe('solveVertex', () => {
  it('finds the position from two photos', async () => {
    const r = await solveVertex({ id: 'v', marks: [mark('a'), mark('b')] }, views())
    expect(r.state).toBe('solved')
    near(r.xyz, X, 1e-6)
    expect(r.rmsPx).toBeLessThan(1e-4)
  })

  it('takes the lens out of the marks first', async () => {
    const marks = [mark('a', X, LENS), mark('b', X, LENS), mark('c', X, LENS)]
    near((await solveVertex({ id: 'v', marks }, views(LENS))).xyz, X, 1e-5)
    // Without the lens the same marks give another place, so the test can tell.
    const plain = await solveVertex({ id: 'v', marks }, views())
    expect(Math.hypot(...plain.xyz.map((v, i) => v - X[i]))).toBeGreaterThan(1e-3)
  })

  it('gives the angle between the rays', async () => {
    const r = await solveVertex({ id: 'v', marks: [mark('a'), mark('b')] }, views())
    const ra = X,
      rb = [X[0] - 1.4, X[1] - 0.1, X[2]]
    const cos = (ra[0] * rb[0] + ra[1] * rb[1] + ra[2] * rb[2]) / (Math.hypot(...ra) * Math.hypot(...rb))
    expect(r.angleDeg).toBeCloseTo((Math.acos(cos) * 180) / Math.PI, 5)
  })

  it('calls a position from nearly one place, or from marks that disagree, weak', async () => {
    expect((await solveVertex({ id: 'v', marks: [mark('a'), mark('d')] }, views())).state).toBe('weak')
    const off = { ...mark('b'), py: mark('b').py + 12 }
    const r = await solveVertex({ id: 'v', marks: [mark('a'), off, mark('c')] }, views())
    expect(r.state).toBe('weak')
    expect(r.rmsPx).toBeGreaterThan(2)
  })

  it('counts marks, those with a camera, and a photo without one', async () => {
    const lost = { imageId: 'gone', px: 10, py: 10 }
    expect(await solveVertex({ id: 'v', marks: [] }, views())).toMatchObject({ state: 'none', marks: 0 })
    expect(await solveVertex({ id: 'v', marks: [mark('a'), lost] }, views())).toMatchObject({
      state: 'one',
      marks: 2,
      seen: 1,
      xyz: null,
    })
  })

  it('has no position where the rays meet behind the photos', async () => {
    // Cameras side by side looking the same way: the point's image must be further right
    // in the left photo. Swapped, the rays part in front and meet behind.
    const a = { imageId: 'a', px: 400, py: 400 }
    const d = { imageId: 'd', px: 420, py: 400 }
    expect((await solveVertex({ id: 'v', marks: [a, d] }, views())).state).toBe('failed')
  })
})

describe('digitizeViews', () => {
  it('leaves out photos without a camera and film photos without their frame', () => {
    const images = [
      { id: 1, uuid: 'x', name: '1' },
      { id: 2, uuid: 'y', name: '2' },
      { id: 3, uuid: 'z', name: '3' },
    ]
    const cameras = new Map([
      ['x', CAMS.a],
      ['z', CAMS.b],
    ])
    const got = digitizeViews({ images, cameras, frameModel: (im) => ({ filmMissing: im.id === 3 }) })
    expect([...got.keys()]).toEqual([1])
  })
})

const distanceTo = (paths, [x, y]) => {
  let best = Infinity
  for (const p of paths)
    for (let i = 1; i < p.length; i++) {
      const [ax, ay] = p[i - 1],
        [bx, by] = p[i]
      const l2 = (bx - ax) ** 2 + (by - ay) ** 2
      const f = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l2))
      best = Math.min(best, Math.hypot(x - ax - f * (bx - ax), y - ay - f * (by - ay)))
    }
  return best
}

describe('aimingPaths', () => {
  it('passes through every place the vertex can have, whatever its depth', () => {
    for (const lens of [null, LENS]) {
      const v = views(lens)
      // Every position on the ray of the mark in `a` (at the origin, unrotated).
      const m = mark('a', X, lens ?? {})
      const paths = aimingPaths(m, v, v.get('b'))
      for (const depth of [0.7, 0.9, 1, 1.3, 2]) {
        const seen = record(
          CAMS.b,
          X.map((c) => c * depth),
          lens ?? {},
        )
        if (seen[0] < 0 || seen[0] > 1000 || seen[1] < 0 || seen[1] > 800) continue
        expect(distanceTo(paths, seen)).toBeLessThan(0.3)
      }
    }
  })

  it('is a curve under lens distortion, not its chord', () => {
    // A mark high in the photo, so its line runs along the top, where the lens bends it.
    const P = [0.3, -1.6, 5]
    const v = views(LENS)
    const [path] = aimingPaths(mark('a', P, LENS), v, v.get('b'))
    const mid = path[path.length >> 1]
    expect(distanceTo([[path[0], path.at(-1)]], mid)).toBeGreaterThan(5)
  })

  it('has none for a photo without a camera, or the photo itself', () => {
    const v = views()
    expect(aimingPaths({ imageId: 'gone', px: 1, py: 1 }, v, v.get('b'))).toEqual([])
    expect(aimingPaths(mark('a'), v, v.get('a'))).toEqual([])
  })
})

describe('placeInPhoto', () => {
  it('puts a position where the photo recorded it', () => {
    near(placeInPhoto(X, views(LENS).get('b')), record(CAMS.b, X, LENS), 1e-6)
  })
  it('has no place behind the camera, nor for a point the lens polynomial folds back into the photo', () => {
    const v = views({ k1: -0.3 })
    expect(placeInPhoto([0, 0, -5], v.get('a'))).toBeNull()
    // At r = 1.9 the polynomial is 1.9·(1 − 0.3·3.61) < 0: recorded near the middle.
    const far = [9.5, 0, 5]
    expect(record(CAMS.a, far, { k1: -0.3 })[0]).toBeGreaterThan(0)
    expect(placeInPhoto(far, v.get('a'))).toBeNull()
  })
})

const line = (over = {}) => ({
  id: 'l',
  name: 'Ridge',
  kind: 'line',
  vertices: [
    { id: 'v1', marks: [mark('a'), mark('b')] },
    { id: 'v2', marks: [mark('a', [1, 0, 5]), mark('b', [1, 0, 5])] },
    { id: 'v3', marks: [mark('a', [1, 1, 6])] },
  ],
  ...over,
})

describe('linesInPhoto', () => {
  it('shows the mark, the predicted place, and an aiming line for the asked vertex alone', async () => {
    const v = views(),
      lines = [line()]
    const solved = await solveLines3d(lines, v)
    const [inC] = linesInPhoto(lines, solved, v, 'c', { aimFor: 'v3' })
    expect(inC.vertices[0].mark).toBeNull()
    near(inC.vertices[0].at, record(CAMS.c, X), 1e-3)
    expect(inC.vertices[2].at).toBeNull()
    expect(distanceTo(inC.vertices[2].aim, record(CAMS.c, [1, 1, 6]))).toBeLessThan(0.3)
    const [inB] = linesInPhoto(lines, solved, v, 'b', { aimFor: 'v1' })
    near(inB.vertices[0].mark, record(CAMS.b, X), 1e-9)
    expect(inB.vertices[0].aim).toEqual([])
    expect(inB.vertices[0].residualPx).toBeLessThan(1e-3)
    expect(linesInPhoto(lines, solved, v, 'gone')).toEqual([])
  })

  it('draws a 3D edge as the lens bends it, and a line between marks before it is 3D', async () => {
    const v = views(LENS)
    const ends = [
      [-1.8, -1.5, 5],
      [1.9, -1.5, 5],
    ]
    const both = ends.map((P, i) => ({ id: `e${i}`, marks: [mark('a', P, LENS), mark('b', P, LENS)] }))
    const third = { id: 'e2', marks: [mark('a', [0, 0, 5], LENS)] }
    const lines = [line({ vertices: [...both, third] })]
    const [inA] = linesInPhoto(lines, await solveLines3d(lines, v), v, 'a')
    expect(inA.edges).toHaveLength(2)
    // The middle of the first edge, as the photo records it, is on the path and off its chord.
    const mid = record(CAMS.a, [0.05, -1.5, 5], LENS)
    expect(distanceTo([inA.edges[0].path], mid)).toBeLessThan(0.5)
    expect(distanceTo([[inA.edges[0].path[0], inA.edges[0].path.at(-1)]], mid)).toBeGreaterThan(5)
    expect(inA.edges[1].path).toHaveLength(2)
    expect(inA.edges.map((e) => e.in3d)).toEqual([true, false])
    // A polygon closes.
    const [closed] = linesInPhoto([{ ...lines[0], kind: 'polygon' }], await solveLines3d(lines, v), v, 'a')
    expect(closed.edges).toHaveLength(3)
  })
})

describe('the next photo', () => {
  it('guesses the depth from the model around the mark', () => {
    // A wall of points at z = 5, and a clump elsewhere in the photo at z = 50.
    const pts = []
    for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) pts.push(i / 10, j / 10, 5)
    for (let i = 0; i < 500; i++) pts.push(-20 + i / 500, 15, 50)
    near(guessPosition({ marks: [mark('a')] }, views(), Float32Array.from(pts)), X, 0.02)
    expect(guessPosition({ marks: [] }, views(), Float32Array.from(pts))).toBeNull()
    expect(guessPosition({ marks: [mark('a')] }, views(), new Float32Array(0))).toBeNull()
  })

  it('offers the photo with the better angle first, and never one that is marked', () => {
    const got = nextPhotos({ marks: [mark('a')] }, views(), X)
    expect(got.map((p) => p.imageId)).toEqual(['b', 'c', 'd'])
    expect(nextPhotos({ marks: [mark('a'), mark('b')] }, views(), X).map((p) => p.imageId)).toEqual(['c', 'd'])
    expect(nextPhotos({ marks: [mark('a')] }, views(), [0, 0, -5])).toEqual([])
  })
})

describe('two photos side by side', () => {
  // A camera over flat ground 100 below, turned about its axis: `deg` clockwise is how far
  // the ground looks turned in its picture against camera 0's.
  const above = (deg, C = [0, 0, 0], fx = 1000) => {
    const a = (deg * Math.PI) / 180
    const R = [
      [Math.cos(a), -Math.sin(a), 0],
      [Math.sin(a), Math.cos(a), 0],
      [0, 0, 1],
    ]
    return { cam: { ...camAt(C, R), K: { ...K, fx, fy: fx } } }
  }
  const P = [3, 4, 100]
  it('turns the second photo back by what the ground looks turned in it', () => {
    expect(turnToMatch(P, above(0), above(47, [5, 0, 0]))).toBeCloseTo(-47, 6)
    expect(turnToMatch(P, above(47), above(0, [5, 0, 0]))).toBeCloseTo(47, 6)
    // Opposite strips are a few degrees off a half turn: the borders stay straight.
    expect(turnToMatch(P, above(0), above(176))).toBe(180)
    expect(turnToMatch(P, above(0), above(-176))).toBe(180)
    expect(turnToMatch(P, above(0), above(5))).toBe(0)
    expect(turnToMatch([0, 0, -5], above(0), above(90))).toBe(0)
    expect(turnToMatch(null, above(0), above(90))).toBe(0)
  })
  it('compares the size of what both show', () => {
    // Half as far away, with twice the focal length.
    expect(sizeRatio(P, above(0), above(30, [0, 0, 50], 2000))).toBeCloseTo(4, 9)
    expect(sizeRatio(null, above(0), above(0))).toBe(1)
  })
})

describe('digitizedSet', () => {
  const place = ([x, y, z]) => [500000 + 10 * x, 5400000 + 10 * y, 100 + 10 * z]
  it('writes a height at every vertex, and says what it left out', async () => {
    const lines = [
      line(),
      line({ id: 'p', name: 'Roof', kind: 'polygon' }),
      line({
        id: 'q',
        name: 'Pit',
        kind: 'polygon',
        vertices: [
          [0, 0, 5],
          [1, 0, 5],
          [1, 1, 6],
        ].map((P, i) => ({ id: `q${i}`, marks: [mark('a', P), mark('b', P)] })),
      }),
    ]
    const { set, left, missing } = digitizedSet(await solveLines3d(lines, views()), { place, name: '3D lines' })
    const fc = polygonSetToGeoJson(set, { crs: 'EPSG:32632' })
    // The first line has two of three positions; the polygon with two has no shape.
    expect({ left, missing }).toEqual({ left: 1, missing: 1 })
    expect(fc.features.map((f) => [f.geometry.type, f.properties.name])).toEqual([
      ['Polygon', 'Pit'],
      ['LineString', 'Ridge'],
    ])
    near(fc.features[1].geometry.coordinates[0], place(X), 1e-4)
    expect(fc.features[1].properties).toMatchObject({ vertices: 2, rms_px: 0 })
    const ring = fc.features[0].geometry.coordinates[0]
    expect(ring).toHaveLength(4)
    expect(ring[3]).toEqual(ring[0])
    near(ring[2], place([1, 1, 6]), 1e-3)
    expect(fc.crs.properties.name).toBe('EPSG:32632')
    // Google Earth takes the heights as they are, not laid on the ground.
    const kml = vectorSetToKml(set, { toLonLat: ([x, y, z]) => [x / 1e5, y / 1e5, z] })
    expect(kml.match(/<altitudeMode>absolute</g)).toHaveLength(2)
    const [lon, lat, h] = /<LineString>.*?<coordinates>(\S+) /.exec(kml)[1].split(',').map(Number)
    near([lon * 1e5, lat * 1e5, h], place(X), 1e-3)
  })
  it('measures along the path, and round a polygon', () => {
    const p = [
      [0, 0, 0],
      [3, 4, 0],
      [3, 4, 12],
    ]
    expect(pathLength3d(p)).toBe(17)
    expect(pathLength3d(p, true)).toBe(30)
    expect(pathLength3d([p[0]], true)).toBe(0)
  })
})

describe('normalizeLines3d', () => {
  it('reads an absent or damaged document as no lines, and keeps one mark per photo', () => {
    for (const bad of [null, undefined, {}, { lines: 'x' }, 7]) expect(normalizeLines3d(bad)).toEqual([])
    const [l] = normalizeLines3d({
      lines: [
        null,
        {
          id: 'l',
          kind: 'circle',
          vertices: [
            {
              id: 'v',
              marks: [
                { imageId: 1, px: 1, py: 1 },
                { imageId: 1, px: 2, py: 2 },
                { imageId: 2, px: NaN, py: 1 },
              ],
            },
          ],
        },
      ],
    })
    expect(l).toMatchObject({ kind: 'line', vertices: [{ id: 'v', marks: [{ imageId: 1, px: 2, py: 2 }] }] })
    expect(l.name).toBeTruthy()
  })
})
