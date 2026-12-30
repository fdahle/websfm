// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { fromArrayBuffer } from 'geotiff'
import { zlibSync } from 'fflate'
import { jpegSubsampling, cutJpegTile, assembleTiledTiff, jpegTiffIfds } from './jpegTiff.js'
import { geoKeysForEpsg } from './geotiff.js'

// The start of a JPEG: SOI, an APP0 segment, then a baseline frame header whose three
// components sample (luma) h × v and (chroma) 1 × 1.
function fakeJpeg(h, v) {
  const app0 = [0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46]
  const sof = [0xff, 0xc0, 0x00, 0x11, 8, 0x02, 0x00, 0x02, 0x00, 3, 1, (h << 4) | v, 0, 2, 0x11, 1, 3, 0x11, 1]
  return Uint8Array.from([0xff, 0xd8, ...app0, ...sof, 0xff, 0xd9])
}

describe('jpegSubsampling', () => {
  it('reads 4:2:0, 4:2:2 and 4:4:4 from the frame header, past other segments', () => {
    expect(jpegSubsampling(fakeJpeg(2, 2))).toEqual([2, 2])
    expect(jpegSubsampling(fakeJpeg(2, 1))).toEqual([2, 1])
    expect(jpegSubsampling(fakeJpeg(1, 1))).toEqual([1, 1])
    expect(() => jpegSubsampling(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9, 0, 0]))).toThrow(/no frame header/)
  })
})

describe('cutJpegTile', () => {
  it('keeps the colours opaque for the encoder and the transparency in the mask bits', () => {
    // A 3 × 2 window: opaque red, transparent green, half-transparent blue (counts as
    // opaque at ≥ 128); second row transparent, opaque white, alpha 127.
    const rgba = Uint8Array.from([
      ...[255, 0, 0, 255, 0, 255, 0, 0, 0, 0, 255, 128],
      ...[9, 9, 9, 0, 255, 255, 255, 255, 1, 2, 3, 127],
    ])
    const { rgb, mask, any } = cutJpegTile(rgba, 3, 2, 16)
    expect(any).toBe(true)
    const px = (r, c) => [...rgb.subarray((r * 16 + c) * 4, (r * 16 + c) * 4 + 4)]
    // The transparent green cell takes its nearer opaque neighbour's colour (the left one
    // on a tie), so no black rings into the block; every alpha is 255.
    expect([...rgb.subarray(0, 12)]).toEqual([255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 255, 255])
    // Past the window: the row's last opaque colour; rows below: the nearest row's.
    expect(px(0, 15)).toEqual([0, 0, 255, 255])
    expect(px(1, 0)).toEqual([255, 255, 255, 255])
    expect(px(1, 2)).toEqual([255, 255, 255, 255])
    expect(px(9, 0)).toEqual(px(1, 0))
    // Rows of 16 cells are 2 bytes; the cells past the window are empty.
    expect([...mask.subarray(0, 4)]).toEqual([0b10100000, 0, 0b01000000, 0])
    expect(mask.subarray(4).every((b) => b === 0)).toBe(true)
    expect(cutJpegTile(new Uint8Array(4), 1, 1, 8).any).toBe(false)
  })
})

describe('a JPEG GeoTIFF with an internal mask', () => {
  // Two levels of 600 × 300 and 300 × 150 in 256 px tiles; every image tile the same
  // fake JPEG (geotiff.js is not asked to decode it), every mask tile all opaque but the
  // first row of the first tile.
  const tileSize = 256
  const levels = [
    { width: 600, height: 300 },
    { width: 300, height: 150 },
  ].map((l) => {
    const n = Math.ceil(l.width / tileSize) * Math.ceil(l.height / tileSize)
    const masks = Array.from({ length: n }, (_, i) => {
      const bits = new Uint8Array(tileSize * (tileSize / 8)).fill(0xff)
      if (i === 0) bits.fill(0, 0, tileSize / 8)
      return zlibSync(bits)
    })
    return { ...l, jpegs: Array.from({ length: n }, () => fakeJpeg(2, 2)), masks }
  })
  const ifds = jpegTiffIfds(levels, {
    tileSize,
    subsampling: [2, 2],
    geo: { pixelScale: [0.5, 0.5, 0], tiepoint: [0, 0, 0, 500000, 6000000, 0], geoKeys: geoKeysForEpsg(32632, false) },
  })
  // A tag's value (geotiff.js 3 defers the large arrays).
  const tag = async (image, name) => {
    const v = await image.fileDirectory.loadValue(name)
    return ArrayBuffer.isView(v) || Array.isArray(v) ? [...v] : v
  }
  const bytes = async () => {
    const blob = new Blob(assembleTiledTiff(ifds))
    return blob.arrayBuffer()
  }

  it('writes the image and its mask per level, tagged as GDAL reads them', async () => {
    const tiff = await fromArrayBuffer(await bytes())
    expect(await tiff.getImageCount()).toBe(4)
    const [full, fullMask, ovr, ovrMask] = await Promise.all([0, 1, 2, 3].map((i) => tiff.getImage(i)))
    expect(await tag(full, 'Compression')).toBe(7)
    expect(await tag(full, 'PhotometricInterpretation')).toBe(6)
    expect(await tag(full, 'YCbCrSubSampling')).toEqual([2, 2])
    expect(await tag(full, 'BitsPerSample')).toEqual([8, 8, 8])
    expect(await tag(full, 'NewSubfileType')).toBe(0)
    expect(full.getGeoKeys().ProjectedCSTypeGeoKey).toBe(32632)
    expect(full.getOrigin()).toEqual([500000, 6000000, 0])
    expect(full.getResolution()[0]).toBe(0.5)
    expect([fullMask.getWidth(), fullMask.getHeight()]).toEqual([600, 300])
    expect(await tag(fullMask, 'NewSubfileType')).toBe(4)
    expect(await tag(fullMask, 'PhotometricInterpretation')).toBe(4)
    expect(await tag(fullMask, 'Compression')).toBe(8)
    expect([ovr.getWidth(), ovr.getHeight(), await tag(ovr, 'NewSubfileType')]).toEqual([300, 150, 1])
    expect(await tag(ovrMask, 'NewSubfileType')).toBe(5)
  })

  it('puts every tile where its offset says, overviews first', async () => {
    const buf = new Uint8Array(await bytes())
    const tiff = await fromArrayBuffer(buf.buffer)
    const jpeg = fakeJpeg(2, 2)
    let lastFull = 0,
      firstOverview = Infinity
    for (const i of [0, 2]) {
      const image = await tiff.getImage(i)
      const offsets = await tag(image, 'TileOffsets'),
        counts = await tag(image, 'TileByteCounts')
      offsets.forEach((o, k) => {
        expect(counts[k]).toBe(jpeg.length)
        expect([...buf.subarray(o, o + jpeg.length)]).toEqual([...jpeg])
        if (i === 0) lastFull = Math.max(lastFull, o)
        else firstOverview = Math.min(firstOverview, o)
      })
    }
    expect(firstOverview).toBeLessThan(lastFull)
    // The mask reads back: the first row of the first tile empty, the rest opaque.
    const mask = await tiff.getImage(1)
    const [m] = await mask.readRasters({ window: [0, 0, 4, 2], interleave: false })
    expect([...m]).toEqual([0, 0, 0, 0, 1, 1, 1, 1])
  })
})
