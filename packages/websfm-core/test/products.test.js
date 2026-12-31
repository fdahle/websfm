// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { readFile } from 'node:fs/promises'
import { deflateSync, inflateSync } from 'node:zlib'
import { fromArrayBuffer } from 'geotiff'
import { beforeAll, describe, expect, it } from 'vitest'
import { fromBlob as fromOwnBlob } from '../src/ownTiff.js'
import { pngBlob } from '../src/png.js'
import { writeCogDeflate } from '../../../src/core/products/geotiff.js'
import { initWasm } from '../src/index.js'
import { depthMaps, fuseDepthMaps } from '../src/dense.js'
import { buildDem, buildMesh, buildOrthophoto, classifyPoints, decimateMesh, textureMesh } from '../src/products.js'
import { BLOCK, drawGround, groundColor, groundHeight, groundPoints, trueModel } from './room.js'

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1]
// Away from the block's sides, where one cell holds the top and the ground.
const nearSide = (x, y, d = 0.06) =>
  Math.max(Math.abs(x), Math.abs(y)) < BLOCK.max + d && Math.max(Math.abs(x), Math.abs(y)) > BLOCK.max - d

let photos, model, maps, cloud

beforeAll(async () => {
  const wasm = (name) => readFile(new URL(`../../../src/wasm/${name}_bg.wasm`, import.meta.url))
  await initWasm({ reconstruction: await wasm('reconstruction/reconstruction'), mesh: await wasm('mesh/mesh') })
  photos = drawGround()
  // The survey: metres, the model's origin at (1000, 2000, 50).
  const solved = trueModel(photos, groundPoints())
  model = {
    ...solved,
    georeference: {
      scale: 1,
      R: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      t: [1000, 2000, 50],
      epsg: 32632,
      metresPerUnit: 1,
    },
  }
  maps = await depthMaps({ model, photos }, { maxSize: 160, maxSources: 3, settings: { iterations: 2 } })
  cloud = await fuseDepthMaps(maps)
}, 180_000)

describe('buildDem', () => {
  it('gives the drawn heights where they are in the survey', async () => {
    const progress = []
    const dem = await buildDem({ cloud, model }, { gsd: 0.04, onProgress: (p) => progress.push(p.fraction) })
    expect(dem).toMatchObject({ gsd: 0.04, crs: 'EPSG:32632', unit: 'm', full: null })
    const off = [],
      top = []
    dem.heights.forEach((h, i) => {
      if (Number.isNaN(h)) return
      const x = dem.originX + ((i % dem.width) + 0.5) * dem.gsd - 1000,
        y = dem.originY - (Math.floor(i / dem.width) + 0.5) * dem.gsd - 2000
      if (nearSide(x, y)) return
      off.push(Math.abs(h - 50 - groundHeight(x, y)))
      if (groundHeight(x, y)) top.push(h)
    })
    expect(off.length).toBeGreaterThan(1500)
    expect(median(off)).toBeLessThan(0.006)
    expect(median(top)).toBeCloseTo(50.3, 1)
    expect(progress.at(-1)).toBe(1)
  })

  it('works in the model’s own units without a survey, and keeps to a region', async () => {
    const region = { min: [-0.2, -0.2, 0.1], max: [0.2, 0.2, 1] }
    const dem = await buildDem({ cloud, model }, { georeference: null, gsd: 0.04, region })
    expect(dem.crs).toBe('local')
    expect(dem.width * dem.gsd).toBeLessThan(0.5)
    // Only the block's top is left, and it is level.
    expect(dem.max - dem.min).toBeLessThan(0.05)
  })
})

describe('buildOrthophoto', () => {
  let dem
  beforeAll(async () => {
    dem = await buildDem({ cloud, model }, { gsd: 0.04 })
  })

  // The median difference from the drawn colour, green.
  async function colorsOff(ortho) {
    const image = await (await fromArrayBuffer(await ortho.geotiff.arrayBuffer())).getImage()
    expect([image.getWidth(), image.getHeight()]).toEqual([ortho.width, ortho.height])
    expect(image.getGeoKeys().ProjectedCSTypeGeoKey).toBe(32632)
    const [, g, , a] = await image.readRasters()
    const off = []
    g.forEach((v, i) => {
      if (!a[i]) return
      const x = ortho.originX + ((i % ortho.width) + 0.5) * ortho.gsd - 1000,
        y = ortho.originY - (Math.floor(i / ortho.width) + 0.5) * ortho.gsd - 2000
      if (!nearSide(x, y)) off.push(Math.abs(v - groundColor(x, y)[1]))
    })
    return { off: median(off), count: off.length }
  }

  it('puts the photos’ colours in their place', async () => {
    const ortho = await buildOrthophoto({ surface: dem, maps, model, photos }, { colorBalance: false })
    // Two photo pixels a cell, each 3 m / 560.
    expect(ortho.gsd).toBeCloseTo((2 * 3) / 560, 2)
    const { off, count } = await colorsOff(ortho)
    expect(count).toBeGreaterThan(50_000)
    expect(off).toBeLessThan(8)
    // The middle of the picture is from the photo above it.
    const { sources } = ortho
    expect(sources.ids).toEqual(photos.map((p) => p.id))
    const middle = sources.width * (sources.height >> 1) + (sources.width >> 1)
    expect(sources.ids[sources.labels[middle]]).toBe('ground-4')
  }, 60_000)

  it('reads the photos as they are more than once, and leaves them to the caller', async () => {
    const before = photos[4].data.slice()
    const log = []
    // One photo pixel a cell: too fine for smaller copies. The seams' cut reads each photo first.
    const ortho = await buildOrthophoto(
      { surface: dem, maps, model, photos },
      { gsd: 3 / 560, onLog: (e) => log.push(e.message) },
    )
    expect(log.filter((m) => /unavailable/.test(m))).toEqual([])
    expect((await colorsOff(ortho)).off).toBeLessThan(8)
    expect(photos[4].data).toEqual(before)
  }, 60_000)

  it('takes a mesh or a plane as the surface, and the maps’ colours without photos', async () => {
    const mesh = await buildMesh(cloud, { depth: 6 })
    const over = await buildOrthophoto({ surface: mesh, maps, model }, { gsd: 0.02, quality: 'fast' })
    expect((await colorsOff(over)).off).toBeLessThan(25)
    const flat = await buildOrthophoto({ surface: cloud, maps, model }, { gsd: 0.02, blend: 'best' })
    expect(flat.coveredCells).toBeGreaterThan(5000)
  }, 60_000)
})

describe('meshes', () => {
  let mesh
  beforeAll(async () => {
    mesh = await buildMesh(cloud, { depth: 6 })
  }, 60_000)

  const heightsOff = ({ positions }) => {
    const off = []
    for (let i = 0; i < positions.length; i += 3) {
      const [x, y, z] = positions.subarray(i, i + 3)
      if (!nearSide(x, y, 0.1) && Math.max(Math.abs(x), Math.abs(y)) < 1) off.push(Math.abs(z - groundHeight(x, y)))
    }
    return median(off)
  }

  it('run through the cloud', () => {
    expect(mesh.triangleCount).toBeGreaterThan(1000)
    expect(mesh.indices.length).toBe(3 * mesh.triangleCount)
    expect(mesh.positions.length).toBe(3 * mesh.vertexCount)
    expect(heightsOff(mesh)).toBeLessThan(0.01)
  })

  it('keep their shape with fewer triangles', () => {
    const small = decimateMesh(mesh, { ratio: 0.2 })
    expect(small.triangleCount).toBeLessThanOrEqual(0.21 * mesh.triangleCount)
    expect(heightsOff(small)).toBeLessThan(0.015)
  })

  it('get the photos’ colours as a texture', async () => {
    const before = mesh.positions.slice()
    const fractions = []
    const small = decimateMesh(mesh, { ratio: 0.3 })
    const out = await textureMesh(
      { mesh: small, model, photos },
      { pageSize: 1024, levelColors: false, gpu: false, onProgress: (p) => fractions.push(p.fraction) },
    )
    expect(mesh.positions).toEqual(before)
    expect(out.uvs.length).toBe(2 * out.vertexCount)
    expect(out.triangleCount).toBe(small.triangleCount)
    expect(out.texture.groups.reduce((n, g) => n + g.count, 0)).toBe(out.triangleCount)
    expect(fractions.at(-1)).toBe(1)
    expect(fractions.every((f, i) => !i || f >= fractions[i - 1])).toBe(true)
    const pages = await Promise.all(out.texture.pages.map(readPng))
    const off = []
    for (const g of out.texture.groups)
      for (let t = g.start; t < g.start + g.count; t++) {
        const at = [0, 1, 2].map((k) => out.indices[3 * t + k])
        const mid = (a, n, j) => at.reduce((s, v) => s + a[n * v + j], 0) / 3
        const [x, y] = [mid(out.positions, 3, 0), mid(out.positions, 3, 1)]
        if (nearSide(x, y, 0.1) || Math.max(Math.abs(x), Math.abs(y)) > 1) continue
        const { data, width, height } = pages[g.page]
        const c = Math.floor(mid(out.uvs, 2, 0) * width),
          r = Math.floor(mid(out.uvs, 2, 1) * height)
        off.push(Math.abs(data[4 * (r * width + c) + 1] - groundColor(x, y)[1]))
      }
    expect(off.length).toBeGreaterThan(200)
    expect(median(off)).toBeLessThan(12)
  }, 120_000)
})

it('classifyPoints finds the ground under the block', () => {
  // The scene is 3 m across: everything ten times as large.
  const survey = { ...model.georeference, scale: 10 }
  const { classes, heightAboveGround } = classifyPoints(
    { cloud, model },
    { georeference: survey, settings: { clothResolution: 1, minBuildingArea: 20 } },
  )
  const count = { top: 0, topGround: 0, ground: 0, groundGround: 0 }
  for (let i = 0; i < cloud.count; i++) {
    const [x, y, z] = cloud.positions.subarray(3 * i, 3 * i + 3)
    if (nearSide(x, y) || !classes[i]) continue
    const what = groundHeight(x, y) && z > 0.2 ? 'top' : 'ground'
    count[what]++
    if (classes[i] === 2) count[`${what}Ground`]++
    if (what === 'top') expect(Math.abs(heightAboveGround[i] - 3)).toBeLessThan(1)
  }
  expect(count.groundGround / count.ground).toBeGreaterThan(0.95)
  expect(count.topGround / count.top).toBeLessThan(0.02)
})

it('says what is wrong with its input', async () => {
  await expect(buildDem({ cloud: null, model })).rejects.toThrow('needs a point cloud')
  await expect(buildDem({ cloud, model }, { classes: [2] })).rejects.toThrow('classified cloud')
  await expect(buildDem({ cloud, model }, { fill: 'linear' })).rejects.toThrow("fill is 'none'")
  await expect(buildMesh({ ...cloud, normals: null })).rejects.toThrow('normals')
  await expect(buildMesh(cloud, { quality: 'best' })).rejects.toThrow("quality is 'low'")
  await expect(buildMesh(cloud, { trim: 0.1 })).rejects.toThrow("trim is 'off', 'gentle', 'strong'")
  await expect(buildOrthophoto({ surface: {}, maps, model })).rejects.toThrow('surface is a DEM')
  expect(() => classifyPoints({ cloud, model }, { georeference: null })).toThrow('real metres')
})

// ── The package's own small readers and writers ────────────────────────────────

async function readPng({ image }) {
  expect(image.type).toBe('image/png')
  const bytes = Buffer.from(await image.arrayBuffer())
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20)
  const at = bytes.indexOf('IDAT')
  const rows = inflateSync(bytes.subarray(at + 4, at + 4 + bytes.readUInt32BE(at - 4)))
  const data = new Uint8Array(4 * width * height)
  for (let y = 0; y < height; y++) {
    expect(rows[y * (4 * width + 1)]).toBe(1)
    for (let x = 0; x < 4 * width; x++)
      data[4 * width * y + x] = rows[y * (4 * width + 1) + 1 + x] + (x < 4 ? 0 : data[4 * width * y + x - 4])
  }
  return { data, width, height }
}

it('pngBlob writes what it was given', async () => {
  const data = Uint8ClampedArray.from({ length: 4 * 7 * 5 }, (_, i) => (i * 37) % 256)
  const read = await readPng({ image: await pngBlob({ data, width: 7, height: 5 }) })
  expect(read).toEqual({ data: Uint8Array.from(data), width: 7, height: 5 })
})

it.each([
  ['heights', Float32Array, [{ bits: 32, format: 3 }], undefined],
  ['a picture', Uint8Array, Array(4).fill({ bits: 8, format: 1 }), [2]],
])('reads back %s as geotiff does', async (_, ArrayType, samples, extraSamples) => {
  const [width, height, spp] = [300, 210, samples.length]
  const data = ArrayType.from({ length: width * height * spp }, (_, i) => (i * 7) % 251)
  if (spp === 1) data.fill(NaN, 0, 5000)
  const file = await writeCogDeflate(
    {
      width,
      height,
      data,
      samples,
      extraSamples,
      tileSize: 128,
      photometric: spp === 1 ? 1 : 2,
      pixelScale: [1, 1, 0],
      tiepoint: [0, 0, 0, 5, 9, 0],
      geoKeys: [],
    },
    (bytes) => deflateSync(bytes),
  )
  const blob = new Blob(Array.isArray(file) ? file : [file])
  const [ours, theirs] = [await fromOwnBlob(blob), await fromArrayBuffer(await blob.arrayBuffer())]
  expect(await ours.getImageCount()).toBe(await theirs.getImageCount())
  for (let k = 0; k < (await ours.getImageCount()); k++) {
    const [a, b] = [await ours.getImage(k), await theirs.getImage(k)]
    expect([a.getWidth(), a.getHeight()]).toEqual([b.getWidth(), b.getHeight()])
    for (const window of [undefined, [10, 5, 70, 61]]) {
      const [got, want] = [await a.readRasters({ window }), await b.readRasters({ window })]
      expect(got).toHaveLength(spp)
      got.forEach((plane, i) => expect(plane).toEqual(want[i]))
    }
  }
})
