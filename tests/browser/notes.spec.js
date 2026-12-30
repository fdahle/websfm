// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFileSync } from 'node:fs'

// Right-click ▸ Note… on a photo, and `gcp note` typed in the console (core/notes.js):
// the note is kept on the item, marked on its row with the text on hover, and logged
// in Activity with the command that makes it.
const PROJECT = new URL('../fixtures/projects/v2/aukerman-5.websfm', import.meta.url)

test('a note on a photo and on a GCP, by menu and by console', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough')
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__?._instance?.setupState)
  await page.evaluate((b64) => {
    const bin = atob(b64)
    const u8 = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i)
    document
      .querySelector('#app')
      .__vue_app__._instance.setupState.importProjectFile(new File([u8], 'aukerman-5.websfm'))
  }, readFileSync(PROJECT).toString('base64'))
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

  const first = await page.evaluate(async () => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    return useImagesStore().images[0].name
  })
  await page.getByRole('button', { name: /^▸ Images/ }).click()
  const row = page.locator('.list-item').filter({ hasText: first }).first()
  await row.click({ button: 'right' })
  await page.getByRole('button', { name: 'Note…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Note' })
  await dialog.getByRole('textbox').fill('  Shadow of the drone\nin the corner  ')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(row.locator('.note-mark')).toHaveAttribute('title', 'Note: Shadow of the drone\nin the corner')

  const state = await page.evaluate(async () => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const { useGcpsStore } = await import('/src/stores/useGcpsStore.js')
    const { useLog } = await import('/src/composables/useLog.js')
    const gcp = useGcpsStore().gcps[0]
    return {
      note: useImagesStore().images[0].note,
      gcp: gcp?.name ?? null,
      activity: useLog()
        .entries.value.filter((e) => e.channel === 'activity')
        .map((e) => e.command),
    }
  })
  expect(state.note).toBe('Shadow of the drone\nin the corner')
  expect(state.activity).toContain(`image note ${first} "Shadow of the drone in the corner"`)

  // The same for a GCP, typed.
  test.skip(!state.gcp, 'the fixture has no GCP')
  await page.locator('body').click({ position: { x: 5, y: 300 } })
  await page.keyboard.press('Control+k')
  const prompt = page.locator('.prompt-input')
  await prompt.fill(`gcp note "${state.gcp}" "Moved by the farmer"`)
  await prompt.press('Enter')
  await expect
    .poll(() =>
      page.evaluate(async () => (await import('/src/stores/useGcpsStore.js')).useGcpsStore().gcps[0].note ?? null),
    )
    .toBe('Moved by the farmer')
  expect(errors).toEqual([])
})
