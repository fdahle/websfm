// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { fromArrayBuffer } from 'geotiff'
import { describe, expect, it } from 'vitest'
import { parseLas } from '../../../src/core/io/las.js'
import { parsePly } from '../../../src/core/io/ply.js'
import { parseTransformsJson } from '../../../src/core/io/sfmInterop.js'
import { toWorld } from '../src/index.js'
import {
  cloudToLas,
  cloudToPly,
  demToGeotiff,
  meshToGlb,
  meshToObj,
  meshToPly,
  meshToStl,
  transformsJson,
} from '../src/formats.js'
import { drawRoom, trueModel } from './room.js'

// A quarter turn about z, twice the size, in the coordinates of a UTM zone.
const georeference = {
  scale: 2,
  R: [
    [0, -1, 0],
    [1, 0, 0],
    [0, 0, 1],
  ],
  t: [500_000, 5_300_000, 400],
  epsg: 32632,
  metresPerUnit: 1,
}
const cloud = {
  count: 3,
  positions: Float32Array.of(0, 0, 0, 1, 0, 0.5, 0, 2, 1),
  colors: Uint8Array.of(255, 0, 0, 0, 128, 0, 1, 2, 3),
  normals: Float32Array.of(0, 0, 1, 1, 0, 0, 0, 1, 0),
  classes: Uint8Array.of(2, 6, 5),
}
const world = toWorld(georeference, cloud.positions)
const mesh = { positions: cloud.positions, indices: Uint32Array.of(0, 1, 2), colors: cloud.colors }
const pages = [{ width: 1, height: 1, image: new Blob([Uint8Array.of(1, 2, 3)], { type: 'image/jpeg' }) }]
const textured = {
  ...mesh,
  uvs: Float32Array.of(0, 0, 1, 0, 0, 0.25),
  texture: { pages, groups: [{ page: 0, start: 0, count: 1 }] },
}
const bytes = async (blob) => await blob.arrayBuffer()

describe('clouds', () => {
  it.each([true, false])('PLY holds the points in the survey, their normals turned (binary: %s)', async (binary) => {
    const ply = parsePly(await bytes(cloudToPly(cloud, { georeference, binary })))
    const at = (k) => Array.from({ length: 3 }, (_, j) => (ply.origin?.[j] ?? 0) + ply.pos[3 * k + j])
    for (let k = 0; k < 3; k++) at(k).forEach((v, j) => expect(v).toBeCloseTo(world[3 * k + j], 3))
    expect([...ply.col]).toEqual([...cloud.colors])
    // x turns into y, y into −x.
    expect([...ply.nrm].map((v) => v + 0)).toEqual([0, 0, 1, 0, 1, 0, -1, 0, 0])
  })

  it('LAS holds them too, with their classes', async () => {
    const file = await bytes(cloudToLas(cloud, { georeference }))
    const las = parseLas(file)
    const at = (k) => Array.from({ length: 3 }, (_, j) => (las.origin?.[j] ?? 0) + las.pos[3 * k + j])
    for (let k = 0; k < 3; k++) at(k).forEach((v, j) => expect(v).toBeCloseTo(world[3 * k + j], 3))
    expect([...las.attributes.classification]).toEqual([2, 6, 5])
    // The GeoTIFF key of a projected coordinate system.
    const key = new Uint8Array(Uint16Array.of(3072, 0, 1, 32632).buffer)
    expect(Buffer.from(file).includes(key)).toBe(true)
  })
})

describe('meshes', () => {
  it('PLY and OBJ keep the vertices and the triangle', async () => {
    const head = await meshToPly(mesh, { binary: false }).text()
    expect(head).toContain('element face 1')
    const files = meshToObj(mesh)
    expect(Object.keys(files)).toEqual(['mesh.obj'])
    const lines = (await files['mesh.obj'].text()).split('\n')
    expect(lines).toContain('f 1 2 3')
    expect(lines.filter((l) => l.startsWith('v ')).map((l) => l.split(' ').slice(1, 4).map(Number))).toEqual([
      [0, 0, 0],
      [1, 0, 0.5],
      [0, 2, 1],
    ])
  })

  it('a textured OBJ comes with its material and picture', async () => {
    const files = meshToObj(textured, { name: 'house' })
    expect(Object.keys(files)).toEqual(['house.obj', 'house.mtl', 'house-0.jpg'])
    const obj = await files['house.obj'].text()
    expect(obj).toContain('mtllib house.mtl')
    expect(obj).toContain('vt 0.000000 0.750000')
    expect(await files['house.mtl'].text()).toContain('map_Kd house-0.jpg')
    expect(files['house-0.jpg']).toBe(pages[0].image)
  })

  it('STL and glTF say what was taken off a survey’s coordinates', async () => {
    const stl = meshToStl(mesh, { georeference })
    const view = new DataView(await bytes(stl.file))
    expect(view.getUint32(80, true)).toBe(1)
    for (let v = 0; v < 3; v++)
      for (let j = 0; j < 3; j++)
        expect(view.getFloat32(84 + 12 + 12 * v + 4 * j, true) + stl.origin[j]).toBeCloseTo(world[3 * v + j], 3)
    expect(meshToStl(mesh).origin).toEqual([0, 0, 0])

    const glb = await meshToGlb(textured, { georeference, yUp: false })
    const all = await bytes(glb.file)
    const header = new DataView(all)
    expect(header.getUint32(0, true)).toBe(0x46546c67)
    const length = header.getUint32(12, true)
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(all, 20, length)))
    expect(json.images).toMatchObject([{ mimeType: 'image/jpeg' }])
    const position = json.accessors[json.meshes[0].primitives[0].attributes.POSITION]
    const start = 20 + length + 8 + (json.bufferViews[position.bufferView].byteOffset ?? 0)
    for (let v = 0; v < 3; v++)
      for (let j = 0; j < 3; j++)
        expect(header.getFloat32(start + 12 * v + 4 * j, true) + glb.origin[j]).toBeCloseTo(world[3 * v + j], 3)
  })
})

it('a DEM becomes a GeoTIFF in its place', async () => {
  const dem = {
    width: 3,
    height: 2,
    gsd: 0.5,
    originX: 500_000,
    originY: 5_300_000,
    heights: Float32Array.of(1, 2, NaN, 4, 5, 6),
    crs: 'EPSG:32632',
    unit: 'm',
  }
  const image = await (await fromArrayBuffer(await bytes(await demToGeotiff(dem)))).getImage()
  expect(image.getOrigin().slice(0, 2)).toEqual([500_000, 5_300_000])
  expect(image.getResolution()[0]).toBe(0.5)
  expect(image.getGeoKeys().ProjectedCSTypeGeoKey).toBe(32632)
  const [values] = await image.readRasters()
  expect([...values].map((v) => (v === image.getGDALNoData() ? null : v))).toEqual([1, 2, null, 4, 5, 6])
  const geotiff = new Blob(['x'])
  expect(await demToGeotiff({ ...dem, full: { geotiff } })).toBe(geotiff)
})

describe('transformsJson', () => {
  const model = trueModel(drawRoom(3), [[0, 0, 0]])

  it('gives the cameras and their lens as the app reads them back', () => {
    const { images } = parseTransformsJson(JSON.parse(JSON.stringify(transformsJson(model))))
    expect(images).toHaveLength(3)
    images.forEach((im, i) => {
      const c = model.cameras[i]
      im.R.flat().forEach((v, k) => expect(v).toBeCloseTo(c.R.flat()[k], 9))
      im.t.forEach((v, k) => expect(v).toBeCloseTo(c.t[k], 9))
      expect(im.name).toBe(c.name)
    })
    const [frame] = transformsJson(model).frames
    expect(frame).toMatchObject({ fl_x: 560, cx: 320, w: 640, k1: -0.08, k2: 0.01, p1: 0 })
  })

  it('refuses a lens the format has no terms for', () => {
    const cameras = model.cameras.map((c) => ({ ...c, lens: { model: 'rational', k1: 0.1, k4: 0.2 } }))
    expect(() => transformsJson({ ...model, cameras })).toThrow('no lens like that')
  })
})
