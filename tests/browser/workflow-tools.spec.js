// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
const harness = '/tests/browser/workflow-tools.html'
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => console.error('PAGE ERROR', error.message))
})

test('ruler, area, profile and volume measure in the recorded product frame', async ({ page }) => {
  await page.goto(harness)
  await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 100
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#888'
    ctx.fillRect(0, 0, 100, 100)
    window.workflowTools.recon.dem = {
      width: 100,
      height: 100,
      originX: 0,
      originY: 100,
      gsd: 1,
      unit: 'm',
      crs: 'local',
      data: new Float32Array(10000).fill(42),
      previewDataUrl: canvas.toDataURL(),
    }
  })
  const tool = (t) => page.getByRole('button', { name: `measure-${t}`, exact: true }).click()
  const result = page.getByRole('region', { name: 'Measurement result' })
  const headline = result.locator('.mp-value')
  const viewport = page.locator('.viewport'),
    box = await viewport.boundingBox()
  const at = (x, y) => viewport.click({ position: { x: box.width / 2 + x, y: box.height / 2 + y } })
  await tool('length')
  await expect(page.getByRole('toolbar', { name: 'Ruler measurement' })).toBeVisible()
  await at(-20, 0)
  await at(20, 0)
  await expect(headline).toHaveText('40.00 m')
  await result.getByRole('textbox', { name: 'Measurement name' }).fill('Courtyard')
  await result.getByRole('button', { name: 'Save measurement', exact: true }).click()
  await tool('area')
  for (const [x, y] of [
    [-20, -20],
    [20, -20],
    [20, 20],
    [-20, 20],
  ])
    await at(x, y)
  await expect(headline).toHaveText('1,600.00 m²')
  await expect(result.getByText('160.00 m', { exact: true })).toBeVisible() // perimeter
  await tool('profile')
  for (const x of [-20, 20]) await at(x, 0)
  await expect(result.getByText('42.00 – 42.00 m', { exact: true })).toBeVisible()
  const downloadPromise = page.waitForEvent('download')
  await result.getByRole('button', { name: 'Export profile CSV' }).click()
  expect((await downloadPromise).suggestedFilename()).toBe('elevation-profile.csv')
  // Volume over the flat 42 m DEM: zero against the vertex plane, 2 m × covered
  // cells against a custom 40 m base, with full coverage reported.
  await tool('volume')
  for (const [x, y] of [
    [-20, -20],
    [20, -20],
    [20, 20],
    [-20, 20],
  ])
    await at(x, y)
  await expect(headline).toHaveText('0 m³')
  await expect(result.getByText(/^100\.0% of 1,?600 cells$/)).toBeVisible()
  await page.getByRole('combobox', { name: 'Volume base surface' }).selectOption('custom')
  await page.getByRole('spinbutton', { name: 'Base height' }).fill('40')
  await expect(headline).toHaveText('3,200 m³')
  await result.getByRole('textbox', { name: 'Measurement name' }).fill('Stockpile')
  await result.getByRole('button', { name: 'Save measurement', exact: true }).click()
  // Esc clears the drawing, a second Esc leaves the tool.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('toolbar', { name: 'Volume measurement' })).toBeVisible()
  await at(0, 0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('toolbar', { name: 'Volume measurement' })).toHaveCount(0)
  await page.evaluate(async () => {
    const { projects, measurements } = window.workflowTools
    projects.currentProjectId = 'measurement-browser'
    projects.persistenceAvailable = true
    await measurements.save()
    measurements.clear()
    await measurements.restore({ projectId: projects.currentProjectId })
  })
  await tool('saved')
  const list = page.getByRole('complementary', { name: 'Saved measurements' })
  await list.getByRole('button', { name: /Stockpile/ }).click()
  await expect(headline).toHaveText('3,200 m³')
  await list.getByRole('button', { name: /Courtyard/ }).click()
  await expect(headline).toHaveText('40.00 m')
  await page.evaluate(() => {
    window.workflowTools.recon.dem = { ...window.workflowTools.recon.dem, createdAt: 2 }
  })
  // A rebuild resets the tool but leaves the saved list open, now flagging staleness.
  await list.getByRole('button', { name: /Courtyard.*stale/ }).click()
  await expect(result.getByText('Source raster or coordinate frame changed.', { exact: false })).toBeVisible()
  await expect(headline).toHaveText('40.00 m')
})

test('raw uint16 GeoTIFF windows survive styling and cached restyles avoid band decoding', async ({ page }) => {
  await page.goto(harness)
  const result = await page.evaluate(async () => {
    const { writeGeoTiff, geoKeysForEpsg } = await import('/src/core/products/geotiff.js')
    const { readRasterWindow, restyleRasterPreview } = await import('/src/workers/computeClient.js')
    const data = new Uint16Array(64 * 64)
    for (let i = 0; i < data.length; i++) data[i] = 1000 + i
    const bytes = writeGeoTiff({
      width: 64,
      height: 64,
      samples: [{ bits: 16, format: 1 }],
      photometric: 1,
      data: new Uint8Array(data.buffer),
      pixelScale: [2, 2, 0],
      tiepoint: [0, 0, 0, 100, 200, 0],
      geoKeys: geoKeysForEpsg(3031, false),
    })
    const file = new File([bytes], 'reference.tif')
    const source = await window.workflowTools.external.importRaster(file, { forceKind: 'ortho' })
    const a = await readRasterWindow(file, { rect: { col: 2, row: 3, width: 2, height: 2 }, maxDim: 100 })
    const first = await restyleRasterPreview(file, 'test', { mode: 'gray', gamma: 1 }, { cacheKey: 'browser-test' })
    const second = await restyleRasterPreview(file, 'test', { mode: 'gray', gamma: 2 }, { cacheKey: 'browser-test' })
    const b = await window.workflowTools.external.readRasterWindow(source.id, {
      rect: { col: 2, row: 3, width: 2, height: 2 },
      maxDim: 100,
    })
    return {
      before: [...a.channels[0]],
      after: [...b.channels[0]],
      changed: first.previewDataUrl !== second.previewDataUrl,
      crs: source.crs,
      decoded: [first.decodedBands, second.decodedBands],
    }
  })
  expect(result).toEqual({
    before: [1194, 1195, 1258, 1259],
    after: [1194, 1195, 1258, 1259],
    changed: true,
    crs: 'EPSG:3031',
    decoded: [1, 0],
  })
})

test('sparse gradual selection refines through real WASM and marks derived products outdated', async ({ page }) => {
  await page.goto(harness)
  await page.evaluate(async () => {
    const { SparsePoints } = await import('/src/core/sfm/sparsePoints.js')
    const R = [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      K = { fx: 100, fy: 100, cx: 0, cy: 0 }
    const cameras = new Map([
      ['a', { R, t: [0, 0, 0], K }],
      ['b', { R, t: [-1, 0, 0], K }],
    ])
    const points = Array.from({ length: 30 }, (_, i) => {
      const x = (i % 5) / 5,
        y = Math.floor(i / 5) / 5,
        z = 10 + (i % 3)
      return {
        x,
        y,
        z,
        views: new Map([
          ['a', i],
          ['b', i],
        ]),
        viewsPx: new Map([
          ['a', [(100 * x) / z, (100 * y) / z + (i === 29 ? 30 : 0)]],
          ['b', [(100 * (x - 1)) / z, (100 * y) / z]],
        ]),
      }
    })
    const recon = window.workflowTools.recon
    recon.clouds = [
      { id: 's', kind: 'sparse', name: 'Sparse', createdAt: 1, cameras, points: SparsePoints.fromRecords(points) },
    ]
    recon.mainSparseId = 's'
    // Built on the sparse model: a refine keeps it and marks it outdated (productSet.js).
    recon.dem = {
      width: 1,
      height: 1,
      data: new Float32Array([1]),
      unit: 'model',
      basedOn: [{ id: 's', kind: 'sparse', createdAt: 1 }],
    }
    recon.summary = { selfCalDistortion: [{ sensorId: 'sensor', k1: 0.01 }], fiducialTransforms: [] }
  })
  await page.getByRole('button', { name: 'Gradual selection', exact: true }).click()
  await expect(page.getByText('1 point with a reprojection error above 3 px is selected; 29 remain.')).toBeVisible()
  await page.getByRole('button', { name: 'Delete selected + refine' }).click()
  await expect(page.locator('#edited')).toHaveText('29')
  expect(
    await page.evaluate(() => {
      const recon = window.workflowTools.recon
      return {
        dem: recon.dem?.name,
        outdated: recon.productStatus(recon.dem).outdated,
        cal: recon.summary.selfCalDistortion[0].k1,
      }
    }),
  ).toEqual({ dem: 'DEM', outdated: true, cal: 0.01 })
})

test('Find GCPs matches real pixels and imports only explicitly reviewed candidates', async ({ page }) => {
  await page.goto(harness)
  await page.evaluate(async () => {
    const { writeGeoTiff, geoKeysForEpsg } = await import('/src/core/products/geotiff.js')
    const { detectKeypoints } = await import('/src/workers/computeClient.js')
    const { asKeypoints } = await import('/src/core/features/keypoints.js')
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 700
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#888'
    ctx.fillRect(0, 0, 700, 700)
    let seed = 1234
    const random = () => {
      seed = (1664525 * seed + 1013904223) >>> 0
      return seed / 4294967296
    }
    for (let i = 0; i < 1500; i++) {
      const g = Math.floor(random() * 256)
      ctx.fillStyle = `rgb(${g},${g},${g})`
      ctx.beginPath()
      ctx.arc(random() * 700, random() * 700, 2 + random() * 9, 0, Math.PI * 2)
      ctx.fill()
    }
    const rgba = ctx.getImageData(0, 0, 700, 700).data,
      data = new Uint8Array(700 * 700)
    for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4]
    const url = canvas.toDataURL(),
      detected = await detectKeypoints(url, { maxDim: 700, maxKeypoints: 4000 })
    const { recon, external, images, projects } = window.workflowTools
    projects.projects = [{ id: 'gcp-test', crs: 'EPSG:3031' }]
    projects.currentProjectId = 'gcp-test'
    images.images = [
      { id: 'a', uuid: 'a', name: 'a.jpg' },
      { id: 'b', uuid: 'b', name: 'b.jpg' },
    ]
    const R = [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      K = { fx: 100, fy: 100, cx: 0, cy: 0 }
    const cameras = new Map([
      ['a', { R, t: [0, 0, 0], K }],
      ['b', { R, t: [-1, 0, 0], K }],
    ])
    const kps = asKeypoints(detected.keypoints) // typed (core/features/keypoints.js)
    const points = Array.from({ length: kps.length }, (_, i) => {
      const p = { x: kps.x(i), y: kps.y(i) }
      return {
        x: p.x + 0.5,
        y: 700 - p.y - 0.5,
        z: 10,
        views: new Map([
          ['a', i],
          ['b', i],
        ]),
        viewsPx: new Map([
          ['a', [p.x, p.y]],
          ['b', [p.x + 1, p.y]],
        ]),
      }
    })
    const { SparsePoints } = await import('/src/core/sfm/sparsePoints.js')
    recon.clouds = [
      { id: 's', kind: 'sparse', name: 'Sparse', createdAt: 1, cameras, points: SparsePoints.fromRecords(points) },
    ]
    recon.mainSparseId = 's'
    recon.ortho = {
      width: 700,
      height: 700,
      originX: 0,
      originY: 700,
      gsd: 1,
      previewUrl: url,
      frame: { kind: 'local', origin: [0, 0, 0], east: [1, 0, 0], north: [0, 1, 0], up: [0, 0, 1] },
    }
    const bytes = writeGeoTiff({
      width: 700,
      height: 700,
      samples: [{ bits: 8, format: 1 }],
      photometric: 1,
      data,
      pixelScale: [2, 2, 0],
      tiepoint: [0, 0, 0, 1000, 2000, 0],
      geoKeys: geoKeysForEpsg(3031, false),
    })
    const imported = await external.importRaster(new File([bytes], 'reference.tif'), { forceKind: 'ortho' })
    if (!imported) {
      const { useLog } = await import('/src/composables/useLog.js')
      throw new Error(JSON.stringify(useLog().entries.value))
    }
    const demBytes = writeGeoTiff({
      width: 700,
      height: 700,
      samples: [{ bits: 32, format: 3 }],
      photometric: 1,
      data: new Uint8Array(new Float32Array(700 * 700).fill(42).buffer),
      pixelScale: [2, 2, 0],
      tiepoint: [0, 0, 0, 1000, 2000, 0],
      geoKeys: geoKeysForEpsg(3031, false),
    })
    const dem = await external.importRaster(new File([demBytes], 'height.tif'), { forceKind: 'dem' })
    await external.setRasterAccuracy(dem.id, { verticalDatum: 'orthometric', verticalAccuracy: 1.5 })
  })
  await page.getByRole('button', { name: 'Find GCPs', exact: true }).click()
  // SIFT: the learned matchers (the default) need model files CI does not have, and
  // this tests the search around them, not the models.
  await page.getByRole('combobox', { name: /Coarse matcher/ }).selectOption('sift')
  await page.getByRole('button', { name: 'Find candidates', exact: true }).click()
  // A candidate's own box (the footer's Show advanced settings is a checkbox too).
  const accept = page.getByRole('checkbox', { name: /^Select candidate/ })
  await expect(accept.first()).toBeVisible({ timeout: 20000 })
  expect(await page.evaluate(() => window.workflowTools.gcps.gcps.length)).toBe(0)
  await accept.first().check()
  await expect(page.getByLabel('Candidate close-up')).toHaveCount(2)
  await page.getByRole('button', { name: 'Checkpoint', exact: true }).click()
  await page.getByLabel('σ X (1σ)').fill('2')
  await page.getByLabel('σ Y (1σ)').fill('3')
  await page.getByRole('combobox', { name: 'Reference DEM', exact: true }).selectOption({ label: 'height.tif' })
  await page.getByRole('button', { name: 'Fill selected heights' }).click()
  await expect(page.getByLabel('Height', { exact: true })).toHaveValue('42')
  await page.getByRole('button', { name: 'Add 1 candidate', exact: true }).click()
  expect(
    await page.evaluate(() =>
      window.workflowTools.gcps.gcps.map((g) => ({
        z: g.z,
        accuracy: g.accuracyX,
        accuracyZ: g.accuracyZ,
        role: g.role,
        observations: g.observations.length,
      })),
    ),
  ).toEqual([{ z: 42, accuracy: 2, accuracyZ: 1.5, role: 'check', observations: 2 }])
})

test('a DEM of difference against the background terrain', async ({ page }) => {
  // Every terrain tile flat at 40 m: Terrarium height = R·256 + G + B/256 − 32768.
  await page.goto(harness)
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 256
    const ctx = c.getContext('2d')
    ctx.fillStyle = 'rgb(128, 40, 0)'
    ctx.fillRect(0, 0, 256, 256)
    return c.toDataURL('image/png').split(',')[1]
  })
  let tiles = 0
  await page.route('**/elevation-tiles-prod/terrarium/**', (route) => {
    tiles++
    return route.fulfill({ body: Buffer.from(png, 'base64'), contentType: 'image/png' })
  })
  // A flat 42 m DEM in UTM 32N, on the zone's central meridian at 45° N.
  await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 100
    canvas.getContext('2d').fillRect(0, 0, 100, 100)
    window.workflowTools.recon.dem = {
      width: 100,
      height: 100,
      originX: 500000,
      originY: 4983100,
      gsd: 1,
      unit: 'm',
      crs: 'EPSG:32632',
      data: new Float32Array(10000).fill(42),
      previewDataUrl: canvas.toDataURL(),
    }
  })
  const result = page.getByRole('region', { name: 'Measurement result' })
  const headline = result.locator('.mp-value')
  const viewport = page.locator('.viewport'),
    box = await viewport.boundingBox()
  const at = (x, y) => viewport.click({ position: { x: box.width / 2 + x, y: box.height / 2 + y } })
  await page.getByRole('button', { name: 'measure-volume', exact: true }).click()
  for (const [x, y] of [
    [-20, -20],
    [20, -20],
    [20, 20],
    [-20, 20],
  ])
    await at(x, y)
  await page.getByRole('combobox', { name: 'Volume base surface' }).selectOption('terrain')
  // 2 m above the terrain over 1,600 m² of grid, divided back to ground by UTM's k.
  await expect(headline).toHaveText('3,202.56 m³')
  await expect(result).toContainText('Background terrain (about 30 m cells)')
  await expect(result).toContainText('vertical datum is unknown')
  expect(tiles).toBeGreaterThan(0)
})

// 3000 m: the first whole-reference look aligns. 6000 m: the block is 1/10 of the
// reference side, 8× smaller than the ortho's own look, and is found by the
// sub-window search, or straight away inside a polygon layer chosen as the search area.
for (const [SIZE, box] of [
  [3000, false],
  [6000, false],
  [6000, true],
])
  test(`Find GCPs aligns a rotated, finer block inside a ${SIZE} m regional reference, coarse to fine${box ? ', within a search area' : ''}`, async ({
    page,
  }) => {
    test.setTimeout(180000)
    await page.goto(harness)
    const truth = await page.evaluate(
      async ([SIZE, box]) => {
        const { writeGeoTiff, writeCog, geoKeysForEpsg } = await import('/src/core/products/geotiff.js')
        const { detectKeypoints } = await import('/src/workers/computeClient.js')
        const { asKeypoints } = await import('/src/core/features/keypoints.js')
        const { SparsePoints } = await import('/src/core/sfm/sparsePoints.js')
        // The block: 600 m square at 0.5 m in its own frame. The reference: 3000 m at
        // 1 m in EPSG:3031, the block rotated 25° and placed at (2200, 3100) in it.
        const th = (25 * Math.PI) / 180,
          c = Math.cos(th),
          s = Math.sin(th),
          X0 = 1000,
          Y0 = 2000,
          TX = 2200,
          TY = 3100
        const toRef = (x, y) => [TX + c * x - s * y, TY + s * x + c * y]
        const toLocal = (X, Y) => [c * (X - TX) + s * (Y - TY), -s * (X - TX) + c * (Y - TY)]
        let seed = 99
        const random = () => {
          seed = (1664525 * seed + 1013904223) >>> 0
          return seed / 4294967296
        }
        const blobs = Array.from({ length: 60000 * (SIZE / 3000) ** 2 }, () => ({
          X: X0 + SIZE * random(),
          Y: Y0 + SIZE * random(),
          r: 1.5 + 4.5 * random(),
          g: Math.floor(256 * random()),
        }))
        const draw = (size, toPx) => {
          const canvas = new OffscreenCanvas(size, size),
            ctx = canvas.getContext('2d')
          ctx.fillStyle = '#808080'
          ctx.fillRect(0, 0, size, size)
          for (const b of blobs) {
            const [u, v, r] = toPx(b)
            if (u < -20 || v < -20 || u > size + 20 || v > size + 20) continue
            ctx.fillStyle = `rgb(${b.g},${b.g},${b.g})`
            ctx.beginPath()
            ctx.arc(u, v, r, 0, Math.PI * 2)
            ctx.fill()
          }
          return ctx.getImageData(0, 0, size, size).data
        }
        const ref = draw(SIZE, (b) => [b.X - X0, Y0 + SIZE - b.Y, b.r])
        const local = draw(1200, (b) => {
          const [x, y] = toLocal(b.X, b.Y)
          return [x / 0.5, (600 - y) / 0.5, b.r / 0.5]
        })
        // The ortho does not cover its lower-left corner.
        for (let v = 0; v < 1200; v++)
          for (let u = 0; u < 1200; u++) if (u + (1200 - v) < 300) local[(v * 1200 + u) * 4 + 3] = 0
        const gray = new Uint8Array(SIZE * SIZE)
        for (let i = 0; i < gray.length; i++) gray[i] = ref[i * 4]
        const canvas = new OffscreenCanvas(1200, 1200)
        canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(local), 1200, 1200), 0, 0)
        const url = URL.createObjectURL(await canvas.convertToBlob({ type: 'image/png' }))
        const cog = new Blob([
          writeCog({
            width: 1200,
            height: 1200,
            samples: [0, 1, 2, 3].map(() => ({ bits: 8, format: 1 })),
            photometric: 2,
            extraSamples: [2],
            data: new Uint8Array(local.buffer),
            pixelScale: [0.5, 0.5, 0],
            tiepoint: [0, 0, 0, 0, 600, 0],
            geoKeys: [],
            tileSize: 256,
          }),
        ])
        const { recon, external, images, projects } = window.workflowTools
        projects.projects = [{ id: 'c2f', crs: 'EPSG:3031' }]
        projects.currentProjectId = 'c2f'
        images.images = [
          { id: 'a', uuid: 'a', name: 'a.jpg' },
          { id: 'b', uuid: 'b', name: 'b.jpg' },
        ]
        const R = [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
          ],
          K = { fx: 100, fy: 100, cx: 0, cy: 0 }
        const kps = asKeypoints((await detectKeypoints(url, { maxDim: 1200, maxKeypoints: 3000 })).keypoints)
        const points = Array.from({ length: kps.length }, (_, i) => ({
          x: (kps.x(i) + 0.5) * 0.5,
          y: 600 - (kps.y(i) + 0.5) * 0.5,
          z: 10,
          views: new Map([
            ['a', i],
            ['b', i],
          ]),
          viewsPx: new Map([
            ['a', [kps.x(i), kps.y(i)]],
            ['b', [kps.x(i) + 1, kps.y(i)]],
          ]),
        }))
        recon.clouds = [
          {
            id: 's',
            kind: 'sparse',
            name: 'Sparse',
            createdAt: 1,
            cameras: new Map([
              ['a', { R, t: [0, 0, 0], K }],
              ['b', { R, t: [-1, 0, 0], K }],
            ]),
            points: SparsePoints.fromRecords(points),
          },
        ]
        recon.mainSparseId = 's'
        recon.ortho = {
          width: 1200,
          height: 1200,
          originX: 0,
          originY: 600,
          gsd: 0.5,
          previewUrl: url,
          cog,
          frame: { kind: 'local', origin: [0, 0, 0], east: [1, 0, 0], north: [0, 1, 0], up: [0, 0, 1] },
        }
        await external.importRaster(
          new File(
            [
              writeGeoTiff({
                width: SIZE,
                height: SIZE,
                samples: [{ bits: 8, format: 1 }],
                photometric: 1,
                data: gray,
                pixelScale: [1, 1, 0],
                tiepoint: [0, 0, 0, X0, Y0 + SIZE, 0],
                geoKeys: geoKeysForEpsg(3031, false),
              }),
            ],
            'regional.tif',
          ),
          { forceKind: 'ortho' },
        )
        // A box around the block (it spans about 1,950–2,750 E, 3,100–3,900 N).
        if (box)
          await window.workflowTools.footprints.addFootprints(
            [
              {
                name: 'Block',
                rings: [
                  [
                    [1800, 3000],
                    [2900, 3000],
                    [2900, 4000],
                    [1800, 4000],
                    [1800, 3000],
                  ],
                ],
              },
            ],
            'EPSG:3031',
            'Search box',
          )
        return points.map((p) => toRef(p.x, p.y))
      },
      [SIZE, box],
    )
    await page.getByRole('button', { name: 'Find GCPs', exact: true }).click()
    // Nothing locates these photos (no GPS, footprints or georeference) until a
    // search area is chosen.
    if (box) {
      await page.getByRole('combobox', { name: /Search area/ }).selectOption({ label: 'Search box' })
      await expect(page.getByText(/searched within the 1 polygon of "Search box"/)).toBeVisible()
    } else await expect(page.getByText(/the whole reference is searched/)).toBeVisible()
    // SIFT, as above: no model files in CI.
    await page.getByRole('combobox', { name: /Coarse matcher/ }).selectOption('sift')
    await page.getByRole('button', { name: 'Find candidates', exact: true }).click()
    await expect(page.getByRole('checkbox', { name: /^Select candidate/ }).first()).toBeVisible({ timeout: 160000 })
    await expect(page.locator('.tile', { hasText: 'Fine tiles' }).locator('.tile-value')).toHaveText('4')
    if (box) await expect(page.getByText(/Searched around the polygons of "Search box"/)).toBeVisible()
    expect(await page.evaluate(() => window.workflowTools.gcps.gcps.length)).toBe(0)
    await page.getByRole('button', { name: 'Select confidence ≥ 50 %' }).click()
    await page.getByRole('button', { name: /^Add \d+ candidates$/ }).click()
    const added = await page.evaluate(() =>
      window.workflowTools.gcps.gcps.map((g) => ({
        index: Number(g.name.split('-').pop()),
        x: g.x,
        y: g.y,
        sx: g.accuracyX,
      })),
    )
    expect(added.length).toBeGreaterThanOrEqual(8)
    const errors = added.map((g) => Math.hypot(g.x - truth[g.index][0], g.y - truth[g.index][1])).sort((a, b) => a - b)
    // One reference pixel is 1 m; the block's own pixel 0.5 m.
    expect(errors[Math.floor(errors.length / 2)]).toBeLessThan(0.75)
    expect(errors[errors.length - 1]).toBeLessThan(2)
    expect(added.every((g) => g.sx >= 1)).toBe(true) // σ from the 1 m reference pixel
  })

test('a GCP picked off a reference ortho takes X/Y in the project CRS, σ from the pixel as drawn, Z from the DEM', async ({
  page,
}) => {
  await page.goto(harness)
  await page.evaluate(async () => {
    const { writeGeoTiff, geoKeysForEpsg } = await import('/src/core/products/geotiff.js')
    const { external, projects, showRaster } = window.workflowTools
    // Rasters in EPSG:3031, the project in EPSG:3976 (true scale at 70° S, not 71° S).
    projects.projects = [{ id: 'pick', crs: 'EPSG:3976' }]
    projects.currentProjectId = 'pick'
    const W = 256,
      rgb = new Uint8Array(W * W * 3)
    for (let i = 0; i < W * W; i++) rgb.fill(((i % W) ^ Math.floor(i / W)) & 255, i * 3, i * 3 + 3)
    const geo = { pixelScale: [2, 2, 0], tiepoint: [0, 0, 0, 1000, 2000, 0], geoKeys: geoKeysForEpsg(3031, false) }
    const ortho = await external.importRaster(
      new File(
        [
          writeGeoTiff({
            width: W,
            height: W,
            samples: [0, 1, 2].map(() => ({ bits: 8, format: 1 })),
            photometric: 2,
            data: rgb,
            ...geo,
          }),
        ],
        'ortho.tif',
      ),
      { forceKind: 'ortho' },
    )
    // A DEM rising 1 m per column eastwards: 50 m at its west edge.
    const z = new Float32Array(W * W)
    for (let i = 0; i < z.length; i++) z[i] = 50 + (i % W)
    const dem = await external.importRaster(
      new File(
        [
          writeGeoTiff({
            width: W,
            height: W,
            samples: [{ bits: 32, format: 3 }],
            photometric: 1,
            data: new Uint8Array(z.buffer),
            ...geo,
          }),
        ],
        'dem.tif',
      ),
      { forceKind: 'dem' },
    )
    await external.setRasterAccuracy(dem.id, { verticalDatum: 'ellipsoidal', verticalAccuracy: 1.5 })
    await external.setRasterAccuracy(ortho.id, { horizontalAccuracy: 3 })
    showRaster(ortho.id)
  })
  const viewport = page.locator('.viewport')
  await viewport.click({ button: 'right', position: { x: 300, y: 250 } })
  await page.getByRole('button', { name: 'Add GCP here' }).click()
  const read = () =>
    page.evaluate(async () => {
      const { transform } = await import('/src/core/crs.js')
      const g = window.workflowTools.gcps.gcps[0]
      const [X, Y] = transform([g.x, g.y], 'EPSG:3976', 'EPSG:3031')
      return {
        X,
        Y,
        z: g.z,
        sx: g.accuracyX,
        sy: g.accuracyY,
        sz: g.accuracyZ,
        datum: g.verticalDatum,
        status: g.accuracyStatus,
        n: window.workflowTools.gcps.gcps.length,
      }
    })
  const first = await read()
  // Back in the raster's CRS the point lies on the raster, and Z is the DEM there:
  // 50 m plus the column the point falls in (bilinear on a linear ramp is exact).
  expect(first.X).toBeGreaterThan(1000)
  expect(first.X).toBeLessThan(1512)
  expect(first.z).toBeCloseTo(50 + (first.X - 1000) / 2 - 0.5, 4)
  expect(first).toMatchObject({ sz: 1.5, datum: 'ellipsoidal', status: 'declared', n: 1 })
  // Zoomed in on 2 m pixels with a declared 3 m: σ = √(3² + 2.0²) in 3976 metres.
  expect(first.sx).toBeCloseTo(Math.hypot(3, 2), 1)
  expect(first.sy).toBe(first.sx)
  // Zoomed far out, a click covers several native pixels: σ grows, and Move keeps one GCP.
  await viewport.hover()
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 200)
  await viewport.click({ button: 'right', position: { x: 400, y: 300 } })
  await page.getByRole('button', { name: /^Move GCP 1 here$/ }).click()
  const moved = await read()
  expect(moved.n).toBe(1)
  expect(moved.sx).toBeGreaterThan(first.sx + 0.5)
  expect(moved.z).toBeCloseTo(50 + (moved.X - 1000) / 2 - 0.5, 4)
})

test('Edit GCPs on a reference raster: a click places a GCP, a pan does not, and the pins follow', async ({ page }) => {
  await page.goto(harness)
  await page.evaluate(async () => {
    const { writeGeoTiff, geoKeysForEpsg } = await import('/src/core/products/geotiff.js')
    const { external, projects, showRaster } = window.workflowTools
    projects.projects = [{ id: 'edit', crs: 'EPSG:3031' }]
    projects.currentProjectId = 'edit'
    const W = 256,
      rgb = new Uint8Array(W * W * 3).fill(128)
    const ortho = await external.importRaster(
      new File(
        [
          writeGeoTiff({
            width: W,
            height: W,
            samples: [0, 1, 2].map(() => ({ bits: 8, format: 1 })),
            photometric: 2,
            data: rgb,
            pixelScale: [2, 2, 0],
            tiepoint: [0, 0, 0, 1000, 2000, 0],
            geoKeys: geoKeysForEpsg(3031, false),
          }),
        ],
        'ortho.tif',
      ),
      { forceKind: 'ortho' },
    )
    showRaster(ortho.id)
    window.workflowTools.setGcpEdit(true)
  })
  const viewport = page.locator('.viewport')
  const toolbox = page.locator('.floating-toolbox, [class*="toolbox"]').filter({ hasText: 'Points' }).first()
  await expect(toolbox).toContainText('Click the raster to add a new control point')
  const gcpList = () =>
    page.evaluate(() => window.workflowTools.gcps.gcps.map((g) => ({ name: g.name, x: g.x, y: g.y })))

  // A click places a new control point where it lands (the 256 px raster sits centred, at
  // x 272…528 and y 172…428 of the viewport, 2 m a pixel).
  await viewport.click({ position: { x: 300, y: 250 } })
  await expect.poll(async () => (await gcpList()).length).toBe(1)
  const [first] = await gcpList()
  expect(first.x).toBeGreaterThan(1000)
  expect(first.x).toBeLessThan(1512)
  expect(first.y).toBeLessThan(2000)
  expect(first.y).toBeGreaterThan(1488)
  await expect(page.locator('.gcp-pin')).toHaveCount(1)
  await expect(page.locator('.gcp-pin.sel')).toHaveCount(1)
  // With it selected, the next click moves it there; a pan moves nothing.
  await viewport.click({ position: { x: 360, y: 280 } })
  await expect.poll(async () => (await gcpList())[0].x).toBeGreaterThan(first.x)
  const moved = (await gcpList())[0]
  const box = await viewport.boundingBox()
  await page.mouse.move(box.x + 200, box.y + 200)
  await page.mouse.down()
  await page.mouse.move(box.x + 260, box.y + 240, { steps: 4 })
  await page.mouse.up()
  expect(await gcpList()).toEqual([moved])
  // ＋ New control: the next click adds a second point; markers are not offered here.
  await expect(toolbox.getByRole('button', { name: '＋ New marker' })).toHaveCount(0)
  await toolbox.getByRole('button', { name: '＋ New control' }).click()
  await viewport.click({ position: { x: 400, y: 330 } })
  await expect.poll(async () => (await gcpList()).length).toBe(2)
  await expect(page.locator('.gcp-pin')).toHaveCount(2)
  expect((await gcpList())[0]).toEqual(moved)
  // Out of Edit GCPs, a click places nothing and the pins go.
  await page.evaluate(() => window.workflowTools.setGcpEdit(false))
  await expect(page.locator('.gcp-pin')).toHaveCount(0)
  await viewport.click({ position: { x: 200, y: 200 } })
  expect(await gcpList()).toHaveLength(2)
})

test('reference DEM heights convert between geoid and ellipsoid with the shipped grids', async ({ page }) => {
  await page.goto(harness)
  const r = await page.evaluate(async () => {
    const { writeGeoTiff, geoKeysForEpsg } = await import('/src/core/products/geotiff.js')
    const { transform, ensureProjection } = await import('/src/core/crs.js')
    const { external, projects } = window.workflowTools
    projects.projects = [{ id: 'geoid', crs: 'EPSG:3031' }]
    projects.currentProjectId = 'geoid'
    await ensureProjection('EPSG:3031')
    // A flat 100 m Copernicus-style (EGM2008) DEM around McMurdo, 77.85° S 166.67° E.
    const [X, Y] = transform([166.67, -77.85], 'EPSG:4326', 'EPSG:3031')
    const z = new Float32Array(64 * 64).fill(100)
    const dem = await external.importRaster(
      new File(
        [
          writeGeoTiff({
            width: 64,
            height: 64,
            samples: [{ bits: 32, format: 3 }],
            photometric: 1,
            data: new Uint8Array(z.buffer),
            pixelScale: [30, 30, 0],
            tiepoint: [0, 0, 0, X - 960, Y + 960, 0],
            geoKeys: geoKeysForEpsg(3031, false),
          }),
        ],
        'cop30.tif',
      ),
      { forceKind: 'dem' },
    )
    await external.setRasterAccuracy(dem.id, { verticalDatum: 'geoid:EGM2008', verticalAccuracy: 4 })
    const as = (datum) => external.sampleReferenceDem(X, Y, { rasterId: dem.id, datum })
    const sampler = await external.referenceDemSampler(dem.id, 'EPSG:3031', { datum: 'ellipsoidal' })
    return {
      same: await as('geoid:EGM2008'),
      ell: await as('ellipsoidal'),
      egm96: await as('geoid:EGM96'),
      local: await as('local'),
      batch: sampler.sample(X, Y),
      conversion: sampler.conversion,
    }
  })
  expect(r.same).toMatchObject({ z: 100, datum: 'geoid:EGM2008' })
  // h = H + N: N(EGM2008) = −52.47 m there (PROJ), so h ≈ 47.5 m.
  expect(r.ell).toMatchObject({ datum: 'ellipsoidal', sourceDatum: 'geoid:EGM2008', accuracy: 4 })
  expect(r.ell.z).toBeCloseTo(100 - 52.47, 1)
  // EGM96 sits 0.91 m lower there than EGM2008.
  expect(r.egm96.z).toBeCloseTo(100 - 52.47 + 53.38, 1)
  // A local datum cannot be converted: the DEM's own height and datum come back.
  expect(r.local).toMatchObject({ z: 100, datum: 'geoid:EGM2008' })
  expect(r.batch).toBeCloseTo(r.ell.z, 6)
  expect(r.conversion).toMatchObject({ from: 'geoid:EGM2008', to: 'ellipsoidal' })
  expect(r.conversion.min).toBeCloseTo(-52.47, 1)
})

test('bounded SIFT batch preserves serial results and records throughput', async ({ page }) => {
  test.setTimeout(60000)
  await page.goto(harness)
  const measured = await page.evaluate(async () => {
    const compute = await import('/src/workers/computeClient.js')
    compute.configureWorkerPoolSize(4)
    const store = window.workflowTools.images
    let seed = 12345
    const random = () => {
      seed = (1664525 * seed + 1013904223) >>> 0
      return seed / 4294967296
    }
    for (let n = 0; n < 8; n++) {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1200
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#888'
      ctx.fillRect(0, 0, 1200, 1200)
      for (let i = 0; i < 3500; i++) {
        const g = Math.floor(random() * 256)
        ctx.fillStyle = `rgb(${g},${g},${g})`
        ctx.beginPath()
        ctx.arc(random() * 1200, random() * 1200, 2 + random() * 12, 0, Math.PI * 2)
        ctx.fill()
      }
      store.images.push({
        id: `i${n}`,
        uuid: `u${n}`,
        name: `synthetic-${n}.png`,
        url: canvas.toDataURL(),
        meta: { width: 1200, height: 1200 },
        kpStatus: null,
      })
    }
    const settings = { maxDim: 1200, maxKeypoints: 5000, contrastThreshold: 0.01, overwrite: true }
    for (let i = 0; i < 4; i++) await compute.detectKeypoints(store.images[i].url, settings)
    let start = performance.now()
    for (const im of store.images) await store.detectOne(im.id, settings)
    const serialMs = performance.now() - start
    const expected = store.images.map((im) => ({
      points: JSON.stringify(Array.from(store.residentKeypoints(im)?.data ?? [])),
      descriptors: im.descriptors.slice(),
    }))
    start = performance.now()
    await store.detectAll(settings)
    const batchMs = performance.now() - start
    const identical = store.images.every(
      (im, i) =>
        JSON.stringify(Array.from(store.residentKeypoints(im)?.data ?? [])) === expected[i].points &&
        im.descriptors.every((v, j) => v === expected[i].descriptors[j]),
    )
    return { serialMs: Math.round(serialMs), batchMs: Math.round(batchMs), identical, pool: compute.POOL_SIZE }
  })
  console.log('SIFT throughput:', JSON.stringify(measured))
  expect(measured.identical).toBe(true)
})

test('COG display renders in EPSG:3031 and GPU style changes preserve raw values', async ({ page }) => {
  await page.goto(harness)
  const result = await page.evaluate(async () => {
    const { writeGeoTiff, geoKeysForEpsg } = await import('/src/core/products/geotiff.js')
    const { fromBlob } = await import('/node_modules/geotiff/dist-module/geotiff.js')
    const data = new Uint16Array(1024 * 1024 * 6)
    for (let i = 0; i < data.length; i++) data[i] = 1000 + (i % 2000)
    const bytes = writeGeoTiff({
      width: 1024,
      height: 1024,
      samples: Array.from({ length: 6 }, () => ({ bits: 16, format: 1 })),
      photometric: 2,
      data: new Uint8Array(data.buffer),
      pixelScale: [2, 2, 0],
      tiepoint: [0, 0, 0, 1000, 2000, 0],
      geoKeys: geoKeysForEpsg(3031, false),
    })
    const { external, showRaster } = window.workflowTools
    const start = performance.now(),
      r = await external.importRaster(new File([bytes], 'polar.tif'), { forceKind: 'ortho' })
    const previewMs = performance.now() - start
    const hasFullPlane = !!external.sources.get(r.id)?.rgba()?.length
    const file = await external.displayFile(r.id),
      tiff = await fromBlob(file),
      first = await tiff.getImage()
    if (!first.isTiled) {
      const { useLog } = await import('/src/composables/useLog.js')
      throw new Error(JSON.stringify(useLog().entries.value))
    }
    showRaster(r.id)
    const raw = await external.readRasterWindow(r.id, { rect: { col: 10, row: 10, width: 1, height: 1 }, bands: [0] })
    const cogRaw = await first.readRasters({ window: [10, 10, 11, 11], samples: [0], interleave: true })
    if (cogRaw[0] !== raw.data[0]) throw new Error('COG changed a full-resolution sample')
    return {
      id: r.id,
      tiled: first.isTiled,
      levels: await tiff.getImageCount(),
      hasFullPlane,
      raw: raw.data[0],
      previewMs,
    }
  })
  expect(result.tiled).toBe(true)
  expect(result.levels).toBeGreaterThan(1)
  expect(result.hasFullPlane).toBe(false)
  await expect(page.locator('.raster')).toBeHidden({ timeout: 20000 })
  const canvas = page.locator('.gpu-raster-canvas')
  const before = await canvas.screenshot()
  await page.evaluate(async (id) => {
    await window.workflowTools.external.setRasterStyle(id, {
      mode: 'rgb',
      bandR: 3,
      bandG: 4,
      bandB: 5,
      stretch: 'manual',
      manual: [
        [0, 6000],
        [0, 6000],
        [0, 6000],
      ],
      gamma: 2,
    })
  }, result.id)
  await page.waitForTimeout(200)
  const after = await canvas.screenshot()
  expect(before.equals(after)).toBe(false)
  await page.evaluate(async (id) => {
    await window.workflowTools.external.setRasterStyle(id, {
      mode: 'index',
      bandA: 4,
      bandB2: 2,
      ramp: 'rdylgn',
      gamma: 1,
    })
  }, result.id)
  await page.waitForTimeout(200)
  expect(after.equals(await canvas.screenshot())).toBe(false)
  await page.evaluate(async (id) => {
    await window.workflowTools.external.setRasterStyle(id, {
      mode: 'gray',
      band: 5,
      stretch: 'manual',
      manual: [[0, 6000]],
      gamma: 1,
    })
  }, result.id)
  await page.waitForTimeout(200)
  expect(after.equals(await canvas.screenshot())).toBe(false)
  await page.locator('.viewport').hover()
  await page.mouse.wheel(0, -400)
  const raw = await page.evaluate(
    async (id) =>
      (
        await window.workflowTools.external.readRasterWindow(id, {
          rect: { col: 10, row: 10, width: 1, height: 1 },
          bands: [0],
        })
      ).data[0],
    result.id,
  )
  expect(raw).toBe(result.raw)
  console.log('Raster first preview:', Math.round(result.previewMs), 'ms; COG levels:', result.levels)
})

test('a restyled reference DEM still samples, from the plane it already holds', async ({ page }) => {
  await page.goto(harness)
  const result = await page.evaluate(async () => {
    const { writeGeoTiff, geoKeysForEpsg } = await import('/src/core/products/geotiff.js')
    const W = 64,
      data = new Float32Array(W * W)
    for (let i = 0; i < data.length; i++) data[i] = 100 + (i % W)
    const bytes = writeGeoTiff({
      width: W,
      height: W,
      samples: [{ bits: 32, format: 3 }],
      photometric: 1,
      data: new Uint8Array(data.buffer),
      pixelScale: [2, 2, 0],
      tiepoint: [0, 0, 0, 1000, 2000, 0],
      geoKeys: geoKeysForEpsg(3031, false),
    })
    const { external, projects } = window.workflowTools
    const { transform } = await import('/src/core/crs.js')
    const r = await external.importRaster(new File([bytes], 'dem.tif'), { forceKind: 'dem' })
    // Cell (col, row 10)'s centre, asked in the project CRS as every caller does.
    const at = (col) =>
      external.sampleReferenceDem(
        ...transform([1000 + 2 * col + 1, 2000 - 2 * 10 - 1], 'EPSG:3031', projects.currentCrs),
        { rasterId: r.id },
      )
    const before = (await at(20))?.z
    // A stretch change re-reads the ranges and leaves the full-resolution plane stale.
    const meta = external.rasterById(r.id)
    await external.setRasterStyle(r.id, { ...meta.style, loPct: 5, hiPct: 95 })
    // Elevations do not depend on the display style: the plane stays resident.
    const kept = external.sources.has(r.id)
    const after = (await at(20))?.z
    const { useLog } = await import('/src/composables/useLog.js')
    const lines = useLog().entries.value
    return {
      before,
      after,
      kept,
      rebuilt: lines.some((e) => /rebuilding full-resolution/.test(e.message)),
      errors: lines.filter((e) => e.level === 'error').map((e) => e.message),
    }
  })
  expect(result.errors).toEqual([])
  expect(result.kept).toBe(true)
  expect(result.rebuilt).toBe(false)
  expect(result.before).toBeCloseTo(120, 3)
  expect(result.after).toBeCloseTo(120, 3)
})

test('matching records worker stages separately from descriptor serialization', async ({ page }) => {
  await page.goto(harness)
  const timings = await page.evaluate(async () => {
    const { useMatchesStore } = await import('/src/stores/useMatchesStore.js')
    let seed = 17
    const random = () => {
      seed = (1664525 * seed + 1013904223) >>> 0
      return seed / 4294967296
    }
    const n = 800,
      descriptors = Float32Array.from({ length: n * 128 }, random)
    const points = Array.from({ length: n }, () => ({
      x: random() * 4 - 2,
      y: random() * 3 - 1.5,
      z: 5 + random() * 6,
    }))
    // Keypoints live in the images store (typed, per uuid), not on the records: attach
    // them through its feature import, as an external feature index would.
    const images = window.workflowTools.images
    images.images = Array.from({ length: 3 }, (_, j) => ({
      id: `m${j}`,
      uuid: `m${j}`,
      name: `match-${j}`,
      meta: { width: 1000, height: 1000 },
    }))
    await images.importFeatures(
      images.images.map((im, j) => ({
        uuid: im.uuid,
        detector: 'sift',
        descDim: 128,
        descriptors: descriptors.slice(),
        keypoints: points.map((p) => ({
          x: 500 + (500 * (p.x - j * 0.4)) / p.z,
          y: 500 + (500 * p.y) / p.z,
          scale: 1,
        })),
      })),
      { invalidateMatches: false },
    )
    const store = useMatchesStore()
    await store.matchAll(images.images, {
      strategy: 'exhaustive',
      subsetGate: false,
      minMatches: 8,
      maxIters: 200,
      overwrite: true,
    })
    return store.matchRun.timings
  })
  expect(timings.wallMs).toBeGreaterThan(0)
  expect(timings.matchingMs).toBeGreaterThan(0)
  expect(timings.verificationMs).toBeGreaterThan(0)
  expect(timings.postMessageMs).toBeGreaterThanOrEqual(0)
  console.log('Matching stage timings:', JSON.stringify(timings))
})

test('saved depth maps fuse through file handles without hydrating the full set', async ({ page }) => {
  await page.goto(harness)
  const result = await page.evaluate(async () => {
    const opfs = await import('/src/utils/opfs.js')
    const { buildDepthIndex, serializeDepthMap } = await import('/src/core/dense/depthMapCodec.js')
    const { recon, projects } = window.workflowTools
    projects.currentProjectId = 'streamed-depth-browser'
    projects.persistenceAvailable = true
    const R = [
        [1, 0, 0],
        [0, -1, 0],
        [0, 0, -1],
      ],
      K = { fx: 30, fy: 30, cx: 16, cy: 16 }
    const maps = Array.from({ length: 3 }, (_, j) => ({
      uuid: `depth-${j}`,
      width: 32,
      height: 32,
      K,
      R,
      t: [-j / 4, 0, 10],
      depth: new Float32Array(1024).fill(10),
      cost: new Float32Array(1024).fill(0.1),
      rgb: new Uint8Array(3072).fill(120),
    }))
    const sparse = {
      id: 's',
      kind: 'sparse',
      createdAt: 1,
      points: (await import('/src/core/sfm/sparsePoints.js')).SparsePoints.empty(),
      cameras: new Map(maps.map((m) => [m.uuid, { K, R, t: m.t }])),
    }
    recon.clouds = [sparse]
    recon.mainSparseId = 's'
    const index = buildDepthIndex(maps, { sparseCloud: sparse })
    await opfs.saveDepthPlanes(
      projects.currentProjectId,
      index,
      maps.map((m) => ({ uuid: m.uuid, buffers: serializeDepthMap(m).buffers })),
    )
    recon.depthMapsMeta = index.maps
    await recon.densify({ minViews: 1, minTriAngleDeg: 0, removeIsolated: false })
    if (recon.reconStatus === 'error') {
      const { useLog } = await import('/src/composables/useLog.js')
      throw new Error(JSON.stringify(useLog().entries.value))
    }
    return {
      count: recon.clouds.find((c) => c.kind === 'dense')?.count,
      resident: recon.depthMaps.size,
      saved: recon.depthMapsMeta.length,
    }
  })
  expect(result.count).toBeGreaterThan(0)
  expect(result.resident).toBe(0)
  expect(result.saved).toBe(3)
})

test('a synthetic three-view scene reconstructs through the store into one sparse model', async ({ page }) => {
  await page.goto(harness)
  const model = await page.evaluate(async () => {
    const { useMatchesStore } = await import('/src/stores/useMatchesStore.js')
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    let seed = 17
    const random = () => {
      seed = (1664525 * seed + 1013904223) >>> 0
      return seed / 4294967296
    }
    const n = 800,
      descriptors = Float32Array.from({ length: n * 128 }, random)
    const points = Array.from({ length: n }, () => ({
      x: random() * 4 - 2,
      y: random() * 3 - 1.5,
      z: 5 + random() * 6,
    }))
    // Three cameras translated along x, observing the same points (exact projections).
    const images = window.workflowTools.images
    images.images = Array.from({ length: 3 }, (_, j) => ({
      id: `r${j}`,
      uuid: `r${j}`,
      name: `recon-${j}`,
      meta: { width: 1000, height: 1000 },
    }))
    await images.importFeatures(
      images.images.map((im, j) => ({
        uuid: im.uuid,
        detector: 'sift',
        descDim: 128,
        descriptors: descriptors.slice(),
        keypoints: points.map((p) => ({
          x: 500 + (500 * (p.x - j * 0.4)) / p.z,
          y: 500 + (500 * p.y) / p.z,
          scale: 1,
        })),
      })),
      { invalidateMatches: false },
    )
    await useMatchesStore().matchAll(images.images, {
      strategy: 'exhaustive',
      subsetGate: false,
      minMatches: 8,
      maxIters: 200,
      overwrite: true,
    })
    const recon = useReconstructionStore()
    // The live view's snapshots (liveSnapshot.js): the first arrives with the initial pair.
    const live = []
    let seen = null
    const stop = recon.$subscribe(
      () => {
        const v = recon.liveSparse
        if (v === seen) return
        seen = v
        live.push(v ? { cameras: v.cameras.size, points: v.points.count } : null)
      },
      { flush: 'sync' },
    )
    await recon.reconstruct({})
    stop()
    const sparse = recon.mainSparseCloud
    return {
      status: recon.reconStatus,
      cameras: sparse?.cameras?.size ?? 0,
      points: sparse?.points?.length ?? 0,
      summary: !!recon.summary,
      live,
      liveAfter: recon.liveSparse,
    }
  })
  expect(model.status).toBe('done')
  expect(model.cameras).toBe(3)
  expect(model.points).toBeGreaterThan(700)
  expect(model.summary).toBe(true)
  expect(model.live[0].cameras).toBeGreaterThanOrEqual(2)
  expect(model.live[0].points).toBeGreaterThan(100)
  expect(model.live.at(-1)).toBeNull()
  expect(model.liveAfter).toBeNull()
})

// Georeference ▸ Hold to a reference DEM (F13): four nadir photos with GPS over rolling
// ground, a reference DEM of that ground, and the reconstruction held to it through the
// store (sparseRun.js demHoldInput → the worker's runDemAnchoredBundleAdjust).
test('a reconstruction held to a reference DEM records the hold', async ({ page }) => {
  await page.goto(harness)
  const res = await page.evaluate(async () => {
    const { useMatchesStore } = await import('/src/stores/useMatchesStore.js')
    const { writeGeoTiff, geoKeysForEpsg } = await import('/src/core/products/geotiff.js')
    const { recon, images, projects, poses, external } = window.workflowTools
    projects.projects = [{ id: 'hold', crs: 'EPSG:32633' }]
    projects.currentProjectId = 'hold'
    const X0 = 500000,
      Y0 = 5000000,
      H = 140
    const ground = (x, y) => 100 + 2 * Math.sin(x / 8) + 1.5 * Math.cos(y / 6)
    let seed = 23
    const random = () => {
      seed = (1664525 * seed + 1013904223) >>> 0
      return seed / 4294967296
    }
    const n = 800,
      descriptors = Float32Array.from({ length: n * 128 }, random)
    const points = Array.from({ length: n }, () => {
      const x = random() * 40 - 20,
        y = random() * 30 - 15
      return { x, y, z: ground(x, y) }
    })
    const centres = [
      [-6, -3],
      [6, -3],
      [-6, 3],
      [6, 3],
    ]
    images.images = centres.map((_, j) => ({
      id: `h${j}`,
      uuid: `h${j}`,
      name: `hold-${j}`,
      meta: { width: 1000, height: 1000 },
    }))
    await images.importFeatures(
      images.images.map((im, j) => ({
        uuid: im.uuid,
        detector: 'sift',
        descDim: 128,
        descriptors: descriptors.slice(),
        keypoints: points.map((p) => ({
          x: 500 + (500 * (p.x - centres[j][0])) / (H - p.z),
          y: 500 - (500 * (p.y - centres[j][1])) / (H - p.z),
          scale: 1,
        })),
      })),
      { invalidateMatches: false },
    )
    await useMatchesStore().matchAll(images.images, {
      strategy: 'exhaustive',
      subsetGate: false,
      minMatches: 8,
      maxIters: 200,
      overwrite: true,
    })
    await poses.addPoses(
      centres.map(([x, y], j) => ({
        imageName: `hold-${j}`,
        x: X0 + x,
        y: Y0 + y,
        z: H,
        accXYZ: 0.5,
        verticalDatum: 'ellipsoidal',
      })),
      'EPSG:32633',
    )
    // The reference: 1 m cells over 120 m.
    const m = 120
    const ref = new Float32Array(m * m)
    for (let r = 0; r < m; r++) for (let c = 0; c < m; c++) ref[r * m + c] = ground(c + 0.5 - 60, 60 - (r + 0.5))
    const meta = await external.importRaster(
      new File(
        [
          writeGeoTiff({
            width: m,
            height: m,
            samples: [{ bits: 32, format: 3 }],
            photometric: 1,
            data: new Uint8Array(ref.buffer),
            pixelScale: [1, 1, 0],
            tiepoint: [0, 0, 0, X0 - 60, Y0 + 60, 0],
            geoKeys: geoKeysForEpsg(32633, false),
          }),
        ],
        'ground.tif',
      ),
      { forceKind: 'dem' },
    )
    // Both heights in one declared datum, so the DEM may set the height too.
    await external.setRasterAccuracy(meta.id, { verticalDatum: 'ellipsoidal' })
    await recon.reconstruct({ demHold: { referenceId: meta.id, stableSetId: null, sigma: 0.5 } })
    const g = await recon.georeference()
    return {
      method: g?.method ?? null,
      status: recon.reconStatus,
      cameras: recon.mainSparseCloud?.cameras?.size ?? 0,
      hold: JSON.parse(JSON.stringify(recon.summary?.demHold ?? null)),
    }
  })
  expect(res.status).toBe('done')
  expect(res.cameras).toBe(4)
  expect(res.hold).toMatchObject({ reference: 'ground.tif', frame: 'cameras' })
  expect(res.hold.rounds).toHaveLength(2)
  expect(res.hold.rounds[0].used).toBeGreaterThan(300)
  expect(res.hold.after.nmad).toBeLessThan(0.3)
  // Placed by camera positions alone: the model keeps the frame the hold put it in, on
  // the DEM, not a refit to the cameras.
  expect(Math.abs(res.hold.after.median)).toBeLessThan(0.1)
  expect(res.method).toBe('dem-hold')
})

test("footprints from poses follow the terrain tiles, in the cameras' vertical datum", async ({ page }) => {
  await page.goto(harness)
  // Flat Terrarium terrain at 500 m: 129·256 + 244 − 32768.
  const png = await page.evaluate(async () => {
    const c = new OffscreenCanvas(256, 256),
      ctx = c.getContext('2d')
    ctx.fillStyle = 'rgb(129,244,0)'
    ctx.fillRect(0, 0, 256, 256)
    const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())
    return btoa(String.fromCharCode(...bytes))
  })
  let tiles = 0
  await page.route('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/**', (route) => {
    tiles++
    return route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from(png, 'base64') })
  })
  const spans = await page.evaluate(async () => {
    const { poses, footprints } = window.workflowTools
    await poses.addPoses([{ imageName: 'a.jpg', x: 8.5, y: 50, z: 1500, omega: 0, phi: 0, kappa: 0 }], 'EPSG:4326')
    const intrinsics = { focal: 1000, width: 1000, height: 800 }
    const span = async (settings) => {
      await footprints.computeFootprints({ intrinsics, ...settings })
      const ring = footprints.sets.find((s) => s.source === 'computed').footprints[0].rings[0]
      const xs = ring.map((p) => p[0])
      return Math.max(...xs) - Math.min(...xs)
    }
    return {
      terrain: await span({ ground: 'dem', demSource: 'terrain' }),
      plane: await span({ ground: 'absolute', groundElev: 500 }),
      // Ellipsoidal camera heights: the EGM96 terrain is raised by the geoid
      // undulation there (~+48 m at 50° N 8.5° E), so the cameras sit lower above it.
      ellipsoidal: await span({ ground: 'dem', demSource: 'terrain', poseDatum: 'ellipsoidal' }),
      sets: footprints.sets.length,
    }
  })
  expect(tiles).toBeGreaterThan(0)
  expect(spans.terrain).toBeCloseTo(spans.plane, 9)
  expect(spans.ellipsoidal / spans.terrain).toBeGreaterThan(0.94)
  expect(spans.ellipsoidal / spans.terrain).toBeLessThan(0.96)
  expect(spans.sets).toBe(1)

  // Cancel (the progress window aborts the signal): the download stops and no layer is added.
  const stopped = await page.evaluate(async () => {
    const { footprints } = window.workflowTools
    const controller = new AbortController()
    controller.abort()
    const before = footprints.sets.length
    const r = await footprints.computeFootprints(
      { intrinsics: { focal: 1000, width: 1000, height: 800 }, ground: 'dem', demSource: 'terrain' },
      { signal: controller.signal },
    )
    return { cancelled: r.cancelled, added: footprints.sets.length - before }
  })
  expect(stopped).toEqual({ cancelled: true, added: 0 })

  // The dialog: terrain is the default ground, the plane modes swap in their own field.
  await page.getByRole('button', { name: 'Footprints', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Terrain model', pressed: true })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Terrain model' })).toHaveValue('terrain')
  await page.getByRole('combobox', { name: 'Camera heights' }).selectOption('ellipsoidal')
  await expect(
    page.getByText(/the camera heights are Ellipsoidal \(WGS 84\), and the terrain .* is converted to it/),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Fixed elevation' }).click()
  await expect(page.getByRole('spinbutton', { name: 'Ground elevation' })).toHaveValue('0')
  await page.getByRole('button', { name: 'Terrain model' }).click()
  // No sensor behind the pose: the manual intrinsics fallback is on and must be filled.
  await page.getByRole('spinbutton', { name: 'Focal' }).fill('1000')
  await page.getByRole('combobox', { name: 'Unit' }).selectOption('px')
  await page.getByRole('spinbutton', { name: 'Image width (px)' }).fill('1000')
  await page.getByRole('spinbutton', { name: 'Image height (px)' }).fill('800')
  await page.getByRole('button', { name: 'Compute footprints' }).click()
  await expect(page.locator('#footprints')).toHaveText('1')
})

// Find GCPs ▸ Sentinel-2: the catalogue and the band COGs are served here (with HTTP
// ranges, as S3 answers), so the test runs offline; the worker reads them over fetch.
// The fixture is built in Node: the GeoTIFF writer is pure.
test('Find GCPs fetches a Sentinel-2 window over the search area as a reference orthophoto', async ({
  page,
  context,
}) => {
  test.setTimeout(60000)
  const { writeCog, geoKeysForEpsg } = await import('../../src/core/products/geotiff.js')
  const { default: proj4 } = await import('proj4')
  const utm = '+proj=utm +zone=20 +south +datum=WGS84 +units=m +no_defs'
  // The search area: a 4 km box at Neko Harbour. The scene: 1,200 px of 10 m, its
  // corner 6 km west and north of the box's centre; a strip on the west edge is empty.
  const [cx, cy] = proj4('EPSG:4326', utm, [-62.55, -64.84]).map(Math.round)
  const N = 1200,
    x0 = cx - 6000,
    y0 = cy + 6000
  const files = {}
  for (const [k, name] of ['B04', 'B03', 'B02'].entries()) {
    const data = new Uint16Array(N * N)
    for (let r = 0; r < N; r++)
      for (let c = 0; c < N; c++) data[r * N + c] = c < 50 ? 0 : 1000 + ((r * 7 + c * 3 + k * 500) % 12000)
    files[name] = Buffer.from(
      writeCog({
        width: N,
        height: N,
        samples: [{ bits: 16, format: 1 }],
        photometric: 1,
        data,
        pixelScale: [10, 10, 0],
        tiepoint: [0, 0, 0, x0, y0, 0],
        geoKeys: geoKeysForEpsg(32720, false),
        tileSize: 256,
      }),
    )
  }
  const [sw, ne] = [
    [x0, y0 - N * 10],
    [x0 + N * 10, y0],
  ].map((p) => proj4(utm, 'EPSG:4326', p))
  const asset = (b) => ({
    'href': `https://sentinel-cogs.test/T20DNP/${b}.tif`,
    'proj:shape': [N, N],
    'proj:transform': [10, 0, x0, 0, -10, y0],
  })
  const scene = (id, cloud, date) => ({
    id,
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [sw[0], sw[1]],
          [ne[0], sw[1]],
          [ne[0], ne[1]],
          [sw[0], ne[1]],
          [sw[0], sw[1]],
        ],
      ],
    },
    properties: {
      'datetime': `${date}T13:20:36Z`,
      'grid:code': 'MGRS-20DNP',
      'proj:epsg': 32720,
      'eo:cloud_cover': cloud,
      's2:snow_ice_percentage': 44,
      's2:nodata_pixel_percentage': 0,
    },
    assets: { red: asset('B04'), green: asset('B03'), blue: asset('B02') },
  })
  const collection = {
    type: 'FeatureCollection',
    features: [scene('cloudy', 15, '2024-02-01'), scene('clear', 2, '2025-03-23')],
  }

  await page.goto(harness)
  await page.evaluate(
    async ([cx, cy]) => {
      const { projects, footprints } = window.workflowTools
      projects.projects = [{ id: 's2', crs: 'EPSG:3031' }]
      projects.currentProjectId = 's2'
      const box = [
        [cx - 2000, cy - 2000],
        [cx + 2000, cy - 2000],
        [cx + 2000, cy + 2000],
        [cx - 2000, cy + 2000],
        [cx - 2000, cy - 2000],
      ]
      await footprints.addFootprints([{ name: 'Neko', rings: [box] }], 'EPSG:32720', 'Neko box')
    },
    [cx, cy],
  )
  let searched = null
  await context.route('https://earth-search.aws.element84.com/v1/search', async (route) => {
    searched = route.request().postDataJSON()
    await route.fulfill({ json: collection, headers: { 'Access-Control-Allow-Origin': '*' } })
  })
  await context.route('https://sentinel-cogs.test/**', async (route) => {
    const body =
      files[
        route
          .request()
          .url()
          .match(/(B0\d)\.tif$/)[1]
      ]
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Range, Content-Length',
    }
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: { ...cors, 'Access-Control-Allow-Headers': 'range' } })
    const m = /bytes=(\d+)-(\d*)/.exec((await route.request().allHeaders()).range ?? '')
    if (!m) return route.fulfill({ body, headers: cors })
    const a = Number(m[1]),
      b = Math.min(body.length - 1, m[2] ? Number(m[2]) : body.length - 1)
    await route.fulfill({
      status: 206,
      body: body.subarray(a, b + 1),
      headers: { ...cors, 'Content-Range': `bytes ${a}-${b}/${body.length}`, 'Accept-Ranges': 'bytes' },
    })
  })

  await page.getByRole('button', { name: 'Find GCPs', exact: true }).click()
  await page.getByRole('combobox', { name: /Search area/ }).selectOption({ label: 'Neko box' })
  await page.getByRole('button', { name: 'Sentinel-2…' }).click()
  await expect(
    page.getByText(/Around the polygons of “Neko box”: 4 × 4 km, centred on 64\.\d+° S, 62\.\d+° W/),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Search scenes' }).click()
  // The clearer scene first, and chosen.
  await expect(page.getByRole('button', { name: 'Fetch 2025-03-23' })).toBeEnabled()
  expect(searched).toMatchObject({ collections: ['sentinel-2-l2a'], query: { 'eo:cloud_cover': { lt: 20 } } })
  await page.getByRole('button', { name: 'Fetch 2025-03-23' }).click()
  await expect(page.getByRole('combobox', { name: 'Reference orthophoto' })).toHaveValue(/.+/, { timeout: 30000 })
  const raster = await page.evaluate(() => {
    const r = window.workflowTools.external.rasters[0]
    return { name: r.name, crs: r.crs, width: r.width, height: r.height, bands: r.bands, sigma: r.horizontalAccuracy }
  })
  // The 4 km box plus 1 km each side: 600 px of 10 m, and a pixel more where the box's
  // round trip through the project CRS and lon/lat rounds outward.
  expect(raster).toMatchObject({ name: 'Sentinel-2 2025-03-23 20DNP.tif', crs: 'EPSG:32720', bands: 3, sigma: 8 })
  for (const side of [raster.width, raster.height]) expect(side >= 600 && side <= 602).toBe(true)
})
