// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { fromBlob } from 'geotiff'
import { makeExportOps } from '../../workers/ops/export.js'
import { createCogBuilder, geoKeysForEpsg } from './geotiff.js'

// geotiff.js reads a Blob through FileReader (a browser API, absent in Node): the
// worker op reads the stored COG that way, so give the test the same, minimally.
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then(
        (result) => {
          this.result = result
          this.onload?.({ target: this })
          this.onloadend?.({ target: this })
        },
        (err) => {
          this.error = err
          this.onerror?.(err)
        },
      )
    }
  }
}

const UTM32 = '+proj=utm +zone=32 +datum=WGS84 +units=m +no_defs'
const UTM33 = '+proj=utm +zone=33 +datum=WGS84 +units=m +no_defs'
const deflate = async (bytes) => {
  const part = await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).blob()
  return { length: part.size, part }
}
// A plane z = 0.01·Δx − 0.02·Δy + 400 over a 600 × 400 grid at 5 m, in UTM 32.
const geo = { width: 600, height: 400, gsd: 5, originX: 688000, originY: 5342000 }
const zAt = (x, y) => 0.01 * (x - geo.originX) - 0.02 * (y - geo.originY) + 400
function planeData() {
  const data = new Float32Array(geo.width * geo.height)
  for (let r = 0; r < geo.height; r++)
    for (let c = 0; c < geo.width; c++) {
      data[r * geo.width + c] = zAt(geo.originX + (c + 0.5) * geo.gsd, geo.originY - (r + 0.5) * geo.gsd)
    }
  return data
}
async function demCog(data) {
  const b = createCogBuilder(
    {
      width: geo.width,
      height: geo.height,
      tileSize: 256,
      ArrayType: Float32Array,
      samples: [{ bits: 32, format: 3 }],
      photometric: 1,
      gdalNoData: 'nan',
      pixelScale: [geo.gsd, geo.gsd, 0],
      tiepoint: [0, 0, 0, geo.originX, geo.originY, 0],
      geoKeys: geoKeysForEpsg(32632, false),
    },
    { blockSize: 512, compress: deflate },
  )
  for (let r0 = 0; r0 < geo.height; r0 += 512)
    for (let c0 = 0; c0 < geo.width; c0 += 512) {
      const w = Math.min(512, geo.width - c0),
        h = Math.min(512, geo.height - r0),
        blk = new Float32Array(w * h)
      for (let r = 0; r < h; r++)
        blk.set(data.subarray((r0 + r) * geo.width + c0, (r0 + r) * geo.width + c0 + w), r * w)
      await b.addBlock({ col0: c0, row0: r0, width: w, height: h, data: blk })
    }
  return new Blob((await b.finish()).parts, { type: 'image/tiff' })
}

describe('warpRaster (export a DEM in another CRS)', () => {
  const ops = makeExportOps()
  const args = (extra) => [
    {
      kind: 'dem',
      geo,
      resampling: 'bilinear',
      from: { code: 'EPSG:32632', def: UTM32 },
      to: { code: 'EPSG:32633', def: UTM33, epsg: 32633, geographic: false },
      ...extra,
    },
  ]
  const emit = () => {}

  for (const [name, input] of [
    ['its stored GeoTIFF', async () => ({ file: await demCog(planeData()) })],
    ['its plane', async () => ({ plane: { data: planeData() } })],
  ]) {
    it(`reads ${name}, tags the target EPSG and keeps the heights on their plane`, async () => {
      const { result } = await ops.warpRaster(args(await input()), { emit })
      const image = await (await fromBlob(result.blob)).getImage(0)
      expect(image.getGeoKeys().ProjectedCSTypeGeoKey).toBe(32633)
      expect(image.getWidth()).toBe(result.width)
      expect(result.gsd).toBeGreaterThan(4.98)
      expect(result.gsd).toBeLessThan(5.02)
      const [z] = await image.readRasters({ samples: [0], interleave: false })
      // A cell near the middle: its centre back in UTM 32 lies on the plane.
      const proj4 = (await import('proj4')).default
      let checked = 0
      for (const [c, r] of [
        [Math.floor(result.width / 2), Math.floor(result.height / 2)],
        [200, 180],
        [420, 230],
      ]) {
        const [x, y] = proj4(UTM33, UTM32, [
          result.originX + (c + 0.5) * result.gsd,
          result.originY - (r + 0.5) * result.gsd,
        ])
        const inside =
          x > geo.originX + geo.gsd &&
          x < geo.originX + (geo.width - 1) * geo.gsd &&
          y < geo.originY - geo.gsd &&
          y > geo.originY - (geo.height - 1) * geo.gsd
        if (!inside) continue
        expect(z[r * result.width + c]).toBeCloseTo(zAt(x, y), 2)
        checked++
      }
      expect(checked).toBeGreaterThan(1)
      // The output box's corner lies outside the rotated source footprint.
      expect(z[0]).toBeNaN()
    })
  }

  it('warps an orthophoto: colour inside, transparent outside its footprint', async () => {
    const w = 300,
      h = 200,
      rgba = new Uint8ClampedArray(w * h * 4)
    for (let i = 0; i < w * h; i++) rgba.set([200, 120, 40, 255], i * 4)
    const b = createCogBuilder(
      {
        width: w,
        height: h,
        tileSize: 256,
        ArrayType: Uint8ClampedArray,
        samples: [0, 1, 2, 3].map(() => ({ bits: 8, format: 1 })),
        photometric: 2,
        extraSamples: [2],
        pixelScale: [5, 5, 0],
        tiepoint: [0, 0, 0, geo.originX, geo.originY, 0],
        geoKeys: geoKeysForEpsg(32632, false),
      },
      { blockSize: 512, compress: deflate },
    )
    await b.addBlock({ col0: 0, row0: 0, width: w, height: h, data: rgba })
    const file = new Blob((await b.finish()).parts, { type: 'image/tiff' })
    const { result } = await ops.warpRaster(
      [
        {
          kind: 'ortho',
          file,
          geo: { width: w, height: h, gsd: 5, originX: geo.originX, originY: geo.originY },
          from: { code: 'EPSG:32632', def: UTM32 },
          to: { code: 'EPSG:32633', def: UTM33, epsg: 32633, geographic: false },
        },
      ],
      { emit },
    )
    const image = await (await fromBlob(result.blob)).getImage(0)
    const px = await image.readRasters({ interleave: true })
    const mid = (Math.floor(result.height / 2) * result.width + Math.floor(result.width / 2)) * 4
    expect([...px.subarray(mid, mid + 4)]).toEqual([200, 120, 40, 255])
    expect(px[3]).toBe(0)
  })

  it('refuses a geographic target for a raster around a pole', async () => {
    const polar = '+proj=stere +lat_0=90 +lat_ts=70 +lon_0=-45 +k=1 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs'
    const around = { width: 100, height: 100, gsd: 1000, originX: -50000, originY: 50000 }
    await expect(
      ops.warpRaster(
        [
          {
            kind: 'dem',
            geo: around,
            plane: { data: new Float32Array(100 * 100) },
            from: { code: 'EPSG:3413', def: polar },
            to: { code: 'EPSG:4326', def: '+proj=longlat +datum=WGS84 +no_defs', epsg: 4326, geographic: true },
          },
        ],
        { emit },
      ),
    ).rejects.toThrow(/contains the North Pole/)
  })
})

describe('warpRaster (export a DEM or orthophoto at another cell size)', () => {
  const ops = makeExportOps()
  const logs = []
  const emit = (type, [m]) => type === 'log' && logs.push(m)
  const sameCrs = (extra) => [{ kind: 'dem', geo, tags: { epsg: 32632, geographic: false }, ...extra }]
  const read = async (blob) => {
    const image = await (await fromBlob(blob)).getImage(0)
    return { image, z: (await image.readRasters({ samples: [0], interleave: false }))[0] }
  }

  it('writes the coarser grid in its own CRS, on the plane, from an overview', async () => {
    logs.length = 0
    const { result } = await ops.warpRaster(sameCrs({ file: await demCog(planeData()), gsd: 20 }), { emit })
    expect(result).toMatchObject({ width: 150, height: 100, gsd: 20, originX: geo.originX, originY: geo.originY })
    const { image, z } = await read(result.blob)
    expect(image.getGeoKeys().ProjectedCSTypeGeoKey).toBe(32632)
    expect(image.getResolution()[0]).toBe(20)
    for (const [c, r] of [
      [10, 10],
      [75, 50],
      [140, 90],
    ]) {
      const x = geo.originX + (c + 0.5) * 20,
        y = geo.originY - (r + 0.5) * 20
      expect(z[r * result.width + c]).toBeCloseTo(zAt(x, y), 3)
    }
    // Output cells exactly four source cells wide: overview 2's cells, sampled bilinearly.
    expect(logs.at(-1)).toMatch(/resampled, 150 × 100 px .*\(bilinear, read from overview 2/)
  })

  // ±1 in a checkerboard of 5 m cells.
  const board = () =>
    Float32Array.from({ length: geo.width * geo.height }, (_, i) =>
      ((i % geo.width) + Math.floor(i / geo.width)) % 2 ? 1 : -1,
    )

  it('averages the cells each new one covers; Nearest keeps every value as measured', async () => {
    const file = await demCog(board())
    // Five source cells to one: overview 2 (4 × 4 means), averaged over 1.25 of its cells.
    const avg = await read((await ops.warpRaster(sameCrs({ file, gsd: 25 }), { emit })).result.blob)
    const near = await read(
      (await ops.warpRaster(sameCrs({ file, gsd: 25, resampling: 'nearest' }), { emit })).result.blob,
    )
    const i = 8 * 24 + 12
    expect(Math.abs(avg.z[i])).toBeLessThan(1e-6)
    expect(Math.abs(near.z[i])).toBe(1)
    expect(new Set(near.z)).toEqual(new Set([1, -1]))
    // A plane in memory has no overview: the mean over each output cell does the work. Its
    // centre lands on a source cell (a point sample: ±1); the mean of the bilinear surface
    // over five by five cells is ±0.1 along each axis, ±0.01 in all.
    const plane = await read(
      (await ops.warpRaster(sameCrs({ plane: { data: board() }, gsd: 25 }), { emit })).result.blob,
    )
    expect(Math.abs(plane.z[i])).toBeCloseTo(0.01, 6)
  })

  it('resamples a plane held in memory, and a raster in a local frame, untagged', async () => {
    const { result } = await ops.warpRaster(
      [{ kind: 'dem', geo, plane: { data: planeData() }, gsd: 12.5, tags: { epsg: null, geographic: false } }],
      { emit },
    )
    expect(result).toMatchObject({ width: 240, height: 160 })
    const { image, z } = await read(result.blob)
    expect(image.getGeoKeys().GTModelTypeGeoKey).toBe(32767)
    const c = 100,
      r = 80
    expect(z[r * 240 + c]).toBeCloseTo(zAt(geo.originX + (c + 0.5) * 12.5, geo.originY - (r + 0.5) * 12.5), 3)
  })

  it('snaps the corner to whole cells, the heights still on their plane', async () => {
    const { result } = await ops.warpRaster(sameCrs({ plane: { data: planeData() }, gsd: 7, snap: true }), { emit })
    // 688,000 / 7 and 5,342,000 / 7 are not whole: out to 687,995 and 5,342,001.
    expect(result).toMatchObject({ originX: 687995, originY: 5342001 })
    const { image, z } = await read(result.blob)
    expect(image.getOrigin().slice(0, 2)).toEqual([687995, 5342001])
    for (const [c, r] of [
      [20, 20],
      [200, 150],
    ]) {
      const x = 687995 + (c + 0.5) * 7,
        y = 5342001 - (r + 0.5) * 7
      expect(z[r * result.width + c]).toBeCloseTo(zAt(x, y), 3)
    }
  })

  it('adds a height datum shift at each cell, from the lattice over level 0', async () => {
    // A shift of 40 m + 1 cm per column, on nodes every 100 cells.
    const cols = 7,
      rows = 5
    const data = Float32Array.from({ length: cols * rows }, (_, k) => 40 + 0.01 * (k % cols) * 100)
    const shift = { step: 100, cols, rows, data }
    // At the DEM's own grid, from a COG, and at 4× (read from an overview).
    for (const gsd of [0, 20]) {
      const { result } = await ops.warpRaster(sameCrs({ file: await demCog(planeData()), gsd, shift }), { emit })
      const { z } = await read(result.blob)
      const g = result.gsd
      for (const [c, r] of [
        [5, 5],
        [Math.floor(result.width / 2), Math.floor(result.height / 3)],
      ]) {
        const x = geo.originX + (c + 0.5) * g,
          y = geo.originY - (r + 0.5) * g
        const u = (x - geo.originX) / geo.gsd - 0.5
        expect(z[r * result.width + c]).toBeCloseTo(zAt(x, y) + 40 + 0.01 * u, 3)
      }
    }
  })

  it('interpolates a finer grid', async () => {
    const { result } = await ops.warpRaster(sameCrs({ plane: { data: planeData() }, gsd: 2.5 }), { emit })
    const { z } = await read(result.blob)
    const c = 600,
      r = 300
    expect(z[r * result.width + c]).toBeCloseTo(zAt(geo.originX + (c + 0.5) * 2.5, geo.originY - (r + 0.5) * 2.5), 3)
  })

  it('refuses a cell size that makes a side too long', async () => {
    await expect(ops.warpRaster(sameCrs({ plane: { data: planeData() }, gsd: 0.01 }), { emit })).rejects.toThrow(
      /choose a larger cell size/,
    )
  })

  it('writes an orthophoto at a coarser cell size with its colours averaged', async () => {
    const w = 300,
      h = 200,
      rgba = new Uint8ClampedArray(w * h * 4)
    for (let i = 0; i < w * h; i++) rgba.set(i % 2 ? [0, 0, 240, 255] : [240, 0, 0, 255], i * 4)
    const b = createCogBuilder(
      {
        width: w,
        height: h,
        tileSize: 256,
        ArrayType: Uint8ClampedArray,
        samples: [0, 1, 2, 3].map(() => ({ bits: 8, format: 1 })),
        photometric: 2,
        extraSamples: [2],
        pixelScale: [5, 5, 0],
        tiepoint: [0, 0, 0, geo.originX, geo.originY, 0],
        geoKeys: geoKeysForEpsg(32632, false),
      },
      { blockSize: 512, compress: deflate },
    )
    await b.addBlock({ col0: 0, row0: 0, width: w, height: h, data: rgba })
    const file = new Blob((await b.finish()).parts, { type: 'image/tiff' })
    const { result } = await ops.warpRaster(
      [
        {
          kind: 'ortho',
          file,
          geo: { width: w, height: h, gsd: 5, originX: geo.originX, originY: geo.originY },
          gsd: 15,
          tags: { epsg: 32632, geographic: false },
        },
      ],
      { emit },
    )
    expect(result).toMatchObject({ width: 100, height: 67 })
    const image = await (await fromBlob(result.blob)).getImage(0)
    const px = await image.readRasters({ interleave: true })
    const mid = (30 * result.width + 50) * 4
    expect([...px.subarray(mid, mid + 4)]).toEqual([120, 0, 120, 255])
  })
})
