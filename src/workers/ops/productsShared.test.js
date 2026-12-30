// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { fromBlob } from 'geotiff'
import { createCogBuilder, geoKeysForEpsg } from '../../core/products/geotiff.js'
import { demCogLevels } from '../../core/products/demWindow.js'
import { readDemGrid } from './productsShared.js'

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

// A DEM of odd size, height = column + 1000 · row: an overview cell is the mean of the
// level-0 cells it covers, so every value read back is known.
const W = 601,
  H = 301,
  GSD = 0.5,
  ORIGIN = [500000, 6000000]
const height = (c, r) => c + 1000 * r

async function demCog() {
  const b = createCogBuilder(
    {
      width: W,
      height: H,
      tileSize: 256,
      ArrayType: Float32Array,
      samples: [{ bits: 32, format: 3 }],
      photometric: 1,
      gdalNoData: 'nan',
      pixelScale: [GSD, GSD, 0],
      tiepoint: [0, 0, 0, ORIGIN[0], ORIGIN[1], 0],
      geoKeys: geoKeysForEpsg(32632, false),
    },
    { blockSize: 256 },
  )
  for (let r0 = 0; r0 < H; r0 += 256)
    for (let c0 = 0; c0 < W; c0 += 256) {
      const w = Math.min(256, W - c0),
        h = Math.min(256, H - r0),
        blk = new Float32Array(w * h)
      for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) blk[r * w + c] = height(c0 + c, r0 + r)
      await b.addBlock({ col0: c0, row0: r0, width: w, height: h, data: blk })
    }
  return new Blob((await b.finish()).parts, { type: 'image/tiff' })
}

describe('a block-built DEM read back', () => {
  it('keeps the odd last column and row in its overviews, as GDAL sizes them', async () => {
    const cog = await demCog()
    const tiff = await fromBlob(cog)
    const sizes = []
    for (let k = 0; k < (await tiff.getImageCount()); k++) {
      const im = await tiff.getImage(k)
      sizes.push({ width: im.getWidth(), height: im.getHeight() })
    }
    expect(sizes).toEqual([
      { width: 601, height: 301 },
      { width: 301, height: 151 },
      { width: 151, height: 76 },
    ])
    expect(demCogLevels(W, H, 256)).toEqual(sizes)
    // Level 1's last cell covers level 0's last column alone, rows 300 (the last) alone.
    const [ov] = await (await tiff.getImage(1)).readRasters({ window: [300, 150, 301, 151], samples: [0] })
    expect(ov[0]).toBe(height(600, 300))
  })

  it('reads the level that fits the budget at the size the file holds', async () => {
    const dem = {
      cog: await demCog(),
      originX: ORIGIN[0],
      originY: ORIGIN[1],
      fullGsd: GSD,
      fullWidth: W,
      fullHeight: H,
      tileSize: 256,
    }
    const grid = await readDemGrid(dem, null, 151 * 76)
    expect(grid.level).toBe(2)
    expect([grid.width, grid.height, grid.gsd]).toEqual([151, 76, 4 * GSD])
    expect(grid.data).toHaveLength(151 * 76)
    // Its first cell: the mean of level 0's 4 × 4 corner.
    expect(grid.data[0]).toBeCloseTo(1.5 + 1000 * 1.5, 3)
    expect(grid.mask.every((m) => m === 1)).toBe(true)
  })
})
