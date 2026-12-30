// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'

// Words that come from a table in core (the base layers, the camera import's column
// roles) follow the chosen language like the rest of the dialog.

const setLanguage = (page, id) =>
  page.evaluate(async (id) => {
    const { setLanguage } = await import('/src/composables/useI18n.js')
    setLanguage(id)
  }, id)

test('base layers and camera import roles are worded in German', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'text only: one browser is enough')
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await setLanguage(page, 'de')

  // Settings ▸ View ▸ map base layer: the names the ribbon's Basemap menu gives.
  await page.evaluate(async () => {
    const { useModalsStore } = await import('/src/stores/useModalsStore.js')
    const modals = useModalsStore()
    modals.settingsTab = 'visualization'
    modals.settingsOpen = true
  })
  const basemap = page.getByLabel('Kartenhintergrund')
  await expect(basemap).toHaveCount(1)
  await expect(basemap).toContainText('Automatisch')
  await expect(basemap).not.toContainText('Terrain')
  await page.keyboard.press('Escape')

  // Import ▸ Camera Parameters: the column roles of a pose file and of a calibration file.
  const openImport = (text, mode) =>
    page.evaluate(
      async ({ text, mode }) => {
        const { useModalsStore } = await import('/src/stores/useModalsStore.js')
        const modals = useModalsStore()
        modals.cameraImportOpen = false
        await Promise.resolve()
        modals.cameraImportText = text
        modals.cameraImportName = 'cams.txt'
        modals.cameraImportMode = mode
        modals.cameraImportOpen = true
      },
      { text, mode },
    )
  await openImport('image,x,y,z,yaw,pitch,roll\na.jpg,1,2,3,10,-90,0', 'pose')
  const dialog = page.getByRole('dialog').filter({ hasText: 'cams.txt' }).last()
  await expect(dialog).toContainText('Gimbal-Gierwinkel (°)')
  await expect(dialog).toContainText('Genauigkeit Omega (σ)')
  await expect(dialog).not.toContainText('Gimbal yaw')

  await openImport('label,width,height,focal,k1\ncam,4000,3000,3600,0.01', 'sensor')
  await expect(dialog).toContainText('Verzeichnung k1')
  await expect(dialog).toContainText('Fiducial X (mm): Ecke oben links')
  await expect(dialog).not.toContainText('Distortion k1')
  expect(errors).toEqual([])
})
