// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFileSync } from 'node:fs'

// A click on a number copies it (utils/copyValue.js ▸ v-copy): here the Quality Report's
// tiles, whose value is copied without its unit, with the toast that echoes it. The
// clipboard itself is read back where Playwright can grant reading it (Chromium).
const fixture = readFileSync(new URL('../fixtures/projects/v1/aukerman-5.websfm', import.meta.url))

test('a click on a Quality Report figure copies it', async ({ page, context, browserName }, info) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.addInitScript(() => localStorage.setItem('consoleOpen', 'false'))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await page.evaluate((b64) => {
    const bin = atob(b64)
    const u8 = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i)
    document
      .querySelector('#app')
      .__vue_app__._instance.setupState.importProjectFile(new File([u8], 'aukerman-5.websfm'))
  }, fixture.toString('base64'))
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
    const m = (await import('/src/stores/useModalsStore.js')).useModalsStore()
    m.qualitySection = 'sparse'
    m.qualityOpen = true
  })
  const report = page.getByRole('dialog', { name: 'Quality Report', exact: true })
  const tile = report.locator('.tile', { has: page.locator('.tile-label', { hasText: /^Tie points$/ }) })
  const value = tile.locator('.tile-value')
  await expect(value).toHaveAttribute('title', 'Click to copy')
  const shown = (await value.textContent()).trim()
  await value.hover()
  await report.screenshot({ path: info.outputPath('tile-hover.png') })
  await value.click()
  const toast = page.locator('.toast', { hasText: 'Copied value' })
  await expect(toast).toBeVisible()
  await expect(toast).toContainText(shown)
  if (browserName === 'chromium') expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(shown)

  // A value with a unit is copied without it.
  const reproj = report
    .locator('.tile', { has: page.locator('.tile-label', { hasText: /^Reprojection median/ }) })
    .locator('.tile-value')
  const unit = (await reproj.locator('.tile-unit').textContent()).trim()
  await reproj.click()
  if (browserName === 'chromium') {
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).not.toBe(shown)
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    expect(copied).toMatch(/^\d/)
    if (unit) expect(copied).not.toContain(unit)
  }
  expect(errors).toEqual([])
})
