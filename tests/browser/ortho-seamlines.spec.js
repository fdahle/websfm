// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'

// Export Orthophoto ▸ Seamlines (GeoPackage): a mosaic's source index as one polygon per
// photo area; an ortho without one offers the format greyed, saying why.

test('an orthophoto exports its seamlines as a GeoPackage', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await page.evaluate(async () => {
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const projects = useProjectsStore()
    await projects.setProjectCrs(projects.currentProjectId, 'EPSG:32632')
    const store = useReconstructionStore()
    const base = {
      kind: 'ortho',
      width: 40,
      height: 20,
      gsd: 0.5,
      originX: 500000,
      originY: 7000010,
      crs: 'EPSG:32632',
      unit: 'm',
      tileSize: 256,
      cog: new Blob([new Uint8Array(8)], { type: 'image/tiff' }),
      createdAt: 1,
    }
    window.__plainOrtho = { ...base, name: 'Plain', createdAt: 3 }
    // Left half from photo a, right half from photo b, at a scale of 10 cells.
    store.ortho = {
      ...base,
      name: 'Mosaic',
      createdAt: 2,
      sourceIndex: { width: 4, height: 2, scale: 10, uuids: ['uuid-a', 'uuid-b'] },
      sourceLabels: Uint16Array.from([0, 0, 1, 1, 0, 0, 1, 1]),
    }
  })

  await page
    .getByRole('button', { name: /Products/ })
    .first()
    .click()
  const openExport = async (name) => {
    await page.locator('.item-name', { hasText: new RegExp(`^${name}$`) }).click({ button: 'right' })
    await page.locator('.ctx-menu').getByRole('button', { name: 'Download…' }).click()
    return page.getByRole('dialog', { name: 'Export Orthophoto' })
  }

  const dialog = await openExport('Mosaic')
  const card = dialog.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="seamlines"]')
  await card.click()
  await expect(dialog.getByLabel('File name')).toHaveAttribute('placeholder', /-ortho-seamlines$/)
  const pending = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const d = await pending
  expect(d.suggestedFilename()).toMatch(/-ortho-seamlines\.gpkg$/)
  const bytes = await readFile(await d.path())
  expect(bytes.subarray(0, 15).toString()).toBe('SQLite format 3')
  const line = await page.evaluate(async () => {
    const { useLog } = await import('/src/composables/useLog.js')
    return useLog()
      .entries.value.map((e) => e.message)
      .find((m) => m.startsWith('Seamlines of'))
  })
  expect(line).toMatch(/2 regions from 2 photos, traced every 5 m/)

  // The other ortho keeps no source photos: the card is greyed and says why.
  await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    useReconstructionStore().ortho = window.__plainOrtho
  })
  const plain = await openExport('Plain')
  await expect(plain.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="seamlines"]')).toContainText(
    'needs a Mosaic or Best match orthophoto',
  )
  expect(errors).toEqual([])
})

// A real run on the saved five-photo Aukerman project: the ortho worker keeps the
// source index, the project saves it and reads it back.
const PROJECT = new URL('../fixtures/projects/v2/aukerman-5.websfm', import.meta.url)

test('a mosaicked orthophoto keeps its source index through a save', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough')
  test.setTimeout(180_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__?._instance?.setupState)
  await page.evaluate((b64) => {
    const bin = atob(b64)
    const u8 = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i)
    window.__fixture = new File([u8], 'aukerman-5.websfm')
  }, readFileSync(PROJECT).toString('base64'))
  await page.evaluate(() => {
    document.querySelector('#app').__vue_app__._instance.setupState.importProjectFile(window.__fixture)
  })
  if (await page.evaluate(() => typeof window.showDirectoryPicker === 'function')) {
    await page
      .getByRole('dialog', { name: 'Open project file' })
      .getByRole('button', { name: 'In this browser' })
      .click()
  }
  await expect(page.locator('.toast', { hasText: 'Project opened' })).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('.loading-overlay')).toHaveCount(0)

  const got = await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const { orthoRunSettings } = await import('/src/core/runSettings.js')
    const opfs = await import('/src/utils/opfs.js')
    const { flushPersistence } = await import('/src/utils/persistence.js')
    const r = useReconstructionStore()
    await r.generateOrtho(orthoRunSettings({ sizeBy: 'px', longSide: 600 }, { memBudgetBytes: 512 * 2 ** 20 }))
    const o = r.ortho
    await flushPersistence()
    const back = await opfs.loadProduct(useProjectsStore().currentProjectId, 'ortho', o.id)
    const photos = new Set([...o.sourceLabels].filter((l) => l !== 0xffff))
    return {
      blend: o.blend,
      index: o.sourceIndex && { ...o.sourceIndex, uuids: o.sourceIndex.uuids.length },
      cells: o.sourceLabels?.length,
      photos: photos.size,
      backCells: back?.sourceLabels?.length,
      same: back?.sourceLabels?.every((l, i) => l === o.sourceLabels[i]),
    }
  })
  expect(got.blend).toBe('mosaic')
  expect(got.index.scale).toBe(1)
  expect(got.cells).toBe(got.index.width * got.index.height)
  expect(got.index.uuids).toBeGreaterThanOrEqual(got.photos)
  expect(got.photos).toBeGreaterThan(1)
  expect(got.backCells).toBe(got.cells)
  expect(got.same).toBe(true)
  expect(errors).toEqual([])
})
