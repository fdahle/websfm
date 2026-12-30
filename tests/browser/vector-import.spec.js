// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFileSync } from 'node:fs'
import { zipSync } from 'fflate'

// Import ▸ GCP File with a GeoPackage or a Shapefile (core/io/vectorRead.js, routed by
// composables/useImportRouting.js): polygons and lines open the layer import, points the
// GCP import, as a GeoJSON file does. The files are GDAL's (src/core/io/fixtures/, see
// vectorRead.test.js), in EPSG:25832.
const fixture = (name) => readFileSync(new URL(`../../src/core/io/fixtures/${name}`, import.meta.url))
const file = (name, buffer = fixture(name)) => ({ name, mimeType: 'application/octet-stream', buffer })

async function pick(page, files) {
  await page.getByRole('tab', { name: 'Import', exact: true }).click()
  const chooser = page.waitForEvent('filechooser')
  await page
    .locator('.ribbon')
    .getByRole('button', { name: /GCP\s*File/ })
    .click()
  await (await chooser).setFiles(files)
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
})

test('a shapefile picked with its .dbf and .prj imports as a polygon layer', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await pick(page, [file('areas.dbf'), file('areas.shp'), file('areas.prj')])
  const dialog = page.getByRole('dialog', { name: 'Import Polygon Layer' })
  await expect(dialog).toContainText('Hof Süd')
  await expect(dialog.getByRole('combobox', { name: 'Coordinate reference system' })).toHaveValue(/25832/)
  await dialog.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  // The store adds the layer once the CRS is loaded, after the dialog has closed.
  const set = () =>
    page.evaluate(async () => {
      const { useFootprintsStore } = await import('/src/stores/useFootprintsStore.js')
      const s = useFootprintsStore().sets.find((x) => x.source === 'imported')
      return { name: s?.name, crs: s?.sourceCrs, polygons: s?.footprints.length, rings: s?.footprints[0].rings.length }
    })
  // The polygon with its hole, and the two parts of the multipolygon.
  await expect.poll(set).toEqual({ name: 'areas', crs: 'EPSG:25832', polygons: 3, rings: 2 })
  expect(errors).toEqual([])
})

test('a zipped PointZ shapefile imports as GCPs with their heights', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const zip = zipSync(
    Object.fromEntries(['shp', 'dbf', 'prj', 'cpg'].map((ext) => [`gcps/gcps.${ext}`, fixture(`gcps.${ext}`)])),
    { level: 6 },
  )
  await pick(page, [file('gcps.zip', Buffer.from(zip))])
  const dialog = page.getByRole('dialog', { name: 'Import GCPs' })
  await expect(dialog).toContainText('Größe')
  await dialog.getByRole('button', { name: 'Import GCPs' }).click()
  await expect(dialog).toHaveCount(0)
  const gcps = () =>
    page.evaluate(async () =>
      (await import('/src/stores/useGcpsStore.js'))
        .useGcpsStore()
        .gcps.map((g) => [g.name, g.z])
        .sort(),
    )
  await expect.poll(gcps).toEqual([
    ['GCP 1', 101.75],
    ['Größe', 99.5],
  ])
  expect(errors).toEqual([])
})

test('a GeoPackage with polygons and points opens both imports', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await pick(page, [file('site.gpkg')])
  await expect(page.getByRole('dialog', { name: 'Import GCPs' })).toContainText('Größe')
  await expect(page.getByRole('dialog', { name: 'Import Polygon Layer' })).toContainText('Two parts')
  const lines = await page.evaluate(async () => {
    const { useLog } = await import('/src/composables/useLog.js')
    return useLog()
      .entries.value.map((e) => e.message)
      .filter((m) => m.startsWith('site.gpkg'))
  })
  expect(lines).toContainEqual(expect.stringMatching(/4 features from 2 layers \("areas", "gcps"\) in EPSG:25832/))
  expect(errors).toEqual([])
})

test('a shapefile dropped on the sidebar with its .dbf and .prj imports too', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const parts = ['areas.prj', 'areas.dbf', 'areas.shp'].map((n) => [n, [...fixture(n)]])
  await page.evaluate((parts) => {
    const dt = new DataTransfer()
    for (const [name, bytes] of parts) dt.items.add(new File([new Uint8Array(bytes)], name))
    const sidebar = document.querySelector('.sidebar')
    for (const type of ['dragenter', 'drop'])
      sidebar.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true }))
  }, parts)
  await expect(page.getByRole('dialog', { name: 'Import Polygon Layer' })).toContainText('Hof Süd')
  expect(errors).toEqual([])
})

test('a line shapefile imports as a line layer with names and heights', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await pick(
    page,
    ['roads.shp', 'roads.dbf', 'roads.prj', 'roads.cpg'].map((n) => file(n)),
  )
  const dialog = page.getByRole('dialog', { name: 'Import Line Layer' })
  await expect(dialog).toContainText('Hauptstraße')
  await expect(dialog).toContainText('412.5')
  await expect(dialog).toContainText('3 lines, 2 with a height')
  await dialog.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const set = () =>
    page.evaluate(async () => {
      const { useFootprintsStore } = await import('/src/stores/useFootprintsStore.js')
      const s = useFootprintsStore().sets.find((x) => x.source === 'imported')
      return s && { name: s.name, kind: s.kind, crs: s.sourceCrs, lines: s.footprints.map((f) => [f.name, f.level]) }
    })
  await expect.poll(set).toEqual({
    name: 'roads',
    kind: 'lines',
    crs: 'EPSG:25832',
    lines: [
      ['Hauptstraße', null],
      ['Höhenlinie 412', 412.5],
      ['Bruchkante', 98.25],
    ],
  })
  const log = await page.evaluate(async () =>
    (await import('/src/composables/useLog.js')).useLog().entries.value.map((e) => [e.level, e.message]),
  )
  expect(log).toContainEqual(['success', 'Lines imported: 3 lines, 10 vertices (from EPSG:25832)'])
  expect(errors).toEqual([])
})

test('a GeoJSON with polygons and lines makes a polygon layer and a line layer', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const fc = {
    type: 'FeatureCollection',
    crs: { type: 'name', properties: { name: 'EPSG:25832' } },
    features: [
      {
        type: 'Feature',
        properties: { name: 'Feld' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [500000, 5400000],
              [500010, 5400000],
              [500010, 5400010],
              [500000, 5400000],
            ],
          ],
        },
      },
      {
        type: 'Feature',
        properties: { name: 'Weg' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [500000, 5400000],
            [500020, 5400005],
          ],
        },
      },
    ],
  }
  await pick(page, [
    { name: 'site.geojson', mimeType: 'application/geo+json', buffer: Buffer.from(JSON.stringify(fc)) },
  ])
  const dialog = page.getByRole('dialog', { name: 'Import Polygons and Lines' })
  await expect(dialog).toContainText('Polygon')
  await expect(dialog).toContainText('Line')
  await dialog.getByRole('button', { name: 'Import', exact: true }).click()
  const sets = () =>
    page.evaluate(async () =>
      (await import('/src/stores/useFootprintsStore.js'))
        .useFootprintsStore()
        .sets.filter((x) => x.source === 'imported')
        .map((s) => [s.name, s.kind ?? 'polygons', s.footprints.length])
        .sort(),
    )
  await expect.poll(sets).toEqual([
    ['site (lines)', 'lines', 1],
    ['site', 'polygons', 1],
  ])
  // One closing line for the import: the line layer's record is info.
  const levels = await page.evaluate(async () =>
    (await import('/src/composables/useLog.js'))
      .useLog()
      .entries.value.filter((e) => /^(Lines|Polygons) imported/.test(e.message))
      .map((e) => e.level),
  )
  expect(levels).toEqual(['info', 'success'])
  expect(errors).toEqual([])
})
