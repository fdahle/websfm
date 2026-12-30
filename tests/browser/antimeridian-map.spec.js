// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFileSync } from 'node:fs'
import { writeArrayBuffer } from 'geotiff'

// A project in degrees over the 180° meridian: its map is built around the meridian, what
// is read off it is a longitude within ±180°, a polygon over it is exported in two parts,
// and a DEM of the whole globe, which ends there, is read on both sides.

test('maps a project in degrees whole over the 180° meridian, and cuts its polygons there on export', async ({
  page,
}) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await page.evaluate(async () => {
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const { useGcpsStore } = await import('/src/stores/useGcpsStore.js')
    const { useFootprintsStore } = await import('/src/stores/useFootprintsStore.js')
    const projects = useProjectsStore()
    await projects.setProjectCrs(projects.currentProjectId, 'EPSG:4326')
    const gcps = [
      { name: 'WEST', x: 179.99, y: -16.8, z: 0 },
      { name: 'EAST', x: -179.98, y: -16.81, z: 0 },
    ]
    await useGcpsStore().addGcps(gcps, 'EPSG:4326')
    await useFootprintsStore().addSearchArea([179.985, -16.82, 180.015, -16.79], 'Over it')
  })
  await page.locator('.tab', { hasText: /^2D$/ }).click()

  const state = () =>
    page.locator('.map-viewer').evaluate((el) => {
      const { ctx } = el.__vueParentComponent.setupState
      const view = ctx.map?.getView()
      const gcp = (name) =>
        ctx.gcpSource
          ?.getFeatures()
          .find((f) => f.get('gcpName') === name)
          ?.getGeometry()
          .getCoordinates()[0]
      const [w, , e] = view.calculateExtent(ctx.map.getSize())
      return { code: view.getProjection().getCode(), west: gcp('WEST'), east: gcp('EAST'), width: e - w }
    })
  await expect.poll(async () => (await state()).code).toBe('EPSG:4326@180')
  await expect.poll(async () => (await state()).width).toBeLessThan(0.3) // was the whole globe
  const s = await state()
  expect(s.west).toBeCloseTo(179.99, 9)
  expect(s.east).toBeCloseTo(180.02, 9)
  if (process.env.SHOT) await page.locator('.map-viewer').screenshot({ path: process.env.SHOT })

  // The cursor east of the meridian reads a longitude within ±180°.
  const px = await page
    .locator('.map-viewer')
    .evaluate((el) => el.__vueParentComponent.setupState.ctx.map.getPixelFromCoordinate([180.01, -16.805]))
  const box = await page.locator('.ol-map').boundingBox()
  await page.mouse.move(box.x + px[0], box.y + px[1])
  await expect(page.locator('.status-bar .coord').first()).toContainText('-179.99')

  await page.evaluate(async () => {
    const { useFootprintsStore } = await import('/src/stores/useFootprintsStore.js')
    document.querySelector('#app').__vue_app__._instance.setupState.openVectorExport(useFootprintsStore().sets[0].id)
  })
  const dialog = page.getByRole('dialog', { name: /^Export/ })
  await dialog.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="geojson"]').click()
  const download = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const fc = JSON.parse(readFileSync(await (await download).path(), 'utf8'))
  expect(fc.features[0].geometry.type).toBe('MultiPolygon')
  const lons = fc.features[0].geometry.coordinates.map(([ring]) => ring.map((c) => c[0]))
  expect(lons.map((l) => [Math.min(...l), Math.max(...l)].map((v) => Number(v.toFixed(6))))).toEqual([
    [179.985, 180],
    [-180, -179.985],
  ])

  // With nothing left on the far side the map is the plain one again.
  await page.evaluate(async () => {
    const { useGcpsStore } = await import('/src/stores/useGcpsStore.js')
    const { useFootprintsStore } = await import('/src/stores/useFootprintsStore.js')
    const gcps = useGcpsStore()
    gcps.gcps.find((g) => g.name === 'EAST').x = 179.98
    useFootprintsStore().sets = []
  })
  await expect.poll(async () => (await state()).code).toBe('EPSG:4326')
  expect(errors).toEqual([])
})

test('reads a DEM of the whole globe over the 180° meridian', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough for the read')
  // Half-degree cells, each the height of its own column.
  const [W, H] = [720, 360]
  const values = Float32Array.from({ length: W * H }, (_, i) => i % W)
  const tiff = await writeArrayBuffer(values, {
    width: W,
    height: H,
    ModelPixelScale: [0.5, 0.5, 0],
    ModelTiepoint: [0, 0, 0, -180, 90, 0],
    GeographicTypeGeoKey: 4326,
    GTModelTypeGeoKey: 2,
  })
  await page.goto('/')
  const read = await page.evaluate(async (b64) => {
    const { parseRasterFile, prepareRasterCog } = await import('/src/workers/computeClient.js')
    const file = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'globe.tif')
    const at = async (window, factor) => {
      const { meta, plane } = await parseRasterFile(file, 'globe.tif', {
        forceKind: 'dem',
        previewOnly: true,
        window,
        factor,
        around: 720,
      })
      return { row: [...plane.slice(0, meta.width)], size: plane.length, ...meta }
    }
    const full = await at([717, 100, 722, 103], 1)
    const coarse = await at([716, 100, 724, 104], 2)
    // Its tiled display file would be made of the file's first cells, not of these.
    const { row, size, ...meta } = full
    const display = await prepareRasterCog(file, meta).then(
      () => 'made',
      (err) => err.message,
    )
    return [full, coarse, display]
  }, Buffer.from(tiff).toString('base64'))
  const [full, coarse, display] = read
  expect(display).toContain('Only a window')
  expect(full.row).toEqual([717, 718, 719, 0, 1])
  expect(full.size).toBe(15)
  expect(full.geoTransform).toMatchObject({ originX: 178.5, originY: 40, scaleX: 0.5, scaleY: -0.5 })
  expect(full.window).toMatchObject({ x0: 717, x1: 722, around: 720 })
  // Two cells as one, never one from each end of the file.
  expect(coarse.row).toHaveLength(4)
  expect(coarse.row.slice(0, 2).every((v) => v >= 716 && v <= 719)).toBe(true)
  expect(coarse.row.slice(2).every((v) => v >= 0 && v <= 3)).toBe(true)
  expect(coarse.geoTransform).toMatchObject({ originX: 178, scaleX: 1, scaleY: -1 })
})
