// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { classifyInTiles, CLASSIFY_STEPS } from './classifyTiled.js'
import { classifyCloudGround } from './groundFilter.js'
import { framedChunks } from './frameChunks.js'
import { frameFromSpec } from './frameSpec.js'
import { mulberry32 } from '../sfm/syntheticScene.testutil.js'

const c = Math.cos(0.7),
  s = Math.sin(0.7)
const SCALE = 25
// A georeference, and a local frame with a scale: the cloud is in model units, turned.
const GEOREF = {
  kind: 'similarity',
  scale: SCALE,
  R: [
    [c, -s, 0],
    [s, c, 0],
    [0, 0, 1],
  ],
  t: [500000.25, 4500000.5, 120],
  crs: 'EPSG:32633',
}
const LOCAL = {
  kind: 'scaled-local',
  scale: SCALE,
  origin: [0.1, 0.2, 0.3],
  east: [c, s, 0],
  north: [-s, c, 0],
  up: [0, 0, 1],
}

// A 100 × 100 m site on rolling ground, about 25 points per m², in random order: a hall
// from edge to edge (its roof crosses every column of tiles) with walls, a long house, a
// free wall as long as the hall, trees, a green slope of a hedge, and a car.
function site({ frame = null, colour = true } = {}) {
  const rng = mulberry32(5)
  const pts = [],
    rgb = []
  const ground = (x, y) => 0.03 * x + 1.5 * Math.sin(x / 20) * Math.cos(y / 25)
  const jit = (v) => (rng() - 0.5) * 2 * v
  const add = (x, y, z, col) => {
    pts.push(...(frame ? toModel(x, y, z) : [x, y, z]))
    rgb.push(...col)
  }
  const toModel = (x, y, z) => {
    const [a, b, d] = [x / SCALE, y / SCALE, z / SCALE]
    return [c * a + s * b, -s * a + c * b, d]
  }
  const grey = [150, 148, 145],
    green = [70, 125, 55]
  for (let k = 0; k < 250_000; k++) {
    const x = rng() * 100,
      y = rng() * 100
    const hall = y > 40 && y < 52,
      house = x > 18 && x < 62 && y > 70 && y < 79
    if (hall) add(x, y, 12 + jit(0.03), grey)
    else if (house) add(x, y, ground(40, 74) + 6 + 0.4 * Math.min(y - 70, 79 - y) + jit(0.03), [160, 90, 70])
    else if (Math.hypot(x - 80, y - 80) < 9) add(x, y, ground(x, y) + 3 + 6 * rng() ** 2, green)
    else if (x > 10 && x < 90 && y > 20 && y < 21.2) add(x, y, ground(x, y) + 2 + jit(0.03), green)
    else add(x, y, ground(x, y) + jit(0.03), [125, 105, 85])
  }
  // The hall's walls, and a wall alone, 20 m from any roof.
  for (let k = 0; k < 30_000; k++) {
    const x = rng() * 100
    add(x, rng() < 0.5 ? 40 : 52, ground(x, 40) + 1 + rng() * (11 - ground(x, 40)), grey)
    if (k % 3 === 0) add(rng() * 100, 5 + jit(0.02), 1 + rng() * 5, grey)
  }
  const count = pts.length / 3
  return { count, pos: Float32Array.from(pts), col: colour ? Uint8Array.from(rgb) : null }
}

// The steps run in place, as the workers would run them.
const run = async (step, input, { onLog = () => {}, onProgress = () => {} } = {}) =>
  CLASSIFY_STEPS[step](input, { onLog, onProgress })
const ALL = { vegetation: true, buildings: true }

describe('classifyInTiles', () => {
  const table = [
    ['a cloud with its own z up', { aboveGround: ALL }, {}],
    ['a georeferenced model, all points', { aboveGround: ALL, frame: GEOREF, extent: 'all' }, {}],
    ['a scaled model without colour', { aboveGround: ALL, frame: LOCAL }, { colour: false }],
    ['a frame in another unit', { aboveGround: ALL, frame: GEOREF, metresPerUnit: 0.8 }, {}],
    ['ground only', { aboveGround: null }, {}],
  ]
  it.each(table)('classifies every point as one worker does: %s', async (_, settings, scene) => {
    const cloud = site({ ...scene, frame: settings.frame })
    const whole = classifyCloudGround(cloud, settings.frame ? frameFromSpec(settings.frame) : null, settings)
    const labels = new Set(),
      fractions = []
    const tiled = await classifyInTiles(cloud, settings, {
      run,
      workers: 3,
      tilePoints: 12_000,
      onProgress: (d, t, label, f) => {
        labels.add(label.key)
        fractions.push(f)
      },
    })
    if (settings.aboveGround) {
      expect(tiled.tiles).toBeGreaterThan(15)
      // The site has what the tiles must agree on: a segment over many of them.
      expect(tiled.aboveGround.counts.building).toBeGreaterThan(50_000)
    }
    expect(tiled.classes).toEqual(whole.classes)
    expect(tiled.heightAboveGround).toEqual(whole.heightAboveGround)
    expect(tiled.counts).toEqual(whole.counts)
    expect(tiled.aboveGround).toEqual(whole.aboveGround)
    // The bar says which part runs, and only goes forward, to its end.
    expect([...labels]).toEqual(['progress.label.cloth', 'progress.label.classifyingTiles'])
    expect(fractions).toEqual([...fractions].sort((a, b) => a - b))
    expect(fractions.at(-1)).toBe(1)
  })

  it('asks for a larger voxel when the cloud is sparse, over all its tiles', async () => {
    const dense = site()
    const count = Math.floor(dense.count / 12)
    const cloud = { count, pos: dense.pos.slice(0, 3 * count), col: dense.col.slice(0, 3 * count) }
    const settings = { aboveGround: ALL }
    const whole = classifyCloudGround(cloud, null, settings)
    const tiled = await classifyInTiles(cloud, settings, { run, workers: 2, tilePoints: 1500 })
    expect(whole.aboveGround.voxel).toBeGreaterThan(0.25)
    expect(tiled.tiles).toBeGreaterThan(5)
    expect(tiled.classes).toEqual(whole.classes)
    expect(tiled.aboveGround).toEqual(whole.aboveGround)
  })

  it('takes no more tiles after a failure', async () => {
    const cloud = site()
    const asked = []
    const failing = async (step, input, on) => {
      asked.push(step)
      if (step === 'survey') throw Object.assign(new Error('cancelled'), { name: 'AbortError' })
      return run(step, input, on)
    }
    const settings = { aboveGround: ALL }
    await expect(
      classifyInTiles(cloud, settings, { run: failing, workers: 2, tilePoints: 12_000 }),
    ).rejects.toMatchObject({ name: 'AbortError' })
    await Promise.resolve()
    expect(asked.filter((step) => step === 'survey').length).toBeLessThanOrEqual(2)
  })

  it('has no result where no point is usable', async () => {
    const cloud = { count: 3, pos: new Float32Array(9).fill(NaN), col: null }
    expect(await classifyInTiles(cloud, { extent: 'all' }, { run, workers: 2 })).toBeNull()
  })
})

describe('framedChunks', () => {
  it('gives the frame positions of a cloud chunk by chunk, each computed when it is read', () => {
    const { pos } = site({ frame: GEOREF })
    const count = 1000
    const frame = frameFromSpec(GEOREF)
    let reads = 0
    const chunks = framedChunks(pos, count, frame, { chunkPoints: 256, onChunk: () => reads++ })
    expect(reads).toBe(0)
    expect(chunks.length).toBe(4)
    const all = []
    for (const chunk of chunks) all.push(...chunk)
    expect(reads).toBe(4)
    expect(all).toHaveLength(3 * count)
    for (const i of [0, 255, 256, 999])
      expect(all.slice(3 * i, 3 * i + 3)).toEqual(frame.fromSfm([...pos.subarray(3 * i, 3 * i + 3)]))
  })
})
