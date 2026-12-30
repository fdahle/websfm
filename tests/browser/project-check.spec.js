// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'

// Project Settings ▸ Check files: keypoints of a photo no longer in the project are listed
// as not used, Remove deletes them after asking, and the check afterwards finds nothing.

test('Check files finds the files of a removed photo and removes them', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough')
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await page.evaluate(async () => {
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const { getSubDir, writeFileIn } = await import('/src/utils/opfs/base.js')
    const id = useProjectsStore().currentProjectId
    await writeFileIn(
      await getSubDir(id, 'keypoints'),
      '0b1e7f52-9c4d-4a8e-b2f1-6d3c5a7e9f10.bin',
      new Float32Array(600),
    )
    // Files younger than a few minutes may belong to a run still saving: move the clock on.
    const now = Date.now.bind(Date)
    Date.now = () => now() + 60 * 60 * 1000
  })
  await page.getByRole('tab', { name: 'Other' }).click()
  await page.getByRole('button', { name: /Project\s*Settings/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Project Settings' })
  await dialog.getByRole('button', { name: 'Check files' }).click()
  const item = dialog.locator('[data-kind="unused"]')
  await expect(item).toContainText('1 file is not used any more')

  await item.getByRole('button', { name: /^Remove 2\.\d KB$/ }).click()
  const ask = page.getByRole('dialog', { name: 'Remove the unused files?' })
  await expect(ask).toContainText('Removes 1 file')
  await ask.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(dialog.getByText(/1 file removed, 2\.\d KB freed\./)).toBeVisible()
  await expect(dialog.getByText(/all are there, and none is left over/)).toBeVisible()
  expect(
    await page.evaluate(async () => {
      const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
      const { getSubDir } = await import('/src/utils/opfs/base.js')
      const dir = await getSubDir(useProjectsStore().currentProjectId, 'keypoints')
      return dir.getFileHandle('0b1e7f52-9c4d-4a8e-b2f1-6d3c5a7e9f10.bin').then(
        () => true,
        () => false,
      )
    }),
  ).toBe(false)
  expect(errors).toEqual([])
})
