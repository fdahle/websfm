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

// The tool's own state: which photos it shows, and what the next click does.
const tool = (page) =>
  page.evaluate(() => {
    const d = document.querySelector('#app').__vue_app__._instance.setupState.digitize3d
    return { left: d.leftId, right: d.rightId, step: d.step, target: d.targetNumber, turn: d.rightTurn }
  })

// Where one of a photo's own pixels is on the screen, read from the transform it is drawn
// with (a turned photo's box says nothing about its corners).
async function screenOf(page, side, [px, py]) {
  const photo = page.locator(`[data-test=digitize-${side}]`).locator('img')
  await expect(photo).not.toHaveClass(/pending/)
  return photo.evaluate(
    (el, [px, py]) => {
      const p = new DOMMatrix(getComputedStyle(el).transform).transformPoint(new DOMPoint(px, py))
      const b = el.parentElement.getBoundingClientRect()
      return { x: b.x + p.x, y: b.y + p.y, box: [b.x, b.y, b.right, b.bottom] }
    },
    [px, py],
  )
}
async function clickPixel(page, side, at) {
  const { x, y, box } = await screenOf(page, side, at)
  // The place has to be in view: a user cannot click what is not.
  expect(x > box[0] && x < box[2] && y > box[1] && y < box[3], `${side} photo shows the point`).toBe(true)
  await page.mouse.move(x, y)
  await page.mouse.click(x, y)
}
const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`) })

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

  // From a photo, the command opens the two photos with that one on the left.
  const [first] = Object.values(truth)
  await page.evaluate(
    (id) => document.querySelector('#app').__vue_app__._instance.setupState.openImageTab(id),
    first.id,
  )
  await command(page, 'digitize-3d')
  const box = page.locator('[data-test=digitize-3d]')
  const says = page.locator('[data-test=digitize-instruction]')
  await expect(says).toHaveText('Click the first point of a new line in the left photo')
  expect(await tool(page)).toMatchObject({ left: first.id, right: null, step: 'draw' })
  await expect(page.locator('[data-test=digitize-left]').locator('img')).not.toHaveClass(/pending/)
  await shot(page, '1-start')

  // Each point on the left, then on the right, in the photo brought up for it.
  for (const [i, at] of first.at.entries()) {
    await clickPixel(page, 'left', at)
    await expect(says).toHaveText(`Now click point ${i + 1} in the right photo: it lies on the dashed line`)
    const now = await tool(page)
    const there = Object.values(truth).find((t) => t.id === now.right)
    expect(there, 'the photo offered shows both markers').toBeTruthy()
    // Its close-up on the left sets it there to the pixel.
    await clickPixel(page, 'close', at)
    const to = await screenOf(page, 'right', there.at[i])
    await page.mouse.move(to.x + 40, to.y + 25)
    await page.waitForTimeout(200)
    await shot(page, `${2 + 2 * i}-find-${i + 1}`)
    await clickPixel(page, 'right', there.at[i])
    await expect(says).toHaveText('Click the next point of “Line 1” in the left photo')
    await expect.poll(async () => (await lines(page)).solved[0]?.solved).toBe(i + 1)
    await page.waitForTimeout(200)
    await shot(page, `${3 + 2 * i}-placed-${i + 1}`)
  }
  await expect(box.locator('.dz-progress')).toContainText('2 of 2 points in 3D')

  // A mark dragged off its place says so, and dragged back is well again.
  const [, end] = first.at
  const from = await screenOf(page, 'left', end)
  const drag = async (a, b) => {
    await page.mouse.move(a.x, a.y)
    await page.mouse.down()
    await page.mouse.move(b.x, b.y, { steps: 4 })
    await page.mouse.up()
  }
  const off = { x: from.x + 14, y: from.y - 18 }
  await drag(from, off)
  await expect(page.locator('[data-test=digitize-note]')).toContainText('Point 2')
  await shot(page, '6-uncertain')
  // Show it zooms both photos there, where it can be dragged back to the pixel.
  await page.locator('[data-test=digitize-note]').getByRole('button', { name: 'Show it' }).click()
  await page.waitForTimeout(200)
  await shot(page, '7-shown')
  const marked = (await lines(page)).lines[0].vertices[1].marks.find((m) => m.imageId === first.id)
  await drag(await screenOf(page, 'left', [marked.px, marked.py]), await screenOf(page, 'left', end))
  await expect(page.locator('[data-test=digitize-note]')).toContainText('in 3D from 2 photos')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-test=digitize-note]')).toHaveCount(0)

  // Another photo for the same point asks for it there too.
  const before = (await tool(page)).right
  await box.getByRole('button', { name: 'Other photo' }).click()
  expect((await tool(page)).right).not.toBe(before)
  await page.keyboard.press('Escape')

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

  // Finished, the next click starts another line; Escape with none being drawn closes the view.
  await box.getByRole('button', { name: 'Finish line' }).click()
  await expect(says).toHaveText('Click the first point of a new line in the left photo')
  await shot(page, '8-finished')
  await box.getByRole('button', { name: 'Remove this line…' }).click()
  await page.getByRole('dialog', { name: 'Remove 3D line?' }).getByRole('button', { name: 'Remove' }).click()
  await expect(box).toContainText('No lines yet')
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
