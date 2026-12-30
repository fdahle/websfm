// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { readFile } from 'node:fs/promises'
import proj4 from 'proj4'
import { beforeAll, describe, expect, it } from 'vitest'
import { detect, fromWorld, initWasm, localFrame, match, reconstruct, selectPairs, toWorld } from '../src/index.js'
import { distortPixel } from '../../../src/core/sfm/distortion.js'
import { ROOM, drawRoom } from './room.js'

const wasm = (path) => readFile(new URL(`../../../src/wasm/${path}`, import.meta.url))
const K = { fx: ROOM.focal, fy: ROOM.focal, cx: 319.5, cy: 239.5 }

let photos, images, pairs

beforeAll(async () => {
  await initWasm({
    detection: await wasm('detection/sift_bg.wasm'),
    matching: await wasm('matching/matching_bg.wasm'),
    reconstruction: await wasm('reconstruction/reconstruction_bg.wasm'),
  })
  photos = drawRoom(7)
  images = await Promise.all(
    photos.map(async (p) => ({
      id: p.id,
      features: await detect(p, { maxKeypoints: 1200 }),
      camera: { focal: 1.05 * ROOM.focal },
    })),
  )
  pairs = []
  for (const { a, b } of selectPairs(images)) {
    const [x, y] = [a, b].map((id) => images.find((im) => im.id === id).features)
    pairs.push({ a, b, ...(await match(x, y)) })
  }
}, 120_000)

// Where the photos show a point of the room (metres), for those that see it.
const marksOf = (P) =>
  photos.flatMap((p) => {
    const d = P.map((v, i) => v - p.center[i])
    const [x, y, z] = p.R.map((row) => row[0] * d[0] + row[1] * d[1] + row[2] * d[2])
    const m = distortPixel(K.cx + (K.fx * x) / z, K.cy + (K.fy * y) / z, K, ROOM.lens)
    return z > 0 && m.x > 5 && m.y > 5 && m.x < 634 && m.y < 474 ? [{ image: p.id, x: m.x, y: m.y }] : []
  })
// Points on the walls and the floor.
const TARGETS = [
  [0, 0.3, 0.4],
  [0, 1.1, 1.3],
  [0.4, 0, 1.2],
  [1.2, 0, 0.3],
  [0.7, 0.8, 0],
  [0.3, 1.2, 0],
]
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]))

describe('selectPairs', () => {
  const list = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, position: { x: 10 * i, y: 0 } }))
  const keys = (options, of = list) => selectPairs(of, options).map(({ a, b }) => `${a}-${b}`)

  it('takes every pair, neighbours in order, or the nearest cameras', () => {
    expect(keys({})).toHaveLength(15)
    expect(keys({ method: 'sequence', overlap: 1 })).toEqual(['p0-p1', 'p1-p2', 'p2-p3', 'p3-p4', 'p4-p5'])
    expect(keys({ method: 'sequence', overlap: 1, closed: true })).toHaveLength(6)
    expect(keys({ method: 'position', neighbors: 1, maxDistance: 5 })).toEqual([])
    const shuffled = [3, 0, 5, 1, 4, 2].map((i) => list[i])
    const near = selectPairs(shuffled, { method: 'position', neighbors: 2, maxDistance: 11 })
    expect(near.map(({ a, b }) => [a, b].sort().join('-')).sort()).toEqual([
      'p0-p1',
      'p1-p2',
      'p2-p3',
      'p3-p4',
      'p4-p5',
    ])
  })

  it('finds the photos that look alike', async () => {
    const other = await Promise.all(
      drawRoom(7, ROOM.lens, 500).map(async (p) => ({
        id: `other-${p.id}`,
        features: await detect(p, { maxKeypoints: 1200 }),
      })),
    )
    const mixed = images.flatMap((im, i) => [im, other[i]])
    const found = selectPairs(mixed, { method: 'similar', neighbors: 2 })
    const same = ({ a, b }) => a.startsWith('other') === b.startsWith('other')
    // Each photo's two likest are of its own room; the few pairs that spread over the set
    // may cross.
    for (const { id } of mixed)
      expect(found.filter((p) => same(p) && (p.a === id || p.b === id)).length).toBeGreaterThan(1)
    expect(found.filter(same).length).toBeGreaterThan(3 * found.filter((p) => !same(p)).length)
  }, 30_000)

  it('says what is missing', () => {
    expect(() => selectPairs(list, { method: 'near' })).toThrow('method is all')
    expect(() => selectPairs([{ id: 1 }, { id: 2 }], { method: 'position' })).toThrow('no position')
    expect(() =>
      selectPairs(
        Array.from({ length: 60 }, (_, id) => ({ id })),
        { method: 'similar' },
      ),
    ).toThrow('descriptors')
  })
})

describe('localFrame', () => {
  it('goes to metres and back', () => {
    const f = localFrame({ lon: 8.55, lat: 47.37, height: 400 })
    const above = f.toLocal({ lon: 8.55, lat: 47.37, height: 412 })
    expect(Math.hypot(above.x, above.y)).toBeLessThan(1e-6)
    expect(above.z).toBeCloseTo(12, 6)
    const p = f.toLocal({ lon: 8.56, lat: 47.38, height: 455 })
    // One hundredth of a degree there: 755.5 m east, 1111.9 m north (WGS84 radii).
    expect(p.x).toBeCloseTo(755.5, 0)
    expect(p.y).toBeCloseTo(1111.9, 0)
    const back = f.toLonLat(p)
    expect(back.lon).toBeCloseTo(8.56, 10)
    expect(back.lat).toBeCloseTo(47.38, 10)
    expect(back.height).toBeCloseTo(455, 5)
  })
})

describe('a model in the world', () => {
  const offset = [1200, -800, 45]
  const world = (P) => ({ x: P[0] + offset[0], y: P[1] + offset[1], z: P[2] + offset[2] })
  const inRoom = (m) => {
    const flat = toWorld(m.georeference, Float64Array.from(m.cameras.flatMap((c) => c.center)))
    return m.cameras.map((c, i) =>
      distance(
        [0, 1, 2].map((k) => flat[3 * i + k] - offset[k]),
        photos.find((p) => p.id === c.id).center,
      ),
    )
  }
  let gcps
  beforeAll(() => {
    gcps = TARGETS.map((P, i) => ({ name: `T${i}`, ...world(P), accuracy: 0.002, marks: marksOf(P), check: i > 3 }))
  })

  it('is placed by its GCPs, and the checkpoints say how well', async () => {
    const m = await reconstruct({ images, pairs, gcps })
    expect(m.georeference).toMatchObject({ from: 'gcps', count: 4 })
    expect(Math.max(...inRoom(m))).toBeLessThan(0.012)
    const checks = m.georeference.gcps.filter((g) => g.check)
    expect(checks.map((g) => g.name)).toEqual(['T4', 'T5'])
    for (const g of checks) expect(Math.hypot(...g.residual)).toBeLessThan(0.01)
    const one = Float64Array.from(m.cameras[2].center)
    expect(
      [...fromWorld(m.georeference, toWorld(m.georeference, one))]
        .map((v, i) => v - one[i])
        .every((v) => Math.abs(v) < 1e-9),
    ).toBe(true)
    expect(structuredClone(m.georeference)).toEqual(m.georeference)
  }, 60_000)

  it('is placed by the camera positions', async () => {
    const placed = images.map((im, i) => ({ ...im, position: { ...world(photos[i].center), accuracy: 0.01 } }))
    const m = await reconstruct({ images: placed, pairs })
    expect(m.georeference).toMatchObject({ from: 'positions', count: 7 })
    expect(Math.max(...inRoom(m))).toBeLessThan(0.01)
    // A wrong position: the residual names it.
    placed[3].position.z += 0.5
    placed[3].position.accuracy = 1
    const again = await reconstruct({ images: placed, pairs })
    const worst = again.georeference.positions.toSorted(
      (a, b) => Math.hypot(...b.residual) - Math.hypot(...a.residual),
    )[0]
    expect(worst.id).toBe('room-3')
    expect(worst.residual[2]).toBeLessThan(-0.45)
  }, 60_000)

  it('is placed in a map projection, its scale factor included', async () => {
    // A national grid whose scale is 0.3 % off here: a straight fit would be 3 mm a metre out.
    const def = '+proj=tmerc +lat_0=0 +lon_0=9 +k=0.997 +x_0=500000 +y_0=0 +ellps=WGS84 +units=m +no_defs'
    const crs = { epsg: 25832, toLonLat: (p) => proj4(def, 'WGS84', p), fromLonLat: (p) => proj4('WGS84', def, p) }
    const site = localFrame({ lon: 9.4, lat: 48.1, height: 0 })
    const onGrid = (P) => {
      const g = site.toLonLat({ x: 40 * P[0], y: 40 * P[1], z: 40 * P[2] })
      const [x, y] = crs.fromLonLat([g.lon, g.lat])
      return { x, y, z: g.height }
    }
    const targets = TARGETS.map((P, i) => ({ name: `T${i}`, ...onGrid(P), accuracy: 0.05, marks: marksOf(P) }))
    const m = await reconstruct({ images, pairs, gcps: targets, crs })
    expect(m.georeference.epsg).toBe(25832)
    const flat = toWorld(m.georeference, Float64Array.from(m.cameras.flatMap((c) => c.center)))
    m.cameras.forEach((c, i) => {
      const want = onGrid(photos.find((p) => p.id === c.id).center)
      expect(distance([...flat.subarray(3 * i, 3 * i + 3)], [want.x, want.y, want.z])).toBeLessThan(0.5)
    })
    expect(m.georeference.rms).toBeLessThan(0.2)
  }, 60_000)

  it('has no georeference without a survey, and says what is wrong with one', async () => {
    expect((await reconstruct({ images, pairs })).georeference).toBeNull()
    const run = (more) => reconstruct({ images, pairs, ...more })
    await expect(run({ gcps: [{ x: 1, y: 2, z: 3, marks: [] }] })).rejects.toThrow('accuracy')
    await expect(
      run({ gcps: [{ x: 1, y: 2, z: 3, accuracy: 1, marks: [{ image: 'no', x: 1, y: 1 }] }] }),
    ).rejects.toThrow('not in images')
    await expect(run({ gcps, crs: { epsg: 3857 } })).rejects.toThrow('toLonLat')
    const mercator = { toLonLat: (p) => proj4('EPSG:3857', 'WGS84', p) }
    const far = gcps.map((g) => ({ ...g, x: 1e6 + g.x, y: 6e6 + g.y }))
    await expect(run({ gcps: far, crs: mercator })).rejects.toThrow('conformal')
  }, 60_000)
})
