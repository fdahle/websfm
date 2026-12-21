import { test, expect } from './fixtures.js'
import { readFileSync } from 'node:fs'

// The run glue end to end (audit 2026-11-27 F9): Sparse Model → Depth Maps → Dense
// Cloud → DEM, each started from its dialog's Run button with one setting changed, and
// that value checked in the store call the run makes (Pinia $onAction), then the run's
// success line. The project is the format fixture (five Aukerman photos).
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
    // Every store run's first argument, by action name.
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    window.__calls = {}
    useReconstructionStore().$onAction(({ name, args }) => {
      ;(window.__calls[name] ??= []).push(JSON.parse(JSON.stringify(args[0] ?? null)))
    })
  })
}

async function showEverything(dialog) {
  const box = dialog.getByRole('checkbox', { name: 'Show advanced settings' })
  if (await box.count()) await box.check()
  const closed = dialog.locator('.step-toggle[aria-expanded="false"]')
  while (await closed.count()) await closed.first().click()
}

async function openFromRibbon(page, command, title) {
  await page.getByRole('tab', { name: 'Reconstruct', exact: true }).click()
  await page.locator('.ribbon').getByRole('button', { name: command, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: title })
  await expect(dialog).toBeVisible()
  await showEverything(dialog)
  return dialog
}

const lastCall = (page, name) => page.evaluate((n) => window.__calls[n]?.at(-1) ?? null, name)
const succeeded = (page, re) =>
  expect
    .poll(
      () =>
        page.evaluate(async (src) => {
          const { useLog } = await import('/src/composables/useLog.js')
          const r = new RegExp(src)
          return useLog().entries.value.some((e) => e.level === 'success' && r.test(e.message))
        }, re.source),
      { timeout: 240_000 },
    )
    .toBe(true)

test('Sparse Model, Depth Maps, Dense Cloud and DEM run from their dialogs with the values set there', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'the pipeline once is enough')
  test.setTimeout(900_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openFixture(page)

  let dialog = await openFromRibbon(page, 'Sparse Model', 'Sparse Reconstruction')
  await dialog.locator('#baIter').fill('12')
  await dialog.getByRole('button', { name: 'Run Reconstruction' }).click()
  await expect.poll(() => lastCall(page, 'reconstruct').then((c) => c?.baIterations)).toBe(12)
  await succeeded(page, /^Sparse model: /)

  // A Depth Maps flag (Debug ▸ Flags / `set depth.…`) reaches the workers: at the default
  // coarsest side (600 px) a 320 px map runs one pyramid level, at 40 px four.
  const setCoarse = (v) =>
    page.evaluate(async (value) => {
      const { setTuningOverride } = await import('/src/stores/tuningOverrides.js')
      setTuningOverride('depth', ['coarseLong'], value ?? undefined)
    }, v)
  await setCoarse(40)
  dialog = await openFromRibbon(page, 'Depth Maps', 'Build Depth Maps')
  await dialog.locator('#maxDim').fill('320')
  await dialog.getByRole('button', { name: 'Build Depth Maps' }).click()
  await expect.poll(() => lastCall(page, 'computeDepthMaps').then((c) => c?.maxDim)).toBe(320)
  await succeeded(page, /depth maps?/i)
  await setCoarse(null)
  const depthLog = await page.evaluate(async () => {
    const { useLog } = await import('/src/composables/useLog.js')
    return useLog().entries.value.map((e) => e.message ?? '')
  })
  expect(depthLog.some((m) => /Changed flags in effect \(depth\): coarseLong=40/.test(m))).toBe(true)
  const levels = depthLog.map((m) => /Coarse-to-fine (\d+) levels/.exec(m)?.[1]).filter(Boolean)
  expect(levels.length).toBeGreaterThan(0)
  expect(levels.every((n) => Number(n) >= 3)).toBe(true)

  dialog = await openFromRibbon(page, 'Dense Model', 'Build Dense Cloud')
  await dialog.locator('#step').fill('2')
  await dialog.getByRole('button', { name: 'Build Dense Cloud' }).click()
  await expect.poll(() => lastCall(page, 'densify').then((c) => c?.step)).toBe(2)
  await succeeded(page, /^Dense cloud/)

  dialog = await openFromRibbon(page, 'DEM', 'Build DEM')
  await dialog.locator('#dem-gsd').fill('0.5')
  await dialog.getByRole('button', { name: 'Build DEM', exact: true }).click()
  await expect.poll(() => lastCall(page, 'generateDem').then((c) => c?.gsd)).toBe(0.5)
  await succeeded(page, /^DEM\b|DEM:/)

  expect(errors).toEqual([])
})

// Cancel while Sparse Model reads its inputs (no worker job in flight) stops it before the
// solve: no new model, no success line, logged as a cancel.
test('Cancel while Sparse Model reads its keypoints stops the run there', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough')
  test.setTimeout(240_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openFixture(page)
  const before = await page.evaluate(async () => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const images = useImagesStore()
    const read = images.readKeypoints
    window.__reading = false
    window.__reads = 0
    window.__gate = new Promise((resolve) => (window.__release = resolve))
    images.readKeypoints = async (img) => {
      window.__reading = true
      window.__reads++
      await window.__gate
      return read(img)
    }
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    return useReconstructionStore().summary?.date ?? null
  })
  const dialog = await openFromRibbon(page, 'Sparse Model', 'Sparse Reconstruction')
  await dialog.getByRole('button', { name: 'Run Reconstruction' }).click()
  await expect.poll(() => page.evaluate(() => window.__reading)).toBe(true)
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.evaluate(() => window.__release())
  const log = async () =>
    page.evaluate(async () => {
      const { useLog } = await import('/src/composables/useLog.js')
      return useLog().entries.value.map((e) => `${e.level} ${e.message ?? ''}`)
    })
  await expect.poll(async () => (await log()).some((l) => /^info Reconstruction cancelled/.test(l))).toBe(true)
  expect((await log()).some((l) => /^success Sparse model: /.test(l))).toBe(false)
  const after = await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    return useReconstructionStore().summary?.date ?? null
  })
  expect(after).toBe(before)
  // It stopped at the next photo (the run's cancel token), not after reading them all.
  expect(await page.evaluate(() => window.__reads)).toBe(1)
  expect(errors).toEqual([])
})

// During a run the window stays usable for looking and reading: the card is not modal,
// shrinks to a bar and back, a dialog opened meanwhile closes; what changes the project
// (a ribbon step, a sidebar edit, the console's command line) waits and says why.
test('during a run the window stays usable for reading, edits wait, and the card minimizes', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'one browser is enough')
  test.setTimeout(240_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openFixture(page)
  await page.evaluate(async () => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const images = useImagesStore()
    const read = images.readKeypoints
    window.__reading = false
    window.__gate = new Promise((resolve) => (window.__release = resolve))
    images.readKeypoints = async (img) => {
      window.__reading = true
      await window.__gate
      return read(img)
    }
  })
  const console_ = page.locator('[data-run-log]')
  // Start with the log closed (Mod+`).
  if (await console_.isVisible()) await page.keyboard.press('ControlOrMeta+Backquote')
  await expect(console_).toHaveCount(0)
  const dialog = await openFromRibbon(page, 'Sparse Model', 'Sparse Reconstruction')
  await dialog.getByRole('button', { name: 'Run Reconstruction' }).click()
  await expect.poll(() => page.evaluate(() => window.__reading)).toBe(true)

  await page.getByRole('button', { name: 'Show log' }).click()
  await expect(console_).toBeVisible()
  await expect(page.getByRole('button', { name: 'Show log' })).toHaveCount(0)
  // Not swept inert by the run's lock, and its own controls answer a click.
  await expect.poll(() => console_.evaluate((el) => !!el.closest('[inert]'))).toBe(false)
  const detail = console_.getByRole('button', { name: 'Detail' })
  const was = await detail.evaluate((b) => b.classList.contains('active'))
  await detail.click()
  await expect.poll(() => detail.evaluate((b) => b.classList.contains('active'))).toBe(!was)
  // The command line and Clear wait, and say why.
  const prompt = console_.locator('.prompt-input')
  await expect(prompt).toBeDisabled()
  await expect(prompt).toHaveAttribute('title', 'Wait for the run to finish')
  await expect(console_.getByRole('button', { name: 'Clear' })).toBeDisabled()
  // Nothing is swept inert or dimmed: the card is not modal.
  await expect(page.locator('[aria-modal="true"]')).toHaveCount(0)
  await expect.poll(() => page.locator('[data-run-dock]').evaluate((el) => !!el.closest('[inert]'))).toBe(false)
  // A command that changes the project waits, and says why; one that reads opens.
  const ribbon = page.locator('[data-run-ribbon]')
  await ribbon.getByRole('tab', { name: 'Reconstruct', exact: true }).click()
  const sparse = ribbon.getByRole('button', { name: 'Sparse Model', exact: true })
  await expect(sparse).toHaveAttribute('aria-disabled', 'true')
  await expect(sparse).toHaveAttribute('title', 'Wait for the run to finish')
  await ribbon.getByRole('tab', { name: 'Other', exact: true }).click()
  await ribbon.getByRole('button', { name: 'Shortcuts', exact: true }).click()
  const shortcuts = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(shortcuts).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(shortcuts).toHaveCount(0)
  // The Quality Report opens, and its Close button closes it.
  await ribbon.getByRole('tab', { name: 'Evaluate', exact: true }).click()
  await ribbon.getByRole('button', { name: 'Quality Report', exact: true }).click()
  const report = page.getByRole('dialog', { name: 'Quality Report' })
  await expect(report).toBeVisible()
  await report.getByRole('button', { name: 'Close', exact: true }).last().click()
  await expect(report).toHaveCount(0)
  // A sidebar edit waits and says why; selecting a photo works.
  const row = page.locator('.sidebar .list-item').first()
  if (!(await row.isVisible()))
    await page
      .locator('.section-hd', { hasText: /Images/i })
      .first()
      .click()
  await row.click({ button: 'right' })
  const menu = page.locator('.ctx-menu')
  await menu.getByRole('button', { name: 'Disable', exact: true }).click()
  await expect(page.locator('.toast', { hasText: 'Wait for Sparse Reconstruction to finish' })).toBeVisible()
  // The card shrinks to a bar and comes back; the run's card is still there.
  const card = page.getByRole('region', { name: 'Sparse Reconstruction' })
  await card.getByRole('button', { name: 'Minimize', exact: true }).click()
  await expect(card).toHaveCount(0)
  await page.getByRole('button', { name: 'Show the progress of Sparse Reconstruction' }).click()
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.evaluate(() => window.__release())
  await expect(prompt).toBeEnabled({ timeout: 60_000 })
  await expect(console_.getByRole('button', { name: 'Clear' })).toBeEnabled()
  expect(errors).toEqual([])
})
