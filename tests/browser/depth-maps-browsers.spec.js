// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFileSync } from 'node:fs'

// The run glue end to end (audit 2026-11-27 F9): Sparse Model → Depth Maps → Dense
// Cloud → DEM, each started from its dialog's Run button with one setting changed, and
// that value checked in the store call the run makes (Pinia $onAction), then the run's
// success line. The project is the format fixture (five Aukerman photos).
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

// Build Depth Maps runs to the end in every browser: its second pass renames staged files,
// and Safari's FileSystemHandle.move takes only (directory, name) ("Not enough arguments"
// for move(name), which failed every depth-map run there). Chromium runs the pipeline
// tests; this one is for Firefox and WebKit.
test('depth maps build in every browser', async ({ page }) => {
  test.setTimeout(300_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openFixture(page)
  const out = await page.evaluate(async () => {
    const app = document.querySelector('#app').__vue_app__._instance.setupState
    const { DEPTHMAP_DEFAULTS } = await import('/src/core/defaults.user.js')
    const { depthRunSettings } = await import('/src/core/runSettings.js')
    const res = await app.runComputeDepthMaps({ ...depthRunSettings(DEPTHMAP_DEFAULTS), quality: 'low' })
    const { useLog } = await import('/src/composables/useLog.js')
    return {
      ok: res?.ok,
      failed: useLog()
        .entries.value.filter((e) => e.level === 'error')
        .map((e) => e.message),
    }
  })
  expect(out.failed).toEqual([])
  expect(out.ok).toBe(true)
  expect(errors).toEqual([])
})
