// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFileSync } from 'node:fs'

// Auto Mask ▸ Colour and Flat areas end to end: the dialog, the worker op, the reduced
// mask scaled up to the photo and merged with the edges. Two photos drawn in the page:
// a smooth sky across the top, textured ground below, a black scanner bed down the left
// edge and a black blob inside the ground.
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
  await page.evaluate(async () => {
    const { useModalsStore } = await import('/src/stores/useModalsStore.js')
    useModalsStore().newProjectOpen = false
  })
}

test('masks a black bed and a flat sky, not a dark blob or the ground', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough')
  test.setTimeout(120_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openFixture(page)

  const added = await page.evaluate(async () => {
    const files = []
    for (let k = 0; k < 2; k++) {
      const c = new OffscreenCanvas(1600, 1200)
      const g = c.getContext('2d')
      const sky = g.createLinearGradient(0, 0, 0, 400)
      sky.addColorStop(0, '#6e9fd8')
      sky.addColorStop(1, '#a9c8ec')
      g.fillStyle = sky
      g.fillRect(0, 0, 1600, 400)
      for (let y = 400; y < 1200; y += 8)
        for (let x = 0; x < 1600; x += 8) {
          const v = 70 + ((x * 31 + y * 17 + k * 7) % 120)
          g.fillStyle = `rgb(${v},${v - 10},${v - 30})`
          g.fillRect(x, y, 8, 8)
        }
      g.fillStyle = '#000'
      g.fillRect(0, 0, 120, 1200)
      g.fillRect(800, 700, 200, 200)
      const blob = await c.convertToBlob({ type: 'image/png' })
      files.push(new File([blob], `drawn-${k}.png`, { type: 'image/png' }))
    }
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const store = useImagesStore()
    await store.addImages(files)
    return store.images.filter((i) => i.name.startsWith('drawn-')).length
  })
  expect(added).toBe(2)
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const { useImagesStore } = await import('/src/stores/useImagesStore.js')
          return useImagesStore().images.filter((i) => i.name.startsWith('drawn-') && i.meta?.width === 1600).length
        }),
      { timeout: 30_000 },
    )
    .toBe(2)
  const sensor = await page.evaluate(async () => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    return useImagesStore().images.find((i) => i.name === 'drawn-0.png').sensorId
  })

  const dialog = page.locator('.auto-mask')
  await page.evaluate(async () => {
    const { useModalsStore } = await import('/src/stores/useModalsStore.js')
    useModalsStore().autoMaskOpen = true
  })
  await dialog.locator('select').selectOption(`sensor:${sensor}`)
  await dialog.getByRole('button', { name: 'Off', exact: true }).first().click()
  await dialog.getByRole('button', { name: 'Dark', exact: true }).click()
  await expect(dialog).toContainText('Masks the near-black pixels of 2 photos')
  await dialog.getByRole('checkbox', { name: 'Mask flat areas' }).check()
  await expect(dialog).toContainText('Masks the areas without texture on 2 photos')
  await dialog.getByRole('button', { name: 'Mask 2 photos' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.toast', { hasText: 'Colours and flat areas on 2 photos' })).toBeVisible({
    timeout: 60_000,
  })

  const maskAt = (name, points) =>
    page.evaluate(
      async ([name, points]) => {
        const { useImagesStore } = await import('/src/stores/useImagesStore.js')
        const img = useImagesStore().images.find((i) => i.name === name)
        const bmp = await createImageBitmap(img.mask.blob)
        const c = new OffscreenCanvas(bmp.width, bmp.height)
        const g = c.getContext('2d')
        g.drawImage(bmp, 0, 0)
        const out = { size: [bmp.width, bmp.height] }
        for (const [k, [x, y]] of Object.entries(points)) out[k] = g.getImageData(x, y, 1, 1).data[3] > 127
        return out
      },
      [name, points],
    )
  for (const name of ['drawn-0.png', 'drawn-1.png'])
    expect(
      await maskAt(name, { bed: [60, 900], sky: [900, 150], blob: [900, 800], ground: [1300, 900], below: [900, 470] }),
    ).toEqual({ bed: true, sky: true, blob: false, ground: false, below: false, size: [1600, 1200] })
  // The fixture's own photos were not touched.
  const others = await page.evaluate(async () => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    return useImagesStore().images.filter((i) => !i.name.startsWith('drawn-') && i.mask).length
  })
  expect(others).toBe(0)
  expect(errors).toEqual([])
})
