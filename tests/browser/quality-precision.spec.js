// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFileSync } from 'node:fs'

// Quality Report ▸ Accuracy ▸ Precision and ▸ Calibration's correlated lens terms, on a
// saved project given a held run's precision summary (the shape of core/sfm/controlTest.js
// precisionSummary) and lens correlations: the section renders in full, approximate and
// without a precision, in English and German. Only a render catches a name shadowed in
// the section's script.
const fixture = readFileSync(new URL('../fixtures/projects/v1/aukerman-5.websfm', import.meta.url))

async function openFixture(page) {
  await page.goto('/')
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__?._instance?.setupState)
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
}

test('Quality Report shows the precision, the control check and correlated lens terms', async ({ page }, info) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await openFixture(page)

  const open = (section) =>
    page.evaluate(async (section) => {
      const m = (await import('/src/stores/useModalsStore.js')).useModalsStore()
      m.qualitySection = section
      m.qualityOpen = true
    }, section)
  const setPrecision = (p) =>
    page.evaluate(async (p) => {
      const recon = (await import('/src/stores/useReconstructionStore.js')).useReconstructionStore()
      recon.summary = { ...(recon.summary ?? {}), precision: p }
    }, p)

  // ── Calibration: pairs at |r| ≥ 0.8, strongest first ──
  await page.evaluate(async () => {
    const recon = (await import('/src/stores/useReconstructionStore.js')).useReconstructionStore()
    const sensors = (await import('/src/stores/useSensorsStore.js')).useSensorsStore().sensors
    const cloud = recon.mainSparseCloud
    cloud.calibration = {
      ...(cloud.calibration ?? {}),
      groups: sensors.map((s) => ({
        sensorId: s.id,
        focalSigmaPx: 2.4,
        lensCorrelations: [
          ['fx', 'k1', 0.62],
          ['k1', 'k2', -0.9],
          ['k2', 'k3', -0.98],
        ],
      })),
    }
  })
  await open('calibration')
  const report = page.getByRole('dialog', { name: 'Quality Report', exact: true })
  await expect(report.locator('.cal-note', { hasText: 'Strongly correlated terms' })).toHaveText(
    'Strongly correlated terms: k2 ↔ k3 -0.98, k1 ↔ k2 -0.90. Each pair is told apart only weakly by these photos.',
  )
  // The group's residuals over the image: arrows drawn from the model's observations.
  const field = report.locator('.field-wrap')
  await expect(field).toContainText('Residuals over the image')
  await expect(field.locator('svg path').first()).toBeAttached()
  await expect(field).toContainText(/over [\d,]+ observations, drawn \d+× enlarged/)

  // ── Accuracy ▸ Precision, in full ──
  const uuids = await page.evaluate(async () =>
    (await import('/src/stores/useImagesStore.js')).useImagesStore().images.map((im) => im.uuid),
  )
  const pos = (uuid, d, ratio, verdict) => ({ uuid, T: ratio * 16.27, dof: 3, r: 0.6, d, ratio, verdict })
  const full = {
    stage: 'positions',
    status: 'ok',
    sigma0: 1.07,
    redundancy: 812.4,
    groups: { ties: { sigma0: 1.05, r: 790.2, n: 2400 }, positions: { sigma0: 1.6, r: 9.1, n: 5 } },
    cameras: [
      { uuid: uuids[0], e: 0.021, n: 0.024, u: 0.041, x: 0.0031, y: 0.0042, z: 0.0012 },
      { uuid: uuids[1], e: 0.035, n: 0.033, u: 0.088, x: 0.0052, y: 0.0061, z: 0.0019 },
    ],
    cameraStats: { e: 0.031, n: 0.029, u: 0.052, tilt: 0.004, swing: 0.002, eMax: 0.05, nMax: 0.05, uMax: 0.09 },
    ties: { n: 2400, h: { median: 0.08, p95: 0.21 }, v: { median: 0.14, p95: 0.4 } },
    positions: [pos(uuids[0], [0.02, -0.01, 0.03], 0.21, 'pass'), pos(uuids[1], [11.8, 0.3, 0.5], 22, 'excluded')],
    gcps: [{ name: '103', T: 30, dof: 3, r: 0.5, d: [0.4, -0.1, 0.9], ratio: 1.8, verdict: 'fail' }],
    scales: { positions: 1, gcps: 1 },
  }
  await setPrecision(full)
  await report.getByRole('button', { name: 'Accuracy', exact: true }).click()
  await report.locator('.seg-btn', { hasText: 'Precision' }).click()
  await expect(report.getByRole('columnheader', { name: 'Verdict' })).toBeVisible()
  await expect(report.getByRole('cell', { name: 'left out' })).toBeVisible()
  await expect(report.getByRole('cell', { name: 'fails' })).toBeVisible()
  await expect(report.getByRole('cell', { name: 'GCP coordinates' })).toHaveCount(0) // no such group
  await expect(report.getByRole('cell', { name: 'Tie points' })).toBeVisible()
  await expect(report.locator('.tile-label').getByText('Control failing / left out')).toBeVisible()
  // Each camera's σ, the least fixed (largest σUp) first.
  await expect(report.getByRole('columnheader', { name: 'σ swing (°)' })).toBeVisible()
  const sigmaTable = report.locator('table', { has: page.getByRole('columnheader', { name: 'σUp' }) })
  await expect(sigmaTable.locator('tbody tr').first()).toContainText('0.088')
  await page.screenshot({ path: info.outputPath('precision-ok.png') })

  // ── Approximate: no per-kind table, the control check still shown ──
  await setPrecision({ ...full, status: 'approximate', cameraStats: null, ties: { n: 0, h: {}, v: {} } })
  await expect(report.locator('.warn-box', { hasText: 'too large to invert' })).toBeVisible()
  await expect(report.getByRole('cell', { name: 'Tie points' })).toHaveCount(0)
  await expect(report.getByRole('cell', { name: 'fails' })).toBeVisible()
  await page.screenshot({ path: info.outputPath('precision-approximate.png') })

  // ── German, and a run without a precision ──
  await page.evaluate(async () => (await import('/src/composables/useI18n.js')).setLanguage('de'))
  const bericht = page.getByRole('dialog', { name: 'Qualitätsbericht', exact: true })
  await expect(bericht.locator('.warn-box', { hasText: 'zu groß' })).toBeVisible()
  await setPrecision({ stage: 'positions', status: 'singular' })
  await expect(bericht.getByText('Keine Präzision für diesen Lauf')).toBeVisible()
  expect(errors).toEqual([])
})

test('Accuracy offers a reference DEM where loose camera positions alone place the model', async ({ page }) => {
  await openFixture(page)
  const place = (sigma) =>
    page.evaluate(async (sigma) => {
      const projects = (await import('/src/stores/useProjectsStore.js')).useProjectsStore()
      const recon = (await import('/src/stores/useReconstructionStore.js')).useReconstructionStore()
      const { usePosesStore } = await import('/src/stores/usePosesStore.js')
      const modals = (await import('/src/stores/useModalsStore.js')).useModalsStore()
      await projects.setProjectCrs(projects.currentProjectId, 'EPSG:32617')
      for (const p of usePosesStore().poses) p.accuracyX = p.accuracyY = p.accuracyZ = sigma
      await recon.georeference()
      modals.qualitySection = 'accuracy'
      modals.qualityOpen = true
      return recon.georef?.method
    }, sigma)
  // RTK positions place it better than a free DEM: no offer.
  expect(await place(0.03)).toBe('poses')
  const report = page.getByRole('dialog', { name: 'Quality Report' })
  await expect(report.getByRole('button', { name: 'Pose Residuals' })).toBeVisible()
  const offer = report.getByRole('button', { name: 'Hold to a reference DEM…' })
  await expect(offer).toHaveCount(0)
  await place(5)
  await offer.click()
  const georef = page.getByRole('dialog', { name: 'Georeference' })
  await expect(georef.locator('.choice-card[data-id="dem"]')).toHaveAttribute('aria-checked', 'true')
  await expect(georef.getByRole('button', { name: /^Fetch/ }).first()).toBeEnabled()
})
