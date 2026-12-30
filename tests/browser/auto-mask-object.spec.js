// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFileSync } from 'node:fs'

// Masks ▸ Object end to end: the segmentation model's download prompt, Smart Select's
// model run on each photo from the photo's centre, and everything but the object masked
// with a margin. Two photos drawn in the page: a busy textured background and a large
// orange disc with a dark rim in the middle. The model is not in the repository
// (npm run fetch:models), so without it the test is skipped.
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

test('keeps the object at the centre of each photo and masks the rest', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough')
  test.setTimeout(240_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openFixture(page)
  const haveModel = await page.evaluate(async () => {
    const r = await fetch('/models/sam2_encoder.onnx', { method: 'HEAD' })
    return r.ok && !/text\/html/.test(r.headers.get('content-type') ?? '')
  })
  test.skip(!haveModel, 'the segmentation model is not in public/models (npm run fetch:models)')

  const added = await page.evaluate(async () => {
    const files = []
    for (let k = 0; k < 2; k++) {
      const c = new OffscreenCanvas(1600, 1200)
      const g = c.getContext('2d')
      for (let y = 0; y < 1200; y += 10)
        for (let x = 0; x < 1600; x += 10) {
          const v = 60 + ((x * 37 + y * 53 + k * 11) % 90)
          g.fillStyle = `rgb(${v - 20},${v + 10},${v - 30})`
          g.fillRect(x, y, 10, 10)
        }
      g.beginPath()
      g.ellipse(800 + k * 40, 600, 330, 260, 0, 0, 2 * Math.PI)
      g.fillStyle = '#f08a24'
      g.fill()
      g.lineWidth = 14
      g.strokeStyle = '#3a1d05'
      g.stroke()
      const blob = await c.convertToBlob({ type: 'image/png' })
      files.push(new File([blob], `object-${k}.png`, { type: 'image/png' }))
    }
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const store = useImagesStore()
    await store.addImages(files)
    return store.images.filter((i) => i.name.startsWith('object-')).length
  })
  expect(added).toBe(2)
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const { useImagesStore } = await import('/src/stores/useImagesStore.js')
          return useImagesStore().images.filter((i) => i.name.startsWith('object-') && i.meta?.width === 1600).length
        }),
      { timeout: 30_000 },
    )
    .toBe(2)
  const sensor = await page.evaluate(async () => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    return useImagesStore().images.find((i) => i.name === 'object-0.png').sensorId
  })

  const dialog = page.locator('.auto-mask')
  await page.evaluate(async () => {
    const { useModalsStore } = await import('/src/stores/useModalsStore.js')
    useModalsStore().autoMaskOpen = true
  })
  await dialog.locator('select').selectOption(`sensor:${sensor}`)
  await dialog.getByRole('button', { name: 'At the photo centre', exact: true }).click()
  await expect(dialog).toContainText('Finds the object at the centre of each of 2 photos')
  await dialog.getByRole('button', { name: 'Mask 2 photos' }).click()
  await expect(dialog).toHaveCount(0)
  // Smart Select's model, downloaded on first use, asks before the progress window.
  const download = page.getByRole('button', { name: /^Download \(/ })
  if (await download.isVisible({ timeout: 5_000 }).catch(() => false)) await download.click()
  await expect(page.locator('.toast', { hasText: 'Object kept on 2 photos' })).toBeVisible({ timeout: 180_000 })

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
  for (const [k, name] of ['object-0.png', 'object-1.png'].entries()) {
    const cx = 800 + k * 40
    expect(
      await maskAt(name, {
        corner: [40, 40],
        left: [cx - 420, 600], // 90 px outside the rim: beyond the 20 px margin
        centre: [cx, 600],
        inside: [cx + 290, 600], // within the disc, near its rim
        top: [cx, 360], // inside the top of the disc
      }),
    ).toEqual({ corner: true, left: true, centre: false, inside: false, top: false, size: [1600, 1200] })
  }
  // The fixture's own photos were not touched.
  const others = await page.evaluate(async () => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    return useImagesStore().images.filter((i) => !i.name.startsWith('object-') && i.mask).length
  })
  expect(others).toBe(0)
  expect(errors).toEqual([])
})
