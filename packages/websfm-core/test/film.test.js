// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import { detect, initWasm, match, reconstruct } from '../src/index.js'
import { depthMaps, fuseDepthMaps } from '../src/dense.js'
import { buildDem, buildOrthophoto } from '../src/products.js'
import { undistortPhoto, transformsJson } from '../src/formats.js'
import { toColmap } from '../src/colmap.js'
import { classifyDetectionSlot } from '../../../src/core/sfm/fiducialModel.js'
import { fitSimilarity } from '../../../src/core/products/georef.js'
import { drawGround, groundColor, groundHeight, ROOM } from './room.js'

const wasm = (path) => readFile(new URL(`../../../src/wasm/${path}`, import.meta.url))

// A film camera of 56 mm whose picture is 64 × 48 mm, its marks around it, y up; the drawn
// photos' pixels are 0.1 mm of it. As on a real one, no two marks lie quite alike, which is
// what tells a scan turned on the scanner.
const PX = 0.1
const MARKS = {
  'corner-tl': [-36.12, 28.05],
  'corner-tr': [35.9, 27.93],
  'corner-br': [36.04, -28.11],
  'corner-bl': [-36, -28],
  'side-top': [0.07, 28.02],
  'side-right': [36, 0],
  'side-bottom': [0, -28],
  'side-left': [-35.95, 0.1],
}
const FILM = { focal: ROOM.focal * PX, marks: Object.entries(MARKS).map(([name, [x, y]]) => ({ name, x, y })) }
const CENTRE = [(ROOM.width - 1) / 2, (ROOM.height - 1) / 2]

/** A drawn photo as a scan: turned a little, stretched, shifted; `quarter`: lying on its side. */
function scanOf(photo, i, quarter = false) {
  const [w, h] = quarter ? [680, 860] : [860, 680]
  const angle = ((quarter ? 90 : 0) + 0.4 * i - 1.5) * (Math.PI / 180)
  const [c, s] = [Math.cos(angle), Math.sin(angle)]
  const [sx, sy] = [1.1 * (1 + 0.0003 * i), 1.1]
  const [ox, oy] = [w / 2 + 3 * i - 9, h / 2 - 2 * i + 5]
  // Drawn pixels from the picture's middle → the scan's.
  const toScan = (u, v) => [ox + sx * (c * u - s * v), oy + sy * (s * u + c * v)]
  const data = new Uint8ClampedArray(4 * w * h).fill(255)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [a, b] = [(x - ox) / sx, (y - oy) / sy]
      const px = c * a + s * b + CENTRE[0],
        py = -s * a + c * b + CENTRE[1]
      const x0 = Math.floor(px),
        y0 = Math.floor(py)
      const inside = x0 >= 0 && y0 >= 0 && x0 < photo.width - 1 && y0 < photo.height - 1
      for (let k = 0; k < 3; k++) {
        const at = (dx, dy) => photo.data[4 * ((y0 + dy) * photo.width + x0 + dx) + k]
        const [f, g] = [px - x0, py - y0]
        data[4 * (y * w + x) + k] = inside
          ? (1 - g) * ((1 - f) * at(0, 0) + f * at(1, 0)) + g * ((1 - f) * at(0, 1) + f * at(1, 1))
          : 20
      }
    }
  const fiducials = Object.values(MARKS).map(([mx, my]) => {
    const [x, y] = toScan(mx / PX, -my / PX)
    // Named by where it lies in this scan, as findFiducials does.
    return { name: classifyDetectionSlot(x, y, w, h), x, y }
  })
  const corners = [
    [-CENTRE[0], -CENTRE[1]],
    [CENTRE[0], CENTRE[1]],
  ]
  return { ...photo, data, width: w, height: h, fiducials, toScan, corners }
}

const maskOf = ({ data, width, height }) =>
  Uint8Array.from({ length: width * height }, (_, i) => (data[4 * i] === 20 && data[4 * i + 1] === 20 ? 1 : 0))

let scans, features, pairs, model
const inputs = () =>
  scans.map((s, i) => ({
    id: s.id,
    features: features[i],
    fiducials: s.fiducials,
    camera: { film: FILM, lens: { model: 'brown', ...ROOM.lens } },
  }))

beforeAll(async () => {
  await initWasm({
    detection: await wasm('detection/sift_bg.wasm'),
    matching: await wasm('matching/matching_bg.wasm'),
    reconstruction: await wasm('reconstruction/reconstruction_bg.wasm'),
  })
  scans = drawGround().map((p, i) => scanOf(p, i, i === 4))
  for (const s of scans) s.mask = maskOf(s)
  features = []
  for (const s of scans) features.push(await detect(s, { maxKeypoints: 1200, mask: s.mask }))
  pairs = []
  for (let i = 0; i < scans.length; i++)
    for (let j = i + 1; j < scans.length; j++)
      pairs.push({ a: scans[i].id, b: scans[j].id, ...(await match(features[i], features[j], { quickReject: true })) })
  model = await reconstruct({ images: inputs(), pairs, scene: 'aerial' })
}, 180_000)

const truth = () => new Map(scans.map((s) => [s.id, s]))
const placed = () => fitSimilarity(model.cameras.map((c) => ({ src: c.center, dst: truth().get(c.id).center })))

describe('scanned film', () => {
  it('is solved in the film’s own frame, however each scan lay', () => {
    expect(model.unregistered).toEqual([])
    const { rms, scale } = placed()
    // 3 m up a drawn pixel is 5 mm.
    expect(rms).toBeLessThan(0.01)
    expect(scale).toBeGreaterThan(0)
    const [first] = model.cameras
    for (const c of model.cameras) {
      expect(c.film.frame).toEqual(first.film.frame)
      expect(c.K).toEqual(first.K)
      expect((c.K.fx * c.film.frame.pitchMm) / FILM.focal).toBeCloseTo(1, 2)
      expect(c.film.transform.rmsUm).toBeLessThan(1)
      const s = truth().get(c.id)
      expect([c.width, c.height]).toEqual([s.width, s.height])
    }
  })

  it('keeps the scans’ own pixels in its observations, and their errors small', () => {
    const { observations: o, count, errors } = model.points
    const at = new Map(scans.map((s, i) => [s.id, features[i].keypoints]))
    for (let k = 0; k < o.camera.length; k += 97) {
      const kps = at.get(model.cameras[o.camera[k]].id)
      expect(o.pixels[2 * k]).toBe(kps[6 * o.keypoint[k]])
      expect(o.pixels[2 * k + 1]).toBe(kps[6 * o.keypoint[k] + 1])
    }
    expect(count).toBeGreaterThan(500)
    expect(errors.reduce((s, e) => s + e, 0) / count).toBeLessThan(0.7)
  })

  it('places the model by GCPs marked in the scans', async () => {
    const places = [
      [-1, -0.9, 0],
      [1, -0.8, 0],
      [0.9, 1, 0],
      [-0.8, 0.9, 0],
      [0.1, 0.1, 0.3],
    ]
    const K = { fx: ROOM.focal, cx: CENTRE[0], cy: CENTRE[1] }
    const gcps = places.map(([x, y, z], i) => ({
      name: `g${i}`,
      x: 100 + 10 * x,
      y: 200 + 10 * y,
      z: 10 * z,
      accuracy: 0.02,
      check: i === 4,
      marks: scans.flatMap((s) => {
        // Straight down: x to the east, y to the south.
        const d = s.center[2] - z
        const [u, v] = [(x - s.center[0]) / d, -(y - s.center[1]) / d]
        const r2 = u * u + v * v
        const f = K.fx * (1 + ROOM.lens.k1 * r2 + ROOM.lens.k2 * r2 * r2)
        if (Math.abs(f * u) > 300 || Math.abs(f * v) > 220) return []
        const [px, py] = s.toScan(f * u, f * v)
        return [{ image: s.id, x: px, y: py, accuracy: 0.5 }]
      }),
    }))
    const { georeference } = await reconstruct({ images: inputs(), pairs, gcps, scene: 'aerial' })
    expect(georeference.from).toBe('gcps')
    for (const g of georeference.gcps) {
      expect(Math.hypot(...g.residual), g.name).toBeLessThan(0.06)
      expect(g.pixels).toBeLessThan(1)
    }
  }, 60_000)

  it('refuses scans without enough marks, and cameras given twice', async () => {
    const few = inputs()
    few[2].fiducials = few[2].fiducials.slice(0, 2)
    await expect(reconstruct({ images: few, pairs })).rejects.toThrow(/"ground-2" has 2 of its camera's fiducial marks/)
    const both = inputs()
    both[0].camera = { ...both[0].camera, focal: 500 }
    await expect(reconstruct({ images: both, pairs })).rejects.toThrow(/in millimetres/)
    const flat = inputs()
    flat[0].camera = { film: { ...FILM, marks: FILM.marks.slice(0, 2) } }
    await expect(reconstruct({ images: flat, pairs })).rejects.toThrow(/three marks/)
  })

  it('gives depth maps, a cloud, a DEM and an orthophoto', async () => {
    // Under 5 % of the sparse points are on the block, which on ground this flat is too few
    // for the depth range to reach its top (core/dense/depthMap.js seedDepthFromSparse).
    const onBlock = (x, y) => Math.max(Math.abs(x), Math.abs(y)) < 0.5
    const maps = await depthMaps(
      { model, photos: scans },
      { maxSize: 160, maxSources: 3, gpu: false, scene: 'aerial', settings: { iterations: 2 } },
    )
    expect(maps).toHaveLength(9)
    const cloud = await fuseDepthMaps(maps, { scene: 'aerial' })
    const sim = placed()
    const georeference = { ...sim, local: null, epsg: null, metresPerUnit: 1 }
    const surface = await buildDem({ cloud, model }, { georeference, gsd: 0.02 })
    let wrong = 0,
      seen = 0
    const cell = (x, y) => [
      Math.floor((x - surface.originX) / surface.gsd),
      Math.floor((surface.originY - y) / surface.gsd),
    ]
    for (let x = -0.9; x <= 0.9; x += 0.06)
      for (let y = -0.9; y <= 0.9; y += 0.06) {
        if (onBlock(x, y)) continue
        const [c, r] = cell(x, y)
        const z = surface.heights[r * surface.width + c]
        if (Number.isNaN(z)) continue
        seen++
        if (Math.abs(z) > 0.03) wrong++
      }
    expect(seen).toBeGreaterThan(500)
    expect(wrong / seen).toBeLessThan(0.05)

    const ortho = await buildOrthophoto({ surface, maps, model, photos: scans }, { georeference, gsd: 0.01 })
    expect(ortho.coveredCells / (ortho.width * ortho.height)).toBeGreaterThan(0.8)
    const { fromArrayBuffer } = await import('geotiff')
    const tiff = await fromArrayBuffer(await ortho.geotiff.arrayBuffer())
    const rgb = await (await tiff.getImage()).readRasters({ interleave: true })
    const bands = rgb.length / (ortho.width * ortho.height)
    let sum = 0,
      n = 0
    for (let x = -0.9; x <= 0.9; x += 0.05)
      for (let y = -0.9; y <= 0.9; y += 0.05) {
        const c = Math.floor((x - ortho.originX) / ortho.gsd),
          r = Math.floor((ortho.originY - y) / ortho.gsd)
        if (onBlock(x, y)) continue
        const want = groundColor(ortho.originX + (c + 0.5) * ortho.gsd, ortho.originY - (r + 0.5) * ortho.gsd)
        for (let k = 0; k < 3; k++) sum += Math.abs(rgb[bands * (r * ortho.width + c) + k] - want[k])
        n += 3
      }
    // The pattern swings over some 200 grey levels: read from the wrong place it is off by 40.
    expect(sum / n).toBeLessThan(18)
  }, 120_000)

  it('lays a scan straight, for programs that know no film', () => {
    const camera = model.cameras.find((c) => c.id === 'ground-4')
    const scan = truth().get('ground-4')
    const { data, width, height } = undistortPhoto(scan, camera)
    expect([width, height]).toEqual([camera.film.frame.width, camera.film.frame.height])
    const kept = toColmap({ ...model, cameras: model.cameras })
    const flat = toColmap(model, { undistorted: true })
    expect(flat.cameras).toHaveLength(1)
    expect(flat.cameras[0]).toMatchObject({ model: 'PINHOLE', width, height })
    expect(kept.cameras[0]).toMatchObject({ model: 'OPENCV', width, height })
    expect(transformsJson(model).frames[0]).toMatchObject({ w: width, h: height })
    // The straightened picture shows at each point's place what the ground has there.
    const sim = placed()
    const image = flat.images.find((im) => im.name === 'ground-4')
    const world = (X) => sim.R.map((r, i) => sim.scale * (r[0] * X[0] + r[1] * X[1] + r[2] * X[2]) + sim.t[i])
    let sum = 0,
      n = 0
    for (const [px, py, id] of image.points2D) {
      const [x, y, z] = world(flat.points3D[id - 1].xyz)
      if (Math.abs(z - groundHeight(x, y)) > 0.02) continue
      const o = 4 * (Math.floor(py) * width + Math.floor(px))
      const want = groundColor(x, y)
      for (let k = 0; k < 3; k++) sum += Math.abs(data[o + k] - want[k])
      n += 3
    }
    expect(n).toBeGreaterThan(300)
    expect(sum / n).toBeLessThan(18)
    // Its first corner is off the scan.
    expect([...data.subarray(0, 3)].every((v) => v <= 20)).toBe(true)
  })
})
