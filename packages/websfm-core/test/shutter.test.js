// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A drone that photographs without stopping, its sensor read row by row: every point is where
// the camera saw it from when it read that row. The solve gives back the readout time, the
// speed and the cameras, and the photos as taken at one instant.
import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import { initWasm, reconstruct, toWorld, verify } from '../src/index.js'
import { toColmap } from '../src/colmap.js'
import { undistortPhoto } from '../src/formats.js'

const wasm = (path) => readFile(new URL(`../../../src/wasm/${path}`, import.meta.url))
const SIZE = { width: 1000, height: 750 }
const K = { fx: 1000, fy: 1000, cx: 499.5, cy: 374.5 }
const SPEED = 10,
  READOUT = 0.03,
  EVERY = 1.25 // seconds
// Two strips 50 m up, the second flown back.
const flight = Array.from({ length: 14 }, (_, i) => {
  const back = i >= 7
  const along = SPEED * EVERY * ((back ? 13 - i : i) - 3)
  return { center: [along, back ? 9 : -9, 50], velocity: [back ? -SPEED : SPEED, 0, 0] }
})
const points = Array.from({ length: 1500 }, (_, i) => {
  const [x, y] = [2.2 * ((i % 50) - 24.5), 2.2 * (Math.floor(i / 50) - 14.5)]
  return [x + 0.7 * Math.sin(7 * i), y + 0.7 * Math.cos(5 * i), 0.8 * Math.sin(x / 7) * Math.cos(y / 9)]
})
const pinhole = (C, P) => {
  const [x, y, z] = [P[0] - C[0], C[1] - P[1], C[2] - P[2]]
  return { x: K.cx + (K.fx * x) / z, y: K.cy + (K.fy * y) / z }
}
// How far into the readout a pixel is read, from its middle: a landscape photo from the top
// down, one with EXIF orientation 6 (held upright, shown turned) from the right to the left.
const READ = {
  1: { direction: 'down', at: (p) => p.y / SIZE.height - 0.5 },
  6: { direction: 'left', at: (p) => 0.5 - p.x / SIZE.width },
}
const shown = ({ center, velocity }, P, orientation) => {
  let p = pinhole(center, P)
  for (let i = 0; i < 20; i++) {
    const s = READOUT * READ[orientation].at(p)
    p = pinhole(
      center.map((c, k) => c + s * velocity[k]),
      P,
    )
  }
  return p
}
const inside = (p) => p.x > 0 && p.y > 0 && p.x < SIZE.width - 1 && p.y < SIZE.height - 1
const timeOf = (i) => {
  const ms = 1250 * i + (i >= 7 ? 60_000 : 0)
  const two = (v) => String(v).padStart(2, '0')
  return {
    DateTimeOriginal: `2026:05:01 10:${two(Math.floor(ms / 60_000))}:${two(Math.floor(ms / 1000) % 60)}`,
    SubSecTimeOriginal: String(ms % 1000).padStart(3, '0'),
  }
}

async function fly(orientation) {
  const seen = flight.map((c) =>
    points.flatMap((P, i) => {
      const p = shown(c, P, orientation)
      return inside(p) ? [{ i, ...p }] : []
    }),
  )
  const images = seen.map((list, i) => ({
    id: i,
    camera: { focal: K.fx, fixed: true, exif: { Orientation: orientation, ...timeOf(i) } },
    features: {
      ...SIZE,
      count: list.length,
      keypoints: Float32Array.from(list.flatMap((p) => [p.x, p.y, p.x / SIZE.width, p.y / SIZE.height, 2, 1])),
      colors: null,
      descriptors: new Uint8Array(0),
      detectScale: 1,
    },
  }))
  const pairs = []
  for (let a = 0; a < seen.length; a++)
    for (let b = a + 1; b < seen.length; b++) {
      const at = new Map(seen[b].map((p, k) => [p.i, k]))
      const matches = Uint32Array.from(seen[a].flatMap((p, k) => (at.has(p.i) ? [k, at.get(p.i)] : [])))
      if (matches.length < 100) continue
      const options = { ransacThresholdPx: 8 }
      pairs.push({ a, b, ...(await verify(images[a].features, images[b].features, matches, options)) })
    }
  const gcps = [
    [-40, -20, 0.3],
    [40, -20, -0.2],
    [40, 20, 0.1],
    [-40, 20, -0.4],
    [0, 0, 0.5],
  ].map((P, i) => ({
    name: `P${i}`,
    ...{ x: P[0], y: P[1], z: P[2] },
    accuracy: 0.01,
    check: i === 4,
    marks: flight.flatMap((c, image) => {
      const p = shown(c, P, orientation)
      return inside(p) ? [{ image, x: p.x, y: p.y, accuracy: 0.1 }] : []
    }),
  }))
  return { images, pairs, gcps, scene: 'aerial' }
}

// The largest distance of a camera from where it flew, in metres.
const off = (m) => {
  const world = toWorld(m.georeference, Float64Array.from(m.cameras.flatMap((c) => c.center)))
  return Math.max(...m.cameras.map((c, i) => Math.hypot(...flight[c.id].center.map((v, k) => v - world[3 * i + k]))))
}

const taken = {}
beforeAll(async () => {
  await initWasm({
    matching: await wasm('matching/matching_bg.wasm'),
    reconstruction: await wasm('reconstruction/reconstruction_bg.wasm'),
  })
  for (const orientation of [1, 6]) {
    const input = await fly(orientation)
    taken[orientation] = { input, model: await reconstruct(input) }
  }
}, 120_000)

describe.each([1, 6])('a rolling shutter, photos of EXIF orientation %i', (orientation) => {
  it('is solved from the capture times', () => {
    const { model: m } = taken[orientation]
    expect(m.cameras).toHaveLength(14)
    const { scale, R } = m.georeference
    for (const { id, rollingShutter: s } of m.cameras) {
      expect(s.direction).toBe(READ[orientation].direction)
      expect(s.readout / READOUT).toBeCloseTo(1, 1)
      const velocity = R.map((r) => scale * r.reduce((sum, v, k) => sum + v * s.velocity[k], 0))
      velocity.forEach((v, k) => expect(v - flight[id].velocity[k]).toBeCloseTo(0, 0))
    }
    expect(off(m)).toBeLessThan(0.05)
    // Errors and marks are measured with the motion in.
    expect(Math.max(...m.points.errors)).toBeLessThan(0.1)
    for (const g of m.georeference.gcps) {
      expect(g.pixels).toBeLessThan(0.1)
      expect(Math.hypot(...g.residual)).toBeLessThan(0.02)
    }
    expect(structuredClone(m)).toEqual(m)
  })

  it('comes out of the photos with the lens', () => {
    const { model: m } = taken[orientation]
    // Straightened observations lie where a camera that stood still projects the points to, but
    // for the shift times a point's distance from the plane through the ground: 0.05 px here.
    const { images: rows, points3D } = toColmap(m, { undistorted: true })
    let worst = 0
    for (const p of points3D)
      for (const [id, at] of p.track) {
        const { R, t } = m.cameras[id - 1]
        const X = R.map((r, i) => r[0] * p.xyz[0] + r[1] * p.xyz[1] + r[2] * p.xyz[2] + t[i])
        const [x, y] = rows[id - 1].points2D[at]
        const own = [(K.fx * X[0]) / X[2] + K.cx + 0.5, (K.fy * X[1]) / X[2] + K.cy + 0.5]
        worst = Math.max(worst, Math.hypot(own[0] - x, own[1] - y))
      }
    expect(worst).toBeLessThan(0.1)

    // The same in the pixels: 5 levels a pixel along the flight.
    const { width, height } = SIZE
    const level = (x) => 5 * Math.abs((x % 100) - 50)
    const data = new Uint8ClampedArray(4 * width * height).map((_, i) => level((i >> 2) % width))
    const c = m.cameras.find((c) => c.id === 3)
    const straight = undistortPhoto({ data, width, height }, c)
    const ground = (x, y) => [
      flight[3].center[0] + (50 * (x - K.cx)) / K.fx,
      flight[3].center[1] - (50 * (y - K.cy)) / K.fy,
      0,
    ]
    for (const [x, y] of [
      [120, 40],
      [820, 700],
    ]) {
      const from = shown(flight[3], ground(x, y), orientation).x
      expect(Math.abs(from - x)).toBeGreaterThan(1)
      expect(Math.abs(straight.data[4 * (y * width + x)] - level(from))).toBeLessThan(1.5)
    }
  })
})

describe('without a rolling shutter', () => {
  it('is what a model has when it is off, or the capture times are missing', async () => {
    const { input } = taken[1]
    const still = await reconstruct(input, { settings: { rollingShutter: 'off' } })
    const images = input.images.map((im) => ({ ...im, camera: { ...im.camera, exif: undefined } }))
    const untimed = await reconstruct({ ...input, images })
    for (const m of [still, untimed]) {
      expect(m.cameras.every((c) => !c.rollingShutter)).toBe(true)
      expect(off(m)).toBeGreaterThan(4 * off(taken[1].model))
    }
  }, 60_000)
})
