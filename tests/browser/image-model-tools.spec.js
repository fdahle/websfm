// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'

// Images ▾ ▸ Image quality (decode + score in the worker) and Model ▾ ▸ Optimize
// cameras (bundle adjustment with the focal free, through the real WASM in the
// worker and the store's in-place model commit), against the full application.

async function createProject(page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
}

async function openTool(page, menu, row) {
  await page.getByRole('tab', { name: 'Tools', exact: true }).click()
  await page.locator('.ribbon').getByRole('button', { name: menu }).click()
  await page.getByRole('menuitem', { name: row }).click()
}

// Three sharp checker-noise PNGs and one heavily blurred copy.
async function addQualityImages(page) {
  await page.evaluate(async () => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const make = async (name, blur, seed) => {
      const c = new OffscreenCanvas(640, 480),
        g = c.getContext('2d')
      let s = seed
      for (let y = 0; y < 480; y += 8)
        for (let x = 0; x < 640; x += 8) {
          s = (s * 16807) % 2147483647
          const v = s % 256
          g.fillStyle = `rgb(${v},${255 - v},${(v * 3) % 256})`
          g.fillRect(x, y, 8, 8)
        }
      if (blur) {
        // Down to an eighth and smoothly back up: a blur in every browser (WebKit has no
        // canvas `filter`).
        const small = new OffscreenCanvas(80, 60)
        small.getContext('2d').drawImage(c, 0, 0, 80, 60)
        const b = new OffscreenCanvas(640, 480),
          bg = b.getContext('2d')
        bg.imageSmoothingEnabled = true
        bg.imageSmoothingQuality = 'high'
        bg.drawImage(small, 0, 0, 640, 480)
        return new File([await b.convertToBlob({ type: 'image/png' })], name, { type: 'image/png' })
      }
      return new File([await c.convertToBlob({ type: 'image/png' })], name, { type: 'image/png' })
    }
    await useImagesStore().addImages([
      await make('a.png', false, 7),
      await make('b.png', false, 11),
      await make('c.png', false, 13),
      await make('blurry.png', true, 7),
    ])
  })
}

// Five cameras on an arc around 150 points, observed with fx = 1000; the model starts at
// fx = 960. `outliers` more points have observations 15 px off, opposite ways in
// neighbouring views.
async function addArcModel(page, outliers = 0) {
  await page.evaluate(async (outliers) => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const s = useReconstructionStore()
    const rotY = (a) => [
      [Math.cos(a), 0, Math.sin(a)],
      [0, 1, 0],
      [-Math.sin(a), 0, Math.cos(a)],
    ]
    const cameras = new Map(
      Array.from({ length: 5 }, (_, i) => {
        const a = (i - 2) * 0.12,
          R = rotY(-a),
          C = [10 * Math.sin(a), 0.3 * i, 10 - 10 * Math.cos(a)]
        return [
          `cam${i}`,
          { R, t: R.map((r) => -(r[0] * C[0] + r[1] * C[1] + r[2] * C[2])), K: { fx: 960, fy: 960, cx: 0, cy: 0 } },
        ]
      }),
    )
    let seed = 3
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const points = Array.from({ length: 150 + outliers }, (_, k) => {
      const w = [rnd() * 6 - 3, rnd() * 4 - 2, 10 + rnd() * 4 - 2]
      const viewsPx = new Map(
        [...cameras].map(([id, c], ci) => {
          const p = c.R.map((r, i) => r[0] * w[0] + r[1] * w[1] + r[2] * w[2] + c.t[i])
          // Opposite ways in neighbouring views: no 3D point explains it.
          const off = k >= 150 ? (ci % 2 ? 15 : -15) : 0
          return [id, [(1000 * p[0]) / p[2] + off, (1000 * p[1]) / p[2] - off]]
        }),
      )
      return {
        x: w[0],
        y: w[1],
        z: w[2],
        color: [200, 200, 200],
        views: new Map([...cameras.keys()].map((id) => [id, k])),
        viewsPx,
      }
    })
    const { SparsePoints } = await import('/src/core/sfm/sparsePoints.js')
    s.clouds.push({
      id: 'sparse-1',
      name: 'Sparse cloud',
      kind: 'sparse',
      createdAt: 42,
      cameras,
      points: SparsePoints.fromRecords(points),
    })
    s.mainSparseId = 'sparse-1'
  }, outliers)
}

test('Image quality scores sharp and blurred images and flags the blurred one', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createProject(page)
  await addQualityImages(page)
  await openTool(page, 'Images', /Image quality/)
  const dialog = page.getByRole('dialog', { name: 'Image Quality' })
  await dialog.getByRole('button', { name: /Score all images/ }).click()
  // The images are scored in parallel: "blurry" can be flagged before a.png has its score,
  // so wait for all four before reading them.
  await expect(dialog.getByText('1 of 4 scored images flagged.')).toBeVisible({ timeout: 20_000 })
  // blurry.png is a.png blurred: the same view, so a near-duplicate of the sharper one too.
  await expect(dialog.getByText('blurry, near-duplicate of a.png', { exact: true })).toBeVisible()
  await expect(dialog.getByText(/1 image repeats the view of a photo/)).toBeVisible()
  const scored = await page.evaluate(async () => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    return Object.fromEntries(useImagesStore().images.map((img) => [img.name, img.quality?.sharpness]))
  })
  expect(scored['blurry.png']).toBeLessThan(scored['a.png'] / 4)
  expect(errors).toEqual([])
})

test('Optimize cameras recovers a wrong focal length in place', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createProject(page)
  await addArcModel(page)
  await openTool(page, 'Model', /Optimize cameras/)
  const dialog = page.getByRole('dialog', { name: 'Optimize Cameras' })
  await dialog.getByRole('button', { name: 'Optimize', exact: true }).click()
  const fx = () =>
    page.evaluate(async () => {
      const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
      return useReconstructionStore().mainSparseCloud?.cameras.get('cam0')?.K.fx
    })
  await expect.poll(fx, { timeout: 20_000 }).not.toBe(960)
  expect(Math.abs((await fx()) / 1000 - 1)).toBeLessThan(0.01)
  expect(errors).toEqual([])
})

// The same tools as workflow stages, typed in the console (core/workflow.js blocks).
async function typeCommand(page, line) {
  await page.locator('body').click({ position: { x: 5, y: 300 } })
  await page.keyboard.press('Control+k')
  const prompt = page.locator('.prompt-input')
  await expect(prompt).toBeFocused()
  await prompt.fill(line)
  await prompt.press('Enter')
}

test('run imagequality scores the photos and groups the blurred one', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createProject(page)
  await addQualityImages(page)
  await typeCommand(page, 'run imagequality')
  await expect(page.locator('.console-body')).toContainText('Workflow complete', { timeout: 30_000 })
  const got = await page.evaluate(async () => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const store = useImagesStore()
    const group = store.imageGroups.find((g) => g.name === 'Low image quality')
    return {
      scored: store.images.filter((img) => img.quality?.sharpness != null).length,
      grouped: group ? store.images.filter((img) => img.groupId === group.id).map((img) => img.name) : null,
    }
  })
  expect(got).toEqual({ scored: 4, grouped: ['blurry.png'] })
  expect(errors).toEqual([])
})

test('run optimize gradual refines the focal length, then drops the points off by 15 px', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createProject(page)
  await addArcModel(page, 3)
  await typeCommand(page, 'run optimize gradual threshold=3')
  await expect(page.locator('.console-body')).toContainText('Workflow complete', { timeout: 60_000 })
  const got = await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const model = useReconstructionStore().mainSparseCloud
    return { fx: model.cameras.get('cam0').K.fx, points: model.points.length }
  })
  expect(Math.abs(got.fx / 1000 - 1)).toBeLessThan(0.01)
  expect(got.points).toBe(150)
  expect(errors).toEqual([])
})

test('run masks applies the rules of Masks to every photo', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createProject(page)
  await addQualityImages(page)
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const { useImagesStore } = await import('/src/stores/useImagesStore.js')
        return useImagesStore().images.filter((img) => img.meta?.width === 640).length
      }),
    )
    .toBe(4)
  await typeCommand(page, 'run masks edges=strip border=40')
  await expect(page.locator('.console-body')).toContainText('Workflow complete', { timeout: 30_000 })
  // Masked (alpha > 127) in the 40 px strip along the edges, not in the middle.
  const masks = await page.evaluate(async () => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const out = []
    for (const img of useImagesStore().images) {
      if (!img.mask?.blob) {
        out.push(null)
        continue
      }
      const bmp = await createImageBitmap(img.mask.blob)
      const g = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')
      g.drawImage(bmp, 0, 0)
      const at = (x, y) => g.getImageData(x, y, 1, 1).data[3] > 127
      out.push({ edge: at(20, 240), corner: at(630, 470), middle: at(320, 240) })
    }
    return out
  })
  expect(masks).toEqual(Array(4).fill({ edge: true, corner: true, middle: false }))
  expect(errors).toEqual([])
})
