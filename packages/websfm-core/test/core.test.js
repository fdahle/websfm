// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { readFile } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'
import { beforeAll, describe, expect, it } from 'vitest'
import * as core from '../src/index.js'
import { colmapFiles, toColmap } from '../src/colmap.js'
import { fitSimilarity } from '../../../src/core/products/georef.js'
import { parseColmapModel, parseColmapModelBin, lensFromCamera } from '../../../src/core/io/colmapModel.js'
import { distortPixel } from '../../../src/core/sfm/distortion.js'
import { ROOM, drawRoom } from './room.js'

const { detect, initWasm, match, reconstruct, verify } = core

const wasm = (path) => readFile(new URL(`../../../src/wasm/${path}`, import.meta.url))

let photos, features, pairs, model
const log = []
const fractions = []

beforeAll(async () => {
  await initWasm({
    detection: await wasm('detection/sift_bg.wasm'),
    matching: await wasm('matching/matching_bg.wasm'),
    reconstruction: await wasm('reconstruction/reconstruction_bg.wasm'),
  })
  photos = drawRoom()
  features = []
  for (const p of photos) features.push(await detect(p, { maxKeypoints: 1500 }))
  pairs = []
  for (let i = 0; i < photos.length; i++)
    for (let j = i + 1; j < photos.length; j++)
      pairs.push({ a: photos[i].id, b: photos[j].id, ...(await match(features[i], features[j])) })
  model = await reconstruct(
    { images: images(), pairs },
    { onLog: (e) => log.push(e), onProgress: (p) => fractions.push(p.fraction) },
  )
}, 120_000)

// No focal length given: 10 % off, as a wrong EXIF value would be.
const images = () =>
  photos.map((p, i) => ({ id: p.id, name: `${p.id}.jpg`, features: features[i], camera: { focal: 1.1 * ROOM.focal } }))

const degreesBetween = (A, B) => {
  let trace = 0
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) trace += A[r][c] * B[r][c]
  return (Math.acos(Math.min(1, (trace - 1) / 2)) * 180) / Math.PI
}
const mul = (A, B) => A.map((row) => [0, 1, 2].map((c) => row.reduce((s, v, k) => s + v * B[k][c], 0)))

describe('photos to a model', () => {
  it('places every photo where it was drawn from', () => {
    expect(model.unregistered).toEqual([])
    expect(model.cameras.map((c) => c.id).sort()).toEqual(photos.map((p) => p.id))
    const truth = new Map(photos.map((p) => [p.id, p]))
    const fit = fitSimilarity(model.cameras.map((c) => ({ src: c.center, dst: truth.get(c.id).center })))
    // 3.2 m from the corner: 5 mm is about a pixel.
    expect(fit.rms).toBeLessThan(0.005)
    for (const c of model.cameras)
      expect(degreesBetween(mul(c.R, transpose(fit.R)), truth.get(c.id).R)).toBeLessThan(0.1)
  })

  it('puts the points on the walls and the floor', () => {
    const truth = new Map(photos.map((p) => [p.id, p]))
    const { scale, R, t } = fitSimilarity(model.cameras.map((c) => ({ src: c.center, dst: truth.get(c.id).center })))
    const { positions, count } = model.points
    const off = []
    for (let i = 0; i < count; i++) {
      const p = R.map((row, r) => scale * row.reduce((s, v, k) => s + v * positions[3 * i + k], 0) + t[r])
      off.push(Math.min(...p.map(Math.abs)))
    }
    off.sort((a, b) => a - b)
    expect(count).toBeGreaterThan(800)
    expect(off[Math.floor(0.5 * count)]).toBeLessThan(0.005)
    expect(off[Math.floor(0.95 * count)]).toBeLessThan(0.03)
  })

  it('finds the focal length and the lens it was not told', () => {
    for (const c of model.cameras) {
      expect(Math.abs(c.K.fx / ROOM.focal - 1)).toBeLessThan(0.01)
      // The lens moves a corner pixel by about 13 px; the solved one agrees within half a pixel.
      const K = { fx: ROOM.focal, fy: ROOM.focal, cx: 319.5, cy: 239.5 }
      const ray = [250 / ROOM.focal, 180 / ROOM.focal]
      const drawn = distortPixel(K.cx + ROOM.focal * ray[0], K.cy + ROOM.focal * ray[1], K, ROOM.lens)
      const solved = distortPixel(c.K.cx + c.K.fx * ray[0], c.K.cy + c.K.fy * ray[1], c.K, c.lens)
      expect(Math.hypot(solved.x - drawn.x, solved.y - drawn.y)).toBeLessThan(3)
    }
  })

  it('gives each observation its keypoint, its pixel and a small error', () => {
    const { observations: o, errors, count } = model.points
    expect(o.start[count]).toBe(o.camera.length)
    for (let k = 0; k < o.camera.length; k += 97) {
      const f = features[photos.findIndex((p) => p.id === model.cameras[o.camera[k]].id)]
      expect([o.pixels[2 * k], o.pixels[2 * k + 1]]).toEqual([
        f.keypoints[6 * o.keypoint[k]],
        f.keypoints[6 * o.keypoint[k] + 1],
      ])
    }
    const sorted = [...errors].sort((a, b) => a - b)
    expect(sorted[Math.floor(count / 2)]).toBeLessThan(0.6)
    expect(sorted[count - 1]).toBeLessThan(6)
  })

  it('reports its progress and its log', () => {
    expect(fractions.length).toBeGreaterThan(5)
    expect(Math.min(...fractions)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...fractions)).toBeLessThanOrEqual(1)
    expect(log.length).toBeGreaterThan(5)
    for (const e of log) expect(typeof e.message).toBe('string')
  })

  it('returns plain data, and leaves its input as it was', async () => {
    expect(isDeepStrictEqual(structuredClone(model), model)).toBe(true)
    const before = structuredClone({ images: images(), pairs })
    const input = { images: images(), pairs }
    const again = await reconstruct(input)
    expect(isDeepStrictEqual(input, before)).toBe(true)
    // The same input gives the same model.
    expect(isDeepStrictEqual(again, model)).toBe(true)
  }, 60_000)
})

const transpose = (M) => [0, 1, 2].map((r) => [0, 1, 2].map((c) => M[c][r]))

describe('detect', () => {
  it('returns keypoints at the size of the photo a smaller copy was made from', async () => {
    const p = photos[0]
    const half = shrink(p)
    const [small, native] = [await detect(half), await detect({ ...half, nativeWidth: 640, nativeHeight: 480 })]
    expect(native.count).toBe(small.count)
    expect(native.detectScale).toBe(0.5)
    expect([native.width, native.height]).toEqual([640, 480])
    // Pixel centres: the small copy's pixel 0 covers pixels 0 and 1, so its centre is at 0.5.
    expect(native.keypoints[0]).toBeCloseTo(2 * small.keypoints[0] + 0.5, 3)
    expect(native.descriptors).toEqual(small.descriptors)
  })

  it('finds nothing under the mask', async () => {
    const mask = new Uint8Array(640 * 480)
    for (let i = 0; i < mask.length; i++) mask[i] = i % 640 < 320 ? 1 : 0
    const f = await detect(photos[0], { mask })
    expect(f.count).toBeGreaterThan(100)
    for (let i = 0; i < f.count; i++) expect(f.keypoints[6 * i]).toBeGreaterThan(319)
  })

  it('says what is wrong with its input', async () => {
    await expect(detect({ data: new Uint8Array(12), width: 2, height: 2 })).rejects.toThrow('RGBA')
    await expect(detect(null)).rejects.toThrow('ImageData')
    await expect(detect({ ...photos[0], nativeWidth: 100, nativeHeight: 100 })).rejects.toThrow('nativeWidth')
    await expect(detect(photos[0], { mask: new Uint8Array(4) })).rejects.toThrow('mask')
  })
})

describe('match and verify', () => {
  it('accepts neighbours, with matches on the epipolar lines', () => {
    const p = pairs[0]
    expect(p.status).toBe('accepted')
    expect(p.matches.length).toBe(2 * p.inliers)
    const errors = []
    for (let k = 0; k < p.matches.length; k += 2) {
      const [a, b] = [p.matches[k], p.matches[k + 1]]
      const x = [features[0].keypoints[6 * a], features[0].keypoints[6 * a + 1], 1]
      const y = [features[1].keypoints[6 * b], features[1].keypoints[6 * b + 1], 1]
      const l = p.F.map((row) => row.reduce((s, v, i) => s + v * x[i], 0))
      errors.push(Math.abs(y.reduce((s, v, i) => s + v * l[i], 0)) / Math.hypot(l[0], l[1]))
    }
    expect(Math.max(...errors)).toBeLessThan(4)
  })

  it('rejects photos of different things', async () => {
    const other = { data: new Uint8ClampedArray(4 * 640 * 480), width: 640, height: 480 }
    let s = 1
    for (let i = 0; i < other.data.length; i++) other.data[i] = (s = Math.imul(s, 48271) & 0x7fffffff) >> 16
    const noise = await detect(other)
    for (const quickReject of [false, true]) {
      const r = await match(features[0], noise, { quickReject })
      expect(r.status).toBe('rejected')
      expect(r.reason).toBeTruthy()
      expect(r.matches.length).toBe(0)
    }
  })

  it('verifies matches found elsewhere, and drops the wrong ones', async () => {
    const own = pairs[0].matches
    const wrong = [5, 900, 17, 40, 300, 2]
    const r = await verify(features[0], features[1], [...own, ...wrong])
    expect(r.status).toBe('accepted')
    expect(r.putatives).toBe(own.length / 2 + 3)
    expect(r.inliers).toBeGreaterThan(0.95 * (own.length / 2))
    expect(r.inliers).toBeLessThanOrEqual(own.length / 2)
    await expect(verify(features[0], features[1], [0, 99999])).rejects.toThrow('not there')
  })

  it('allows for a known lens', async () => {
    // Points in a box seen by two cameras a step apart and turned 25° to each other, through
    // a strong wide-angle lens: the epipolar lines are straight only once it is taken out.
    const K = { fx: 500, fy: 500, cx: 499.5, cy: 499.5 }
    const lens = { k1: -0.3, k2: 0.08 }
    const seen = (step, turn) => {
      const [c, s] = [Math.cos(turn), Math.sin(turn)]
      const keypoints = new Float32Array(6 * 200)
      for (let i = 0; i < 200; i++) {
        const [x, y, z] = [((i * 37) % 200) / 50 - 2, ((i * 71) % 200) / 50 - 2, 4 + ((i * 113) % 200) / 60]
        const [u, w] = [c * (x - step) - s * z, s * (x - step) + c * z]
        const p = distortPixel(K.cx + (K.fx * u) / w, K.cy + (K.fy * (y - step / 2)) / w, K, lens)
        keypoints.set([p.x, p.y], 6 * i)
      }
      return { width: 1000, height: 1000, count: 200, keypoints, colors: null, detectScale: 1 }
    }
    const [a, b] = [seen(0, 0), seen(0.8, -0.44)]
    const same = Array.from({ length: 400 }, (_, k) => k >> 1)
    const camera = { focal: 500, lens: { model: 'radial2', ...lens } }
    const known = await verify(a, b, same, { cameraA: camera, cameraB: camera })
    const unknown = await verify(a, b, same)
    expect(known.inliers).toBe(200)
    expect(unknown.inliers).toBeLessThan(185)
  })
})

describe('reconstruct', () => {
  it('keeps what is fixed', async () => {
    const camera = { focal: 1.05 * ROOM.focal, fixed: ['focal'] }
    const m = await reconstruct({ images: images().map((im) => ({ ...im, camera })), pairs })
    for (const c of m.cameras) expect(c.K.fx).toBeCloseTo(1.05 * ROOM.focal, 6)
  }, 60_000)

  it('takes a lens that is given', async () => {
    const camera = { focal: ROOM.focal, lens: { model: 'radial2', ...ROOM.lens }, fixed: true }
    const m = await reconstruct({ images: images().map((im) => ({ ...im, camera })), pairs })
    for (const c of m.cameras) expect(c.lens).toMatchObject(ROOM.lens)
  }, 60_000)

  it('gives cameras with different ids their own lens', async () => {
    const m = await reconstruct({
      images: images().map((im, i) => ({ ...im, camera: { ...im.camera, id: i % 2 } })),
      pairs,
    })
    const focals = new Set(m.cameras.map((c) => c.K.fx))
    expect(focals.size).toBe(2)
    expect(toColmap(m).cameras).toHaveLength(2)
  }, 60_000)

  it('takes the photos of one camera together, whatever else their EXIF tags say', async () => {
    const tags = (i) => ({
      ...{ Make: 'Maker', Model: 'One', FocalLengthIn35mmFormat: 31.5 },
      ...{ ExposureTime: 1 / (100 + 50 * i), ISO: 200, FNumber: 4, DateTimeOriginal: `2026:01:01 10:00:0${i}` },
    })
    const m = await reconstruct({
      images: images().map((im, i) => ({ ...im, camera: { exif: tags(i) } })),
      pairs,
    })
    expect(new Set(m.cameras.map((c) => JSON.stringify([c.K, c.lens]))).size).toBe(1)
    expect(m.cameras[2].exposure).toEqual({ exposureTime: 1 / 200, iso: 200, fNumber: 4 })
    // Two makes are two cameras, and a scanner's exposure is not the photo's.
    const two = images().map((im, i) => ({ ...im, camera: { exif: { ...tags(i), Make: i % 2 ? 'A' : 'Microtek' } } }))
    const n = await reconstruct({ images: two, pairs })
    expect(new Set(n.cameras.map((c) => c.K.fx)).size).toBe(2)
    const make = (c) => two.find((im) => im.id === c.id).camera.exif.Make
    expect(n.cameras.map((c) => !!c.exposure)).toEqual(n.cameras.map((c) => make(c) === 'A'))
  }, 60_000)

  it('solves photos through a fisheye lens', async () => {
    const lens = { k1: 0.04, k2: -0.01 }
    const drawn = drawRoom(5, { fisheye: true, ...lens })
    const camera = { focal: ROOM.focal, lens: { model: 'fisheye2', ...lens } }
    const list = []
    for (const p of drawn) list.push({ id: p.id, features: await detect(p, { maxKeypoints: 1200 }), camera })
    const found = []
    for (let i = 0; i < 5; i++)
      for (let j = i + 1; j < 5; j++) {
        const pair = await match(list[i].features, list[j].features, { cameraA: camera, cameraB: camera })
        found.push({ a: list[i].id, b: list[j].id, ...pair })
      }
    const m = await reconstruct({ images: list, pairs: found })
    const centers = new Map(drawn.map((p) => [p.id, p.center]))
    expect(m.cameras).toHaveLength(5)
    expect(fitSimilarity(m.cameras.map((c) => ({ src: c.center, dst: centers.get(c.id) }))).rms).toBeLessThan(0.005)
    expect(m.cameras[0].lens.model).toBe('fisheye')
    expect(toColmap(m).cameras[0].model).toBe('OPENCV_FISHEYE')
    expect([...m.points.errors].sort((a, b) => a - b)[m.points.count >> 1]).toBeLessThan(0.6)
  }, 60_000)

  it('takes the uneven, skewed pixels of a sensor (b1, b2)', async () => {
    const frame = { b1: 10, b2: -7 }
    const drawn = drawRoom(5, { ...ROOM.lens, ...frame })
    const solveWith = async (lens, { focal = ROOM.focal, fixed = true, settings } = {}) => {
      const camera = { focal, cx: 319.5, cy: 239.5, lens, fixed }
      const list = found.map((f, i) => ({ id: drawn[i].id, features: f, camera }))
      const pairs = []
      for (let i = 0; i < 5; i++)
        for (let j = i + 1; j < 5; j++) {
          const pair = await match(found[i], found[j], { cameraA: camera, cameraB: camera })
          pairs.push({ a: list[i].id, b: list[j].id, ...pair })
        }
      const m = await reconstruct({ images: list, pairs }, { settings })
      const centers = new Map(drawn.map((p) => [p.id, p.center]))
      const { rms } = fitSimilarity(m.cameras.map((c) => ({ src: c.center, dst: centers.get(c.id) })))
      return { m, rms, error: [...m.points.errors].sort((a, b) => a - b)[m.points.count >> 1] }
    }
    const found = []
    for (const p of drawn) found.push(await detect(p, { maxKeypoints: 1200 }))
    const known = { model: 'radial2', ...ROOM.lens, ...frame }
    for (const [lens, options] of [
      [known, {}],
      // A rational lens takes another way through the solver.
      [{ model: 'rational', ...ROOM.lens, k4: 1e-6, ...frame }, {}],
      // Asked to refine a focal length 2 % off and k1, the solver keeps b1 and b2.
      [known, { focal: 1.02 * ROOM.focal, fixed: false, settings: { refineIntrinsics: 'f,k1' } }],
    ]) {
      const { m, rms, error } = await solveWith(lens, options)
      expect(m.cameras).toHaveLength(5)
      expect(rms).toBeLessThan(0.002)
      expect(error).toBeLessThan(0.18)
      for (const c of m.cameras) {
        expect(c.lens).toMatchObject(frame)
        expect(Math.abs(c.K.fx / ROOM.focal - 1)).toBeLessThan(0.005)
      }
    }
    // Left out, they show: the terms do the work above, not the tolerance.
    const without = await solveWith({ model: 'radial2', ...ROOM.lens })
    expect(without.rms).toBeGreaterThan(0.004)
  }, 60_000)

  it('reports the photos nothing connects', async () => {
    const lone = { id: 7, features: features[0] }
    const m = await reconstruct({ images: [...images(), lone], pairs })
    expect(m.unregistered).toEqual([7])
  }, 60_000)

  it('says what is wrong with its input', async () => {
    const [a, b] = images()
    const pair = pairs[0]
    await expect(reconstruct({ images: [a], pairs })).rejects.toThrow('at least two')
    await expect(reconstruct({ images: [a, a], pairs })).rejects.toThrow('Two images')
    await expect(reconstruct({ images: [a, b], pairs: [] })).rejects.toThrow('No pair')
    await expect(reconstruct({ images: [a, b], pairs })).rejects.toThrow('not in images')
    await expect(reconstruct({ images: [a, b], pairs: [pair, { ...pair, a: pair.b, b: pair.a }] })).rejects.toThrow(
      'twice',
    )
    await expect(reconstruct({ images: [a, b], pairs: [{ ...pair, F: null }] })).rejects.toThrow('verify()')
    const lens = { model: 'fisheye', p1: 1 }
    await expect(reconstruct({ images: [{ ...a, camera: { lens } }, b], pairs: [pair] })).rejects.toThrow(
      'no term "p1"',
    )
    const skewed = { model: 'fisheye', b2: 1 }
    await expect(reconstruct({ images: [{ ...a, camera: { lens: skewed } }, b], pairs: [pair] })).rejects.toThrow(
      'no term "b2"',
    )
  })
})

describe('COLMAP', () => {
  it('is an entry of its own: the solver names no file format', () => {
    expect(Object.keys(core).filter((name) => /colmap|file|write/i.test(name))).toEqual([])
  })

  it('writes files that read back as the model', () => {
    const colmap = toColmap(model)
    expect(parseColmapModel(colmapFiles(model, { format: 'txt' }))).toEqual(colmap)
    expect(parseColmapModelBin(colmapFiles(model))).toEqual(colmap)
  })

  it('shares one camera, and its lens projects the points onto the photos', () => {
    const colmap = toColmap(model)
    expect(colmap.cameras).toHaveLength(1)
    const [cam] = colmap.cameras
    const lens = lensFromCamera(cam)
    const [fx, fy, cx, cy] = cam.params
    colmap.points3D.forEach((p, i) => {
      let sum = 0
      for (const [imageId, at] of p.track) {
        const im = colmap.images[imageId - 1]
        const { R } = model.cameras[imageId - 1]
        const X = R.map((row, r) => row.reduce((s, v, k) => s + v * p.xyz[k], 0) + im.t[r])
        const px = distortPixel((fx * X[0]) / X[2] + cx, (fy * X[1]) / X[2] + cy, { fx, fy, cx, cy }, lens)
        const [x, y, id] = im.points2D[at]
        expect(id).toBe(i + 1)
        sum += Math.hypot(px.x - x, px.y - y)
      }
      expect(sum / p.track.length).toBeCloseTo(p.error, 2)
    })
  })

  it('writes every lens with the terms COLMAP reads it by', () => {
    const lenses = {
      PINHOLE: null,
      OPENCV: { model: 'brown', k1: 0.1, k2: -0.02, p1: 0.001, p2: -0.002 },
      FULL_OPENCV: { model: 'rational', k1: 1, k2: 2, k3: 3, k4: 4, k5: 5, k6: 6, p1: 7, p2: 8 },
      OPENCV_FISHEYE: { model: 'fisheye', k1: 0.1, k2: 0.2, k3: 0.3, k4: 0.4 },
    }
    for (const [name, lens] of Object.entries(lenses)) {
      const [camera] = toColmap({ ...model, cameras: model.cameras.map((c) => ({ ...c, lens })) }).cameras
      expect(camera.model).toBe(name)
      const { model: _, ...terms } = lens ?? {}
      if (lens) expect(lensFromCamera(camera)).toMatchObject(terms)
      else expect(lensFromCamera(camera)).toBeNull()
    }
    // An uneven frame is a second focal length to COLMAP.
    const uneven = { ...model, cameras: model.cameras.map((c) => ({ ...c, lens: { model: 'brown', b1: 3 } })) }
    const [camera] = toColmap(uneven).cameras
    expect(camera.params[0] - model.cameras[0].K.fx).toBeCloseTo(3, 9)
    expect(camera.params[1]).toBe(model.cameras[0].K.fy)
    const skewed = { ...model, cameras: model.cameras.map((c) => ({ ...c, lens: { model: 'brown', b2: 3 } })) }
    expect(() => toColmap(skewed)).toThrow('undistorted')
    expect(toColmap(skewed, { undistorted: true }).cameras[0].model).toBe('PINHOLE')
  })

  it('straightens the observations for undistorted photos', () => {
    const colmap = toColmap(model, { undistorted: true })
    expect(colmap.cameras[0].model).toBe('PINHOLE')
    const [fx, fy, cx, cy] = colmap.cameras[0].params
    const off = colmap.points3D.map((p) => {
      const [imageId, at] = p.track[0]
      const { R, t } = model.cameras[imageId - 1]
      const X = R.map((row, r) => row.reduce((s, v, k) => s + v * p.xyz[k], 0) + t[r])
      const [x, y] = colmap.images[imageId - 1].points2D[at]
      return Math.hypot((fx * X[0]) / X[2] + cx - x, (fy * X[1]) / X[2] + cy - y)
    })
    expect(off.sort((a, b) => a - b)[Math.floor(off.length / 2)]).toBeLessThan(0.6)
  })
})

// Every second pixel's 2 × 2 mean.
function shrink({ data, width, height }) {
  const w = width / 2,
    h = height / 2
  const out = new Uint8ClampedArray(4 * w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 4; c++) {
        const at = (dx, dy) => data[4 * ((2 * y + dy) * width + 2 * x + dx) + c]
        out[4 * (y * w + x) + c] = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4
      }
  return { data: out, width: w, height: h }
}
