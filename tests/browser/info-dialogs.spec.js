// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFileSync } from 'node:fs'

// Show information (ProductInfoModal) and Image information (ImageInfoModal): their rows
// come from core as messages, so they show in the language chosen in Settings.
const PROJECT = new URL('../fixtures/projects/v2/aukerman-5.websfm', import.meta.url)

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

const open = (page, what) =>
  page.evaluate(async (what) => {
    const { useModalsStore } = await import('/src/stores/useModalsStore.js')
    const { useSensorsStore } = await import('/src/stores/useSensorsStore.js')
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const modals = useModalsStore()
    if (what === 'sensor') modals.infoProduct = { sensorId: useSensorsStore().sensors[0].id }
    else modals.infoImageId = useImagesStore().images[0].id
  }, what)
const setLanguage = (page, id) =>
  page.evaluate(async (id) => {
    const { setLanguage } = await import('/src/composables/useI18n.js')
    setLanguage(id)
  }, id)

test('the information dialogs word their rows in the chosen language', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'text only: one browser is enough')
  test.setTimeout(120_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openFixture(page)

  await open(page, 'sensor')
  const info = page.locator('.modal-content, [role="dialog"]').filter({ has: page.locator('dl.meta') })
  await expect(info.locator('dt').first()).toHaveText('Source')
  await expect(info.locator('dl.meta')).toContainText('Dimensions')
  await setLanguage(page, 'de')
  await expect(info.locator('dt').first()).toHaveText('Quelle')
  await expect(info.locator('dl.meta')).toContainText('Abmessungen')
  await page.keyboard.press('Escape')
  await expect(page.locator('dl.meta')).toHaveCount(0)

  await open(page, 'image')
  await expect(page.locator('dl.meta')).toContainText('Dateigröße')
  await expect(page.locator('dl.meta')).toContainText('Aufgenommen')
  await setLanguage(page, 'en')
  await expect(page.locator('dl.meta')).toContainText('File size')
  expect(errors).toEqual([])
})
