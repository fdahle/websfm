// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'
import { readFile } from 'node:fs/promises'

// Export Mesh ▸ Reduce to triangles: the file is decimated (core/products/meshDecimate.js
// through the store's decimatedMesh) while the project's mesh and its list stay as they are.

test('a mesh exported with Reduce to triangles is decimated in the file only', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  // A 30 × 30 grid surface: 1,682 triangles.
  await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const N = 30
    const pos = new Float64Array(N * N * 3),
      col = new Uint8Array(N * N * 3).fill(180)
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) pos.set([i, j, Math.sin(i / 4) * Math.cos(j / 5)], (j * N + i) * 3)
    const idx = []
    for (let j = 0; j < N - 1; j++)
      for (let i = 0; i < N - 1; i++) {
        const a = j * N + i
        idx.push(a, a + 1, a + N, a + 1, a + N + 1, a + N)
      }
    useReconstructionStore().importCloud(
      { nVerts: N * N, count: idx.length / 3, pos, idx: Uint32Array.from(idx), col },
      'surface.ply',
    )
  })
  await page.getByRole('button', { name: /Reference Data/ }).click()
  await page.locator('.list-item').filter({ hasText: 'surface.ply' }).click({ button: 'right' })
  await page.locator('.ctx-menu').getByRole('button', { name: 'Download…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export Mesh' })
  await dialog.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="ply-ascii"]').click()
  await expect(dialog).toContainText('Writes all 1,682 triangles.')
  await dialog.getByLabel('Reduce to triangles').fill('400')
  await expect(dialog).toContainText('Reduces 1,682 triangles to about 400')

  const pending = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const text = (await readFile(await (await pending).path())).toString('latin1')
  const faces = Number(/element face (\d+)/.exec(text)[1])
  const vertices = Number(/element vertex (\d+)/.exec(text)[1])
  expect(faces).toBeLessThanOrEqual(400)
  expect(faces).toBeGreaterThan(300)
  expect(vertices).toBeLessThan(900)
  // The grid's corners are on its outline, which the reduction keeps in place.
  const verts = text
    .split('end_header')[1]
    .trim()
    .split('\n')
    .slice(0, vertices)
    .map((l) => l.trim().split(/\s+/).slice(0, 2).map(Number))
  for (const [x, y] of [
    [0, 0],
    [29, 0],
    [0, 29],
    [29, 29],
  ])
    expect(verts.some((v) => v[0] === x && v[1] === y)).toBe(true)

  // The project's mesh is untouched, and no mesh was added.
  const meshes = await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    return useReconstructionStore()
      .clouds.filter((c) => c.kind === 'mesh')
      .map((c) => c.count)
  })
  expect(meshes).toEqual([1682])
  expect(errors).toEqual([])
})
