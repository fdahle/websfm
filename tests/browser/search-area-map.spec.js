// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFileSync } from 'node:fs'

// Find GCPs ▸ Mark on a map…: typed coordinates give a box on the map, Use this area
// keeps it as a polygon layer in Reference Data and makes it Find GCPs' search area,
// and the Sentinel-2 dialog then says where that area is. Only the coordinates path:
// a place name would ask OpenStreetMap, which a test does not.
const PROJECT = new URL('../fixtures/projects/v2/aukerman-5.websfm', import.meta.url)
const SHOTS = process.env.PW_SHOTS || ''

async function openFixture(page) {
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
  if (await page.locator('.project-backdrop').isVisible()) await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const { useModalsStore } = await import('/src/stores/useModalsStore.js')
    useModalsStore().newProjectOpen = false
  })
}

test('marks the search area on a map from typed coordinates', async ({ page }) => {
  await openFixture(page)
  await page.evaluate(async () => {
    const { useModalsStore } = await import('/src/stores/useModalsStore.js')
    useModalsStore().findGcpsOpen = true
  })
  const findGcps = page.getByRole('dialog', { name: 'Find GCPs' })
  await findGcps.getByRole('button', { name: 'Mark on a map…' }).first().click()

  const map = page.getByRole('dialog', { name: 'Mark the Search Area' })
  const use = map.getByRole('button', { name: 'Use this area' })
  const find = map.getByRole('button', { name: 'Find' })
  const typedBox = map.getByText(/^Box: 2(\.0)? × 2(\.0)? km, centred on 40\.9886° N, 81\.6631° W/)
  await map.getByRole('searchbox', { name: 'Place or coordinates' }).fill('40.9886° N, 81.6631° W')
  await find.click()
  await expect(typedBox).toBeVisible()

  // Two clicks on the map draw another box in its place.
  const mapArea = await map.locator('.am-map').boundingBox()
  await page.mouse.click(mapArea.x + 80, mapArea.y + 60)
  await page.mouse.move(mapArea.x + 160, mapArea.y + 120)
  await page.mouse.click(mapArea.x + 240, mapArea.y + 180)
  await expect(typedBox).toHaveCount(0)
  await expect(map.getByText(/^Box: [\d.,]+ × [\d.,]+ km, centred on /)).toBeVisible()

  // The basemap switches between the satellite image and the street map.
  const street = map.getByRole('button', { name: 'Map', exact: true })
  await street.click()
  await expect(street).toHaveAttribute('aria-pressed', 'true')
  await expect(map.getByRole('button', { name: 'Satellite' })).toHaveAttribute('aria-pressed', 'false')

  await find.click()
  await expect(typedBox).toBeVisible()
  await expect(use).toBeEnabled()
  if (SHOTS) await map.screenshot({ path: `${SHOTS}/area-map.png` })
  await use.click()
  await expect(map).toHaveCount(0)

  // The box is a polygon layer, chosen as the search area.
  const layer = await page.evaluate(async () => {
    const { useFootprintsStore } = await import('/src/stores/useFootprintsStore.js')
    const set = useFootprintsStore().sets.find((s) => s.source === 'drawn')
    return set && { id: set.id, name: set.name, polygons: set.footprints.length }
  })
  expect(layer).toMatchObject({ name: 'Search area', polygons: 1 })
  await expect(findGcps.locator('#fg-area')).toHaveValue(layer.id)
  await expect(findGcps.getByText(/searched within the 1 polygon of "Search area"/)).toBeVisible()

  // The Sentinel-2 dialog starts from it and says where it is.
  await findGcps.getByRole('button', { name: 'Sentinel-2…' }).click()
  const s2 = page.getByRole('dialog', { name: 'Sentinel-2 Reference' })
  await expect(
    s2.getByText(/^Around the polygons of “Search area”: 2(\.0)? × 2(\.0)? km, centred on 40\.98/),
  ).toBeVisible()
  if (SHOTS) await s2.screenshot({ path: `${SHOTS}/sentinel2-area.png` })
})
