// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFile } from 'node:fs/promises'
import { readE57 } from '../fixtures/e57Readback.js'

// Export ▸ COPC (core/lod/copcWrite.js): an in-memory cloud through the export dialog,
// read back in place by WebSfM's own COPC import; that streamed cloud then written as
// COPC again, from its octree. PDAL and laspy read the same files (CHANGELOG). A streamed
// cloud as E57 and PLY, its unticked classes left out node by node (core/lod/exportStream.js).

async function download(page, click) {
  const pending = page.waitForEvent('download')
  await click()
  const d = await pending
  return { name: d.suggestedFilename(), bytes: await readFile(await d.path()) }
}

test('a cloud exported as COPC reads back in place, and a streamed cloud writes COPC too', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const n = 50000
    const pos = new Float64Array(3 * n),
      col = new Uint8Array(3 * n),
      classification = new Uint8Array(n)
    for (let i = 0; i < n; i++) {
      pos[3 * i] = 500000 + (i % 250)
      pos[3 * i + 1] = 7000000 + Math.floor(i / 250)
      pos[3 * i + 2] = 10 + Math.sin(i / 300)
      col[3 * i] = i % 256
      col[3 * i + 1] = 80
      col[3 * i + 2] = 160
      classification[i] = i % 2 ? 2 : 1
    }
    useReconstructionStore().importCloud({ count: n, pos, col, attributes: { classification } }, 'site.laz')
  })

  await page.getByRole('button', { name: /Reference Data/ }).click()
  await page.locator('.list-item').filter({ hasText: 'site.laz' }).click({ button: 'right' })
  await page.locator('.ctx-menu').getByRole('button', { name: 'Download…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export Point Cloud' })
  await dialog.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="copc"]').click()
  await expect(dialog).toContainText('level-of-detail octree')
  const file = await download(page, () => dialog.getByRole('button', { name: 'Export', exact: true }).click())
  expect(file.name).toMatch(/\.copc\.laz$/)

  // Back in, read in place as WebSfM reads any COPC file.
  const back = await page.evaluate(async (b64) => {
    const bin = atob(b64)
    const u8 = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i)
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const cloud = await useReconstructionStore().importCopcCloud(new File([u8], 'back.copc.laz'))
    return {
      count: cloud?.count,
      format: cloud?.lod.format,
      nodes: cloud?.lod.nodeCount,
      colour: cloud?.lod.layout.colour,
      classes: Object.keys(cloud?.lod.stats?.classes ?? {}).sort(),
    }
  }, file.bytes.toString('base64'))
  expect(back).toMatchObject({ count: 50000, format: 'copc', colour: true, classes: ['1', '2'] })
  expect(back.nodes).toBeGreaterThan(1)

  // The streamed cloud, written as COPC from its octree.
  await page.locator('.list-item').filter({ hasText: 'back.copc.laz' }).click({ button: 'right' })
  await page.locator('.ctx-menu').getByRole('button', { name: 'Download…' }).click()
  await dialog.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="copc"]').click()
  const again = await download(page, () => dialog.getByRole('button', { name: 'Export', exact: true }).click())
  const twice = await page.evaluate(async (b64) => {
    const bin = atob(b64)
    const u8 = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i)
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const cloud = await useReconstructionStore().importCopcCloud(new File([u8], 'twice.copc.laz'))
    return { count: cloud?.count, nodes: cloud?.lod.nodeCount }
  }, again.bytes.toString('base64'))
  expect(twice).toEqual({ count: 50000, nodes: back.nodes })
  expect(errors).toEqual([])
})

test('a streamed cloud exports as E57 and leaves out the classes unticked', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  // A streamed cloud: 30,000 points in classes 1, 2 and 7 in turn, written as COPC and
  // read back in place.
  const streamed = await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const n = 30000
    const pos = new Float64Array(3 * n),
      col = new Uint8Array(3 * n),
      classification = new Uint8Array(n)
    for (let i = 0; i < n; i++) {
      pos[3 * i] = 500000 + (i % 200)
      pos[3 * i + 1] = 7000000 + Math.floor(i / 200)
      pos[3 * i + 2] = [0, 10, 20][i % 3]
      col[3 * i] = 200
      classification[i] = [1, 2, 7][i % 3]
    }
    const store = useReconstructionStore()
    const { exportCloudFile } = await import('/src/workers/computeClient.js')
    const { blob } = await exportCloudFile({
      cloud: { count: n, pos, col, attributes: { classification } },
      format: 'copc',
      color: true,
    })
    const cloud = await store.importCopcCloud(new File([blob], 'scan.copc.laz'))
    return { count: cloud?.count, lod: !!cloud?.lod }
  })
  expect(streamed).toEqual({ count: 30000, lod: true })

  await page.getByRole('button', { name: /Reference Data/ }).click()
  const open = async () => {
    await page.locator('.list-item').filter({ hasText: 'scan.copc.laz' }).click({ button: 'right' })
    await page.locator('.ctx-menu').getByRole('button', { name: 'Download…' }).click()
  }
  await open()
  const dialog = page.getByRole('dialog', { name: 'Export Point Cloud' })
  // E57 is offered for a streamed cloud, and so are its classes.
  const e57Card = dialog.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="e57"]')
  await expect(e57Card).not.toHaveAttribute('aria-disabled', 'true')
  await e57Card.click()
  const classes = dialog.getByRole('group', { name: 'Classes to write' })
  await expect(classes.getByRole('checkbox')).toHaveCount(3)
  await classes.getByRole('checkbox', { name: /Low noise/ }).uncheck()
  await expect(dialog).toContainText('Leaves out 10,000 points by class.')
  const e57 = await download(page, () => dialog.getByRole('button', { name: 'Export', exact: true }).click())
  expect(e57.name).toMatch(/\.e57$/)
  const e = readE57(new Uint8Array(e57.bytes))
  expect(e.recordCount).toBe(20000)
  // Class 7 had z = 20: none is left; the others' heights and colours are.
  expect(Array.from(e.z).every((z) => z === 0 || z === 10)).toBe(true)
  expect(Array.from(e.rgb[0]).every((r) => r === 200)).toBe(true)
  expect(e.header.length).toBe(e57.bytes.length)

  // The same filter on a PLY: one header with the count written.
  await open()
  await dialog.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="ply-ascii"]').click()
  for (const name of [/Ground/, /Low noise/]) await classes.getByRole('checkbox', { name }).uncheck()
  await expect(dialog).toContainText('Leaves out 20,000 points by class.')
  const ply = await download(page, () => dialog.getByRole('button', { name: 'Export', exact: true }).click())
  const text = ply.bytes.toString('latin1')
  expect(text.match(/element vertex \d+/g)).toEqual(['element vertex 10000'])
  expect(errors).toEqual([])
})
