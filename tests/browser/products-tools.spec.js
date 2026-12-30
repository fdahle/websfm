// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFile } from 'node:fs/promises'

// Tools ▸ Products ▾ (contours, terrain derivatives, polygon clip), the remaining
// Point Cloud ▾ tools (Transform, ICP) and Measure ▾ ▸ Section, against the full app.
// Every product tool ends as a download; its contents are checked, not just its name.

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

// Choose the <option> whose text contains `part` (labels carry locale-formatted counts).
async function selectByText(select, part) {
  const opts = await select.locator('option').allTextContents()
  await select.selectOption({ label: opts.find((o) => o.includes(part)) })
}

async function download(page, click) {
  const pending = page.waitForEvent('download')
  await click()
  const d = await pending
  return { name: d.suggestedFilename(), bytes: await readFile(await d.path()) }
}

// With two DEMs (a surface and a bare-earth one), Contours traces the one picked under
// Source, not always the main one.
test('Contours traces the DEM picked under Source', async ({ page }) => {
  await createProject(page)
  await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const recon = useReconstructionStore()
    const W = 60
    const grid = (f, name) => {
      const data = new Float32Array(W * W)
      for (let r = 0; r < W; r++) for (let c = 0; c < W; c++) data[r * W + c] = f(c, r)
      return {
        width: W,
        height: W,
        gsd: 1,
        originX: 0,
        originY: W,
        data,
        mask: new Uint8Array(W * W).fill(1),
        zMin: Math.min(...data),
        zMax: Math.max(...data),
        unit: 'm',
        crs: 'local',
        name,
      }
    }
    // The main DEM: a cone below 30 m. The other: a slope from 0 to 59 m along X.
    recon.dem = grid((c, r) => 30 - Math.hypot(c - 29.5, r - 29.5), 'DSM')
    recon.rasterProducts = [...recon.rasterProducts, { ...grid((c) => c, 'DTM'), kind: 'dem', id: 'dem-dtm' }]
  })
  await openTool(page, 'Products', /Contours/)
  const ct = page.getByRole('dialog', { name: 'Contour Lines' })
  await selectByText(ct.getByLabel('DEM', { exact: true }), 'DTM')
  await ct.getByLabel('Interval').fill('10')
  const geo = await download(page, () => ct.getByRole('button', { name: 'Create contours', exact: true }).click())
  const levels = [...new Set(JSON.parse(geo.bytes.toString('utf8')).features.map((f) => f.properties.elevation))]
  // The slope's levels, 10 to 50 m; the cone never reaches 40 m.
  expect(levels.sort((a, b) => a - b)).toEqual([10, 20, 30, 40, 50])
})

test('Products ▾ exports contours, terrain derivatives and a polygon clip of the DEM', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createProject(page)
  // A 60×60 cone DEM (height = 30 − distance from the centre), local frame.
  await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const { useMeasurementsStore } = await import('/src/stores/useMeasurementsStore.js')
    const W = 60,
      data = new Float32Array(W * W),
      mask = new Uint8Array(W * W).fill(1)
    for (let r = 0; r < W; r++) for (let c = 0; c < W; c++) data[r * W + c] = 30 - Math.hypot(c - 29.5, r - 29.5)
    useReconstructionStore().dem = {
      width: W,
      height: W,
      gsd: 1,
      originX: 0,
      originY: W,
      data,
      mask,
      zMin: Math.min(...data),
      zMax: 30,
      unit: 'm',
      crs: 'local',
      name: 'DEM',
    }
    useMeasurementsStore().records.push({
      id: 'area-1',
      name: 'Square',
      kind: 'area',
      source: 'product:dem',
      vertices: [],
      world: [
        { x: 10, y: 10 },
        { x: 30, y: 10 },
        { x: 30, y: 30 },
        { x: 10, y: 30 },
      ],
    })
  })

  await openTool(page, 'Products', /Contours/)
  const ct = page.getByRole('dialog', { name: 'Contour Lines' })
  await ct.getByLabel('Interval').fill('5')
  // A local-frame DEM has no place on the map's layers: its contours are downloaded.
  await expect(ct.getByLabel('Download')).toHaveValue('geojson')
  const geo = await download(page, () => ct.getByRole('button', { name: 'Create contours', exact: true }).click())
  expect(geo.name).toMatch(/contours\.geojson$/)
  const fc = JSON.parse(geo.bytes.toString('utf8'))
  expect(fc.type).toBe('FeatureCollection')
  // A cone gives one closed ring per level (5, 10, 15, 20, 25 at least partly).
  expect(new Set(fc.features.map((f) => f.properties.elevation)).size).toBeGreaterThanOrEqual(4)

  await openTool(page, 'Products', /Slope, aspect, hillshade/)
  const tr = page.getByRole('dialog', { name: 'Slope, Aspect, Hillshade' })
  // A typed File name names every raster, each with its own suffix.
  const nameField = tr.getByLabel('File name')
  await expect(nameField).toHaveAttribute('placeholder', /-dem$/)
  await nameField.fill('Gletscher Süd')
  const names = []
  page.on('download', (d) => names.push(d.suggestedFilename()))
  const slope = await download(page, () => tr.getByRole('button', { name: 'Export', exact: true }).click())
  expect(slope.name).toBe('Gletscher_Süd-slope.tif')
  await expect.poll(() => names).toContain('Gletscher_Süd-hillshade.tif')
  expect(slope.bytes.subarray(0, 2).toString('latin1')).toBe('II') // little-endian TIFF

  await openTool(page, 'Products', /Clip to polygon/)
  const clip = page.getByRole('dialog', { name: 'Clip to Polygon' })
  await expect(clip.getByLabel('Measurement', { exact: true })).toHaveValue('area-1')
  const tif = await download(page, () => clip.getByRole('button', { name: 'Export clipped', exact: true }).click())
  expect(tif.name).toMatch(/dem-clipped\.tif$/)
  // The 20×20 square → a 20×20 raster: TIFF ImageWidth (tag 256) is LONG 20.
  const view = new DataView(tif.bytes.buffer, tif.bytes.byteOffset, tif.bytes.byteLength)
  const ifd = view.getUint32(4, true)
  const n = view.getUint16(ifd, true)
  const tags = Object.fromEntries(
    Array.from({ length: n }, (_, i) => {
      const e = ifd + 2 + i * 12
      return [view.getUint16(e, true), view.getUint32(e + 8, true)]
    }),
  )
  expect(tags[256]).toBe(20)
  expect(tags[257]).toBe(20)
  expect(errors).toEqual([])
})

test('contours of a georeferenced DEM go on the map as a line layer', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createProject(page)
  await page.evaluate(async () => {
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const projects = useProjectsStore()
    await projects.setProjectCrs(projects.currentProjectId, 'EPSG:32632')
    const W = 60,
      data = new Float32Array(W * W),
      mask = new Uint8Array(W * W).fill(1)
    for (let r = 0; r < W; r++) for (let c = 0; c < W; c++) data[r * W + c] = 30 - Math.hypot(c - 29.5, r - 29.5)
    useReconstructionStore().dem = {
      width: W,
      height: W,
      gsd: 1,
      originX: 500000,
      originY: 5000060,
      data,
      mask,
      zMin: Math.min(...data),
      zMax: 30,
      unit: 'm',
      crs: 'EPSG:32632',
      name: 'DEM',
    }
  })

  await openTool(page, 'Products', /Contours/)
  const ct = page.getByRole('dialog', { name: 'Contour Lines' })
  await ct.getByLabel('Interval').fill('5')
  await expect(ct.getByLabel('Download')).toHaveValue('none')
  let downloaded = false
  page.on('download', () => (downloaded = true))
  await ct.getByRole('button', { name: 'Create contours', exact: true }).click()
  await expect(page.getByText('Contours added to the map')).toBeVisible()

  // One line layer, in the project CRS, with heavier index contours (every 5th level).
  const layer = await page.evaluate(async () => {
    const { useFootprintsStore } = await import('/src/stores/useFootprintsStore.js')
    const set = useFootprintsStore().sets[0]
    const xs = set.footprints.flatMap((f) => f.lines[0].map((c) => c[0]))
    return {
      name: set.name,
      kind: set.kind,
      levels: [...new Set(set.footprints.map((f) => f.level))].sort((a, b) => a - b),
      index: set.footprints.filter((f) => f.index).map((f) => f.level),
      minX: Math.min(...xs),
      // A layer of its own, not part of the footprint overlay.
      onMap: set.visible !== false && useFootprintsStore().footprintPolygons.length === 0,
    }
  })
  expect(layer.name).toBe('Contours 5 m')
  expect(layer.kind).toBe('lines')
  // The cone runs from 30 m down to −11.7 m in its corners; there the −10 and −5 m lines
  // are corner arcs under 20 cells long, which the default minimum length drops.
  expect(layer.levels).toEqual([0, 5, 10, 15, 20, 25])
  expect([...new Set(layer.index)].sort((a, b) => a - b)).toEqual([0, 25])
  expect(layer.minX).toBeGreaterThan(500000)
  expect(layer.onMap).toBe(true)
  expect(downloaded).toBe(false)

  // The row in Products: a map checkbox, and a GeoJSON download of the lines. The toast
  // shows before the step has ended, and the row's actions wait for it (useRunLock.js).
  await expect(page.locator('#progress-title')).toHaveCount(0)
  await page.locator('.section-hd', { hasText: 'Products' }).click()
  await expect(page.getByRole('checkbox', { name: "Add Contours 5 m to the map's layers" })).toBeChecked()
  await page.locator('.item-name', { hasText: 'Contours 5 m' }).click({ button: 'right' })
  await page.locator('.ctx-menu').getByRole('button', { name: 'Download…' }).click()
  const vecDialog = page.getByRole('dialog', { name: 'Export Vector Layer' })
  await expect(vecDialog).toContainText('Exporting Contours 5 m')
  const geo = await download(page, () => vecDialog.getByRole('button', { name: 'Export', exact: true }).click())
  const fc = JSON.parse(geo.bytes.toString('utf8'))
  expect(fc.features[0].geometry.type).toBe('LineString')
  expect(new Set(fc.features.map((f) => f.properties.elevation)).size).toBe(6)
  expect(errors).toEqual([])
})

test('Point Cloud ▾ transforms and ICP-aligns a cloud, and Measure ▾ sections it', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createProject(page)
  // A wavy 40×40 surface with normals (the ICP reference), imported.
  await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const N = 40,
      pos = new Float64Array(N * N * 3),
      nrm = new Float32Array(N * N * 3)
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const k = (j * N + i) * 3,
          x = i * 0.5,
          y = j * 0.5
        pos[k] = x
        pos[k + 1] = y
        pos[k + 2] = Math.sin(x / 2) * Math.cos(y / 3)
        const gx = 0.5 * Math.cos(x / 2) * Math.cos(y / 3),
          gy = (-Math.sin(x / 2) * Math.sin(y / 3)) / 3
        const l = Math.hypot(gx, gy, 1)
        nrm[k] = -gx / l
        nrm[k + 1] = -gy / l
        nrm[k + 2] = 1 / l
      }
    useReconstructionStore().importCloud(
      { count: N * N, pos, nrm, col: new Uint8Array(N * N * 3).fill(150) },
      'surface.ply',
    )
  })
  const clouds = () =>
    page.evaluate(async () => {
      const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
      return useReconstructionStore().clouds.map((c) => ({
        name: c.name,
        count: c.count,
        first: [...c.pos.subarray(0, 3)],
      }))
    })

  // Transform: move by (0.3, −0.2, 0.1).
  await openTool(page, /Point\s*Cloud/, /Transform/)
  const tf = page.getByRole('dialog', { name: 'Transform Cloud' })
  await tf.getByLabel('Move X').fill('0.3')
  await tf.getByLabel('Move Y').fill('-0.2')
  await tf.getByLabel('Move Z').fill('0.1')
  await tf.getByRole('button', { name: 'Transform', exact: true }).click()
  await expect
    .poll(async () => (await clouds()).find((c) => c.name.endsWith('(transformed)'))?.first[0])
    .toBeCloseTo(0.3, 9)

  // ICP brings the moved copy back onto the original.
  await openTool(page, /Point\s*Cloud/, /Align to reference/)
  const icp = page.getByRole('dialog', { name: 'Align to Reference (ICP)' })
  await selectByText(icp.getByLabel('Move', { exact: true }), '(transformed)')
  await selectByText(icp.getByLabel('Onto', { exact: true }), 'Imported (surface.ply)')
  await icp.getByLabel('Search radius').fill('2')
  await icp.getByRole('button', { name: 'Align', exact: true }).click()
  await expect
    .poll(async () => (await clouds()).find((c) => c.name.endsWith('(aligned)'))?.first ?? null)
    .not.toBeNull()
  const back = (await clouds()).find((c) => c.name.endsWith('(aligned)')).first
  expect(back[0]).toBeCloseTo(0, 2)
  expect(back[1]).toBeCloseTo(0, 2)
  expect(back[2]).toBeCloseTo(0, 2)

  // Section across the middle: a slice cloud plus a CSV profile.
  await openTool(page, 'Measure', /Section/)
  const sec = page.getByRole('dialog', { name: 'Cloud Section' })
  await selectByText(sec.getByLabel('Cloud', { exact: true }), 'Imported (surface.ply) —')
  const csv = await download(page, () => sec.getByRole('button', { name: 'Cut section', exact: true }).click())
  expect(csv.name).toMatch(/section\.csv$/)
  const rows = csv.bytes.toString('utf8').trim().split('\n')
  expect(rows[0]).toBe('station,z,offset,x,y')
  expect(rows.length).toBeGreaterThan(20)
  expect(errors).toEqual([])
})

// The same tools as workflow stages, typed in the console: Section across the middle with
// a CSV profile, and Classify Points on an imported cloud (its own z up, in metres).
test('run section and run classify work on an imported cloud', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createProject(page)
  await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    // Flat ground 60 × 40 m at 0.5 m, with a 6 × 6 m box 4 m high in the middle.
    const pts = []
    for (let y = 0; y <= 40; y += 0.5)
      for (let x = 0; x <= 60; x += 0.5) pts.push([x, y, Math.abs(x - 30) <= 3 && Math.abs(y - 20) <= 3 ? 4 : 0])
    const pos = new Float64Array(pts.flat())
    useReconstructionStore().importCloud(
      { count: pts.length, pos, col: new Uint8Array(pts.length * 3).fill(120) },
      'ground.ply',
    )
  })
  await page.locator('body').click({ position: { x: 5, y: 300 } })
  await page.keyboard.press('Control+k')
  const prompt = page.locator('.prompt-input')
  await expect(prompt).toBeFocused()
  const log = page.locator('.console-body')
  const csv = await download(page, async () => {
    await prompt.fill('run section download=csv')
    await prompt.press('Enter')
  })
  const rows = csv.bytes.toString('utf8').trim().split('\n')
  expect(rows[0]).toBe('station,z,offset,x,y')
  // Across the middle along the longer (x) side: y ≈ 20, through the box.
  const ys = rows.slice(1).map((r) => Number(r.split(',')[4]))
  expect(Math.min(...ys)).toBeGreaterThan(18.5)
  expect(Math.max(...ys)).toBeLessThan(21.5)
  expect(rows.slice(1).some((r) => Number(r.split(',')[1]) === 4)).toBe(true)
  await expect(log).toContainText('Workflow complete')

  await prompt.fill('run classify extent=all')
  await prompt.press('Enter')
  const classes = async () =>
    page.evaluate(async () => {
      const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
      const c = useReconstructionStore().clouds.find((x) => /\((classified|ground)\)$/.test(x.name ?? ''))
      const k = c?.attributes?.classification
      return k ? { name: c.name, ground: k.filter((v) => v === 2).length, n: k.length } : null
    })
  await expect.poll(classes, { timeout: 60_000 }).not.toBeNull()
  const got = await classes()
  // The section ran beside the chain: Classify worked on the imported cloud, not the slice.
  expect(got.name).toBe('Imported (ground.ply) (classified)')
  expect(got.ground / got.n).toBeGreaterThan(0.9)
  expect(errors).toEqual([])
})

// The exported Quality Report embeds the main DEM's preview (scaled down to a JPEG data
// URL on the page) and lists the DEM under Runs.
test('the exported Quality Report shows the DEM preview and the run strip', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createProject(page)
  const reports = await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const { useQualityReport } = await import('/src/composables/useQualityReport.js')
    const canvas = new OffscreenCanvas(1600, 800)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#3a7'
    ctx.fillRect(0, 0, 800, 800)
    const previewBlob = await canvas.convertToBlob({ type: 'image/png' })
    const W = 4
    useReconstructionStore().dem = {
      width: W,
      height: W,
      gsd: 0.05,
      originX: 0,
      originY: 0,
      data: new Float32Array(W * W),
      mask: new Uint8Array(W * W).fill(1),
      zMin: 0,
      zMax: 0,
      unit: 'm',
      crs: 'local',
      name: 'Main DEM',
      createdAt: 1,
      previewBlob,
    }
    const { loadLanguage } = await import('/src/core/i18n/index.js')
    await loadLanguage('de')
    const report = useQualityReport()
    return [await report.buildExportReport('Report test'), await report.buildExportReport('Report test', 'de')]
  })
  const [html, de] = reports
  const img = html.match(/<img src="(data:image\/jpeg;base64,[^"]+)" alt="DEM &quot;Main DEM&quot;"/)
  expect(img).not.toBeNull()
  // Scaled to at most 900 px a side, so a few KB here, never the full preview.
  expect(img[1].length).toBeLessThan(200_000)
  const size = await page.evaluate(async (src) => {
    const bmp = await createImageBitmap(await (await fetch(src)).blob())
    return [bmp.width, bmp.height]
  }, img[1])
  expect(size).toEqual([900, 450])
  expect(html).toContain('<h2>Runs</h2>')
  expect(html).toContain('size=4×4 px · gsd=0.05')
  expect(html).not.toMatch(/<script/i)
  // The same report in German (Report language beside Export): its own words, numbers
  // with a decimal comma; the recorded settings as they are.
  expect(de).toContain('<html lang="de">')
  expect(de).toContain('Report test — Qualitätsbericht')
  expect(de).toContain('<h2>Läufe</h2>')
  expect(de).toContain('alt="DEM „Main DEM“"')
  expect(de).toContain('size=4×4 px · gsd=0,05')
  expect(de).not.toContain('<h2>Runs</h2>')
  expect(errors).toEqual([])
})

// Unknown DEM datum: compared as is. An ellipsoidal DEM (control in ellipsoidal
// heights): the EGM2008 reference is converted to it, moving ΔZ by −N there.
for (const demDatum of [null, 'ellipsoidal'])
  test(`Evaluate ▸ DEM vs Reference compares the DEM with a reference DEM in another CRS${demDatum ? `, converting to the DEM's ${demDatum} heights` : ''}`, async ({
    page,
  }) => {
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await createProject(page)
    // A tilted-plane DEM in UTM 33N, and the same plane 0.5 m lower as a reference
    // DEM in EPSG:4326 covering only the DEM's western half — the comparison must
    // reproject every query into degrees and find a +0.5 m bias over ~50 % overlap.
    await page.evaluate(async (demDatum) => {
      const { ensureProjection, transform } = await import('/src/core/crs.js')
      const { createFlatRasterSource } = await import('/src/core/io/rasterSource.js')
      const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
      const { useExternalStore } = await import('/src/stores/useExternalStore.js')
      await ensureProjection('EPSG:32633')
      const plane = (x, y) => 100 + 0.2 * (x - 500000) - 0.1 * (y - 4600000)
      const W = 60,
        X0 = 500000,
        Y0 = 4600060
      const data = new Float32Array(W * W),
        mask = new Uint8Array(W * W).fill(1)
      for (let r = 0; r < W; r++) for (let c = 0; c < W; c++) data[r * W + c] = plane(X0 + c + 0.5, Y0 - r - 0.5)
      useReconstructionStore().dem = {
        width: W,
        height: W,
        gsd: 1,
        originX: X0,
        originY: Y0,
        data,
        mask,
        zMin: Math.min(...data),
        zMax: Math.max(...data),
        unit: 'm',
        crs: 'EPSG:32633',
        name: 'DEM',
        createdAt: 1,
        ...(demDatum ? { verticalDatum: demDatum } : {}),
      }

      const [lon0, lat0] = transform([X0 - 10, Y0 - W - 10], 'EPSG:32633', 'EPSG:4326')
      const [lon1, lat1] = transform([X0 + 30, Y0 + 10], 'EPSG:32633', 'EPSG:4326')
      const N = 80,
        sx = (lon1 - lon0) / N,
        sy = (lat1 - lat0) / N
      const ref = new Float32Array(N * N)
      for (let r = 0; r < N; r++)
        for (let c = 0; c < N; c++) {
          const [x, y] = transform([lon0 + (c + 0.5) * sx, lat1 - (r + 0.5) * sy], 'EPSG:4326', 'EPSG:32633')
          ref[r * N + c] = plane(x, y) - 0.5
        }
      const meta = {
        id: 'ext-ref',
        name: 'Reference',
        kind: 'dem',
        width: N,
        height: N,
        bands: 1,
        crs: 'EPSG:4326',
        geoTransform: { originX: lon0, originY: lat1, scaleX: sx, scaleY: -sy },
        nodata: null,
        verticalDatum: 'geoid:EGM2008',
        verticalAccuracy: 0.2,
      }
      const external = useExternalStore()
      external.rasters.push(meta)
      external.sources = new Map([[meta.id, createFlatRasterSource(meta, ref)]])
    }, demDatum)

    await page.getByRole('tab', { name: 'Evaluate', exact: true }).click()
    await page
      .locator('.ribbon')
      .getByRole('button', { name: /DEM vs\s*Reference/ })
      .click()
    const report = page.getByRole('dialog', { name: 'Quality Report', exact: true })
    // By the exact label: "NMAD" must not also find "NMAD after shift".
    const tile = (label) =>
      report
        .locator('.tile')
        .filter({ has: page.locator('.tile-label').getByText(label, { exact: true }) })
        .locator('.tile-value')
    if (!demDatum) {
      await expect(tile('Median ΔZ')).toContainText('+0.500')
    } else {
      // h = H + N, N(EGM2008) ≈ 44.9 m near 41.5° N 15° E: the reference rises by N.
      const meta = report.locator('.ref-meta')
      await expect(meta).toContainText('converted to ellipsoidal')
      const shift = parseFloat((await meta.textContent()).match(/\(([+−-][\d.]+)/)[1].replace('−', '-'))
      expect(shift).toBeGreaterThan(40)
      expect(shift).toBeLessThan(50)
      const median = parseFloat((await tile('Median ΔZ').textContent()).replace('−', '-'))
      expect(median).toBeCloseTo(0.5 - shift, 1)
    }
    await expect(tile('NMAD')).toContainText('0.0')
    const overlap = parseFloat(await tile('Overlap').textContent())
    expect(overlap).toBeGreaterThan(40)
    expect(overlap).toBeLessThan(60)
    await expect(report.getByRole('img', { name: /DEM minus reference/ })).toBeVisible()
    await expect(report.locator('.warn-box')).toHaveCount(0)
    expect(errors).toEqual([])
  })
