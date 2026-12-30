// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A flight 3 km up whose photos show every point where the air bends its ray to: the solve
// gives back the cameras it was made from, and the photos without the bend.
import { readFile } from 'node:fs/promises'
import proj4 from 'proj4'
import { beforeAll, describe, expect, it } from 'vitest'
import { initWasm, localFrame, reconstruct, toWorld, verify } from '../src/index.js'
import { toColmap } from '../src/colmap.js'
import { undistortPhoto } from '../src/formats.js'
import { addRefraction, refractionK } from '../../../src/core/sfm/refraction.js'

const wasm = (path) => readFile(new URL(`../../../src/wasm/${path}`, import.meta.url))
const SIZE = { width: 12000, height: 9000 }
const K = { fx: 10000, fy: 10000, cx: 5999.5, cy: 4499.5 }
const BASE = 400 // the ground's height above the sea
const HEIGHT = 3400
const frame = localFrame({ lon: 8.55, lat: 47.37, height: 0 })
const UTM = '+proj=utm +zone=32 +datum=WGS84 +units=m +no_defs'
const utm = {
  epsg: 32632,
  toLonLat: (p) => proj4(UTM, 'WGS84', p),
  fromLonLat: (p) => proj4('WGS84', UTM, p),
}
const inUtm = ([x, y, z]) => {
  const p = frame.toLonLat({ x, y, z })
  const [e, n] = proj4('WGS84', UTM, [p.lon, p.lat])
  return [e, n, p.height]
}

const centers = Array.from({ length: 9 }, (_, i) => [900 * ((i % 3) - 1), 900 * (Math.floor(i / 3) - 1), HEIGHT])
const points = Array.from({ length: 900 }, (_, i) => {
  const [x, y] = [150 * ((i % 30) - 14.5), 150 * (Math.floor(i / 30) - 14.5)]
  return [x + 40 * Math.sin(7 * i), y + 40 * Math.cos(5 * i), BASE + 150 * Math.sin(x / 400) * Math.cos(y / 500)]
})
const pinhole = (C, P) => {
  const [x, y, z] = [P[0] - C[0], C[1] - P[1], C[2] - P[2]]
  return { x: K.cx + (K.fx * x) / z, y: K.cy + (K.fy * y) / z }
}
// What the photo at C shows of P. The ground's height varies over the photo and the solver
// takes its median, so the photos are drawn with one height too.
const warp = { up: [0, 0, -1], k: refractionK(HEIGHT, BASE), cameraM: HEIGHT, groundM: BASE }
const shown = (C, P) => {
  const p = pinhole(C, P)
  return addRefraction(p.x, p.y, K, warp)
}
const inside = (p) => p.x > 0 && p.y > 0 && p.x < SIZE.width - 1 && p.y < SIZE.height - 1

let images, pairs, gcps
beforeAll(async () => {
  await initWasm({
    matching: await wasm('matching/matching_bg.wasm'),
    reconstruction: await wasm('reconstruction/reconstruction_bg.wasm'),
  })
  const seen = centers.map((C) =>
    points.flatMap((P, i) => {
      const p = shown(C, P)
      return inside(p) ? [{ i, ...p }] : []
    }),
  )
  images = seen.map((list, i) => ({
    id: `air-${i}`,
    camera: { focal: K.fx, fixed: true },
    features: {
      ...SIZE,
      count: list.length,
      keypoints: Float32Array.from(list.flatMap((p) => [p.x, p.y, p.x / SIZE.width, p.y / SIZE.height, 2, 1])),
      colors: null,
      descriptors: new Uint8Array(0),
      detectScale: 1,
    },
  }))
  pairs = []
  for (let a = 0; a < 9; a++)
    for (let b = a + 1; b < 9; b++) {
      const at = new Map(seen[b].map((p, k) => [p.i, k]))
      const matches = Uint32Array.from(seen[a].flatMap((p, k) => (at.has(p.i) ? [k, at.get(p.i)] : [])))
      if (matches.length < 100) continue
      const pair = await verify(images[a].features, images[b].features, matches)
      pairs.push({ a: images[a].id, b: images[b].id, ...pair })
    }
  gcps = [
    [-1800, -1600, 420],
    [1800, -1600, 380],
    [1800, 1600, 410],
    [-1800, 1600, 390],
    [0, 0, 400],
  ].map((P, i) => ({
    name: `P${i}`,
    P,
    accuracy: 0.02,
    marks: centers.flatMap((C, k) => {
      const p = shown(C, P)
      return inside(p) ? [{ image: `air-${k}`, x: p.x, y: p.y, accuracy: 0.1 }] : []
    }),
  }))
}, 60_000)

const solve = (place, crs, settings) =>
  reconstruct(
    {
      images,
      pairs,
      gcps: gcps.map(({ P, ...g }) => {
        const [x, y, z] = place(P)
        return { ...g, x, y, z }
      }),
      crs,
      scene: 'aerial',
    },
    { settings },
  )
// The largest distance of a camera from where it was drawn, in metres.
const off = (model, place) => {
  const world = toWorld(model.georeference, Float64Array.from(model.cameras.flatMap((c) => c.center)))
  return Math.max(
    ...model.cameras.map((c, i) => {
      const C = place(centers[Number(c.id.slice(4))])
      return Math.hypot(...C.map((v, k) => v - world[3 * i + k]))
    }),
  )
}

describe('the refraction of the air', () => {
  it('is taken out where the heights are known: a projection, or a localFrame', async () => {
    for (const [place, crs] of [
      [inUtm, utm],
      [(P) => P, frame],
    ]) {
      const m = await solve(place, crs)
      expect(m.cameras).toHaveLength(9)
      for (const { refraction: r } of m.cameras) {
        expect(r.k / warp.k).toBeCloseTo(1, 1)
        expect(r.cameraM - HEIGHT).toBeCloseTo(0, 0)
        // Straight down: the camera looks along z.
        expect(r.up[2]).toBeCloseTo(-1, 4)
      }
      expect(off(m, place)).toBeLessThan(0.02)
      expect(structuredClone(m)).toEqual(m)
      expect(Math.max(...m.points.errors)).toBeLessThan(0.05)
    }
  }, 60_000)

  it('is left in without them, or when it is turned off', async () => {
    const [plain, off_] = [await solve((P) => P, null), await solve(inUtm, utm, { atmosphericRefraction: 'off' })]
    for (const m of [plain, off_]) expect(m.cameras.every((c) => !c.refraction)).toBe(true)
    expect(off(plain, (P) => P)).toBeGreaterThan(0.05)
  }, 60_000)

  it('counts heights from the frame’s own', async () => {
    const high = localFrame({ lon: 8.55, lat: 47.37, height: 1000 })
    const place = ([x, y, z]) => {
      const p = high.toLocal(frame.toLonLat({ x, y, z }))
      return [p.x, p.y, p.z]
    }
    const m = await solve(place, high)
    expect(m.cameras[0].refraction.cameraM - HEIGHT).toBeCloseTo(0, 0)
    expect(off(m, place)).toBeLessThan(0.02)
  }, 60_000)

  it('comes out of the pictures with the lens', async () => {
    const m = await solve(inUtm, utm)
    // Straightened observations lie where a pinhole camera projects the points to.
    const { images: rows, points3D } = toColmap(m, { undistorted: true })
    let worst = 0
    for (const p of points3D)
      for (const [id, at] of p.track) {
        const { R, t } = m.cameras[id - 1]
        const X = R.map((r, i) => r[0] * p.xyz[0] + r[1] * p.xyz[1] + r[2] * p.xyz[2] + t[i])
        const [x, y] = rows[id - 1].points2D[at]
        worst = Math.max(
          worst,
          Math.hypot((K.fx * X[0]) / X[2] + K.cx + 0.5 - x, (K.fy * X[1]) / X[2] + K.cy + 0.5 - y),
        )
      }
    expect(worst).toBeLessThan(0.05)
    // The same in the photo itself, one strip of it: slopes of 20 levels a pixel.
    const strip = { ...m.cameras[0], height: 2, K: { ...K, cy: 0.5 } }
    const level = (x) => 20 * Math.abs((x % 24) - 12)
    const data = Uint8ClampedArray.from({ length: 4 * 2 * SIZE.width }, (_, i) => level((i >> 2) % SIZE.width))
    const photo = { data, width: SIZE.width, height: 2 }
    const straight = undistortPhoto(photo, strip)
    const x = 11885 // Of the upward slope, 0.27 px from where the photo shows it.
    const from = addRefraction(x, 0, strip.K, strip.refraction).x
    expect(from - x).toBeGreaterThan(0.2)
    expect(Math.abs(straight.data[4 * x] - level(from))).toBeLessThan(1)
    expect(Math.abs(level(x) - level(from))).toBeGreaterThan(4)
    expect(undistortPhoto(photo, strip, { keepLens: true }).data).toEqual(data)
  }, 60_000)
})
