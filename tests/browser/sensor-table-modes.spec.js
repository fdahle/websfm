// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'

// The sensor table's Estimated view goes back to Initial when the model it read is
// removed, and a film group's focal that was never entered shows blank, not 0.

test('sensor table leaves Estimated with the model and shows an unknown film focal blank', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await page.evaluate(async () => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const { useModalsStore } = await import('/src/stores/useModalsStore.js')
    const { SparsePoints } = await import('/src/core/sfm/sparsePoints.js')
    const png = async (name) => {
      const c = new OffscreenCanvas(64, 48)
      c.getContext('2d').fillRect(0, 0, 8, 8)
      return new File([await c.convertToBlob({ type: 'image/png' })], name, { type: 'image/png' })
    }
    const imagesStore = useImagesStore()
    await imagesStore.addImages([await png('a.png'), await png('b.png')])
    const R = [
      [1, 0, 0],
      [0, -1, 0],
      [0, 0, -1],
    ]
    const cameras = new Map(
      imagesStore.images.map((img, i) => [
        img.uuid,
        { R, t: [-10 * i, 5, 100], K: { fx: 50 + i, fy: 50 + i, cx: 32, cy: 24 } },
      ]),
    )
    const s = useReconstructionStore()
    s.clouds.push({
      id: 'sparse-1',
      name: 'Sparse cloud',
      kind: 'sparse',
      createdAt: 42,
      cameras,
      points: SparsePoints.fromRecords([]),
    })
    s.mainSparseId = 'sparse-1'
    useModalsStore().sensorTableOpen = true
  })

  const dialog = page.getByRole('dialog', { name: 'Sensor Table' })
  const modeButton = (name) => dialog.locator('.toolbar').getByRole('button', { name, exact: true })
  await modeButton('Estimated').click()
  await expect(modeButton('Estimated')).toHaveClass(/active/)

  await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    useReconstructionStore().removeCloud('sparse-1')
  })
  await expect(modeButton('Estimated')).toBeDisabled()
  await expect(modeButton('Initial')).toHaveClass(/active/)

  // A group turned film starts with no certificate focal (stored as 0).
  await page.evaluate(async () => {
    const { useSensorsStore } = await import('/src/stores/useSensorsStore.js')
    const sensors = useSensorsStore()
    sensors.updateSensor(sensors.sensors[0].id, 'kind', 'film')
  })
  await expect(dialog.locator('input.focal-input[disabled]').first()).toHaveValue('')
  expect(errors).toEqual([])
})
