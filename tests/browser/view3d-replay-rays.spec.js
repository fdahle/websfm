import { test, expect } from './fixtures.js'
import { readFileSync } from 'node:fs'

// On a saved project with a sparse model: View ▸ Camera ▸ Replay plays the photos in to
// the last one, Alt+click on a tie point draws its rays to the cameras that see it, and
// Quality Report ▸ Save summary image downloads a 1200×630 PNG. Run in every engine
// (canvas, WebGL and download paths differ between them).
const fixture = readFileSync(new URL('../fixtures/projects/v1/aukerman-5.websfm', import.meta.url))

async function openFixture(page) {
  await page.addInitScript(() => localStorage.setItem('consoleOpen', 'false'))
  await page.goto('/')
  // A project first, so the first-run New Project dialog is not left over the list.
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await page.evaluate((b64) => {
    const bin = atob(b64)
    const u8 = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i)
    document
      .querySelector('#app')
      .__vue_app__._instance.setupState.importProjectFile(new File([u8], 'aukerman-5.websfm'))
  }, fixture.toString('base64'))
  if (await page.evaluate(() => typeof window.showDirectoryPicker === 'function')) {
    await page
      .getByRole('dialog', { name: 'Open project file' })
      .getByRole('button', { name: 'In this browser' })
      .click()
  }
  await expect(page.locator('.toast', { hasText: 'Project opened' })).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  if (await page.locator('.project-backdrop').isVisible()) await page.keyboard.press('Escape')
  await expect(page.locator('.project-backdrop')).toHaveCount(0)
  // The sparse model is drawn in the 3D view.
  await expect
    .poll(() =>
      page.locator('.viewer').evaluate((el) => {
        for (const l of el.__vueParentComponent.setupState.cloudLayers.values())
          if (l.source?.kind === 'sparse' && l.object.visible) return true
        return false
      }),
    )
    .toBe(true)
}

test('Replay plays the sparse model in, photo by photo', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openFixture(page)
  await page.getByRole('tab', { name: 'View', exact: true }).click()
  await page.locator('.ribbon').getByRole('button', { name: 'Replay', exact: true }).click()
  const box = page.locator('.floating-toolbox', { hasText: 'Replay' })
  await expect(box).toContainText(/Photo \d of 5/)
  await expect(box).toContainText('Photo 5 of 5', { timeout: 15_000 })
  // It ends by itself and the model's own layer is back.
  await expect(box).toHaveCount(0, { timeout: 15_000 })
  expect(errors).toEqual([])
})

test('Alt+click on a tie point draws its rays to the cameras that see it', async ({ page }, info) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openFixture(page)
  // A tie point near the middle of the screen, where it is.
  const at = await page.locator('.viewer').evaluate((el) => {
    const s = el.__vueParentComponent.setupState
    let layer = null
    for (const l of s.cloudLayers.values()) if (l.source?.kind === 'sparse') layer = l
    s.camera.updateMatrixWorld()
    layer.object.updateMatrixWorld()
    const pos = layer.object.geometry.attributes.position
    const v = s.camera.position.clone()
    let best = null
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(layer.object.matrixWorld).project(s.camera)
      if (Math.abs(v.x) > 1 || Math.abs(v.y) > 1 || v.z > 1) continue
      const d = v.x * v.x + v.y * v.y
      if (!best || d < best.d) best = { d, x: ((v.x + 1) / 2) * el.clientWidth, y: ((1 - v.y) / 2) * el.clientHeight }
    }
    return best && { x: best.x, y: best.y }
  })
  expect(at).not.toBeNull()
  await page.locator('.viewer').click({ position: at, modifiers: ['Alt'] })
  const box = page.locator('.floating-toolbox', { hasText: /Seen by \d+ photos/ })
  await expect(box).toBeVisible()
  const n = Number((await box.textContent()).match(/Seen by (\d+) photos/)[1])
  expect(n).toBeGreaterThanOrEqual(2)
  expect(n).toBeLessThanOrEqual(5)
  await expect(box.locator('.ray-angle')).toContainText('°')
  await page.screenshot({ path: info.outputPath('tie-rays.png') })
  await page.keyboard.press('Escape')
  await expect(box).toHaveCount(0)
  expect(errors).toEqual([])
})

test('Save summary image downloads a 1200×630 PNG', async ({ page }, info) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openFixture(page)
  await page.evaluate(async () => {
    const m = (await import('/src/stores/useModalsStore.js')).useModalsStore()
    m.qualitySection = 'sparse'
    m.qualityOpen = true
  })
  const report = page.getByRole('dialog', { name: 'Quality Report', exact: true })
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    report.getByRole('button', { name: 'Save summary image' }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/_summary\.png$/)
  await download.saveAs(info.outputPath('summary.png'))
  const bytes = readFileSync(await download.path())
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  // IHDR: width and height, big-endian, at bytes 16 and 20.
  expect(bytes.readUInt32BE(16)).toBe(1200)
  expect(bytes.readUInt32BE(20)).toBe(630)
  expect(bytes.length).toBeGreaterThan(20_000) // a view and text, not a blank card
  expect(errors).toEqual([])
})

test('Camera Colour colours the frustums by reprojection error, with its legend', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => localStorage.removeItem('viewer3dCameraColour'))
  await openFixture(page)
  const lineColours = () =>
    page.locator('.viewer').evaluate((el) => {
      // One line object for every camera, a colour per vertex (16 vertices a camera).
      const out = new Set()
      for (const c of el.__vueParentComponent.setupState.frustumGroup.children)
        if (c.isLineSegments) {
          const a = c.geometry.attributes.color
          const Colour = c.material.color.constructor
          for (let v = 0; v < a.count; v += 16) out.add(new Colour().fromArray(a.array, v * 3).getHex())
        }
      return [...out]
    })
  expect(await lineColours()).toEqual([0xff8844])
  await page.getByRole('tab', { name: 'View', exact: true }).click()
  await page.locator('.ribbon').getByRole('button', { name: 'Camera Colour' }).click()
  await page.getByRole('menuitemcheckbox', { name: /Reprojection error/ }).click()
  // Five photos with different residuals: more than one colour, none the plain one.
  await expect.poll(async () => (await lineColours()).length).toBeGreaterThan(1)
  expect(await lineColours()).not.toContain(0xff8844)
  const legend = page.locator('.cloud-legend')
  await expect(legend).toContainText('Reprojection error (px, RMS)')
  await expect(legend).toContainText('Cameras')
  await page.locator('.ribbon').getByRole('button', { name: 'Camera Colour' }).click()
  await page.getByRole('menuitemcheckbox', { name: /Plain/ }).click()
  await expect.poll(lineColours).toEqual([0xff8844])
  await expect(page.locator('.cloud-legend', { hasText: 'Reprojection error' })).toHaveCount(0)
  expect(errors).toEqual([])
})

test("Symbology colours a sparse model's tie points by reprojection error", async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openFixture(page)
  const sparseColours = () =>
    page.locator('.viewer').evaluate((el) => {
      for (const l of el.__vueParentComponent.setupState.cloudLayers.values())
        if (l.source?.kind === 'sparse') {
          const c = l.object.geometry.getAttribute('color')
          const seen = new Set()
          for (let i = 0; i < Math.min(c.count, 500); i++) seen.add(`${c.getX(i)},${c.getY(i)},${c.getZ(i)}`)
          return {
            field: l.legend?.field,
            colours: seen.size,
            grey: seen.has(`${160 / 255},${160 / 255},${160 / 255}`),
          }
        }
      return null
    })
  await page.evaluate(async () => {
    const recon = (await import('/src/stores/useReconstructionStore.js')).useReconstructionStore()
    const modals = (await import('/src/stores/useModalsStore.js')).useModalsStore()
    modals.symbologyCloudId = recon.mainSparseCloud.id
  })
  const dialog = page.getByRole('dialog', { name: 'Point cloud symbology' })
  await dialog.getByLabel('Colour by', { exact: true }).selectOption('tie:error')
  // The measures come from a worker; the range reads 0 px up to their 98th percentile.
  await expect(dialog.locator('.range-labels span').first()).toHaveText('0')
  await expect(dialog.locator('.range-labels span').last()).not.toHaveText('')
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect.poll(async () => (await sparseColours())?.field).toBe('tie:error')
  await expect.poll(async () => (await sparseColours()).colours).toBeGreaterThan(5)
  expect((await sparseColours()).grey).toBe(false)
  expect(errors).toEqual([])
})
