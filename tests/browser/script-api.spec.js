// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'

// window.websfm (composables/useOperations.js): a script lists the operations, checks
// one, runs it and reads the result, on the example project. The project's photos are
// served by a route (CI has no examples/ folder), textured so detection finds keypoints.
async function serveExample(page) {
  await page.goto('/tests/browser/harness.html')
  const photo = async (seed) =>
    Buffer.from(
      await page.evaluate((seed) => {
        const canvas = document.createElement('canvas')
        canvas.width = 320
        canvas.height = 240
        const ctx = canvas.getContext('2d')
        let s = seed
        const rand = () => (s = (s * 16807) % 2147483647) / 2147483647
        ctx.fillStyle = '#777'
        ctx.fillRect(0, 0, 320, 240)
        for (let i = 0; i < 400; i++) {
          const v = Math.floor(rand() * 255)
          ctx.fillStyle = `rgb(${v},${255 - v},${(v * 7) % 255})`
          ctx.fillRect(rand() * 320, rand() * 240, 4 + rand() * 18, 4 + rand() * 18)
        }
        return canvas.toDataURL('image/jpeg', 0.95).split(',')[1]
      }, seed),
      'base64',
    )
  const photos = { 'A.JPG': await photo(7), 'B.JPG': await photo(11) }
  const files = Object.entries(photos).map(([name, b]) => ({ name, bytes: b.length }))
  await page.route('**/examples/aukerman/manifest.json', (route) => route.fulfill({ json: { files } }))
  await page.route('**/examples/aukerman/*.JPG', (route) =>
    route.fulfill({ body: photos[route.request().url().split('/').pop()], contentType: 'image/jpeg' }),
  )
}

test('a script lists, checks and runs operations through window.websfm, and reads the result', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await serveExample(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'example project' }).click()
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const { useImagesStore } = await import('/src/stores/useImagesStore.js')
        return useImagesStore().images.length
      }),
    )
    .toBe(2)

  // The list: plain data, every kind.
  const listed = await page.evaluate(() => ({
    version: window.websfm.version,
    ids: window.websfm.list().map((o) => o.id),
    detect: window.websfm.list().find((o) => o.id === 'run_detect'),
  }))
  expect(listed.version).toMatch(/^\d+\.\d+\.\d+/)
  expect(listed.ids).toEqual(expect.arrayContaining(['run_detect', 'run_dense', 'edit_image_disable', 'read_log']))
  expect(listed.detect.inputSchema.properties.preset.enum).toContain('low')

  // A check says why not, in the user's terms, before anything runs.
  const checks = await page.evaluate(() => ({
    dense: window.websfm.check('run_dense', {}),
    bad: window.websfm.check('run_detect', { maxKeypoints: 'many' }),
    detect: window.websfm.check('run_detect', { preset: 'low' }),
  }))
  expect(checks.dense.reason).toMatch(/depth maps/)
  expect(checks.bad.reason).toMatch(/maxKeypoints is a number/)
  expect(checks.detect).toBeNull()

  // A run: the progress dialog says a script started it; the result waits for the end.
  await page.evaluate(() => {
    window.__detect = window.websfm.run('run_detect', { preset: 'low' })
  })
  await expect(page.locator('#progress-title')).toHaveText(/^Script: /)
  const run = await page.evaluate(() => window.__detect)
  expect(run).toMatchObject({ ok: true, cancelled: false, console: 'run detect preset=low' })
  expect(run.seconds).toBeGreaterThan(0)
  expect(run.log.some((l) => l.level === 'success' && l.source === 'Detection')).toBe(true)
  expect(run.log.some((l) => l.level === 'debug')).toBe(false)
  const kp = await page.evaluate(async () => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    return useImagesStore().images.map((i) => i.kpCount)
  })
  expect(kp.every((n) => n > 0)).toBe(true)
  await expect(page.locator('#progress-title')).toHaveCount(0)

  // An edit, by name, made by the store call the console line makes.
  const edit = await page.evaluate(() => window.websfm.run('edit_image_disable', { images: ['A.JPG'] }))
  expect(edit).toMatchObject({ ok: true, console: 'image disable A.JPG' })
  const enabled = await page.evaluate(async () => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    return Object.fromEntries(useImagesStore().images.map((i) => [i.name, i.enabled !== false]))
  })
  expect(enabled).toEqual({ 'A.JPG': false, 'B.JPG': true })
  const missing = await page.evaluate(() => window.websfm.run('edit_image_enable', { images: ['C.JPG'] }))
  expect(missing).toMatchObject({ ok: false, reason: 'No image named "C.JPG"' })

  // A read answers with text and changes nothing; a run is not a read.
  const read = await page.evaluate(() => window.websfm.read('read_log', { contains: 'Script ›' }))
  expect(read.ok).toBe(true)
  expect(read.text).toContain('Script › run detect preset=low')
  expect(read.text).toContain('Script › image disable A.JPG')
  expect((await page.evaluate(() => window.websfm.read('run_detect', {}))).reason).toMatch(/not a read/)
  expect(await page.evaluate(() => window.websfm.cancel())).toBe(false)

  // The API cannot be changed from outside.
  expect(
    await page.evaluate(() => {
      window.websfm.list()[0].id = 'changed'
      return window.websfm.list()[0].id
    }),
  ).not.toBe('changed')
  expect(errors).toEqual([])
})

test('a script creates a project, adds photos to it and exports, without a dialog', async ({ page }) => {
  await page.goto('/')
  await page.waitForFunction(() => window.websfm?.newProject)
  const r = await page.evaluate(async () => {
    const { websfm } = window
    const photo = async (name, hue) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 240 })
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = `hsl(${hue} 60% 50%)`
      ctx.fillRect(0, 0, 320, 240)
      const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg'))
      return new File([blob], name, { type: 'image/jpeg' })
    }
    const files = [await photo('A.JPG', 20), await photo('B.JPG', 200)]
    return {
      early: await websfm.addPhotos(files),
      project: await websfm.newProject({ name: 'From a script', type: 'aerial', crs: 'EPSG:32632' }),
      added: await websfm.addPhotos(files),
      again: await websfm.addPhotos(files.slice(0, 1)),
      noCloud: await websfm.exportResult('cloud', { format: 'laz' }),
      noFormat: await websfm.exportResult('cloud', { format: 'doc' }),
    }
  })
  expect(r.early).toMatchObject({ ok: false, reason: 'No project is open' })
  expect(r.project.ok).toBe(true)
  expect(r.added).toEqual({ ok: true, added: 2, skipped: 0, photos: 2, crs: null })
  expect(r.again).toEqual({ ok: true, added: 0, skipped: 1, photos: 2, crs: null })
  expect(r.noCloud).toEqual({ ok: false, reason: 'There is no dense cloud' })
  expect(r.noFormat.reason).toMatch(/has no format "doc"/)
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // A dense cloud, as Dense Cloud leaves one, goes out as a download.
  await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    useReconstructionStore().clouds.push({
      ...{ id: 'd', name: 'Dense cloud', kind: 'dense', createdAt: 1, count: 3 },
      pos: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      col: new Uint8Array(9).fill(128),
      nrm: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    })
  })
  const download = page.waitForEvent('download')
  const out = await page.evaluate(() => window.websfm.exportResult('cloud', { format: 'ply-ascii' }))
  expect(out).toMatchObject({ ok: true })
  expect((await download).suggestedFilename()).toMatch(/\.ply$/)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

// A script that does not wait: the call is made the moment the API is there, while the app
// still reads its project list. The start must not open New Project over the script's one.
// The CRS, in no catalogue, is looked up on a slow epsg.io, so that a project not waiting
// for the start is still being made when the start finds none.
test('a project a script creates while the app starts has no dialog over it', async ({ page }) => {
  await page.route('https://epsg.io/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.fulfill({
      body: '+proj=utm +zone=32 +datum=WGS84 +units=m +no_defs',
      headers: { 'access-control-allow-origin': '*' },
    })
  })
  await page.addInitScript(() => {
    window.__early = new Promise((resolve) => {
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = () => {
        if (!window.websfm?.newProject) return port2.postMessage(0)
        port1.close()
        resolve(window.websfm.newProject({ name: 'Early', type: 'aerial', crs: 'EPSG:999901' }))
      }
      port2.postMessage(0)
    })
  })
  await page.goto('/')
  expect(await page.evaluate(() => window.__early)).toMatchObject({ ok: true })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const made = await page.evaluate(async () => {
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const { projects, currentProjectName, currentCrs } = useProjectsStore()
    return { listed: projects.map((p) => p.name), open: currentProjectName, crs: currentCrs }
  })
  expect(made).toEqual({ listed: ['Early'], open: 'Early', crs: 'EPSG:999901' })
})
