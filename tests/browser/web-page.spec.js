// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { createServer } from 'node:http'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, normalize } from 'node:path'
import { unzipStore } from '../../src/utils/zip.js'

// Export ▸ Web Page on the saved five-photo Aukerman project: the .zip, unpacked on a plain
// static file server, opens as a page with a map and a 3D view, reads the DEM's heights,
// and asks no other site for anything.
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
  // The saved products are in the local frame (metric, from the scale bar): placed in UTM
  // 17N where Aukerman Park is. → the DEM's truth to check the page against.
  return page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const { ensureProjection, transform } = await import('/src/core/crs.js')
    const recon = useReconstructionStore()
    for (const p of [recon.ortho, recon.dem])
      if (p) Object.assign(p, { crs: 'EPSG:32617', originX: 437000, originY: 4572800 })
    await ensureProjection('EPSG:32617')
    const d = recon.dem
    // Cells with their neighbours: the page's height there lies between theirs.
    const truth = []
    for (let r = 10; r < d.height - 10; r += 7)
      for (let c = 10; c < d.width - 10; c += 11) {
        const near = []
        for (let j = -1; j <= 1; j++)
          for (let i = -1; i <= 1; i++) {
            const k = (r + j) * d.width + c + i
            near.push(d.mask && !d.mask[k] ? NaN : d.data[k])
          }
        if (!near.every(Number.isFinite)) continue
        const [lon, lat] = transform([d.originX + (c + 0.5) * d.gsd, d.originY - (r + 0.5) * d.gsd], d.crs, 'EPSG:4326')
        truth.push({ lon, lat, low: Math.min(...near), high: Math.max(...near) })
      }
    return { truth, kinds: recon.clouds.map((x) => x.kind) }
  })
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' }
/** A static server without Range requests or anything else a plain host may lack. */
async function serve(root) {
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/\/$/, '/index.html')
    try {
      const body = readFileSync(join(root, path))
      res.writeHead(200, { 'Content-Type': MIME[extname(path)] ?? 'application/octet-stream' }).end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise((r) => server.close(r)) }
}

test('exports the results as a page that works on a plain web host', async ({ page, context }) => {
  test.setTimeout(240_000)
  const { truth } = await openFixture(page)
  expect(truth.length).toBeGreaterThan(5)

  await page.getByRole('tab', { name: 'Export', exact: true }).click()
  await page.locator('.ribbon').getByRole('button', { name: 'Web Page', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Export Web Page' })
  await expect(dialog.getByText(/About \d+ files/)).toBeVisible()
  await dialog.getByLabel('Title', { exact: true }).fill('Park <b>& field</b>')
  await dialog.getByLabel('Note').fill('Survey for the city')
  // A 3D model too, whichever the project has.
  for (const label of ['Mesh', 'Point cloud']) {
    const select = dialog.getByLabel(label, { exact: true })
    if ((await select.isEnabled()) && !(await select.inputValue())) await select.selectOption({ index: 1 })
  }
  await test.info().attach('dialog', { body: await dialog.screenshot(), contentType: 'image/png' })
  const download = page.waitForEvent('download', { timeout: 120_000 })
  await dialog.getByRole('button', { name: 'Export page' }).click()
  const d = await download
  expect(d.suggestedFilename()).toMatch(/-web-page\.zip$/)

  const root = test.info().outputPath('site')
  const files = unzipStore(new Uint8Array(readFileSync(await d.path())))
  expect(new Set(files.map((f) => f.name)).size).toBe(files.length)
  for (const { name, data } of files) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), data)
  }
  // Nothing the user did not ask for.
  const share = JSON.parse(readFileSync(join(root, 'share.json'), 'utf8'))
  expect(share.map).not.toHaveProperty('cameras')
  expect(share).not.toHaveProperty('downloads')
  expect(files.some((f) => /\.(jpe?g|tiff?)$/i.test(f.name) && !f.name.startsWith('mesh/'))).toBe(false)

  const host = await serve(root)
  const errors = [],
    requests = []
  const site = await context.newPage()
  site.on('pageerror', (e) => errors.push(e.message))
  site.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  site.on('request', (r) => requests.push(r.url()))
  site.on(
    'response',
    (r) => r.status() >= 400 && !/\/(ortho|dem)\/\d/.test(r.url()) && errors.push(`${r.status()} ${r.url()}`),
  )
  try {
    await site.goto(host.url)
    await expect(site.getByRole('heading', { level: 1 })).toHaveText('Park <b>& field</b>')
    await expect(site.getByText('Survey for the city')).toBeVisible()
    await site.waitForFunction(() => window.websfmShare?.ready)
    // The map draws the orthophoto: more than the page's plain background.
    const colours = () =>
      site.evaluate(() => {
        // The page is ready before the map's first frame, which makes the canvas.
        const c = document.querySelector('#map canvas')
        if (!c?.width) return 0
        const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height)
        const seen = new Set()
        for (let i = 0; i < data.length; i += 4 * 97)
          if (data[i + 3]) seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2])
        return seen.size
      })
    await expect.poll(colours).toBeGreaterThan(200)
    // The elevation lies over the orthophoto, off at first; its colours replace the photo's.
    const middle = () =>
      site.evaluate(() => {
        const c = document.querySelector('#map canvas')
        return [...c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data].slice(0, 3).join()
      })
    const elevation = site.getByRole('checkbox', { name: 'Elevation' })
    const opacity = site.getByRole('slider', { name: 'Elevation opacity' })
    await expect(elevation).not.toBeChecked()
    await expect(opacity).toBeHidden()
    const photo = await middle()
    await elevation.check()
    await expect.poll(middle).not.toBe(photo)
    await expect(opacity).toBeVisible()
    await opacity.fill('0')
    await expect.poll(middle).toBe(photo)
    await elevation.uncheck()
    // The heights are the DEM's.
    const read = (points) =>
      site.evaluate((ps) => ps.map((p) => window.websfmShare.views.map.height(p.lon, p.lat)), points)
    await expect.poll(async () => (await read(truth))[0]).not.toBeNull()
    const got = await read(truth)
    for (const [i, p] of truth.entries()) {
      expect(got[i], `height ${i}`).toBeGreaterThan(p.low - 0.01)
      expect(got[i], `height ${i}`).toBeLessThan(p.high + 0.01)
    }
    await test.info().attach('map', { body: await site.screenshot(), contentType: 'image/png' })

    // A distance over the map is the ground's.
    await site.getByRole('button', { name: 'Distance' }).click()
    const box = await site.locator('#map').boundingBox()
    await site.mouse.click(box.x + box.width * 0.35, box.y + box.height / 2)
    await site.mouse.dblclick(box.x + box.width * 0.6, box.y + box.height / 2)
    await expect(site.locator('.result').first()).toHaveText(/^[\d.,]+ m$/)

    await site.getByRole('button', { name: '3D' }).click()
    await expect
      .poll(() =>
        site.evaluate(() => {
          const m = window.websfmShare.views.model
          let n = 0
          m?.tiles.group.traverse((o) => (n += o.geometry?.attributes.position.count ?? 0))
          return n
        }),
      )
      .toBeGreaterThan(1000)
    await site.waitForTimeout(500)
    await test.info().attach('model', { body: await site.screenshot(), contentType: 'image/png' })
    expect(requests.filter((u) => !u.startsWith(host.url) && !u.startsWith('data:') && !u.startsWith('blob:'))).toEqual(
      [],
    )
    expect(errors.filter((e) => !/404/.test(e))).toEqual([])
  } finally {
    await site.close()
    await host.close()
  }
})

test('exports swipe comparison, DEM of difference and vector layers on the shared page', async ({ page, context }) => {
  test.setTimeout(240_000)
  const { truth } = await openFixture(page)

  // Add a second DEM shifted down by 1.5 m and a contour/line vector layer in EPSG:32617.
  await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const { useFootprintsStore } = await import('/src/stores/useFootprintsStore.js')
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    useProjectsStore().currentCrs = 'EPSG:32617'
    const recon = useReconstructionStore()
    const base = recon.dem
    const data2 = Float32Array.from(base.data, (v) => (Number.isFinite(v) ? v - 1.5 : v))
    recon.rasterProducts.push({
      ...base,
      id: 'dem-earlier',
      name: 'Earlier DEM',
      cog: null,
      data: data2,
      zMin: base.zMin - 1.5,
      zMax: base.zMax - 1.5,
    })
    useFootprintsStore().sets.push({
      id: 'vec-ridge',
      name: 'Survey lines',
      kind: 'lines',
      source: 'imported',
      visible: true,
      footprints: [
        {
          id: 'l1',
          name: 'Line 1',
          lines: [
            [
              [base.originX + 5, base.originY - 5],
              [base.originX + 25, base.originY - 25],
            ],
          ],
        },
      ],
    })
  })

  await page.getByRole('tab', { name: 'Export', exact: true }).click()
  await page.locator('.ribbon').getByRole('button', { name: 'Web Page', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Export Web Page' })
  await dialog.getByLabel('Compare with').selectOption({ label: 'Earlier DEM' })
  await dialog.getByLabel('Include DEM of difference').check()
  await dialog.getByLabel(/Show visible vector layers/).check()
  await dialog.getByLabel(/Offer the orthophoto and the DEM for download/).check()

  const download = page.waitForEvent('download', { timeout: 120_000 })
  await dialog.getByRole('button', { name: 'Export page' }).click()
  const d = await download

  const root = test.info().outputPath('site-compare')
  const files = unzipStore(new Uint8Array(readFileSync(await d.path())))
  for (const { name, data } of files) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), data)
  }
  const share = JSON.parse(readFileSync(join(root, 'share.json'), 'utf8'))
  expect(share.map.compare).toMatchObject({ name: 'Earlier DEM', kind: 'dem' })
  expect(share.map.dod).toMatchObject({ ramp: 'rdbu', unit: 'm' })
  expect(share.map.vectors.layers).toEqual([{ id: 'vec-ridge', name: 'Survey lines', kind: 'lines' }])
  expect(share.downloads.map((x) => x.kind).sort()).toEqual(['dem', 'ortho'])

  const host = await serve(root)
  const site = await context.newPage()
  try {
    await site.goto(host.url)
    await site.waitForFunction(() => window.websfmShare?.ready)
    const slider = site.getByRole('slider', { name: 'Comparison split' })
    await expect(slider).toBeVisible()
    await slider.focus()
    await site.keyboard.press('ArrowRight')
    expect(await site.evaluate(() => window.websfmShare.views.map.split)).toBeCloseTo(0.55, 2)

    await expect(site.getByRole('checkbox', { name: 'DEM of difference' })).toBeVisible()
    await expect(site.getByRole('checkbox', { name: 'Survey lines' })).toBeChecked()

    const p = truth[0]
    await expect
      .poll(() => site.evaluate((pt) => window.websfmShare.views.map.dodHeight(pt.lon, pt.lat), p))
      .not.toBeNull()
    const dz = await site.evaluate((pt) => window.websfmShare.views.map.dodHeight(pt.lon, pt.lat), p)
    expect(dz).toBeGreaterThan(1.3)
    expect(dz).toBeLessThan(1.7)
  } finally {
    await site.close()
    await host.close()
  }
})
