// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import {
  sampleRaster,
  worldToPixel,
  pixelToWorld,
  rasterBounds,
  edgeOriginFromTags,
  geoTransformFromTags,
  nodataForSampleType,
} from './rasterSample.js'

// A 4×3 north-up raster at origin (100, 200), 10-unit cells. Row 0 is the
// NORTHERN edge, so scaleY is negative — the GeoTIFF convention.
function makeDesc(data, extra = {}) {
  return {
    width: 4,
    height: 3,
    data,
    geoTransform: { originX: 100, originY: 200, scaleX: 10, scaleY: -10 },
    ...extra,
  }
}

// Values are just the linear index, so every assertion is easy to reason about.
const ramp = Float32Array.from({ length: 12 }, (_, i) => i)

describe('worldToPixel / pixelToWorld', () => {
  it('round-trips', () => {
    const d = makeDesc(ramp)
    const p = worldToPixel(d, 145, 175)
    expect(p).toEqual({ col: 4.5, row: 2.5 })
    expect(pixelToWorld(d, p.col, p.row)).toEqual({ x: 145, y: 175 })
  })

  it('puts cell (0,0) centre at origin + half a cell, south-east of the origin', () => {
    const d = makeDesc(ramp)
    expect(pixelToWorld(d, 0.5, 0.5)).toEqual({ x: 105, y: 195 })
  })

  it('returns null without a usable geotransform', () => {
    expect(worldToPixel({ geoTransform: { scaleX: 0, scaleY: -1 } }, 0, 0)).toBeNull()
    expect(pixelToWorld(null, 0, 0)).toBeNull()
  })
})

describe('rasterBounds', () => {
  it('normalises min/max regardless of scale sign', () => {
    // 4 cols × 10 = 40 wide, 3 rows × 10 = 30 tall, hanging south of y=200.
    expect(rasterBounds(makeDesc(ramp))).toEqual([100, 170, 140, 200])
  })
})

describe('sampleRaster', () => {
  it('returns the cell value at a cell centre', () => {
    const d = makeDesc(ramp)
    // Cell (0,0) centre → value 0; cell (2,1) centre → value 1*4+2 = 6.
    expect(sampleRaster(d, 105, 195)).toBeCloseTo(0)
    expect(sampleRaster(d, 125, 185)).toBeCloseTo(6)
  })

  it('interpolates bilinearly between four valid neighbours', () => {
    const d = makeDesc(ramp)
    // Midway between cells (0,0)=0 and (1,0)=1 horizontally, on row 0's centre.
    expect(sampleRaster(d, 110, 195)).toBeCloseTo(0.5)
    // Dead centre of the 2×2 block (0,0),(1,0),(0,1),(1,1) = 0,1,4,5 → 2.5.
    expect(sampleRaster(d, 110, 190)).toBeCloseTo(2.5)
  })

  it('returns null outside the raster', () => {
    const d = makeDesc(ramp)
    expect(sampleRaster(d, 0, 0)).toBeNull()
    expect(sampleRaster(d, 1000, 195)).toBeNull()
  })

  // Nodata must never be averaged into a bilinear result — a -9999 folded into a
  // neighbourhood produces a plausible-looking but badly wrong elevation.
  it('never blends a nodata sentinel into a bilinear sample', () => {
    const data = Float32Array.from(ramp)
    data[1] = -9999
    const d = makeDesc(data, { nodata: -9999 })
    const v = sampleRaster(d, 110, 195)
    // Falls back to the nearest valid cell rather than averaging in -9999.
    expect(v).not.toBeLessThan(0)
    expect(v).toBeGreaterThanOrEqual(0)
  })

  it('treats NaN as nodata for float planes', () => {
    const data = Float32Array.from(ramp)
    data[0] = NaN
    data[1] = NaN
    data[4] = NaN
    data[5] = NaN
    const d = makeDesc(data)
    // Every neighbour of this position is NaN ⇒ null, not 0.
    expect(sampleRaster(d, 110, 190)).toBeNull()
  })

  it('honours an explicit mask (the computed-DEM shape)', () => {
    const mask = new Uint8Array(12).fill(1)
    mask[0] = 0
    const d = makeDesc(ramp, { mask })
    // Cell (0,0) is masked out; the sample falls back to a valid neighbour.
    expect(sampleRaster(d, 105, 195)).not.toBeNull()
    expect(sampleRaster(d, 105, 195)).not.toBe(0)
  })

  it('falls back to the nearest valid cell before giving up', () => {
    const data = new Float32Array(12).fill(NaN)
    data[11] = 42 // only cell (3,2) is valid
    const d = makeDesc(data)
    expect(sampleRaster(d, 135, 175)).toBe(42)
  })

  it('returns null for a missing descriptor', () => {
    expect(sampleRaster(null, 0, 0)).toBeNull()
  })
})

describe('sampleRaster strict (no borrowing)', () => {
  it('reads null in a hole and off the raster, where the default borrows a neighbour', () => {
    const data = Float32Array.from(ramp)
    data[5] = NaN // cell (1,1)
    const d = makeDesc(data)
    // Inside cell (1,1): the default falls back to a neighbour, strict does not.
    expect(sampleRaster(d, 115, 185)).not.toBeNull()
    expect(sampleRaster(d, 115, 185, { strict: true })).toBeNull()
    // A quarter cell west of the raster: the default reads cell (0,0)'s row.
    expect(sampleRaster(d, 97.5, 195)).not.toBeNull()
    expect(sampleRaster(d, 97.5, 195, { strict: true })).toBeNull()
  })

  it('reads a valid cell beside a hole as its own value, and bilinear where complete', () => {
    const data = Float32Array.from(ramp)
    data[5] = NaN
    const d = makeDesc(data)
    // In cell (0,0), towards the hole: its own value, not the fallback's pick.
    expect(sampleRaster(d, 108, 192, { strict: true })).toBe(0)
    // Between cells (2,0),(3,0),(2,1),(3,1), all valid: as the default.
    expect(sampleRaster(d, 130, 190, { strict: true })).toBeCloseTo(sampleRaster(d, 130, 190))
  })
})

describe('nodataForSampleType', () => {
  it("rounds a Float32 band's nodata the way the band stores it", () => {
    for (const v of [-3.4e38, -9999.9, -3.40282346638529e38]) {
      const band = Float32Array.of(v)
      expect(band[0] === v).toBe(false) // the double never matches the band
      expect(band[0] === nodataForSampleType(v, 3, 32)).toBe(true)
    }
    expect(nodataForSampleType(-9999, 3, 32)).toBe(-9999)
  })

  it('leaves doubles and integer bands unchanged, and null as null', () => {
    expect(nodataForSampleType(-9999.9, 3, 64)).toBe(-9999.9)
    expect(nodataForSampleType(-32768, 2, 16)).toBe(-32768)
    expect(nodataForSampleType(null, 3, 32)).toBeNull()
  })

  it('rounds to a half for a float16 band', () => {
    // −9999.9 as a half is −10000 (spacing 8 at that magnitude); 0.1 → 0.0999755859375.
    expect(nodataForSampleType(-9999.9, 3, 16)).toBe(-10000)
    expect(nodataForSampleType(0.1, 3, 16)).toBe(0.0999755859375)
  })
})

describe('geoTransformFromTags', () => {
  // A 10 m north-up grid whose top-left corner is at (500000, 5000000).
  const north = { originX: 500000, originY: 5000000, scaleX: 10, scaleY: -10 }

  it('reads a north-up ModelTransformation as north-up, not mirrored', () => {
    // x = 10·col + 500000, y = −10·row + 5000000 (row-major 4×4).
    const matrix = [10, 0, 0, 500000, 0, -10, 0, 5000000, 0, 0, 0, 0, 0, 0, 0, 1]
    expect(geoTransformFromTags({ matrix })).toEqual(north)
  })

  it('reads ModelPixelScale + ModelTiepoint the same way', () => {
    expect(geoTransformFromTags({ pixelScale: [10, 10, 0], tiepoint: [0, 0, 0, 500000, 5000000, 0] })).toEqual(north)
  })

  it('moves a PixelIsPoint origin half a cell back, either encoding', () => {
    const matrix = [10, 0, 0, 500005, 0, -10, 0, 4999995, 0, 0, 0, 0, 0, 0, 0, 1]
    expect(geoTransformFromTags({ matrix, rasterType: 2 })).toEqual(north)
    // As a Copernicus GLO-30 tile names it: sample centres on whole degrees.
    const geo = geoTransformFromTags({
      pixelScale: [1 / 2400, 1 / 3600, 0],
      tiepoint: [0, 0, 0, 10, 51, 0],
      rasterType: 2,
    })
    expect(geo.originX).toBeCloseTo(10 - 0.5 / 2400, 12)
    expect(geo.originY).toBeCloseTo(51 + 0.5 / 3600, 12)
  })

  it('keeps a south-up matrix south-up (positive y step), for the caller to refuse', () => {
    const matrix = [10, 0, 0, 500000, 0, 10, 0, 4000000, 0, 0, 0, 0, 0, 0, 0, 1]
    expect(geoTransformFromTags({ matrix }).scaleY).toBe(10)
  })

  it('is null without a transform', () => {
    expect(geoTransformFromTags({})).toBeNull()
    expect(geoTransformFromTags({ tiepoint: [0, 0, 0, 1, 2, 0] })).toBeNull()
  })
})

describe('edgeOriginFromTags', () => {
  const sx = 30,
    sy = -30
  it('passes a PixelIsArea tiepoint at (0,0) through unchanged', () => {
    expect(
      edgeOriginFromTags({ tiepoint: [0, 0, 0, 1000, 2000, 0], origin: [1000, 2000], scaleX: sx, scaleY: sy }),
    ).toEqual([1000, 2000])
  })
  it('moves a PixelIsPoint origin from the pixel centre to its top-left edge', () => {
    expect(
      edgeOriginFromTags({
        tiepoint: [0, 0, 0, 1015, 1985, 0],
        origin: [1015, 1985],
        scaleX: sx,
        scaleY: sy,
        rasterType: 2,
      }),
    ).toEqual([1000, 2000])
  })
  it('backs a tiepoint at raster (I, J) up to raster (0, 0)', () => {
    expect(
      edgeOriginFromTags({ tiepoint: [10, 4, 0, 1300, 1880, 0], origin: [1300, 1880], scaleX: sx, scaleY: sy }),
    ).toEqual([1000, 2000])
  })
  it('shifts a ModelTransformation origin for PixelIsPoint too', () => {
    expect(edgeOriginFromTags({ origin: [1015, 1985], scaleX: sx, scaleY: sy, rasterType: 2 })).toEqual([1000, 2000])
  })
})
