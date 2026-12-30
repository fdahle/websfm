// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { fromArrayBuffer } from 'geotiff'
import { readFile } from 'node:fs/promises'

async function download(page, click) {
  const pending = page.waitForEvent('download')
  await click()
  const d = await pending
  return { name: d.suggestedFilename(), bytes: await readFile(await d.path()) }
}

// Export Orthophoto's empty pixels through the real export worker: the alpha band by
// default, or three bands with a NODATA value (core/products/orthoBands.js).

test('an ortho GeoTIFF keeps its alpha band, or writes RGB with a NODATA value', async ({ page }) => {
  await page.goto('/tests/browser/harness.html')
  const result = await page.evaluate(async () => {
    const { writeCog, geoKeysForEpsg } = await import('/src/core/products/geotiff.js')
    const { exportOrthoFile } = await import('/src/workers/computeClient.js')
    const { openRaster, readWindowBytes } = await import('/src/workers/cogRead.js')
    // 4×1: covered red, covered black (equals NODATA 0), empty, covered white.
    const data = new Uint8Array([255, 0, 0, 255, 0, 0, 0, 255, 7, 7, 7, 0, 255, 255, 255, 255])
    const cog = writeCog({
      width: 4,
      height: 1,
      samples: [0, 1, 2, 3].map(() => ({ bits: 8, format: 1 })),
      photometric: 2,
      extraSamples: [2],
      data,
      pixelScale: [1, 1, 0],
      tiepoint: [0, 0, 0, 500000, 6000000, 0],
      geoKeys: geoKeysForEpsg(32632, false),
    })
    const file = new Blob([cog], { type: 'image/tiff' })
    const read = async (opts) => {
      const { blob } = await exportOrthoFile({ file, format: 'geotiff', crs: { code: 32632 }, ...opts })
      const image = await openRaster(blob)
      return {
        bands: image.getSamplesPerPixel(),
        nodata: image.getGDALNoData(),
        bytes: [...(await readWindowBytes(image, 0, 0, 4, 1))],
      }
    }
    return { rgba: await read({}), rgb: await read({ alpha: false, nodata: 0 }) }
  })
  expect(result.rgba.bands).toBe(4)
  expect(result.rgba.nodata).toBeNull()
  expect(result.rgb.bands).toBe(3)
  expect(result.rgb.nodata).toBe(0)
  expect(result.rgb.bytes).toEqual([255, 1, 1, 1, 1, 1, 0, 0, 0, 255, 255, 255])
})

// Export Orthophoto ▸ GeoTIFF ▸ JPEG (core/products/jpegTiff.js) through the real worker
// and the browser's JPEG encoder: a 1,500 × 1,000 gradient whose left 100 px are empty.
test('an ortho JPEG GeoTIFF: tiles in YCbCr, overviews and an internal mask', async ({ page }) => {
  await page.goto('/tests/browser/harness.html')
  const result = await page.evaluate(async () => {
    const { createCogBuilder, geoKeysForEpsg } = await import('/src/core/products/geotiff.js')
    const { exportOrthoJpeg } = await import('/src/workers/computeClient.js')
    const W = 1500,
      H = 1000
    const rgba = new Uint8ClampedArray(W * H * 4)
    for (let r = 0; r < H; r++)
      for (let c = 0; c < W; c++) {
        const o = (r * W + c) * 4
        rgba.set(c < 100 ? [0, 0, 0, 0] : [Math.round((c / W) * 255), Math.round((r / H) * 255), 128, 255], o)
      }
    const deflate = async (bytes) => {
      const part = await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).blob()
      return { length: part.size, part }
    }
    const b = createCogBuilder(
      {
        width: W,
        height: H,
        tileSize: 512,
        ArrayType: Uint8ClampedArray,
        samples: [0, 1, 2, 3].map(() => ({ bits: 8, format: 1 })),
        photometric: 2,
        extraSamples: [2],
        pixelScale: [0.1, 0.1, 0],
        tiepoint: [0, 0, 0, 500000, 6000000, 0],
        geoKeys: geoKeysForEpsg(32632, false),
      },
      { blockSize: 2048, compress: deflate },
    )
    await b.addBlock({ col0: 0, row0: 0, width: W, height: H, data: rgba })
    const file = new Blob((await b.finish()).parts, { type: 'image/tiff' })
    const { blob, tiles } = await exportOrthoJpeg({ file, quality: 0.9, crs: { code: 32632, geographic: false } })
    return { bytes: [...new Uint8Array(await blob.arrayBuffer())], tiles, stored: file.size, size: blob.size }
  })
  const bytes = Uint8Array.from(result.bytes)
  const tiff = await fromArrayBuffer(bytes.buffer)
  const sizes = []
  for (let i = 0; i < (await tiff.getImageCount()); i++) {
    const im = await tiff.getImage(i)
    sizes.push([im.getWidth(), im.getHeight(), await im.fileDirectory.loadValue('NewSubfileType')])
  }
  // Three levels (1,500, 750, 375 px), each with its mask.
  expect(sizes).toEqual([
    [1500, 1000, 0],
    [1500, 1000, 4],
    [750, 500, 1],
    [750, 500, 5],
    [375, 250, 1],
    [375, 250, 5],
  ])
  expect(result.tiles).toBe(6 + 2 + 1)
  expect(result.size).toBeLessThan(result.stored)
  const { writeFile } = await import('node:fs/promises')
  await writeFile(test.info().outputPath('ortho-jpeg.tif'), bytes)
})

test('Export Orthophoto with JPEG compression, as built and at a coarser cell size', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  // A 1,200 × 800 orthophoto at 0.1 m in UTM 32, stored as its COG, as a run leaves it.
  await page.evaluate(async () => {
    const { createCogBuilder, geoKeysForEpsg } = await import('/src/core/products/geotiff.js')
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const projects = useProjectsStore()
    await projects.setProjectCrs(projects.currentProjectId, 'EPSG:32632')
    const W = 1200,
      H = 800
    const rgba = new Uint8ClampedArray(W * H * 4)
    for (let i = 0; i < W * H; i++) rgba.set([(i % W) % 256, 90, 160, 255], i * 4)
    const deflate = async (bytes) => {
      const part = await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).blob()
      return { length: part.size, part }
    }
    const b = createCogBuilder(
      {
        width: W,
        height: H,
        tileSize: 512,
        ArrayType: Uint8ClampedArray,
        samples: [0, 1, 2, 3].map(() => ({ bits: 8, format: 1 })),
        photometric: 2,
        extraSamples: [2],
        pixelScale: [0.1, 0.1, 0],
        tiepoint: [0, 0, 0, 690000, 5340080, 0],
        geoKeys: geoKeysForEpsg(32632, false),
      },
      { blockSize: 2048, compress: deflate },
    )
    await b.addBlock({ col0: 0, row0: 0, width: W, height: H, data: rgba })
    const cog = new Blob((await b.finish()).parts, { type: 'image/tiff' })
    useReconstructionStore().ortho = {
      width: W,
      height: H,
      gsd: 0.1,
      originX: 690000,
      originY: 5340080,
      crs: 'EPSG:32632',
      unit: 'm',
      cog,
      name: 'Orthophoto',
      createdAt: 1,
    }
  })
  await page
    .getByRole('button', { name: /Products/ })
    .first()
    .click()
  const open = async () => {
    await page.locator('.item-name', { hasText: /^Orthophoto$/ }).click({ button: 'right' })
    await page.locator('.ctx-menu').getByRole('button', { name: 'Download…' }).click()
    const dlg = page.getByRole('dialog', { name: 'Export Orthophoto' })
    await dlg.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="geotiff"]').click()
    await dlg.getByLabel('Compression').selectOption('jpeg')
    await expect(dlg.getByLabel('Alpha band (transparent empty pixels)')).toHaveCount(0)
    return dlg
  }
  const read = async (d) => {
    const tiff = await fromArrayBuffer(
      d.bytes.buffer.slice(d.bytes.byteOffset, d.bytes.byteOffset + d.bytes.byteLength),
    )
    const im = await tiff.getImage(0)
    return {
      size: [im.getWidth(), im.getHeight()],
      compression: await im.fileDirectory.loadValue('Compression'),
      images: await tiff.getImageCount(),
    }
  }
  let dlg = await open()
  const asBuilt = await read(
    await download(page, () => dlg.getByRole('button', { name: 'Export', exact: true }).click()),
  )
  expect(asBuilt).toEqual({ size: [1200, 800], compression: 7, images: 6 })
  dlg = await open()
  await dlg.getByLabel('Cell size').fill('0.2')
  await expect(dlg.getByLabel('Compression')).toHaveValue('jpeg')
  const coarse = await read(
    await download(page, () => dlg.getByRole('button', { name: 'Export', exact: true }).click()),
  )
  expect(coarse).toEqual({ size: [600, 400], compression: 7, images: 4 })
  expect(errors).toEqual([])
})
