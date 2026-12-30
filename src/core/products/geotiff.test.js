// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { fromArrayBuffer } from 'geotiff'
import {
  writeGeoTiff,
  writeCog,
  writeCogDeflate,
  planCog,
  assembleCog,
  geoKeysForEpsg,
  createCogBuilder,
  demGdalMetadata,
  gdalBandNames,
  assembleStripTiff,
} from './geotiff.js'

// Minimal baseline-TIFF reader (little-endian) — enough to verify the writer.
function parseTiff(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  expect(bytes[0]).toBe(0x49)
  expect(bytes[1]).toBe(0x49) // 'II'
  expect(dv.getUint16(2, true)).toBe(42)
  const ifd = dv.getUint32(4, true)
  const n = dv.getUint16(ifd, true)
  const tags = new Map()
  const SIZE = { 2: 1, 3: 2, 4: 4, 12: 8 }
  for (let i = 0; i < n; i++) {
    const p = ifd + 2 + i * 12
    const tag = dv.getUint16(p, true)
    const type = dv.getUint16(p + 2, true)
    const count = dv.getUint32(p + 4, true)
    const bytesLen = count * SIZE[type]
    const valOff = bytesLen <= 4 ? p + 8 : dv.getUint32(p + 8, true)
    const vals = []
    for (let k = 0; k < count; k++) {
      const o = valOff + k * SIZE[type]
      if (type === 3) vals.push(dv.getUint16(o, true))
      else if (type === 4) vals.push(dv.getUint32(o, true))
      else if (type === 12) vals.push(dv.getFloat64(o, true))
    }
    tags.set(tag, vals)
  }
  return { dv, tags }
}

describe('writeGeoTiff', () => {
  it('writes a georeferenced single-band float DEM readable back', () => {
    const data = new Float32Array([1.5, 2.5, 3.5, 4.5]) // 2×2
    const tif = writeGeoTiff({
      width: 2,
      height: 2,
      samples: [{ bits: 32, format: 3 }],
      photometric: 1,
      extraSamples: null,
      data: new Uint8Array(data.buffer),
      pixelScale: [10, 10, 0],
      tiepoint: [0, 0, 0, 100, 200, 0],
      geoKeys: geoKeysForEpsg(3031, false),
      gdalNoData: -9999,
    })
    const { dv, tags } = parseTiff(tif)
    expect(tags.get(256)).toEqual([2]) // width
    expect(tags.get(257)).toEqual([2]) // height
    expect(tags.get(258)).toEqual([32]) // bits per sample
    expect(tags.get(339)).toEqual([3]) // SampleFormat = float
    expect(tags.get(277)).toEqual([1]) // 1 sample
    expect(tags.get(33550)).toEqual([10, 10, 0]) // pixel scale
    expect(tags.get(33922)).toEqual([0, 0, 0, 100, 200, 0]) // tiepoint
    // GeoKeyDirectory: header [1,1,0,3] then the projected-CS key holds 3031.
    const gk = tags.get(34735)
    expect(gk.slice(0, 4)).toEqual([1, 1, 0, 3])
    expect(gk).toContain(3031)
    // Strip data starts at offset 8; first float is the first DEM cell.
    const stripOff = tags.get(273)[0]
    expect(stripOff).toBe(8)
    expect(dv.getFloat32(stripOff, true)).toBeCloseTo(1.5, 5)
  })

  it("tags a DEM's vertical datum and unit, which a GeoTIFF reader reads back", async () => {
    const data = new Float32Array([1, 2, 3, 4])
    const tif = writeGeoTiff({
      width: 2,
      height: 2,
      samples: [{ bits: 32, format: 3 }],
      photometric: 1,
      extraSamples: null,
      data: new Uint8Array(data.buffer),
      pixelScale: [1, 1, 0],
      tiepoint: [0, 0, 0, 0, 0, 0],
      geoKeys: geoKeysForEpsg(32632, false, { datum: 'geoid:EGM2008', unit: 'm' }),
    })
    const image = await (
      await fromArrayBuffer(tif.buffer.slice(tif.byteOffset, tif.byteOffset + tif.byteLength))
    ).getImage()
    const keys = image.getGeoKeys()
    expect(keys.ProjectedCSTypeGeoKey).toBe(32632)
    expect(keys.VerticalCSTypeGeoKey).toBe(3855)
    expect(keys.VerticalUnitsGeoKey).toBe(9001)
    // A datum without a code (orthometric, unknown) writes no vertical keys.
    expect(geoKeysForEpsg(32632, false, { datum: 'unknown', unit: 'm' })).toHaveLength(3)
  })

  it('names ellipsoidal heights by the 3D geographic CRS of the horizontal datum', () => {
    const vcs = (code, geographic = false) =>
      geoKeysForEpsg(code, geographic, { datum: 'ellipsoidal', unit: 'm' }).find(([k]) => k === 4096)?.[3] ?? null
    // EPSG: WGS 84 3D is 4979, ETRS89 3D 4937, GDA2020 3D 7843.
    expect(vcs(4326, true)).toBe(4979)
    expect(vcs(32632)).toBe(4979)
    expect(vcs(32733)).toBe(4979)
    expect(vcs(25832)).toBe(4937) // ETRS89 / UTM 32N: not WGS 84's heights
    expect(vcs(3035)).toBe(4937)
    expect(vcs(7855)).toBe(7843) // GDA2020 / MGA 55
    // A datum not known here: no vertical key, rather than another datum's.
    expect(vcs(2056)).toBe(null)
    expect(geoKeysForEpsg(2056, false, { datum: 'ellipsoidal', unit: 'm' })).toHaveLength(3)
  })

  it('writes an RGBA raster with 4 samples + alpha extra-sample', () => {
    const rgba = new Uint8Array([10, 20, 30, 255, 40, 50, 60, 128]) // 2×1
    const tif = writeGeoTiff({
      width: 2,
      height: 1,
      samples: [1, 2, 3, 4].map(() => ({ bits: 8, format: 1 })),
      photometric: 2,
      extraSamples: [2],
      data: rgba,
      pixelScale: [1, 1, 0],
      tiepoint: [0, 0, 0, 0, 0, 0],
      geoKeys: geoKeysForEpsg(null, false),
    })
    const { tags } = parseTiff(tif)
    expect(tags.get(277)).toEqual([4]) // samples per pixel
    expect(tags.get(258)).toEqual([8, 8, 8, 8]) // bits per sample
    expect(tags.get(262)).toEqual([2]) // RGB
    expect(tags.get(338)).toEqual([2]) // ExtraSamples = unassociated alpha
    // No EPSG → user-defined model type, still a valid geotransform.
    expect(tags.get(34735).slice(0, 4)).toEqual([1, 1, 0, 2])
  })

  it('writes a two-sample raster that geotiff.js reads back (two SHORTs inline)', async () => {
    // Gray + alpha: BitsPerSample and SampleFormat hold two SHORTs, 4 bytes, which TIFF
    // stores in the entry itself, never at an offset.
    const ga = new Uint8Array([10, 255, 200, 128]) // 2×1
    const tif = writeGeoTiff({
      width: 2,
      height: 1,
      samples: [1, 2].map(() => ({ bits: 8, format: 1 })),
      photometric: 1,
      extraSamples: [2],
      data: ga,
      pixelScale: [1, 1, 0],
      tiepoint: [0, 0, 0, 0, 0, 0],
      geoKeys: geoKeysForEpsg(null, false),
    })
    const img = await (
      await fromArrayBuffer(tif.buffer.slice(tif.byteOffset, tif.byteOffset + tif.byteLength))
    ).getImage()
    expect(img.getSamplesPerPixel()).toBe(2)
    expect(img.getBitsPerSample(1)).toBe(8)
    const [gray, alpha] = await img.readRasters()
    expect([...gray]).toEqual([10, 200])
    expect([...alpha]).toEqual([255, 128])
  })

  it('writes the Compression tag (1 default, 8 when compressed) with the strip as-is', () => {
    const base = {
      width: 1,
      height: 1,
      samples: [{ bits: 32, format: 3 }],
      photometric: 1,
      extraSamples: null,
      pixelScale: [1, 1, 0],
      tiepoint: [0, 0, 0, 0, 0, 0],
      geoKeys: geoKeysForEpsg(null, false),
    }
    const uncompressed = parseTiff(writeGeoTiff({ ...base, data: new Uint8Array(4) }))
    expect(uncompressed.tags.get(259)).toEqual([1]) // no compression

    // Compressed path: caller passes pre-deflated bytes + tag 8; the writer stores
    // them verbatim and records StripByteCounts = their length.
    const fakeCompressed = new Uint8Array([9, 9, 9])
    const t = parseTiff(writeGeoTiff({ ...base, data: fakeCompressed, compression: 8 }))
    expect(t.tags.get(259)).toEqual([8]) // Adobe DEFLATE
    expect(t.tags.get(279)).toEqual([3]) // StripByteCounts = compressed length
    const off = t.tags.get(273)[0]
    expect([t.dv.getUint8(off), t.dv.getUint8(off + 1), t.dv.getUint8(off + 2)]).toEqual([9, 9, 9])
  })

  it('emits a GDAL_NODATA tag only when a nodata value is given', () => {
    const base = {
      width: 1,
      height: 1,
      samples: [{ bits: 32, format: 3 }],
      photometric: 1,
      extraSamples: null,
      data: new Uint8Array(new Float32Array([0]).buffer),
      pixelScale: [1, 1, 0],
      tiepoint: [0, 0, 0, 0, 0, 0],
      geoKeys: geoKeysForEpsg(3031, false),
    }
    const withNoData = parseTiff(writeGeoTiff({ ...base, gdalNoData: -9999 }))
    expect(withNoData.tags.has(42113)).toBe(true)
    const without = parseTiff(writeGeoTiff(base))
    expect(without.tags.has(42113)).toBe(false)
  })
})

// Round-trip through the real `geotiff` reader — the same library the app reads
// imported rasters with, so "readable back" means readable by the actual consumer.
const toBuf = (u8) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength)

// geotiff 3.x IFDs are lazy — `fd.TileOffsets` is ALWAYS undefined (see the
// readTiffTag note in src/utils/tiff.js). Tags must be loaded, not read.
const tag = (img, name) => {
  const fd = img.getFileDirectory()
  return typeof fd.loadValue === 'function' ? fd.loadValue(name) : fd[name]
}

function ramp(w, h, spp, Ctor = Float32Array) {
  const a = new Ctor(w * h * spp)
  for (let i = 0; i < w * h; i++) for (let s = 0; s < spp; s++) a[i * spp + s] = i + s * 1000
  return a
}

const cogBase = {
  samples: [{ bits: 32, format: 3 }],
  photometric: 1,
  extraSamples: null,
  pixelScale: [10, 10, 0],
  tiepoint: [0, 0, 0, 100, 200, 0],
  geoKeys: geoKeysForEpsg(3031, false),
}

describe('writeCog', () => {
  it('round-trips a tiled full-resolution image pixel-for-pixel', async () => {
    const w = 40,
      h = 24
    const data = ramp(w, h, 1)
    const bytes = writeCog({ ...cogBase, width: w, height: h, data, tileSize: 16 })
    const tiff = await fromArrayBuffer(toBuf(bytes))
    const img = await tiff.getImage(0)
    expect(img.getWidth()).toBe(w)
    expect(img.getHeight()).toBe(h)
    expect(img.getTileWidth()).toBe(16)
    expect(img.getTileHeight()).toBe(16)
    const [band] = await img.readRasters()
    expect(Array.from(band)).toEqual(Array.from(data))
  })

  it('carries the geotransform and CRS on the full-resolution IFD', async () => {
    const bytes = writeCog({ ...cogBase, width: 40, height: 24, data: ramp(40, 24, 1), tileSize: 16 })
    const tiff = await fromArrayBuffer(toBuf(bytes))
    const img = await tiff.getImage(0)
    expect(img.getOrigin().slice(0, 2)).toEqual([100, 200])
    expect(img.getResolution().slice(0, 2)).toEqual([10, -10])
    expect(img.getGeoKeys().ProjectedCSTypeGeoKey).toBe(3031)
  })

  it('builds overviews down to a single tile, each a reduced-resolution IFD', async () => {
    // 40×24 @ tile 16 → 20×12 → 10×6: three levels, the last inside one tile.
    const bytes = writeCog({ ...cogBase, width: 40, height: 24, data: ramp(40, 24, 1), tileSize: 16 })
    const tiff = await fromArrayBuffer(toBuf(bytes))
    expect(await tiff.getImageCount()).toBe(3)
    const dims = []
    for (let i = 0; i < 3; i++) {
      const img = await tiff.getImage(i)
      dims.push([img.getWidth(), img.getHeight()])
      // NewSubfileType: 0 for full res, 1 (reduced resolution) for the overviews.
      expect(await tag(img, 'NewSubfileType')).toBe(i === 0 ? 0 : 1)
    }
    expect(dims).toEqual([
      [40, 24],
      [20, 12],
      [10, 6],
    ])
  })

  it('lets the reader pick a reduced IFD for a downscaled read', async () => {
    const bytes = writeCog({ ...cogBase, width: 40, height: 24, data: ramp(40, 24, 1), tileSize: 16 })
    const tiff = await fromArrayBuffer(toBuf(bytes))
    // The overview-selection assertion: a downscaled read must be served from a
    // reduced IFD, not by decoding the full-resolution one. (Which overview the
    // reader picks is its own heuristic — it happens to take 20×12 and resample;
    // what matters is that it did not touch level 0.)
    const rasters = await tiff.readRasters({ width: 10, height: 6 })
    expect(rasters.width).toBe(10)
    const [full] = await (await tiff.getImage(0)).readRasters()
    const [level1] = await (await tiff.getImage(1)).readRasters()
    // Overview cells are 2×2 means of the ramp (x.5); full-res cells are integers.
    expect(rasters[0][0]).toBe(level1[0])
    expect(rasters[0][0]).not.toBe(full[0])
    expect(Number.isInteger(rasters[0][0])).toBe(false)
  })

  it('averages when downsampling and skips nodata cells', async () => {
    // 2×2 block of 1,3 / 5,NODATA → mean of the three valid values.
    const NODATA = -9999
    const w = 32,
      h = 32
    const data = new Float32Array(w * h).fill(1)
    data[0] = 1
    data[1] = 3
    data[w] = 5
    data[w + 1] = NODATA
    const bytes = writeCog({
      ...cogBase,
      width: w,
      height: h,
      data,
      tileSize: 16,
      gdalNoData: NODATA,
    })
    const tiff = await fromArrayBuffer(toBuf(bytes))
    const [ov] = await (await tiff.getImage(1)).readRasters()
    expect(ov[0]).toBeCloseTo((1 + 3 + 5) / 3, 5)
  })

  it('keeps a cell nodata when its whole source block is nodata', async () => {
    const NODATA = -9999
    const w = 32,
      h = 32
    const data = new Float32Array(w * h).fill(1)
    data[0] = NODATA
    data[1] = NODATA
    data[w] = NODATA
    data[w + 1] = NODATA
    const bytes = writeCog({
      ...cogBase,
      width: w,
      height: h,
      data,
      tileSize: 16,
      gdalNoData: NODATA,
    })
    const tiff = await fromArrayBuffer(toBuf(bytes))
    const [ov] = await (await tiff.getImage(1)).readRasters()
    expect(ov[0]).toBe(NODATA)
    expect((await tiff.getImage(0)).getGDALNoData()).toBe(NODATA)
  })

  it('handles dimensions that are not a multiple of the tile size', async () => {
    const w = 37,
      h = 19 // partial edge tiles in both axes
    const data = ramp(w, h, 1)
    const bytes = writeCog({ ...cogBase, width: w, height: h, data, tileSize: 16 })
    const tiff = await fromArrayBuffer(toBuf(bytes))
    const img = await tiff.getImage(0)
    const [band] = await img.readRasters()
    expect(band.length).toBe(w * h)
    expect(Array.from(band)).toEqual(Array.from(data))
  })

  it('writes an image that fits one tile as a single-IFD, inline-offset file', async () => {
    // count===1 makes TileOffsets/TileByteCounts inline fields; getting that
    // wrong makes the reader treat the offset as a pointer to the offset.
    const data = ramp(8, 8, 1)
    const bytes = writeCog({ ...cogBase, width: 8, height: 8, data, tileSize: 16 })
    const tiff = await fromArrayBuffer(toBuf(bytes))
    expect(await tiff.getImageCount()).toBe(1)
    const [band] = await (await tiff.getImage(0)).readRasters()
    expect(Array.from(band)).toEqual(Array.from(data))
  })

  it.each([
    ['int16', Int16Array, 16, 2],
    ['uint16', Uint16Array, 16, 1],
    ['float32', Float32Array, 32, 3],
  ])('round-trips %s samples', async (_name, Ctor, bits, format) => {
    const w = 40,
      h = 24
    const data = ramp(w, h, 1, Ctor)
    const bytes = writeCog({
      ...cogBase,
      samples: [{ bits, format }],
      width: w,
      height: h,
      data,
      tileSize: 16,
    })
    const tiff = await fromArrayBuffer(toBuf(bytes))
    const [band] = await (await tiff.getImage(0)).readRasters()
    expect(band).toBeInstanceOf(Ctor)
    expect(Array.from(band)).toEqual(Array.from(data))
  })

  it('round-trips a multi-band scene interleaved by pixel', async () => {
    const w = 40,
      h = 24,
      spp = 6 // the benchmark shape
    const data = ramp(w, h, spp, Int16Array)
    const bytes = writeCog({
      ...cogBase,
      samples: Array.from({ length: spp }, () => ({ bits: 16, format: 2 })),
      width: w,
      height: h,
      data,
      tileSize: 16,
    })
    const tiff = await fromArrayBuffer(toBuf(bytes))
    const img = await tiff.getImage(0)
    expect(img.getSamplesPerPixel()).toBe(spp)
    const bands = await img.readRasters() // de-interleaved, one array per band
    expect(bands.length).toBe(spp)
    for (let s = 0; s < spp; s++) {
      expect(bands[s][0]).toBe(data[s])
      expect(bands[s][w * h - 1]).toBe(data[(w * h - 1) * spp + s])
    }
  })

  it('lays IFDs before image data with tile offsets ascending (the COG rule)', async () => {
    const bytes = writeCog({ ...cogBase, width: 40, height: 24, data: ramp(40, 24, 1), tileSize: 16 })
    const tiff = await fromArrayBuffer(toBuf(bytes))
    const count = await tiff.getImageCount()
    const perLevel = []
    for (let i = 0; i < count; i++) {
      const offs = Array.from(await tag(await tiff.getImage(i), 'TileOffsets'))
      // Offsets ascend within a level.
      expect(offs).toEqual([...offs].sort((a, b) => a - b))
      perLevel.push(offs)
    }
    // Overview data precedes full-resolution data.
    expect(Math.min(...perLevel[0])).toBeGreaterThan(Math.max(...perLevel.slice(1).flat()))

    // Every IFD (and its external tag values) sits before the first tile byte.
    // Walk the IFD chain by hand — the layout is the thing under test.
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let ifdEnd = 0
    let next = dv.getUint32(4, true)
    const chain = []
    while (next) {
      chain.push(next)
      const n = dv.getUint16(next, true)
      // External value blocks are laid out immediately after their own IFD, so
      // the largest referenced value offset bounds this IFD's footprint.
      let end = next + 2 + 12 * n + 4
      for (let i = 0; i < n; i++) {
        const p = next + 2 + i * 12
        const type = dv.getUint16(p + 2, true)
        const cnt = dv.getUint32(p + 4, true)
        const size = { 2: 1, 3: 2, 4: 4, 12: 8 }[type] * cnt
        if (size > 4) end = Math.max(end, dv.getUint32(p + 8, true) + size)
      }
      ifdEnd = Math.max(ifdEnd, end)
      next = dv.getUint32(next + 2 + 12 * n, true)
    }
    expect(chain.length).toBe(count)
    expect(ifdEnd).toBeLessThanOrEqual(Math.min(...perLevel.flat()))
  })

  it('rejects specs it cannot honour', () => {
    const ok = { ...cogBase, width: 4, height: 4, data: new Float32Array(16) }
    expect(() => writeCog({ ...ok, tileSize: 100 })).toThrow(/multiple of 16/)
    expect(() => writeCog({ ...ok, data: new Float32Array(15) })).toThrow(/data length/)
    expect(() => writeCog({ ...ok, data: [1, 2, 3] })).toThrow(/TypedArray/)
    expect(() =>
      writeCog({
        ...ok,
        samples: [
          { bits: 8, format: 1 },
          { bits: 16, format: 1 },
        ],
        data: new Float32Array(32),
      }),
    ).toThrow(/share bits and format/)
  })
})

describe('geoKeysForEpsg', () => {
  it('sets a projected model type + ProjectedCSType key', () => {
    expect(geoKeysForEpsg(3031, false)).toEqual([
      [1024, 0, 1, 1],
      [1025, 0, 1, 1],
      [3072, 0, 1, 3031],
    ])
  })

  it('sets a geographic model type + GeographicType key', () => {
    expect(geoKeysForEpsg(4326, true)).toEqual([
      [1024, 0, 1, 2],
      [1025, 0, 1, 1],
      [2048, 0, 1, 4326],
    ])
  })

  it('falls back to a user-defined model when no code is given', () => {
    expect(geoKeysForEpsg(null, false)).toEqual([
      [1024, 0, 1, 32767],
      [1025, 0, 1, 1],
    ])
  })
})

// ── COG: compression + layout ────────────────────────────────────────────────

// The same zlib-stream callback the app injects (CompressionStream is DOM/worker
// -only, which is why the writer takes it rather than importing one).
async function deflateBytes(bytes) {
  const cs = new CompressionStream('deflate')
  const w = cs.writable.getWriter()
  w.write(bytes)
  w.close()
  return new Uint8Array(await new Response(cs.readable).arrayBuffer())
}

describe('writeCogDeflate', () => {
  it('round-trips pixel-for-pixel through per-tile DEFLATE', async () => {
    const w = 40,
      h = 24
    const data = ramp(w, h, 1)
    const bytes = await writeCogDeflate({ ...cogBase, width: w, height: h, data, tileSize: 16 }, deflateBytes)
    const tiff = await fromArrayBuffer(toBuf(bytes))
    const img = await tiff.getImage(0)
    expect(await tag(img, 'Compression')).toBe(8) // Adobe DEFLATE
    const [band] = await img.readRasters()
    expect(Array.from(band)).toEqual(Array.from(data))
  })

  it('keeps overviews readable and compressed too', async () => {
    const bytes = await writeCogDeflate(
      { ...cogBase, width: 40, height: 24, data: ramp(40, 24, 1), tileSize: 16 },
      deflateBytes,
    )
    const tiff = await fromArrayBuffer(toBuf(bytes))
    expect(await tiff.getImageCount()).toBe(3)
    const ov = await tiff.getImage(1)
    expect(await tag(ov, 'Compression')).toBe(8)
    const [band] = await ov.readRasters()
    expect(band.length).toBe(20 * 12)
  })

  it('is smaller than the uncompressed form on compressible data', async () => {
    // A constant plane is the clearest case: uncompressed pays full tile bytes.
    const w = 128,
      h = 128
    const flat = new Float32Array(w * h).fill(42)
    const spec = { ...cogBase, width: w, height: h, data: flat, tileSize: 16 }
    const plain = writeCog(spec)
    const packed = await writeCogDeflate(spec, deflateBytes)
    expect(packed.length).toBeLessThan(plain.length / 4)
  })

  it('falls back to the uncompressed writer when no deflate is supplied', async () => {
    const spec = { ...cogBase, width: 40, height: 24, data: ramp(40, 24, 1), tileSize: 16 }
    const bytes = await writeCogDeflate(spec, null)
    const img = await (await fromArrayBuffer(toBuf(bytes))).getImage(0)
    expect(await tag(img, 'Compression')).toBe(1)
  })
})

describe('planCog / assembleCog', () => {
  it('hands back tiles in write order — overviews first, full resolution last', () => {
    const { plan, tiles } = planCog({ ...cogBase, width: 40, height: 24, data: ramp(40, 24, 1), tileSize: 16 })
    expect(plan.levels).toEqual([
      { width: 40, height: 24 },
      { width: 20, height: 12 },
      { width: 10, height: 6 },
    ])
    // Level 2 (a single tile) comes first; level 0's six tiles come last.
    expect(plan.order[0].li).toBe(2)
    expect(plan.order[plan.order.length - 1].li).toBe(0)
    expect(tiles.length).toBe(plan.order.length)
    expect(tiles.length).toBe(plan.tileCounts.reduce((a, b) => a + b, 0))
  })

  it("records each tile's real byte count, so variable-size tiles stay readable", async () => {
    const spec = { ...cogBase, width: 40, height: 24, data: ramp(40, 24, 1), tileSize: 16 }
    const { plan, tiles } = planCog(spec)
    const packed = []
    for (const t of tiles) packed.push(await deflateBytes(t))
    // Compression makes the tiles different sizes — the failure this guards is a
    // writer that assumes one fixed tile length for TileByteCounts.
    expect(new Set(packed.map((p) => p.length)).size).toBeGreaterThan(1)
    const bytes = assembleCog(plan, packed, { compression: 8 })
    const [band] = await (await fromArrayBuffer(toBuf(bytes))).getImage(0).then((i) => i.readRasters())
    expect(Array.from(band)).toEqual(Array.from(spec.data))
  })

  // An RGBA orthophoto stores straight alpha (ExtraSamples 2) and empty cells as
  // transparent black: an overview cell half over the photo and half over the empty
  // area keeps the photo's colour at half its opacity, not a grey halfway to black.
  it('averages straight-alpha colour weighted by its alpha', () => {
    const w = 32,
      h = 32
    const data = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < 17; x++) data.set([240, 200, 40, 255], (y * w + x) * 4)
    const spec = {
      ...cogBase,
      samples: [0, 1, 2, 3].map(() => ({ bits: 8, format: 1 })),
      photometric: 2,
      extraSamples: [2],
      width: w,
      height: h,
      data,
      tileSize: 16,
    }
    const { plan, tiles } = planCog(spec)
    const k = plan.order.findIndex((o) => o.li === 1)
    const at = (x) => Array.from(tiles[k].subarray(x * 4, x * 4 + 4))
    expect(at(7)).toEqual([240, 200, 40, 255])
    expect(at(8)).toEqual([240, 200, 40, 128])
    expect(at(9)).toEqual([0, 0, 0, 0])
  })

  it('rejects a tile array that does not match the plan', () => {
    const { plan, tiles } = planCog({ ...cogBase, width: 40, height: 24, data: ramp(40, 24, 1), tileSize: 16 })
    expect(() => assembleCog(plan, tiles.slice(1))).toThrow(/expected/)
  })

  it('writes the GDAL ghost area so readers recognise the COG layout', () => {
    const bytes = writeCog({ ...cogBase, width: 40, height: 24, data: ramp(40, 24, 1), tileSize: 16 })
    const ghost = new TextDecoder().decode(bytes.subarray(8, 160))
    expect(ghost).toContain('GDAL_STRUCTURAL_METADATA_SIZE=')
    expect(ghost).toContain('LAYOUT=IFDS_BEFORE_DATA')
    // The declared size must match the block that follows the first line, or a
    // reader parses into the first IFD.
    const head = ghost.slice(0, ghost.indexOf('\n') + 1)
    const declared = Number(/SIZE=(\d+)/.exec(head)[1])
    const body = new TextDecoder().decode(bytes.subarray(8 + head.length, 8 + head.length + declared))
    expect(body.endsWith('\n')).toBe(true)
    expect(body).toContain('KNOWN_INCOMPATIBLE_EDITION=NO')
  })
})

it('assembles COG Blob parts with the same offsets and bytes as contiguous output', async () => {
  const { plan, tiles } = planCog({
    width: 259,
    height: 17,
    samples: [{ bits: 16, format: 1 }],
    photometric: 1,
    data: Uint16Array.from({ length: 259 * 17 }, (_, i) => i),
    pixelScale: [2, 2, 0],
    tiepoint: [0, 0, 0, 1000, 2000, 0],
    geoKeys: geoKeysForEpsg(3031, false),
  })
  const expected = assembleCog(plan, tiles)
  const parts = assembleCog(
    plan,
    tiles.map((t) => ({ length: t.length, part: new Blob([t]) })),
    { parts: true },
  )
  expect(new Uint8Array(await new Blob(parts).arrayBuffer())).toEqual(expected)
})

describe('createCogBuilder (a COG from blocks)', () => {
  // An RGBA scene with structure at every scale and transparent holes.
  const rgbaScene = (w, h) =>
    Uint8Array.from({ length: w * h * 4 }, (_, i) => {
      const p = i >> 2,
        x = p % w,
        y = (p / w) | 0
      if ((i & 3) === 3) return (x * 3 + y * 5) % 17 === 0 ? 0 : 255
      return (x * 7 + y * 13 + (i & 3) * 50 + ((x >> 4) ^ (y >> 3)) * 9) % 256
    })
  const spec = (w, h, tileSize) => ({
    width: w,
    height: h,
    tileSize,
    samples: [0, 1, 2, 3].map(() => ({ bits: 8, format: 1 })),
    photometric: 2,
    extraSamples: [2],
    pixelScale: [0.5, 0.5, 0],
    tiepoint: [0, 0, 0, 2.5e6, 1.2e6, 0],
    geoKeys: geoKeysForEpsg(3031, false),
  })
  const blockOf = (data, w, h, col0, row0, B) => {
    const bw = Math.min(B, w - col0),
      bh = Math.min(B, h - row0),
      out = new Uint8ClampedArray(bw * bh * 4)
    for (let r = 0; r < bh; r++)
      out.set(data.subarray(((row0 + r) * w + col0) * 4, ((row0 + r) * w + col0 + bw) * 4), r * bw * 4)
    return { col0, row0, width: bw, height: bh, data: out }
  }
  it.each([
    [300, 170, 16, 64],
    [257, 33, 16, 32],
    [100, 100, 16, 48],
    [40, 24, 16, 16],
    [1025, 3, 16, 64],
    [512, 512, 32, 64],
  ])('is byte-identical to writeCogDeflate (%i×%i, tile %i, block %i)', async (w, h, tileSize, B) => {
    const data = rgbaScene(w, h)
    const expected = await writeCogDeflate({ ...spec(w, h, tileSize), data }, deflateBytes)
    const builder = createCogBuilder(spec(w, h, tileSize), { blockSize: B, compress: deflateBytes, previewMaxDim: 64 })
    const blocks = []
    for (let row0 = 0; row0 < h; row0 += B)
      for (let col0 = 0; col0 < w; col0 += B) blocks.push(blockOf(data, w, h, col0, row0, B))
    for (const b of blocks.reverse()) await builder.addBlock(b) // any arrival order
    const { parts, preview } = await builder.finish()
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer())
    expect(bytes.length).toBe(expected.length)
    expect(Buffer.from(bytes).equals(Buffer.from(expected))).toBe(true)
    // The preview is the first level that fits, as the reader decodes it.
    const tiff = await fromArrayBuffer(toBuf(bytes))
    const n = await tiff.getImageCount()
    for (let li = 0; li < n; li++) {
      const img = await tiff.getImage(li)
      if (Math.max(img.getWidth(), img.getHeight()) > 64) continue
      expect([preview.width, preview.height]).toEqual([img.getWidth(), img.getHeight()])
      const read = await img.readRasters({ interleave: true })
      expect(Array.from(preview.data)).toEqual(Array.from(read))
      break
    }
  })
  it("keeps NaN nodata out of a Float32 raster's overviews and pads its edge tiles with NaN", async () => {
    // A DEM: 40×24 heights, a hole of NaN in the top-left quarter.
    const w = 40,
      h = 24
    const data = Float32Array.from({ length: w * h }, (_, i) => (i % w < 10 && i < w * 12 ? NaN : 100 + (i % w)))
    const demSpec = {
      width: w,
      height: h,
      tileSize: 16,
      ArrayType: Float32Array,
      samples: [{ bits: 32, format: 3 }],
      photometric: 1,
      pixelScale: [10, 10, 0],
      tiepoint: [0, 0, 0, 5e5, 4e6, 0],
      geoKeys: geoKeysForEpsg(32612, false),
      gdalNoData: 'nan',
      gdalMetadata: (stats) => demGdalMetadata({ stats, unit: 'm' }),
    }
    const builder = createCogBuilder(demSpec, { blockSize: 16, previewMaxDim: 20 })
    for (let row0 = 0; row0 < h; row0 += 16)
      for (let col0 = 0; col0 < w; col0 += 16) {
        const bw = Math.min(16, w - col0),
          bh = Math.min(16, h - row0),
          out = new Float32Array(bw * bh)
        for (let r = 0; r < bh; r++) out.set(data.subarray((row0 + r) * w + col0, (row0 + r) * w + col0 + bw), r * bw)
        await builder.addBlock({ col0, row0, width: bw, height: bh, data: out })
      }
    const { parts, preview } = await builder.finish()
    // The 20×12 overview: a cell over the hole is NaN, one beside it the mean of its heights
    // (x 10, 11 → 110.5) — never NaN-poisoned by a neighbouring hole cell.
    expect([preview.width, preview.height]).toEqual([20, 12])
    expect(preview.data[0]).toBeNaN()
    expect(preview.data[5]).toBeCloseTo(110.5)
    expect(preview.data[4]).toBeNaN()
    const tiff = await fromArrayBuffer(toBuf(new Uint8Array(await new Blob(parts).arrayBuffer())))
    const full = await (await tiff.getImage(0)).readRasters({ interleave: true })
    expect(full[0]).toBeNaN()
    expect(full[w * 13 + 39]).toBe(139)
    // The statistics of every height, over the blocks in whatever order they came, not
    // of an overview; the hole is neither a value nor counted as valid.
    const heights = Array.from(data).filter((v) => !Number.isNaN(v))
    const mean = heights.reduce((a, v) => a + v, 0) / heights.length
    const sd = Math.sqrt(heights.reduce((a, v) => a + (v - mean) ** 2, 0) / heights.length)
    const md = await (await tiff.getImage(0)).getGDALMetadata(0)
    expect(Number(md.STATISTICS_MINIMUM)).toBe(100)
    expect(Number(md.STATISTICS_MAXIMUM)).toBe(139)
    expect(Number(md.STATISTICS_MEAN)).toBeCloseTo(mean, 6)
    expect(Number(md.STATISTICS_STDDEV)).toBeCloseTo(sd, 6)
    expect(Number(md.STATISTICS_VALID_PERCENT)).toBe(87.5)
    expect(md.UNITTYPE).toBe('metre')
    // The coarsest level, halved from the accumulated one: hole still NaN, heights still means.
    const coarse = await (await tiff.getImage(2)).readRasters({ interleave: true })
    expect(coarse[0]).toBeNaN()
    expect(coarse[9]).toBeCloseTo(137.5)
  })
  it('refuses a block off the grid and a missing block', async () => {
    const b = createCogBuilder(spec(64, 64, 16), { blockSize: 32 })
    await expect(
      b.addBlock({ col0: 16, row0: 0, width: 32, height: 32, data: new Uint8Array(32 * 32 * 4) }),
    ).rejects.toThrow('not on the 32 grid')
    await b.addBlock({ col0: 0, row0: 0, width: 32, height: 32, data: new Uint8Array(32 * 32 * 4) })
    await expect(b.finish()).rejects.toThrow('never arrived')
  })
})

describe('assembleStripTiff (a GeoTIFF streamed in strips)', () => {
  const w = 37,
    h = 23
  const rgba = Uint8Array.from({ length: w * h * 4 }, (_, i) => (i * 13 + (i >> 7)) % 256)
  const stripsOf = async (rows, deflate) => {
    const out = []
    for (let y = 0; y < h; y += rows) {
      const bytes = rgba.slice(y * w * 4, Math.min(h, y + rows) * w * 4)
      out.push(deflate ? await deflateBytes(bytes) : bytes)
    }
    return out
  }
  const base = {
    width: w,
    height: h,
    samples: [0, 1, 2, 3].map(() => ({ bits: 8, format: 1 })),
    photometric: 2,
    extraSamples: [2],
    pixelScale: [0.25, 0.25, 0],
    tiepoint: [0, 0, 0, 2.5e6, 1.2e6, 0],
    geoKeys: geoKeysForEpsg(3031, false),
  }
  it.each([
    [5, false],
    [5, true],
    [23, false],
    [1, true],
    [100, false],
  ])('round-trips through a reader: %i rows per strip, deflate %s', async (rows, deflate) => {
    const strips = await stripsOf(Math.min(rows, h), deflate)
    const spec = { ...base, rowsPerStrip: Math.min(rows, h), compression: deflate ? 8 : 1 }
    const whole = assembleStripTiff(spec, strips)
    const parts = assembleStripTiff(
      spec,
      strips.map((s) => ({ length: s.length, part: new Blob([s]) })),
      { parts: true },
    )
    expect(new Uint8Array(await new Blob(parts).arrayBuffer())).toEqual(whole)
    const img = await (await fromArrayBuffer(toBuf(whole))).getImage()
    expect([img.getWidth(), img.getHeight()]).toEqual([w, h])
    expect(img.getOrigin().slice(0, 2)).toEqual([2.5e6, 1.2e6])
    expect(img.getResolution().slice(0, 2)).toEqual([0.25, -0.25])
    expect(await tag(img, 'Compression')).toBe(deflate ? 8 : 1)
    expect(Array.from(await img.readRasters({ interleave: true }))).toEqual(Array.from(rgba))
  })
  it('refuses a strip count that does not match the rows', () => {
    expect(() => assembleStripTiff({ ...base, rowsPerStrip: 5 }, [rgba])).toThrow('strips')
  })
})

describe('BigTIFF and short ASCII values', () => {
  const tile = 16
  const rgba = (w, h) => Uint8Array.from({ length: w * h * 4 }, (_, i) => (i * 7) % 251)
  const spec = (w, h, extra = {}) => ({
    width: w,
    height: h,
    samples: [0, 1, 2, 3].map(() => ({ bits: 8, format: 1 })),
    photometric: 2,
    extraSamples: [2],
    data: rgba(w, h),
    pixelScale: [0.5, 0.5, 0],
    tiepoint: [0, 0, 0, 500000, 5300000, 0],
    geoKeys: geoKeysForEpsg(32632, false),
    tileSize: tile,
    ...extra,
  })

  it('writes a BigTIFF (version 43, 64-bit offsets) that reads back pixel for pixel, with its overviews and CRS', async () => {
    const { plan, tiles } = planCog(spec(40, 30))
    const big = assembleCog(plan, tiles, { bigTiff: true })
    const dv = new DataView(big.buffer)
    expect(dv.getUint16(2, true)).toBe(43)
    expect(dv.getUint16(4, true)).toBe(8)
    const tiff = await fromArrayBuffer(toBuf(big))
    const image = await tiff.getImage(0)
    expect(image.getGeoKeys().ProjectedCSTypeGeoKey).toBe(32632)
    expect([...image.getOrigin()]).toEqual([500000, 5300000, 0])
    const px = await image.readRasters({ interleave: true })
    expect([...px]).toEqual([...spec(40, 30).data])
    expect(await tiff.getImageCount()).toBe(plan.levels.length)
    // The classic file of the same plan holds the same pixels.
    const classic = await (await fromArrayBuffer(toBuf(assembleCog(plan, tiles)))).getImage(0)
    expect([...(await classic.readRasters({ interleave: true }))]).toEqual([...px])
  })

  it('stays classic while the file fits 4 GiB', () => {
    const { plan, tiles } = planCog(spec(40, 30))
    expect(new DataView(assembleCog(plan, tiles).buffer).getUint16(2, true)).toBe(42)
  })

  it('stores a nodata value of up to 3 characters in the tag itself, where readers look', async () => {
    for (const [nd, want] of [
      ['255', 255],
      ['12', 12],
      ['0', 0],
      ['nan', NaN],
      ['-9999', -9999],
    ]) {
      const f32 = {
        width: 20,
        height: 20,
        samples: [{ bits: 32, format: 3 }],
        photometric: 1,
        data: new Float32Array(400),
        pixelScale: [1, 1, 0],
        tiepoint: [0, 0, 0, 0, 20, 0],
        geoKeys: geoKeysForEpsg(32632, false),
        tileSize: tile,
        gdalNoData: nd,
      }
      for (const bytes of [writeCog(f32), writeGeoTiff(f32)]) {
        const image = await (await fromArrayBuffer(toBuf(bytes))).getImage(0)
        if (Number.isNaN(want)) expect(image.getGDALNoData()).toBeNaN()
        else expect(image.getGDALNoData()).toBe(want)
      }
    }
  })
})

describe('band names', () => {
  it('names each band of a float COG in GDAL_METADATA, as GDAL and QGIS read it', async () => {
    const builder = createCogBuilder({
      width: 8,
      height: 4,
      tileSize: 16,
      ArrayType: Float32Array,
      samples: [0, 1, 2].map(() => ({ bits: 32, format: 3 })),
      photometric: 1,
      gdalNoData: 'nan',
      gdalMetadata: gdalBandNames(['Blue', 'Red edge', 'LWIR <°C>']),
      pixelScale: [1, 1, 0],
      tiepoint: [0, 0, 0, 0, 4, 0],
      geoKeys: geoKeysForEpsg(32632, false),
    })
    await builder.addBlock({ col0: 0, row0: 0, width: 8, height: 4, data: new Float32Array(96).map((_, i) => i / 10) })
    const { parts } = await builder.finish()
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer())
    const image = await (await fromArrayBuffer(bytes.buffer)).getImage()
    expect(image.getSamplesPerPixel()).toBe(3)
    const md = image.fileDirectory.GDAL_METADATA ?? image.fileDirectory.getValue?.('GDAL_METADATA')
    expect(md).toContain('<Item name="DESCRIPTION" sample="1" role="description">Red edge</Item>')
    expect(md).toContain('LWIR &lt;°C&gt;')
    const [, b1] = await image.readRasters()
    expect(b1[9]).toBeCloseTo(2.8, 5) // pixel 9, band 1: index 9·3 + 1 = 28
  })
})

describe('demGdalMetadata', () => {
  it('names no unit a local frame does not have, and no statistics for an empty DEM', () => {
    expect(demGdalMetadata({ unit: null, stats: null })).toBe(
      '<GDALMetadata><Item name="DESCRIPTION" sample="0" role="description">Height</Item></GDALMetadata>',
    )
    expect(demGdalMetadata({ unit: 'US-ft' })).toContain('role="unittype">US survey foot</Item>')
  })
})
