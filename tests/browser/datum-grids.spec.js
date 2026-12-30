// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'

// A CRS whose datum shift needs a grid file (British National Grid, OSTN15): the picker
// says a Helmert shift stands in, Load grid file… takes the grid, which then serves the
// CRS and stays in browser storage, and Settings ▸ Storage removes it again.

// An NTv2 grid of no shift over Great Britain (the format proj4 reads).
function ntv2() {
  const [w, e, s, n, step] = [-9, 3, 49, 61, 1]
  const cols = (e - w) / step + 1,
    rows = (n - s) / step + 1,
    count = cols * rows
  const buf = Buffer.alloc(176 + 176 + count * 16 + 16)
  const key = (off, k) => buf.write(k.padEnd(8), off, 'latin1')
  const int = (off, k, v) => (key(off, k), buf.writeInt32LE(v, off + 8))
  const dbl = (off, k, v) => (key(off, k), buf.writeDoubleLE(v, off + 8))
  const str = (off, k, v) => (key(off, k), key(off + 8, v))
  int(0, 'NUM_OREC', 11)
  int(16, 'NUM_SREC', 11)
  int(32, 'NUM_FILE', 1)
  str(48, 'GS_TYPE', 'SECONDS')
  ;['VERSION', 'SYSTEM_F', 'SYSTEM_T'].forEach((k, i) => str(64 + 16 * i, k, 'TEST'))
  ;['MAJOR_F', 'MINOR_F', 'MAJOR_T', 'MINOR_T'].forEach((k, i) => dbl(112 + 16 * i, k, 6378137))
  const g = 176
  ;['SUB_NAME', 'PARENT', 'CREATED', 'UPDATED'].forEach((k, i) => str(g + 16 * i, k, 'TEST'))
  dbl(g + 64, 'S_LAT', s * 3600)
  dbl(g + 80, 'N_LAT', n * 3600)
  dbl(g + 96, 'E_LONG', -e * 3600)
  dbl(g + 112, 'W_LONG', -w * 3600)
  dbl(g + 128, 'LAT_INC', step * 3600)
  dbl(g + 144, 'LONG_INC', step * 3600)
  int(g + 160, 'GS_COUNT', count)
  key(g + 176 + count * 16, 'END')
  return buf
}

const GRID = 'OSTN15_NTv2_OSGBtoETRS.gsb'

test('a datum grid loaded in the CRS picker replaces the Helmert stand-in', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough')
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await page.evaluate(async () => {
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const { useModalsStore } = await import('/src/stores/useModalsStore.js')
    const projects = useProjectsStore()
    await projects.setProjectCrs(projects.currentProjectId, 'EPSG:27700')
    useModalsStore().projectSettingsOpen = true
  })
  const dialog = page.getByRole('dialog', { name: 'Project Settings' })
  await expect(dialog.locator('.crs-grid')).toContainText(`Helmert shift in place of the grid ${GRID}`)

  const chooser = page.waitForEvent('filechooser')
  await dialog.getByRole('button', { name: 'Load grid file…' }).click()
  await (await chooser).setFiles({ name: 'my-grid.gsb', mimeType: 'application/octet-stream', buffer: ntv2() })
  await expect(dialog.getByText(`Datum grid ${GRID} in use.`)).toBeVisible()
  await expect(dialog.locator('.crs-grid')).toHaveCount(0)

  const state = await page.evaluate(async () => {
    const opfs = await import('/src/utils/opfs.js')
    const crs = await import('/src/core/crs.js')
    const { useLog } = await import('/src/composables/useLog.js')
    return {
      stored: await opfs.listDatumGrids(),
      def: crs.projDefinition('EPSG:27700'),
      // Grid of no shift: the Airy coordinates read on WGS 84's axes, no Helmert offset.
      lonlat: crs.transform([400000, 300000], 'EPSG:27700', 'EPSG:4326'),
      line: useLog()
        .entries.value.map((e) => e.message)
        .find((m) => m.startsWith('Datum grid')),
    }
  })
  expect(state.stored.map((g) => g.name)).toEqual([GRID])
  expect(state.def).toContain(`+nadgrids=${GRID}`)
  expect(state.lonlat.every(Number.isFinite)).toBe(true)
  expect(state.line).toMatch(/loaded from "my-grid\.gsb": 1 subgrid, 169 nodes; EPSG:27700 now transforms with it/)

  // Settings ▸ Storage lists it and removes it; the CRS is back on its stand-in.
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const { useModalsStore } = await import('/src/stores/useModalsStore.js')
    useModalsStore().settingsOpen = true
  })
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('tab', { name: 'Storage' }).click()
  await expect(settings.getByText(`Loaded: ${GRID}`)).toBeVisible()
  await settings.getByRole('button', { name: 'Remove grids' }).click()
  await page.getByRole('dialog', { name: 'Remove the datum grids?' }).getByRole('button', { name: 'Remove' }).click()
  await expect(settings.getByText('None loaded.', { exact: false }).first()).toBeVisible()
  const after = await page.evaluate(async () => {
    const opfs = await import('/src/utils/opfs.js')
    const crs = await import('/src/core/crs.js')
    return { stored: await opfs.listDatumGrids(), fallback: crs.crsDatumFallback('EPSG:27700') }
  })
  expect(after).toEqual({ stored: [], fallback: 'OSGB36' })
  expect(errors).toEqual([])
})
