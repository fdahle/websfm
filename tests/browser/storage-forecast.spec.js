// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFileSync } from 'node:fs'

// Before a run that will not fit in the browser's storage, WebSfM asks first: Cancel
// leaves the run unstarted, Run anyway starts it. The browser's estimate is stubbed to
// report almost nothing free. The project is the format fixture (five Aukerman photos).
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
}

test('a run that will not fit in browser storage asks first', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough')
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openFixture(page)
  const one = await page.evaluate(async () => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const im = useImagesStore().images[0]
    navigator.storage.estimate = async () => ({ usage: 2e9, quota: 2e9 + 500_000 })
    return im.id
  })
  const logged = (text) =>
    page.evaluate(async (text) => {
      const { useLog } = await import('/src/composables/useLog.js')
      return useLog().entries.value.some((e) => String(e.message).includes(text))
    }, text)
  const openDetect = () =>
    page.evaluate(async (id) => {
      const { useModalsStore } = await import('/src/stores/useModalsStore.js')
      useModalsStore().detectOnlyIds = [id]
      useModalsStore().detectFeaturesOpen = true
    }, one)
  const ask = page.getByRole('dialog', { name: 'Not enough browser storage?' })

  await openDetect()
  await page
    .getByRole('dialog', { name: 'Detect Features' })
    .getByRole('button', { name: 'Run on 1 Selected Image' })
    .click()
  await expect(ask).toContainText('Detect Features will write about')
  await ask.getByRole('button', { name: 'Cancel' }).click()
  await expect.poll(() => logged('Detect Features not started: not enough browser storage')).toBe(true)
  expect(await logged('Detect Features will write about')).toBe(true)

  await openDetect()
  await page
    .getByRole('dialog', { name: 'Detect Features' })
    .getByRole('button', { name: 'Run on 1 Selected Image' })
    .click()
  await ask.getByRole('button', { name: 'Run anyway' }).click()
  expect(await logged('Detect Features runs in browser storage all the same')).toBe(true)
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const { useLog } = await import('/src/composables/useLog.js')
          return useLog().entries.value.some((e) => e.level === 'success' && e.source === 'Detection')
        }),
      { timeout: 60_000 },
    )
    .toBe(true)
  expect(errors).toEqual([])
})
