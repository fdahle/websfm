// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'

// Project Settings ▸ Automatic backups: the GCPs as they were before an edit are kept, with
// what restoring them would do; Restore puts them back and reads the project again, and the version it replaced is kept too.

test('an earlier version of the GCPs is put back', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough')
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  const count = () =>
    page.evaluate(async () => {
      const { useGcpsStore } = await import('/src/stores/useGcpsStore.js')
      return useGcpsStore().gcps.length
    })
  // One GCP saved, then two more: the save of the second keeps the first as a version.
  await page.evaluate(async () => {
    const { useGcpsStore } = await import('/src/stores/useGcpsStore.js')
    const { flushPersistence } = await import('/src/utils/persistence.js')
    const gcps = useGcpsStore()
    gcps.addPoint({ name: 'Kept' })
    await flushPersistence()
    gcps.addPoint({ name: 'Later 1' })
    gcps.addPoint({ name: 'Later 2' })
    await flushPersistence()
  })
  expect(await count()).toBe(3)

  const openHistory = async () => {
    await page.getByRole('tab', { name: 'Other' }).click()
    await page.getByRole('button', { name: /Project\s*Settings/ }).click()
    await page.getByRole('button', { name: 'Restore a backup…' }).click()
  }
  await openHistory()
  const dialog = page.getByRole('dialog', { name: 'Automatic Backups' })
  await expect(page.getByRole('dialog', { name: 'Project Settings' })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'GCPs', exact: true }).click()
  await expect(dialog.locator('.ph-now')).toContainText('3 GCPs')
  const versions = dialog.locator('.ph-version')
  await expect(versions).toHaveCount(1)
  await expect(versions.first()).toContainText('1 GCP')
  await expect(versions.first()).toContainText('Restoring removes 2 added since')
  await expect(versions.first()).toContainText(/today/i)

  await versions.first().getByRole('button', { name: 'Restore' }).click()
  const ask = page.getByRole('dialog', { name: 'Restore this backup?' })
  await expect(ask).toContainText('Replaces the 3 GCPs you have now with the 1 GCP from')
  await ask.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await expect.poll(count).toBe(1)

  await openHistory()
  await expect(dialog.locator('.ph-now')).toContainText('1 GCP')
  await expect(versions.first()).toContainText('3 GCPs')
  await expect(versions.first()).toContainText('Restoring brings back 2')
  expect(errors).toEqual([])
})
