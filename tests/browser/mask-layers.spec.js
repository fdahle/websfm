// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFileSync } from 'node:fs'

// A photo's mask layers end to end (core/mask.js ▸ Layers), with the real worker ops and
// PNGs: what rules and files make is the base, what is painted by hand stays on top when
// they run again. Then the Masks dialog: the photo it opened on, a preview that saves
// nothing, one mask file for the photos chosen, and its settings kept for the next time;
// and View ▸ Masks, which only shows.
const PROJECT = new URL('../fixtures/projects/v2/aukerman-5.websfm', import.meta.url)
const W = 400
const H = 300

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

// Whether the mask of `name` masks each of `points` ({ label: [x, y] }).
const maskAt = (page, name, points) =>
  page.evaluate(
    async ([name, points]) => {
      const { useImagesStore } = await import('/src/stores/useImagesStore.js')
      const img = useImagesStore().images.find((i) => i.name === name)
      if (!img.mask) return Object.fromEntries(Object.keys(points).map((k) => [k, false]))
      const bmp = await createImageBitmap(img.mask.blob)
      const c = new OffscreenCanvas(bmp.width, bmp.height)
      const g = c.getContext('2d')
      g.drawImage(bmp, 0, 0)
      return Object.fromEntries(
        Object.entries(points).map(([k, [x, y]]) => [k, g.getImageData(x, y, 1, 1).data[3] > 127]),
      )
    },
    [name, points],
  )

test('painting stays on top of rules run again; the Masks dialog and View ▸ Masks', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough')
  test.setTimeout(120_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openFixture(page)

  // Two drawn photos of one size.
  await page.evaluate(
    async ([W, H]) => {
      const files = []
      for (let k = 0; k < 2; k++) {
        const c = new OffscreenCanvas(W, H)
        const g = c.getContext('2d')
        for (let y = 0; y < H; y += 4)
          for (let x = 0; x < W; x += 4) {
            const v = 60 + ((x * 31 + y * 17 + k * 7) % 140)
            g.fillStyle = `rgb(${v},${v},${v})`
            g.fillRect(x, y, 4, 4)
          }
        files.push(new File([await c.convertToBlob({ type: 'image/png' })], `layer-${k}.png`, { type: 'image/png' }))
      }
      const { useImagesStore } = await import('/src/stores/useImagesStore.js')
      await useImagesStore().addImages(files)
    },
    [W, H],
  )
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const { useImagesStore } = await import('/src/stores/useImagesStore.js')
          return useImagesStore().images.filter((i) => i.name.startsWith('layer-') && i.meta?.width > 0).length
        }),
      { timeout: 30_000 },
    )
    .toBe(2)

  // A rule's border (20 px), then by hand: a square masked in the middle and the top-left
  // corner of the border erased; then the rule again with a 40 px border, replacing it.
  await page.evaluate(
    async ([W, H]) => {
      const { useImagesStore } = await import('/src/stores/useImagesStore.js')
      const { buildBorderMask } = await import('/src/utils/maskCanvas.js')
      const store = useImagesStore()
      const img = store.images.find((i) => i.name === 'layer-0.png')
      await store.updateMask(img.id, await buildBorderMask(W, H, { top: 20, right: 20, bottom: 20, left: 20 }))
      const bmp = await createImageBitmap(img.mask.blob)
      const c = new OffscreenCanvas(W, H)
      const g = c.getContext('2d')
      g.drawImage(bmp, 0, 0)
      g.fillStyle = 'red'
      g.fillRect(180, 130, 40, 40)
      g.clearRect(0, 0, 20, 20)
      await store.paintMask(img.id, await c.convertToBlob({ type: 'image/png' }))
      await store.updateMask(img.id, await buildBorderMask(W, H, { top: 40, right: 40, bottom: 40, left: 40 }))
    },
    [W, H],
  )
  expect(
    await maskAt(page, 'layer-0.png', {
      painted: [200, 150], // painted out by hand: still masked
      erased: [10, 10], // painted back in by hand: still kept
      newBorder: [30, 150], // only in the wider border: masked by the rule
      inside: [100, 100], // neither
    }),
  ).toEqual({ painted: true, erased: false, newBorder: true, inside: false })

  // The Masks dialog on the photo in front (the mask toolbar's Masks…).
  const ids = await page.evaluate(async () => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    return useImagesStore()
      .images.filter((i) => i.name.startsWith('layer-'))
      .map((i) => i.id)
  })
  const dialog = page.getByRole('dialog', { name: 'Masks' })
  const open = (scope) =>
    page.evaluate(async (scope) => {
      const { useModalsStore } = await import('/src/stores/useModalsStore.js')
      useModalsStore().openMaskDialog(scope)
    }, scope)
  await open({ imageIds: [ids[1]], scope: 'front' })
  await expect(dialog.locator('select')).toHaveValue('front')
  await expect(dialog.locator('select option:checked')).toHaveText('This photo: layer-1.png')

  // Rules: a fixed strip, previewed on that photo; nothing is saved.
  await dialog.getByRole('button', { name: 'Fixed strip', exact: true }).click()
  await dialog.getByRole('button', { name: 'Preview on layer-1.png' }).click()
  await expect(dialog.getByRole('img', { name: 'Preview of the mask on layer-1.png' })).toBeVisible({
    timeout: 30_000,
  })
  expect(await maskAt(page, 'layer-1.png', { edge: [5, 150] })).toEqual({ edge: false })

  // Files: one mask file for the photos chosen, here the selection of both.
  await dialog.getByRole('button', { name: 'Close' }).click()
  await open({ imageIds: ids, scope: 'selected' })
  await expect(dialog.locator('select')).toHaveValue('selected')
  await dialog.getByRole('button', { name: 'Files', exact: true }).click()
  const file = await page.evaluate(
    async ([W, H]) => {
      const c = new OffscreenCanvas(W, H)
      const g = c.getContext('2d')
      g.fillStyle = '#fff'
      g.fillRect(0, 0, W, H)
      g.fillStyle = '#000'
      g.fillRect(W - 50, 0, 50, H) // black: masked
      const buf = await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()
      return Array.from(new Uint8Array(buf))
    },
    [W, H],
  )
  await dialog
    .locator('input[type=file]:not([webkitdirectory])')
    .setInputFiles({ name: 'rig.png', mimeType: 'image/png', buffer: Buffer.from(file) })
  await expect(dialog).toContainText('"rig.png" on all 2 photos, scaled to each.')
  await dialog.getByRole('button', { name: 'Import 2 masks' }).click()
  await expect(dialog).toHaveCount(0)
  await expect
    .poll(() => maskAt(page, 'layer-1.png', { rig: [W - 10, 150], left: [10, 150] }), { timeout: 30_000 })
    .toEqual({ rig: true, left: false })
  // Added to layer-0's rules; its painting still on top.
  expect(await maskAt(page, 'layer-0.png', { rig: [W - 10, 150], painted: [200, 150], erased: [10, 10] })).toEqual({
    rig: true,
    painted: true,
    erased: false,
  })

  // The dialog opens again on Files, as it ran.
  await open(null)
  await expect(dialog.getByRole('button', { name: 'Choose files…' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()

  // View ▸ Masks only shows: where each mask comes from, no import or clear.
  await page.evaluate(async () => {
    const { useModalsStore } = await import('/src/stores/useModalsStore.js')
    useModalsStore().maskManagerOpen = true
  })
  const view = page.locator('.mask-manager')
  const row = (name) => view.locator('.row', { hasText: name })
  await expect(row('layer-0.png')).toContainText('From rules or files')
  await expect(row('layer-0.png')).toContainText('Edited by hand')
  await expect(row('layer-1.png')).not.toContainText('Edited by hand')
  await expect(view.getByRole('button', { name: /Import|Clear/ })).toHaveCount(0)
  expect(errors).toEqual([])
})
