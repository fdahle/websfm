// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'

// Import ▸ GCP File with an OpenDroneMap list (core/io/odmGcp.js): the dialog asks for the
// accuracy and names the line it cannot read. A mark whose photo name fits two photos
// waits (core/io/gcpMarks.js), is offered again from the sidebar, and goes where the user
// or the console puts it.
const LIST = [
  'EPSG:32617',
  '500000 4500000 100 10 20 DJI_0001.JPG P1',
  '500000 4500000 100 30 40 DJI_0002.JPG P1',
  '500050 4500000 101 11 21 DJI_0001.JPG CHK-1',
  'not a mark',
].join('\n')

test('an OpenDroneMap GCP list imports, and a mark that fits two photos waits', async ({ page }) => {
  page.setDefaultTimeout(15_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  // Two flights number their photos alike.
  await page.evaluate(async () => {
    const photo = async (name, w) => {
      const canvas = new OffscreenCanvas(w, 48)
      canvas.getContext('2d').fillRect(0, 0, w, 48)
      return new File([await canvas.convertToBlob({ type: 'image/jpeg' })], name, { type: 'image/jpeg' })
    }
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    await useImagesStore().addImages(
      [await photo('DJI_0001.JPG', 64), await photo('DJI_0001.JPG', 640), await photo('DJI_0002.JPG', 64)],
      null,
      { allowDuplicates: true },
    )
  })

  await page.getByRole('tab', { name: 'Import', exact: true }).click()
  const chooser = page.waitForEvent('filechooser')
  await page
    .locator('.ribbon')
    .getByRole('button', { name: /GCP\s*File/ })
    .click()
  await (await chooser).setFiles({ name: 'gcp_list.txt', mimeType: 'text/plain', buffer: Buffer.from(LIST) })

  const dialog = page.getByRole('dialog', { name: /Import GCP/ })
  await expect(dialog.getByText('1 line was not read:')).toBeVisible()
  await expect(dialog.getByText('not a mark')).toBeVisible()
  const run = dialog.locator('.modal-footer, footer').getByRole('button', { name: /^Import/ })
  await expect(run).toBeDisabled() // until it knows how the points were measured
  await dialog.getByLabel('Method / preset').selectOption('rtk-fixed')
  await run.click()

  const marks = page.getByRole('dialog', { name: 'GCP marks without a photo' })
  await expect(marks.locator('tbody tr')).toHaveCount(2)
  await marks.locator('tbody tr', { hasText: 'P1' }).locator('.candidate').nth(1).click()
  await expect(marks.locator('tbody tr')).toHaveCount(1)
  await marks.getByRole('button', { name: 'Close' }).last().click()

  const state = () =>
    page.evaluate(async () => {
      const { useGcpsStore } = await import('/src/stores/useGcpsStore.js')
      const { useImagesStore } = await import('/src/stores/useImagesStore.js')
      const width = new Map(useImagesStore().images.map((i) => [i.id, i.meta?.width ?? i.width]))
      const store = useGcpsStore()
      return {
        points: store.gcps.map((g) => [g.name, g.role, g.observations.map((o) => [o.imageName, width.get(o.imageId)])]),
        waiting: store.pendingMarks.length,
      }
    })
  const before = await state()
  expect(before.waiting).toBe(1)
  expect(before.points.map(([name, role]) => [name, role])).toEqual([
    ['P1', 'control'],
    ['CHK-1', 'check'],
  ])
  expect(before.points[0][2]).toHaveLength(2)
  expect(before.points[1][2]).toHaveLength(0)

  // The sidebar offers the choice again.
  await page.locator('.pending-marks').click()
  await expect(marks.locator('tbody tr')).toHaveCount(1)
  await marks.getByRole('button', { name: 'Close' }).last().click()
  // The console puts it on a photo too.
  await page.evaluate(async () => {
    const env = document.querySelector('#app').__vue_app__._instance.setupState.consoleEnv
    const { runConsoleLine } = await import('/src/core/help/console.js')
    runConsoleLine('gcp place CHK-1 "DJI_0001 (2).JPG"', env)
  })
  await expect(marks).toHaveCount(0)
  await expect(page.locator('.pending-marks')).toHaveCount(0)
  const after = await state()
  expect(after.waiting).toBe(0)
  expect(after.points[1][2]).toEqual([['DJI_0001 (2).JPG', 640]])
  expect(errors).toEqual([])
})
