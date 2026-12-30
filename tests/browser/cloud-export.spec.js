// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFile } from 'node:fs/promises'

// Export Point Cloud: the Points step (core/products/exportFilter.js), where unticked
// classes are left out of the file, the cloud stays whole and unticking every class
// blocks Export; and E57 (core/io/e57.js) written through the dialog.

async function download(page, click) {
  const pending = page.waitForEvent('download')
  await click()
  const d = await pending
  return { name: d.suggestedFilename(), text: (await readFile(await d.path())).toString('latin1') }
}

test('unticked classes are left out of a point-cloud export', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  // 3,000 points: classes 1, 2 and 7 (low noise) in turn.
  await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const n = 3000
    const pos = new Float64Array(3 * n),
      classification = new Uint8Array(n)
    for (let i = 0; i < n; i++) {
      pos[3 * i] = i
      pos[3 * i + 1] = 2 * i
      pos[3 * i + 2] = (i % 3) * 10
      classification[i] = [1, 2, 7][i % 3]
    }
    useReconstructionStore().importCloud({ count: n, pos, attributes: { classification } }, 'site.las')
  })

  await page.getByRole('button', { name: /Reference Data/ }).click()
  await page.locator('.list-item').filter({ hasText: 'site.las' }).click({ button: 'right' })
  await page.locator('.ctx-menu').getByRole('button', { name: 'Download…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export Point Cloud' })
  await dialog.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="ply-ascii"]').click()
  const classes = dialog.getByRole('group', { name: 'Classes to write' })
  await expect(classes.getByRole('checkbox')).toHaveCount(3)
  // No Region is set, so the step offers none.
  await expect(dialog.getByText('Only inside the Region')).toHaveCount(0)

  // Every class unticked: nothing to write.
  for (const name of [/Unclassified/, /Ground/, /Low noise/]) await classes.getByRole('checkbox', { name }).uncheck()
  const exportButton = dialog.getByRole('button', { name: 'Export', exact: true })
  await expect(exportButton).toBeDisabled()
  await expect(exportButton).toHaveAttribute('title', /at least one class/)

  await classes.getByRole('checkbox', { name: /Unclassified/ }).check()
  await expect(dialog).toContainText('Leaves out 2,000 points by class.')
  const file = await download(page, () => exportButton.click())
  expect(file.name).toMatch(/\.ply$/)
  expect(file.text).toMatch(/element vertex 1000\b/)
  // Only class 1 is left: its points are those with z = 0.
  const body = file.text.split('end_header')[1].trim().split('\n')
  expect(body).toHaveLength(1000)
  expect(body.every((l) => Number(l.trim().split(/\s+/)[2]) === 0)).toBe(true)

  // The cloud itself keeps every point.
  const count = await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    return useReconstructionStore().clouds.find((c) => c.name.includes('site.las'))?.count
  })
  expect(count).toBe(3000)
  expect(errors).toEqual([])
})

test('a point cloud exports as E57 through the dialog', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const n = 5000
    const pos = new Float64Array(3 * n),
      col = new Uint8Array(3 * n)
    for (let i = 0; i < n; i++) {
      pos.set([i * 0.5, -i, 7], 3 * i)
      col.set([i % 256, 10, 250], 3 * i)
    }
    useReconstructionStore().importCloud({ count: n, pos, col }, 'scan.ply')
  })
  await page.getByRole('button', { name: /Reference Data/ }).click()
  await page.locator('.list-item').filter({ hasText: 'scan.ply' }).click({ button: 'right' })
  await page.locator('.ctx-menu').getByRole('button', { name: 'Download…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export Point Cloud' })
  await dialog.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="e57"]').click()
  await expect(dialog).toContainText('Attributes are not written')
  const pending = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const d = await pending
  expect(d.suggestedFilename()).toMatch(/\.e57$/)
  const bytes = await readFile(await d.path())
  // The header: signature, version 1.0, the file's own length, 1,024-byte pages.
  expect(bytes.subarray(0, 8).toString('latin1')).toBe('ASTM-E57')
  expect(bytes.readUInt32LE(8)).toBe(1)
  expect(Number(bytes.readBigUInt64LE(16))).toBe(bytes.length)
  expect(Number(bytes.readBigUInt64LE(40))).toBe(1024)
  // Its XML names every point and the colour fields.
  const at = Number(bytes.readBigUInt64LE(24))
  const xml = bytes.subarray(at, at + Number(bytes.readBigUInt64LE(32))).toString('utf8')
  expect(xml).toContain('recordCount="5000"')
  expect(xml).toContain('<colorBlue type="Integer" minimum="0" maximum="255"/>')
  expect(errors).toEqual([])
})

test('a point cloud exports as LAS 1.4, point format 7, through the dialog', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const n = 3000
    const pos = new Float64Array(3 * n),
      col = new Uint8Array(3 * n)
    for (let i = 0; i < n; i++) {
      pos.set([i * 0.5, -i, 7], 3 * i)
      col.set([i % 256, 10, 250], 3 * i)
    }
    useReconstructionStore().importCloud({ count: n, pos, col }, 'scan.ply')
  })
  await page.getByRole('button', { name: /Reference Data/ }).click()
  await page.locator('.list-item').filter({ hasText: 'scan.ply' }).click({ button: 'right' })
  await page.locator('.ctx-menu').getByRole('button', { name: 'Download…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export Point Cloud' })
  await dialog.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="las14"]').click()
  const pending = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const d = await pending
  expect(d.suggestedFilename()).toMatch(/\.las$/)
  const bytes = await readFile(await d.path())
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('LASF')
  expect([bytes[24], bytes[25], bytes[104]]).toEqual([1, 4, 7]) // LAS 1.4, point format 7
  expect(bytes.readUInt16LE(105)).toBe(36)
  expect(Number(bytes.readBigUInt64LE(247))).toBe(3000)
  expect(errors).toEqual([])
})
