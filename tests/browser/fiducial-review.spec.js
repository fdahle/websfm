// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'

// Detect Fiducials ▸ Needs review: the marks a run left for review stay on the photos,
// so they are listed again when the dialog reopens and after the project is reopened,
// and Accept all takes those at or above the confidence set.
test('marks to review survive closing the dialog, and Accept all takes those above the threshold', async ({ page }) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => localStorage.setItem('consoleOpen', 'false'))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await page.evaluate(async () => {
    const files = await Promise.all(
      ['a.png', 'b.png'].map(async (name, k) => {
        const c = new OffscreenCanvas(400, 300),
          g = c.getContext('2d')
        g.fillStyle = `rgb(${100 + k * 40},120,120)`
        g.fillRect(0, 0, 400, 300)
        return new File([await c.convertToBlob({ type: 'image/png' })], name, { type: 'image/png' })
      }),
    )
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    await useImagesStore().addImages(files)
  })
  const store = 'const s = (await import("/src/stores/useImagesStore.js")).useImagesStore();'
  await expect
    .poll(() => page.evaluate(`(async () => { ${store} return s.images.filter((i) => i.meta?.width > 0).length })()`))
    .toBe(2)
  // A film sensor, and the drafts a run would have left (one where nothing was found).
  await page.evaluate(async () => {
    const { useSensorsStore } = await import('/src/stores/useSensorsStore.js')
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const sensors = useSensorsStore(),
      images = useImagesStore()
    sensors.setSensorsKind([sensors.sensors[0].id], 'film')
    const [a, b] = images.images
    a.fiducialDrafts = [
      {
        slot: 'corner-tl',
        px: 12,
        py: 11,
        family: 'right-angle',
        source: 'shape',
        confidence: 0.9,
        reason: 'two-peaks',
      },
      {
        slot: 'corner-tr',
        px: 388,
        py: 11,
        family: 'right-angle',
        source: 'shape',
        confidence: 0.4,
        reason: 'weak-peak',
      },
    ]
    b.fiducialDrafts = [
      {
        slot: 'corner-bl',
        px: 12,
        py: 288,
        family: 'right-angle',
        source: 'shape',
        confidence: 0,
        reason: 'missing-slot',
      },
    ]
  })
  const open = async () => {
    await page.evaluate(() =>
      document.querySelector('#app').__vue_app__._instance.setupState.handleCommand('detect-fiducials'),
    )
    const dlg = page.getByRole('dialog', { name: /Detect Fiducials/i })
    await expect(dlg).toBeVisible()
    return dlg
  }
  let dlg = await open()
  const review = dlg.locator('.settings-group', { hasText: 'Needs review' })
  await expect(review.locator('tbody tr')).toHaveCount(3)
  // A missing slot can't be accepted, and says why.
  const missing = review.locator('tbody tr', { hasText: 'b.png' }).getByRole('button', { name: 'Accept', exact: true })
  await expect(missing).toBeDisabled()
  await expect(missing).toHaveAttribute('title', /Nothing was measured here/)

  const acceptAll = review.getByRole('button', { name: /^Accept all/ })
  await expect(acceptAll).toHaveText('Accept all (1)')
  await review.getByLabel('Confidence at least').fill('95')
  await expect(acceptAll).toBeDisabled()
  await expect(acceptAll).toHaveAttribute('title', /reaches 95 %/)
  await review.getByLabel('Confidence at least').fill('80')
  await acceptAll.click()
  await expect(review.locator('tbody tr')).toHaveCount(2)

  // Closed and opened again: the two still waiting are listed.
  await dlg.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dlg).toHaveCount(0)
  dlg = await open()
  await expect(dlg.locator('.settings-group', { hasText: 'Needs review' }).locator('tbody tr')).toHaveCount(2)

  const marks = await page.evaluate(
    `(async () => { ${store} return s.images.map((i) => [i.fiducialDetections.map((d) => d.slot + ':' + d.source), i.fiducialDrafts.map((d) => d.slot)]) })()`,
  )
  expect(marks).toEqual([
    [['corner-tl:shape-review'], ['corner-tr']],
    [[], ['corner-bl']],
  ])

  // And after the project is reopened.
  await page.evaluate(async () => (await import('/src/utils/persistence.js')).flushPersistence())
  await page.reload()
  await page.getByText('My Project', { exact: true }).click()
  await expect
    .poll(() =>
      page.evaluate(
        `(async () => { ${store} return s.images.map((i) => (i.fiducialDrafts ?? []).length).join(',') })()`,
      ),
    )
    .toBe('1,1')
})
