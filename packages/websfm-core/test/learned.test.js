// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import { detect, initWasm, match, reconstruct, selectPairs } from '../src/index.js'
import { createDetector, createLightGlue } from '../src/learned.js'
import { fitSimilarity } from '../../../src/core/products/georef.js'
import { drawRoom, ROOM } from './room.js'

const wasm = (path) => readFile(new URL(`../../../src/wasm/${path}`, import.meta.url))
const BYTES = new Uint8Array(8)

beforeAll(async () => {
  await initWasm({
    detection: await wasm('detection/sift_bg.wasm'),
    matching: await wasm('matching/matching_bg.wasm'),
    reconstruction: await wasm('reconstruction/reconstruction_bg.wasm'),
  })
})

// A runtime whose detector finds the photo's bright dots, and whose LightGlue pairs equal
// descriptors: what goes in and out of a model, without one.
function standIn() {
  const seen = { sessions: [], running: 0, overlap: false, released: 0, inputs: [] }
  class Tensor {
    constructor(type, data, dims) {
      Object.assign(this, { type, data, dims })
    }
  }
  const dots = ({ data, dims: [, , h, w] }) => {
    const found = []
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[y * w + x] > 0.5) found.push([x, y])
    const desc = new Float32Array(found.length * 128)
    // The green value names a dot.
    found.forEach(([x, y], i) => (desc[128 * i + Math.round(255 * data[w * h + y * w + x])] = 1))
    return {
      keypoints: new Tensor('float32', Float32Array.from(found.flat()), [1, found.length, 2]),
      descriptors: new Tensor('float32', desc, [1, found.length, 128]),
      scores: new Tensor('float32', new Float32Array(found.length).fill(0.9), [1, found.length]),
    }
  }
  const glue = ({ desc0, desc1 }) => {
    const name = (d, i) => d.data.subarray(128 * i, 128 * i + 128).indexOf(1)
    const pairs = []
    for (let i = 0; i < desc0.dims[1]; i++)
      for (let j = 0; j < desc1.dims[1]; j++) if (name(desc0, i) === name(desc1, j)) pairs.push(i, j)
    return {
      matches0: new Tensor('int64', BigInt64Array.from(pairs.map(BigInt)), [pairs.length / 2, 2]),
      mscores0: new Tensor('float32', new Float32Array(pairs.length / 2).fill(seen.confidence ?? 0.9), [
        pairs.length / 2,
      ]),
    }
  }
  const create = async (model, options) => {
    seen.sessions.push({ model, options })
    const detector = model[0] === 1
    return {
      inputNames: detector ? ['image'] : ['kpts0', 'kpts1', 'desc0', 'desc1'],
      outputNames: detector ? ['keypoints', 'descriptors', 'scores'] : ['matches0', 'mscores0'],
      async run(feeds) {
        seen.overlap ||= seen.running > 0
        seen.running++
        await new Promise((r) => setTimeout(r, 2))
        seen.running--
        seen.inputs.push(feeds)
        return detector ? dots(feeds.image) : glue(feeds)
      },
      release: async () => void seen.released++,
    }
  }
  return { ort: { Tensor, InferenceSession: { create } }, seen }
}

const DETECTOR = Uint8Array.of(1),
  MATCHER = Uint8Array.of(2)

// 120 named dots of a scene with depth, seen from `shift` to the side.
function dotted(shift, width = 320, height = 240) {
  const data = new Uint8ClampedArray(4 * width * height)
  const at = []
  for (let i = 0; i < 120; i++) {
    const depth = 1 + ((i * 37) % 23) / 10
    const x = Math.round(40 + ((i * 71) % 220) + (30 * shift) / depth),
      y = 10 + ((i * 53) % 220)
    data.set([255, i, 0, 255], 4 * (y * width + x))
    at.push([x, y])
  }
  return { data, width, height, at }
}

describe('a learned detector', () => {
  it('gives the photo’s own pixels, floats and the detector’s name', async () => {
    const { ort, seen } = standIn()
    const aliked = createDetector({ ort, model: DETECTOR })
    const photo = dotted(0)
    const f = await aliked.detect(photo)
    expect(f).toMatchObject({ width: 320, height: 240, detector: 'aliked', descriptorSize: 128, detectScale: 1 })
    expect(f.count).toBe(new Set(photo.at.map(String)).size)
    expect(f.descriptors).toBeInstanceOf(Float32Array)
    const own = new Set(photo.at.map(String))
    for (let i = 0; i < f.count; i++) expect(own.has(`${f.keypoints[6 * i]},${f.keypoints[6 * i + 1]}`)).toBe(true)
    expect(seen.sessions[0].options.executionProviders).toEqual(['cpu'])
  })

  it('keeps the photo’s pixels when the detector sees it turned', async () => {
    const { ort, seen } = standIn()
    const aliked = createDetector({ ort, model: DETECTOR })
    const photo = dotted(0)
    const before = photo.data.slice()
    const places = (f) =>
      Array.from({ length: f.count }, (_, i) => [0, 1].map((k) => f.keypoints[6 * i + k].toFixed(3)).join()).sort()
    const straight = places(await aliked.detect(photo))
    for (const [turn, dims] of [
      [90, [1, 3, 320, 240]],
      [180, [1, 3, 240, 320]],
      [270, [1, 3, 320, 240]],
    ]) {
      const f = await aliked.detect(photo, { turn })
      expect(seen.inputs.at(-1).image.dims).toEqual(dims)
      expect(places(f)).toEqual(straight)
      expect(f.turn).toBe(turn)
    }
    expect(photo.data).toEqual(before)
    await expect(aliked.detect(photo, { turn: 1 })).rejects.toThrow(/degrees/)
  })

  it('makes a large photo smaller, and leaves out what the mask covers', async () => {
    const { ort, seen } = standIn()
    const aliked = createDetector({ ort, model: DETECTOR })
    const photo = dotted(0)
    const mask = new Uint8Array(320 * 240)
    for (let i = 0; i < mask.length; i++) mask[i] = i % 320 < 160 ? 1 : 0
    const f = await aliked.detect(photo, { mask })
    expect(f.count).toBeGreaterThan(20)
    for (let i = 0; i < f.count; i++) expect(f.keypoints[6 * i]).toBeGreaterThanOrEqual(159)
    await aliked.detect(photo, { maxDim: 160 })
    expect(seen.inputs[1].image.dims).toEqual([1, 3, 120, 160])
  })

  it('runs one photo at a time and frees its model', async () => {
    const { ort, seen } = standIn()
    const aliked = createDetector({ ort, model: DETECTOR })
    await Promise.all([0, 1, 2].map((s) => aliked.detect(dotted(s))))
    expect(seen.overlap).toBe(false)
    expect(seen.sessions).toHaveLength(1)
    await aliked.close()
    expect(seen.released).toBe(1)
  })

  it('never mixes two sets of weights', async () => {
    const { ort, seen } = standIn()
    const other = Uint8Array.of(1, 7)
    await createDetector({ ort, model: DETECTOR }).detect(dotted(0))
    await createDetector({ ort, model: other }).detect(dotted(0))
    expect(seen.sessions.map((s) => s.model)).toEqual([DETECTOR, other])
  })

  it('says what is missing', () => {
    const { ort } = standIn()
    expect(() => createDetector({ model: BYTES })).toThrow(/needs ort/)
    expect(() => createDetector({ ort })).toThrow(/needs model/)
    expect(() => createDetector({ ort, model: BYTES, detector: 'orb' })).toThrow(/use superpoint, disk, aliked/)
    expect(() => createLightGlue({ ort, model: BYTES, detector: 'orb' })).toThrow(/no LightGlue/)
  })
})

describe('LightGlue', () => {
  const twoPhotos = async (kit) => {
    const aliked = createDetector({ ort: kit.ort, model: DETECTOR })
    return Promise.all([aliked.detect(dotted(0)), aliked.detect(dotted(1))])
  }

  it('matches and verifies', async () => {
    const kit = standIn()
    const [a, b] = await twoPhotos(kit)
    const glue = createLightGlue({ ort: kit.ort, model: MATCHER })
    const pair = await glue.match(a, b)
    expect(pair.status).toBe('accepted')
    expect(pair.inliers).toBeGreaterThan(80)
    for (let i = 0; i < pair.matches.length; i += 2) {
      const [ia, ib] = [pair.matches[i], pair.matches[i + 1]]
      expect(b.keypoints[6 * ib + 1]).toBe(a.keypoints[6 * ia + 1])
    }
    await glue.close()
    expect(kit.seen.released).toBe(1)
  })

  it('rejects a pair it is not sure of', async () => {
    const kit = standIn()
    const [a, b] = await twoPhotos(kit)
    kit.seen.confidence = 0.3
    const pair = await createLightGlue({ ort: kit.ort, model: MATCHER }).match(a, b)
    expect(pair.status).toBe('rejected')
    expect(pair.reason).toMatch(/confidence/)
  })

  it('refuses features of another detector', async () => {
    const kit = standIn()
    const [a, b] = await twoPhotos(kit)
    const sift = await detect(drawRoom(2)[0])
    const glue = createLightGlue({ ort: kit.ort, model: MATCHER })
    await expect(glue.match(sift, sift)).rejects.toThrow(/of aliked, not of sift/)
    await expect(glue.match(a, sift)).rejects.toThrow(/cannot be matched/)
    await expect(match(a, sift)).rejects.toThrow(/cannot be matched/)
    expect(() => selectPairs(images([...Array(30).fill(a), sift]), { method: 'similar' })).toThrow(/one detector/)
    expect((await match(a, b)).inliers).toBeGreaterThan(80)
  })
})

const images = (features) => features.map((f, i) => ({ id: i, features: f, camera: { focal: ROOM.focal } }))

// The real models: not in the repository, so only where they were downloaded.
const file = (name) => new URL(`../../../public/models/${name}.onnx`, import.meta.url)
const have = (...names) => names.every((n) => existsSync(file(n)))
const bytes = async (name) => new Uint8Array(await readFile(file(name)))

describe('the real weights', () => {
  const solved = async (photos, features, glue) => {
    const pairs = []
    for (let i = 0; i < photos.length; i++)
      for (let j = i + 1; j < Math.min(photos.length, i + 3); j++)
        pairs.push({ a: i, b: j, ...(await glue.match(features[i], features[j], { maxKeypoints: 600 })) })
    return reconstruct({ images: images(features), pairs })
  }
  const offBy = (model, photos) =>
    fitSimilarity(model.cameras.map((c) => ({ src: c.center, dst: photos[c.id].center }))).rms

  it.skipIf(!have('aliked', 'lightglue_aliked'))(
    'ALIKED and LightGlue place the photos',
    async () => {
      const ort = await import('onnxruntime-web')
      const photos = drawRoom(5)
      const aliked = createDetector({ ort, model: await bytes('aliked') })
      const features = []
      for (const p of photos) features.push(await aliked.detect(p, { maxKeypoints: 600 }))
      const glue = createLightGlue({ ort, model: await bytes('lightglue_aliked') })
      const model = await solved(photos, features, glue)
      expect(model.unregistered).toEqual([])
      // 3.2 m from the corner: a pixel is 6 mm.
      expect(offBy(model, photos)).toBeLessThan(0.02)
      await Promise.all([aliked.close(), glue.close()])
    },
    300_000,
  )

  it.skipIf(!have('lightglue_sift_v1'))(
    'LightGlue places the photos from SIFT features',
    async () => {
      const ort = await import('onnxruntime-web')
      const photos = drawRoom(4)
      const features = []
      for (const p of photos) features.push(await detect(p, { maxKeypoints: 600 }))
      const glue = createLightGlue({ ort, detector: 'sift', model: await bytes('lightglue_sift_v1') })
      const model = await solved(photos, features, glue)
      expect(model.unregistered).toEqual([])
      expect(offBy(model, photos)).toBeLessThan(0.02)
      await glue.close()
    },
    300_000,
  )
})
