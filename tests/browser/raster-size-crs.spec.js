// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFile } from 'node:fs/promises'
import { fromArrayBuffer } from 'geotiff'

// The DEM / Orthophoto dialogs' size field and readout (plan-dense-past-one-tab P4), and
// a DEM exported in another CRS (P5) and at another cell size, against the full app.

async function download(page, click) {
  const pending = page.waitForEvent('download')
  await click()
  const d = await pending
  return { name: d.suggestedFilename(), bytes: await readFile(await d.path()) }
}

// A project in UTM 32 with a 300 × 200 DEM at 1 m near the zone 32 / 33 border, z = x/100
// (a ramp).
async function rampProject(page, extra = {}) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await page.evaluate(async (extra) => {
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const projects = useProjectsStore()
    await projects.setProjectCrs(projects.currentProjectId, 'EPSG:32632')
    const W = 300,
      H = 200,
      data = new Float32Array(W * H)
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) data[r * W + c] = c / 100
    useReconstructionStore().dem = {
      width: W,
      height: H,
      gsd: 1,
      originX: 690000,
      originY: 5340200,
      crs: 'EPSG:32632',
      unit: 'm',
      data,
      mask: new Uint8Array(W * H).fill(1),
      zMin: 0,
      zMax: 3,
      name: 'DEM',
      createdAt: 1,
      ...extra,
    }
  }, extra)
}

async function openDemExport(page) {
  await page
    .getByRole('button', { name: /Products/ })
    .first()
    .click()
  await page.locator('.item-name', { hasText: /^DEM$/ }).click({ button: 'right' })
  await page.locator('.ctx-menu').getByRole('button', { name: 'Download…' }).click()
  return page.getByRole('dialog', { name: 'Export DEM' })
}

test('the size readout, a long side in px, and a DEM exported in a neighbouring UTM zone', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await rampProject(page)

  // Build Orthophoto over the DEM: the readout is exact, and follows a long side in px.
  await page.evaluate(async () => {
    const { useModalsStore } = await import('/src/stores/useModalsStore.js')
    useModalsStore().orthoOpen = true
  })
  const ortho = page.getByRole('dialog', { name: 'Build Orthophoto' })
  await expect(ortho.locator('.size-readout')).toHaveText(/^300 × 200 px at 1\.00 m\/px · 234 KB uncompressed$/)
  await ortho.getByLabel('Raster size by').selectOption('px')
  await ortho.getByLabel('Long side').fill('3000')
  await expect(ortho.locator('.size-readout')).toHaveText(/^3,000 × 2,001 px at 0\.100 m\/px/)
  await page.screenshot({ path: test.info().outputPath('ortho-size.png') })
  await ortho.getByRole('button', { name: 'Cancel' }).click()

  // Export the DEM reprojected into UTM 33.
  const dlg = await openDemExport(page)
  await dlg.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="cog"]').click()
  await expect(dlg.getByLabel('Coordinate system')).toContainText('As built (EPSG:32632)')
  await dlg.getByLabel('Coordinate system').selectOption('other')
  const crs = dlg.getByRole('combobox', { name: 'Coordinate reference system' })
  await crs.fill('32633')
  await page
    .getByRole('option', { name: /EPSG:32633/ })
    .first()
    .click()
  await expect(dlg.getByLabel('Resampling')).toHaveValue('bilinear')
  await page.screenshot({ path: test.info().outputPath('export-crs.png') })
  const tif = await download(page, () => dlg.getByRole('button', { name: 'Export', exact: true }).click())
  expect(tif.name).toMatch(/-dem-EPSG32633\.tif$/)
  const image = await (
    await fromArrayBuffer(tif.bytes.buffer.slice(tif.bytes.byteOffset, tif.bytes.byteOffset + tif.bytes.byteLength))
  ).getImage(0)
  expect(image.getGeoKeys().ProjectedCSTypeGeoKey).toBe(32633)
  // The zones' grids are rotated here, so the box is a little larger than the DEM.
  expect(image.getWidth()).toBeGreaterThan(300)
  expect(image.getWidth()).toBeLessThan(340)
  const [z] = await image.readRasters({ samples: [0], interleave: false })
  const mid = Math.floor(image.getHeight() / 2) * image.getWidth() + Math.floor(image.getWidth() / 2)
  expect(z[mid]).toBeGreaterThan(1.3)
  expect(z[mid]).toBeLessThan(1.7)
  expect(z[0]).toBeNaN()

  expect(errors).toEqual([])
})

test('a DEM exported at a coarser cell size averages the cells each new one covers', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await rampProject(page)
  const dlg = await openDemExport(page)
  await dlg.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="asc"]').click()
  // As built: the readout gives the DEM's own grid, and no resampling is offered.
  await expect(dlg.getByText('300 × 200 px at 1 m')).toBeVisible()
  await expect(dlg.getByLabel('Resampling')).toHaveCount(0)
  await dlg.getByLabel('Cell size').fill('5')
  await expect(dlg.getByText('60 × 40 px at 5 m')).toBeVisible()
  await expect(dlg.getByLabel('Resampling')).toHaveValue('bilinear')
  await page.screenshot({ path: test.info().outputPath('export-cell-size.png') })
  const asc = await download(page, () => dlg.getByRole('button', { name: 'Export', exact: true }).click())
  expect(asc.name).toMatch(/\.asc$/)
  const lines = asc.bytes.toString('utf8').trim().split('\n')
  expect(lines.slice(0, 5)).toEqual(['ncols 60', 'nrows 40', 'xllcorner 690000', 'yllcorner 5340000', 'cellsize 5'])
  // Inner cells: the mean of five source columns (c/100 each), (5c + 2)/100.
  const row = lines[6 + 20].split(' ').map(Number)
  for (const c of [1, 30, 58]) expect(row[c]).toBeCloseTo((5 * c + 2) / 100, 4)
  expect(errors).toEqual([])
})

test('Snap to whole cells moves the corner onto multiples of the cell size', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await rampProject(page)
  const dlg = await openDemExport(page)
  await dlg.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="asc"]').click()
  await dlg.getByLabel('Cell size').fill('3')
  await expect(dlg.getByText('100 × 67 px at 3 m')).toBeVisible()
  await dlg.getByLabel('Snap to whole cells').check()
  // The top edge, 5,340,200, is not a multiple of 3: it moves up to 5,340,201.
  await expect(dlg.getByText('100 × 67 px at 3 m')).toBeVisible()
  const asc = await download(page, () => dlg.getByRole('button', { name: 'Export', exact: true }).click())
  const lines = asc.bytes.toString('utf8').trim().split('\n')
  expect(lines.slice(0, 5)).toEqual(['ncols 100', 'nrows 67', 'xllcorner 690000', 'yllcorner 5340000', 'cellsize 3'])
  expect(errors).toEqual([])
})

test('GeoTIFF keeps its compression across a switch to COG and back', async ({ page }) => {
  await rampProject(page)
  const dlg = await openDemExport(page)
  const format = (id) => dlg.getByRole('radiogroup', { name: 'Format' }).locator(`[data-id="${id}"]`).click()
  const compression = dlg.getByLabel('Compression')
  await format('geotiff')
  await compression.selectOption('deflate')
  await format('cog')
  await expect(compression).toHaveValue('deflate')
  await format('geotiff')
  await expect(compression).toHaveValue('deflate')
  // An uncompressed GeoTIFF becomes DEFLATE as a COG, and uncompressed again after.
  await compression.selectOption('none')
  await format('cog')
  await expect(compression).toHaveValue('deflate')
  await format('geotiff')
  await expect(compression).toHaveValue('none')
})

test('a DEM in ellipsoidal heights exported in EGM2008', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await rampProject(page, { verticalDatum: 'ellipsoidal' })
  const dlg = await openDemExport(page)
  await dlg.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="cog"]').click()
  await expect(dlg.getByLabel('Heights')).toContainText('As built (Ellipsoidal (WGS 84))')
  await dlg.getByLabel('Heights').selectOption('geoid:EGM2008')
  const tif = await download(page, () => dlg.getByRole('button', { name: 'Export', exact: true }).click())
  const image = await (
    await fromArrayBuffer(tif.bytes.buffer.slice(tif.bytes.byteOffset, tif.bytes.byteOffset + tif.bytes.byteLength))
  ).getImage(0)
  expect(image.getWidth()).toBe(300)
  expect(image.getGeoKeys().VerticalCSTypeGeoKey).toBe(3855)
  const [z] = await image.readRasters({ samples: [0], interleave: false })
  // The app's own geoid at a cell centre: h − N.
  const [c, r] = [150, 100]
  const n = await page.evaluate(
    async ([x, y]) => {
      const { heightShifter } = await import('/src/core/verticalDatum.js')
      const { transformer } = await import('/src/core/crs.js')
      const [lon, lat] = transformer('EPSG:32632', 'EPSG:4326')(x, y)
      return -(await heightShifter('ellipsoidal', 'geoid:EGM2008'))(lon, lat)
    },
    [690000 + c + 0.5, 5340200 - r - 0.5],
  )
  expect(n).toBeGreaterThan(40)
  expect(z[r * 300 + c]).toBeCloseTo(c / 100 - n, 2)
  expect(errors).toEqual([])
})
