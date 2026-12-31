// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFileSync } from 'node:fs'

// Tools ▸ Measure ▸ Digitize 3D on the saved five-photo Aukerman project. Its two scale-bar
// markers are marked in four photos each, so a line clicked at those marks in two photos has
// known ends: what the markers' own marks triangulate to.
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

const command = (page, id) =>
  page.evaluate((id) => document.querySelector('#app').__vue_app__._instance.setupState.handleCommand(id), id)

// The markers' marks { photo name: [[px, py] of A, of B] }, and the photos' ids.
const markers = (page) =>
  page.evaluate(async () => {
    const { useGcpsStore } = await import('/src/stores/useGcpsStore.js')
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const out = {}
    for (const i of useImagesStore().images) {
      const at = ['Bar end A', 'Bar end B'].map((n) => {
        const o = useGcpsStore()
          .gcps.find((g) => g.name === n)
          .observations.find((x) => x.imageId === i.id)
        return o ? [o.px, o.py] : null
      })
      if (at.every(Boolean)) out[i.name] = { id: i.id, at, size: [i.meta.width, i.meta.height] }
    }
    return out
  })

const frontPhoto = (page) =>
  page.evaluate(() => document.querySelector('#app').__vue_app__._instance.setupState.activeTab?.imageId ?? null)

// A click on one of the photo's own pixels, by where the drawn photo lies on the screen.
async function clickPixel(page, { size }, [px, py]) {
  const photo = page.locator('.image-viewer:visible img.image')
  await expect(photo).not.toHaveClass(/pending/)
  const at = await photo.evaluate(
    (el, [px, py, w, h]) => {
      const b = el.getBoundingClientRect()
      return { x: b.x + (px / w) * b.width, y: b.y + (py / h) * b.height }
    },
    [px, py, ...size],
  )
  await page.mouse.click(at.x, at.y)
}

const lines = (page) =>
  page.evaluate(async () => {
    const { useVectors3dStore } = await import('/src/stores/useVectors3dStore.js')
    const s = useVectors3dStore()
    return JSON.parse(JSON.stringify({ lines: s.lines, solved: s.solved }))
  })

test('a line clicked in two photos gets its 3D position, and exports at the scale of the bar', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'one browser is enough')
  test.setTimeout(120_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openFixture(page)
  const truth = await markers(page)

  // From the 3D view, the command opens an aligned photo.
  await command(page, 'digitize-3d')
  const box = page.getByRole('toolbar', { name: 'Digitize 3D' })
  await expect(box).toBeVisible()
  await expect(box).toContainText('Click the first vertex of a new line')
  const first = Object.keys(truth)[0]
  await page.evaluate(
    (id) => document.querySelector('#app').__vue_app__._instance.setupState.openImageTab(id),
    truth[first].id,
  )
  await expect.poll(() => frontPhoto(page)).toBe(truth[first].id)
  for (const at of truth[first].at) await clickPixel(page, truth[first], at)
  await expect.poll(async () => (await lines(page)).lines[0]?.vertices.length).toBe(2)
  await expect(box.locator('.dt-state.one')).toHaveCount(2)

  // The next photo opens with the first vertex chosen; two clicks mark both.
  const next = box.getByRole('button', { name: 'Next photo' })
  await expect(next).toBeEnabled()
  await next.click()
  await expect.poll(() => frontPhoto(page)).not.toBe(truth[first].id)
  const to = await frontPhoto(page)
  const there = Object.values(truth).find((t) => t.id === to)
  expect(there, 'the photo offered shows both markers').toBeTruthy()
  await expect(box).toContainText('Click vertex 1 of “Line 1” in this photo')
  await page.screenshot({ path: test.info().outputPath('aiming.png') })
  await clickPixel(page, there, there.at[0])
  await expect(box).toContainText('Click vertex 2 of “Line 1” in this photo')
  await clickPixel(page, there, there.at[1])
  await expect(box).toContainText('Click the next vertex of “Line 1”')
  await expect.poll(async () => (await lines(page)).solved[0]?.solved).toBe(2)
  await page.screenshot({ path: test.info().outputPath('drawn.png') })

  // The bar's known length, by the project's own scale bar.
  const bar = await page.evaluate(async () => {
    const { useScaleBarsStore } = await import('/src/stores/useScaleBarsStore.js')
    const s = useScaleBarsStore()
    return s.bars[0].knownDistanceM
  })
  await box.getByRole('button', { name: 'Export…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export Vector Layer' })
  await dialog.getByText('DXF', { exact: true }).click()
  const download = page.waitForEvent('download')
  await dialog.getByRole('button', { name: /^Export/ }).click()
  const dxf = readFileSync(await (await download).path(), 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
  const at = []
  for (let i = 0; i < dxf.length; i++)
    if (dxf[i] === 'VERTEX') {
      const v = {}
      for (let k = i + 1; dxf[k] !== '0'; k += 2) v[dxf[k]] = Number(dxf[k + 1])
      at.push([v[10], v[20], v[30]])
    }
  expect(at).toHaveLength(2)
  // A click lands on a screen pixel, which is several of the photo's.
  expect(Math.hypot(...at[0].map((c, k) => c - at[1][k])) / bar).toBeCloseTo(1, 1)

  // The 3D view draws it, and × asks before it removes the line.
  await command(page, 'view-viewer')
  await page.waitForTimeout(500)
  await page.screenshot({ path: test.info().outputPath('view3d.png') })
  await command(page, 'digitize-3d')
  await expect(box).toBeVisible()
  await box.locator('.dt-list.short .dt-del').click()
  await page.getByRole('dialog', { name: 'Remove 3D line?' }).getByRole('button', { name: 'Remove' }).click()
  await expect(box).toContainText('No lines yet.')
  await page.keyboard.press('Escape')
  await expect(box).toHaveCount(0)
  expect(errors).toEqual([])
})

test('the lines lie on the map of a georeferenced project, and Layers hides them', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough')
  test.setTimeout(120_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openFixture(page)
  const truth = Object.values(await markers(page)).slice(0, 2)
  const placed = await page.evaluate(async (truth) => {
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const { useVectors3dStore } = await import('/src/stores/useVectors3dStore.js')
    const { usePosesStore } = await import('/src/stores/usePosesStore.js')
    const projects = useProjectsStore()
    const recon = useReconstructionStore()
    await projects.setProjectCrs(projects.currentProjectId, 'EPSG:32617')
    await recon.georeference()
    const store = useVectors3dStore()
    const line = store.addLine({ name: 'Edge' })
    for (const k of [0, 1]) {
      let v = null
      for (const { id, at } of truth) v = store.setMark(line, v, { imageId: id, px: at[k][0], py: at[k][1] })
    }
    await store.solve()
    const pts = store.layerSet?.footprints[0].lines?.[0] ?? null
    const p = usePosesStore().poses.map((q) => [q.x, q.y])
    return { pts, poses: p, crs: recon.validGeoref?.crs }
  }, truth)
  expect(placed.crs).toBe('EPSG:32617')
  // Under the cameras, which stand within some 100 m.
  for (const [x, y] of placed.pts)
    expect(Math.min(...placed.poses.map((p) => Math.hypot(p[0] - x, p[1] - y)))).toBeLessThan(150)

  await command(page, 'view-map')
  await command(page, 'map-toggle-layers')
  const row = page.locator('.layer-row', { hasText: '3D lines' })
  await expect(row).toBeVisible()
  await expect(row.locator('.remove-btn')).toHaveCount(0)
  await expect(page.locator('.legend')).toContainText('3D lines')
  await row.click()
  await page.getByRole('button', { name: 'Zoom to' }).click()
  await page.waitForTimeout(800)
  await page.screenshot({ path: test.info().outputPath('map.png') })
  await row.getByRole('checkbox').uncheck()
  await expect(row).toHaveClass(/layer-hidden/)
  expect(errors).toEqual([])
})
