// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { readMetashapeXml, metashapeChunkToImport, ellipsoidOf } from '../../src/core/io/metashapeXml.js'
import proj4 from 'proj4'

// Metashape interchange on the saved five-photo Aukerman project. Import: the Metashape
// 2.2 export of the same photos (tests/fixtures/metashape) brings its calibration, the
// poses of those five photos and the three markers with their marks. Export: what
// Export ▸ SfM Project ▸ Metashape XML writes reads back to WebSfM's own poses.
const PROJECT = new URL('../fixtures/projects/v2/aukerman-5.websfm', import.meta.url)
const METASHAPE = fileURLToPath(new URL('../fixtures/metashape/aukerman-markers.xml', import.meta.url))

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
  await expect(page.locator('.project-backdrop')).toHaveCount(0)
  // The start screen's New Project stays open under a project opened from code.
  await page.evaluate(async () => {
    const { useModalsStore } = await import('/src/stores/useModalsStore.js')
    useModalsStore().newProjectOpen = false
  })
}

test('imports calibration, poses and markers from a Metashape export', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openFixture(page)

  await page.getByRole('tab', { name: 'Import', exact: true }).click()
  await page.locator('.ribbon').getByRole('button', { name: 'SfM Project', exact: true }).click()
  const source = page.getByRole('dialog', { name: 'Import SfM Project' })
  await source.getByRole('button', { name: 'Metashape', exact: true }).click()
  const chooser = page.waitForEvent('filechooser')
  await source.getByRole('button', { name: /Cameras or markers XML/ }).click()
  await (await chooser).setFiles(METASHAPE)

  const dialog = page.getByRole('dialog', { name: 'Import from Metashape' })
  await expect(dialog).toContainText('of 42 cameras aligned')
  await expect(dialog).toContainText('5 photos of this project in EPSG:32617')
  await expect(dialog).toContainText('3 points')
  // Metashape ran on the full 2400 px photos, the project holds 1200 px copies.
  await expect(dialog).toContainText('made for 2,400 × 1,800 photos, scaled to these 1,200 × 900')
  // The bar between two cameras names photos this project does not hold.
  await expect(dialog).toContainText('Scale bars — 2 bars, 1 as checks')
  await dialog.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  // The dialog closes as the import starts; the scale bars land last, after the
  // calibration, poses and GCPs (useImportRouting onMetashapeImport).
  await expect
    .poll(() =>
      page.evaluate(async () =>
        (await import('/src/stores/useScaleBarsStore.js')).useScaleBarsStore().bars.some((b) => b.name === 'check B'),
      ),
    )
    .toBe(true)

  const got = await page.evaluate(async () => {
    const { usePosesStore } = await import('/src/stores/usePosesStore.js')
    const { useGcpsStore } = await import('/src/stores/useGcpsStore.js')
    const { useSensorsStore } = await import('/src/stores/useSensorsStore.js')
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const images = useImagesStore().images
    const sensors = useSensorsStore().sensors
    const poses = usePosesStore().poses
    const gcps = useGcpsStore().gcps.filter((g) => /^GCP/.test(g.name))
    return {
      poses: poses.length,
      imported: poses.filter((p) => p.source === 'imported' && Number.isFinite(p.kappa)).map((p) => p.imageName),
      // The photos' own camera group takes the calibration (Import ▸ Calibration's rule).
      sensor: sensors.find((x) => x.id === images[0].sensorId),
      groups: new Set(images.map((im) => im.sensorId)).size,
      gcps: gcps.map((g) => [g.name, g.role, g.observations.filter((o) => o.imageId != null).length]),
      bars: (await import('/src/stores/useScaleBarsStore.js')).useScaleBarsStore().bars.map((b) => {
        const name = (e) => useGcpsStore().gcps.find((g) => g.id === e.id)?.name
        return [b.name, name(b.a), name(b.b), b.knownDistanceM, b.accuracyM, b.enabled]
      }),
    }
  })
  // Each photo keeps one pose: Metashape's replaces the one from EXIF.
  expect(got.poses).toBe(5)
  expect(got.imported.sort()).toEqual(['DSC00292.JPG', 'DSC00298.JPG', 'DSC00306.JPG', 'DSC00308.JPG', 'DSC00309.JPG'])
  expect(got.sensor).toMatchObject({ width: 1200, height: 900, distortionModel: 'brown' })
  expect(got.sensor.focal).toBeCloseTo(1776.91 / 2, 2)
  expect(got.groups).toBe(1)
  expect(got.gcps.map(([n, r]) => [n, r])).toEqual([
    ['GCP1', 'control'],
    ['GCP2', 'control'],
    ['GCP3', 'check'],
  ])
  expect(got.bars.slice(-2)).toEqual([
    ['tape A', 'GCP1', 'GCP2', 12.345, 0.002, true],
    ['check B', 'GCP2', 'GCP3', 20.5, 0.005, false],
  ])
  expect(errors).toEqual([])
})

test('exports the cameras, calibration and markers for Metashape', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openFixture(page)

  await page.getByRole('tab', { name: 'Export', exact: true }).click()
  await page.locator('.ribbon').getByRole('button', { name: 'SfM Project' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export SfM Project' })
  await dialog.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="metashape"]').click()
  const download = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const file = await (await download).path()
  const xml = readFileSync(file, 'utf8')

  // The cameras as WebSfM's own pose export places them, in the project CRS.
  const expected = await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const { similarityForExport } = await import('/src/core/products/exportFrame.js')
    const { estimatedPose, opkAtCameraGrid } = await import('/src/core/sfm/cameraEstimated.js')
    const { transform, ensureProjection } = await import('/src/core/crs.js')
    const recon = useReconstructionStore()
    const { sim, crs } = similarityForExport(await recon.effectiveFrameSpec())
    await ensureProjection(crs)
    // As Export ▸ Camera Poses writes them (exports/tabular.js): against grid north at each camera.
    const place = (x, y) => {
      const [lon, lat] = transform([x, y], crs, 'EPSG:4326')
      const [x1, y1] = transform([lon, lat], 'EPSG:4326', crs)
      const [x2, y2] = transform([lon, lat + 1e-5], 'EPSG:4326', crs)
      return { lon, lat, gamma: -Math.atan2(x2 - x1, y2 - y1) }
    }
    const origin = sim.local ? place(sim.local.e0, sim.local.n0) : null
    const cams = recon.mainSparseCloud.cameras
    return {
      crs,
      local: !!sim.local,
      poses: useImagesStore().images.map((im) => {
        const p = estimatedPose(cams.get(im.uuid), sim)
        return { name: im.name, ...(origin ? opkAtCameraGrid(p, place(p.x, p.y), origin) : p) }
      }),
    }
  })
  expect(expected.crs).toBe('EPSG:32617')
  expect(expected.local).toBe(true)
  const chunk = readMetashapeXml(xml).chunks[0]
  expect(chunk.crs.epsg).toBe('EPSG:4326')
  expect(chunk.markers.map((m) => [m.label, m.locations.length])).toEqual([
    ['Bar end A', 4],
    ['Bar end B', 4],
  ])
  const utm = '+proj=utm +zone=17 +datum=WGS84 +units=m +no_defs'
  const toUtm = proj4('+proj=longlat +datum=WGS84 +no_defs', utm)
  const back = metashapeChunkToImport(chunk, {
    ellipsoid: ellipsoidOf(utm),
    toTarget: (lon, lat) => toUtm.forward([lon, lat]),
    fromChunk: (x, y) => toUtm.forward([x, y]),
  })
  // The project's scale bar between its two markers goes along.
  const bars = await page.evaluate(async () => {
    const { useScaleBarsStore } = await import('/src/stores/useScaleBarsStore.js')
    return useScaleBarsStore().bars.map((b) => [b.name, b.knownDistanceM])
  })
  expect(bars.length).toBeGreaterThan(0)
  expect(back.scaleBars.map((b) => [b.name, b.distanceM, b.a.name, b.b.name])).toEqual(
    bars.map(([n, d]) => [n, d, 'Bar end A', 'Bar end B']),
  )
  expect(back.poses).toHaveLength(5)
  for (const p of back.poses) {
    const q = expected.poses.find((e) => e.name.startsWith(p.imageName))
    expect(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)).toBeLessThan(1e-4)
    for (const k of ['omega', 'phi', 'kappa']) expect(Math.abs(p[k] - q[k])).toBeLessThan(1e-5)
  }
  expect(errors).toEqual([])
})

// A whole project (.psz): its tie points become keypoints and matches, its aligned
// cameras and tie points a sparse model, its mesh a mesh (core/io/metashapeProject.js).
// tests/fixtures/metashape/aukerman-tiepoints.psz is six photos, three aligned; the
// project here holds stand-ins of the same names and size, which is all the import reads.
test('imports the tie points, sparse model and mesh of a Metashape project', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await page.evaluate(async () => {
    const files = await Promise.all(
      ['DSC00290', 'DSC00291', 'DSC00292', 'DSC00293', 'DSC00294', 'DSC00295'].map(async (n) => {
        const canvas = new OffscreenCanvas(2400, 1800)
        canvas.getContext('2d').fillRect(0, 0, 10, 10)
        return new File([await canvas.convertToBlob({ type: 'image/jpeg' })], `${n}.JPG`, { type: 'image/jpeg' })
      }),
    )
    await (await import('/src/stores/useImagesStore.js')).useImagesStore().addImages(files)
  })
  await expect
    .poll(() =>
      page.evaluate(
        async () =>
          (await import('/src/stores/useImagesStore.js')).useImagesStore().images.filter((i) => i.meta?.width === 2400)
            .length,
      ),
    )
    .toBe(6)

  await page.getByRole('tab', { name: 'Import', exact: true }).click()
  await page.locator('.ribbon').getByRole('button', { name: 'SfM Project', exact: true }).click()
  const source = page.getByRole('dialog', { name: 'Import SfM Project' })
  await source.getByRole('button', { name: 'Metashape', exact: true }).click()
  const chooser = page.waitForEvent('filechooser')
  await source.getByRole('button', { name: /Project file/ }).click()
  await (
    await chooser
  ).setFiles(fileURLToPath(new URL('../fixtures/metashape/aukerman-tiepoints.psz', import.meta.url)))

  const dialog = page.getByRole('dialog', { name: 'Import from Metashape' })
  await expect(dialog).toContainText('Metashape project')
  await expect(dialog).toContainText('the tie points of 6 photos, 10 pairs')
  await expect(dialog).toContainText('3 aligned cameras, 169 tie points')
  await expect(dialog).toContainText('535 triangles')
  await expect(dialog).toContainText('Not read: the dense cloud')
  await dialog.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  await expect
    .poll(() =>
      page.evaluate(async () => {
        const recon = (await import('/src/stores/useReconstructionStore.js')).useReconstructionStore()
        return recon.clouds.map((c) => `${c.kind} ${c.kind === 'sparse' ? c.cameras.size : c.count}`).sort()
      }),
    )
    .toEqual(['mesh 535', 'sparse 3'])
  const got = await page.evaluate(async () => {
    const images = (await import('/src/stores/useImagesStore.js')).useImagesStore().images
    const matches = (await import('/src/stores/useMatchesStore.js')).useMatchesStore()
    const sparse = (await import('/src/stores/useReconstructionStore.js')).useReconstructionStore().mainSparseCloud
    return {
      keypoints: images.map((i) => i.kpCount),
      pairs: matches.matchStore.size,
      matches: [...matches.matchStore.values()].reduce((n, e) => n + e.inlierCount, 0),
      points: sparse.points.length,
    }
  })
  expect(got.keypoints).toEqual([131, 176, 150, 175, 103, 23])
  expect(got.pairs).toBe(10)
  expect(got.matches).toBe(416)
  expect(got.points).toBe(169)
  expect(errors).toEqual([])
})
