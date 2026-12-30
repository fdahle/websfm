// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import { initWasm } from '../src/index.js'
import { depthMaps, filterDepthMaps, fuseDepthMaps, readDepthMap } from '../src/dense.js'
import { BLOCK, drawGround, groundColor, groundHeight, groundPoints, trueModel } from './room.js'

// Small maps and few sweeps: the scene is easy, and one thread computes them.
const QUICK = { maxSize: 128, maxSources: 3, settings: { iterations: 2 } }
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1]

let photos, model

beforeAll(async () => {
  const wasm = new URL('../../../src/wasm/reconstruction/reconstruction_bg.wasm', import.meta.url)
  await initWasm({ reconstruction: await readFile(wasm) })
  photos = drawGround()
  model = trueModel(photos, groundPoints())
}, 60_000)

// Each pixel's distance from the drawn surface, along the camera's z.
async function depthErrors(map) {
  const { depth } = await readDepthMap(map)
  const [cx, cy, cz] = photos.find((p) => p.id === map.id).center
  const out = []
  depth.forEach((d, i) => {
    if (!(d > 0)) return
    const x = cx + (d * ((i % map.width) - map.K.cx)) / map.K.fx,
      y = cy - (d * (Math.floor(i / map.width) - map.K.cy)) / map.K.fy
    out.push(Math.abs(cz - d - groundHeight(x, y)))
  })
  return out
}

describe('depthMaps', () => {
  let maps, progress

  beforeAll(async () => {
    progress = []
    maps = await depthMaps({ model, photos }, { ...QUICK, onProgress: (p) => progress.push(p.fraction) })
  }, 120_000)

  it('gives each photo a map of the drawn ground', async () => {
    expect(maps.map((m) => m.id)).toEqual(photos.map((p) => p.id))
    for (const map of maps) {
      expect([map.width, map.height]).toEqual([128, 96])
      expect(map.validPixels).toBeGreaterThan(0.7 * 128 * 96)
      // A pixel is 2 cm on the ground.
      expect(median(await depthErrors(map))).toBeLessThan(0.01)
    }
    expect(progress.at(-1)).toBe(1)
    expect(progress.every((f, i) => !i || f >= progress[i - 1])).toBe(true)
  })

  it('says which way the surface faces, and its colour', async () => {
    const map = maps[4]
    const { normals, colors, width, height } = await readDepthMap(map)
    const at = 3 * (width * (height >> 1) + (width >> 1))
    // Ground and block face the cameras; a single pixel's direction is noisy.
    const toCamera = normals.filter((_, i) => i % 3 === 2)
    expect(median(toCamera)).toBeLessThan(-0.95)
    const u = (0.5 * width - map.K.cx) / map.K.fx,
      v = (0.5 * height - map.K.cy) / map.K.fy
    const depth = 3 - BLOCK.height
    const [r, , b] = groundColor(u * depth, -v * depth)
    expect(Math.abs(colors[at] - r)).toBeLessThan(40)
    expect(Math.abs(colors[at + 2] - b)).toBeLessThan(15)
  })

  it('fuses to a cloud on the surface', async () => {
    const cloud = await fuseDepthMaps(maps)
    expect(cloud.count).toBeGreaterThan(5000)
    expect([cloud.positions.length, cloud.colors.length, cloud.normals.length]).toEqual(Array(3).fill(3 * cloud.count))
    const off = []
    let up = 0
    for (let i = 0; i < cloud.positions.length; i += 3) {
      const [x, y, z] = cloud.positions.subarray(i, i + 3)
      off.push(Math.abs(z - groundHeight(x, y)))
      up += cloud.normals[i + 2] > 0.9 ? 1 : 0
    }
    expect(median(off)).toBeLessThan(0.006)
    expect(up / cloud.count).toBeGreaterThan(0.85)
  })

  it('keeps to a region', async () => {
    const region = { min: [-0.3, -0.3, 0.1], max: [0.3, 0.3, 0.5] }
    const { count, positions } = await fuseDepthMaps(maps, { region })
    expect(count).toBeGreaterThan(300)
    for (let i = 0; i < positions.length; i++) {
      expect(positions[i]).toBeGreaterThan(region.min[i % 3] - 1e-6)
      expect(positions[i]).toBeLessThan(region.max[i % 3] + 1e-6)
    }
  })

  it('gives the same maps computed in shares, the photos read one by one', async () => {
    const read = []
    const one = (camera) => {
      read.push(camera.id)
      return photos.find((p) => p.id === camera.id)
    }
    const ids = photos.map((p) => p.id)
    const shares = [ids.slice(0, 5), ids.slice(5)]
    const parts = await Promise.all(shares.map((only) => depthMaps({ model, photos: one }, { ...QUICK, only })))
    const joined = await filterDepthMaps(parts.flat())
    for (const [i, map] of joined.entries()) {
      expect(map.id).toBe(maps[i].id)
      expect((await readDepthMap(map)).depth).toEqual((await readDepthMap(maps[i])).depth)
    }
    expect(new Set(read)).toEqual(new Set(ids))
  }, 120_000)

  it('leaves masked pixels and the photos without a neighbour out', async () => {
    const mask = new Uint8Array(640 * 480).fill(1, 0, 640 * 240)
    const [map] = await depthMaps(
      { model, photos: photos.map((p) => ({ ...p, mask })) },
      { ...QUICK, maxSize: 64, only: ['ground-4'] },
    )
    const { depth } = await readDepthMap(map)
    const rows = Array.from({ length: 48 }, (_, y) => depth.subarray(64 * y, 64 * (y + 1)).filter((d) => d > 0).length)
    expect(Math.max(...rows.slice(0, 23))).toBe(0)
    expect(Math.max(...rows.slice(25))).toBeGreaterThan(20)
  }, 60_000)

  it('says what is wrong with its input', async () => {
    await expect(depthMaps({ model, photos: photos.slice(1) })).rejects.toThrow('no photo for the camera "ground-0"')
    await expect(depthMaps({ model: {}, photos })).rejects.toThrow('the model reconstruct() returned')
    await expect(depthMaps({ model, photos }, { quality: 'best' })).rejects.toThrow("quality is 'low', 'medium'")
    await expect(depthMaps({ model, photos }, { method: 'full', only: ['ground-1'] })).rejects.toThrow("method: 'fast'")
    await expect(depthMaps({ model, photos }, { memoryMB: 1, quality: 'low' })).rejects.toThrow('memoryMB')
    await expect(fuseDepthMaps([])).rejects.toThrow('depth maps depthMaps() returned')
  })
})

it('runs the full method, whose second pass reads the first maps', async () => {
  const four = photos.filter((_, i) => [0, 1, 3, 4].includes(i))
  const phases = new Set()
  const maps = await depthMaps(
    { model: trueModel(four, groundPoints()), photos: four },
    { ...QUICK, maxSize: 80, method: 'full', onProgress: (p) => phases.add(p.phase) },
  )
  expect([...phases]).toEqual(['maps', 'refine', 'filter'])
  expect(maps).toHaveLength(4)
  for (const map of maps) expect(median(await depthErrors(map))).toBeLessThan(0.015)
}, 120_000)
