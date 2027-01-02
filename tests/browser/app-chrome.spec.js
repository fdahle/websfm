// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'

// The app's own chrome: Settings ▸ General ▸ Notices hides the bug-report button,
// the map's credits open beside that button, which keeps off the assistant's panel,
// Settings ▸ General ▸ Language lists the languages by how far they are translated,
// Settings' advanced rows show with its footer switch, the Guide's tab strip keeps to one row however many operations are open,
// What's New leaves glossary terms unlinked, the ribbon's search runs a command and shows a greyed one's place and reason, and
// the assistant's header lines up with the workspace's tab bar, and every ribbon tab fits a
// 1,280 px window at one height.

async function createProject(page) {
  await page.addInitScript(() => localStorage.setItem('consoleOpen', 'false'))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
}

// A tab wider than the window scrolls, and its scroll bar makes the ribbon taller than
// on the other tabs: the workspace below jumps on every switch to it and back.
for (const lang of ['en', 'de'])
  test(`every ribbon tab fits a 1,280 px window and is as tall as the others (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.addInitScript((l) => localStorage.setItem('uiLanguage', l), lang)
    await page.addInitScript(() => localStorage.setItem('consoleOpen', 'false'))
    await page.goto('/')
    const create = { en: 'Create project', de: 'Projekt erstellen' }[lang]
    await page.getByRole('button', { name: create, exact: true }).click()
    await expect(page.locator('.loading-overlay')).toHaveCount(0)
    await expect(page.locator('.viewer')).toBeVisible()
    // The widest common system font (CI's), so a label too long fails on every machine.
    await page.addStyleTag({ content: ".ribbon * { font-family: 'DejaVu Sans', Verdana, sans-serif !important }" })
    const heights = new Set()
    const tabs = page.locator('.ribbon [role=tab]')
    const count = await tabs.count()
    expect(count).toBeGreaterThan(5)
    for (let i = 0; i < count; i++) {
      await tabs.nth(i).click()
      const { over, height } = await page.evaluate(() => {
        const body = document.querySelector('.ribbon-body')
        return { over: body.scrollWidth - body.clientWidth, height: document.querySelector('.ribbon').offsetHeight }
      })
      expect(over, `${await tabs.nth(i).innerText()} is wider than the window`).toBeLessThanOrEqual(0)
      heights.add(height)
    }
    expect([...heights]).toHaveLength(1)
  })

test('Settings hides the bug-report button, and it stays hidden after a reload', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createProject(page)
  await expect(page.locator('.bug-report-fab')).toBeVisible()

  await page.getByRole('tab', { name: 'Other', exact: true }).click()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await expect(settings.locator('.group-head')).toHaveText(['Appearance', 'Behaviour', 'Notices', 'Advanced'])
  const row = settings.locator('.setting-row').filter({ hasText: 'Bug report button' })
  await row.locator('.slider').click()
  await expect(page.locator('.bug-report-fab')).toHaveCount(0)

  await page.reload()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await expect(page.locator('.bug-report-fab')).toHaveCount(0)
  expect(errors).toEqual([])
})

// Both sit at the bottom right; the bug button lies above the map and would take the click.
test('the map credits open beside the bug-report button', async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort())
  await createProject(page)
  await page.evaluate(async () => {
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const projects = useProjectsStore()
    await projects.setProjectCrs(projects.currentProjectId, 'EPSG:32632')
  })
  await page.locator('.tab', { hasText: /^2D$/ }).click()
  const fab = await page.locator('.bug-report-fab').boundingBox()
  const credits = page.locator('.map-viewer .ol-attribution')
  const button = credits.locator('button')
  await expect(button).toBeVisible()
  const corner = await button.boundingBox()
  expect(corner.x).toBeGreaterThanOrEqual(fab.x + fab.width)
  if (await credits.locator('ul').isVisible()) await button.click({ timeout: 5000 })
  await expect(credits.locator('ul')).toBeHidden()
  await button.click({ timeout: 5000 })
  await expect(credits.locator('ul')).toContainText('OpenStreetMap')
  const text = await credits.locator('ul').boundingBox()
  expect(text.x + text.width).toBeLessThanOrEqual(fab.x)
})

test('High contrast and colour-blind-safe colours apply at once and after a reload', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createProject(page)
  await page.getByRole('tab', { name: 'Other', exact: true }).click()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  const tone = () =>
    page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--tone-bad').trim())
  expect(await tone()).toBe('#e0533d')
  await settings.locator('.setting-row').filter({ hasText: 'Colour-blind-safe colours' }).locator('.slider').click()
  await settings.locator('.setting-row').filter({ hasText: 'High contrast' }).locator('.slider').click()
  expect(await tone()).toBe('#d55e00')
  await expect(page.locator('html')).toHaveAttribute('data-contrast', 'high')
  await page.reload()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'colour-safe')
  await expect(page.locator('html')).toHaveAttribute('data-contrast', 'high')
  expect(errors).toEqual([])
})

test('Settings lists languages by how far they are translated, and switches to one', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createProject(page)
  await page.getByRole('tab', { name: 'Other', exact: true }).click()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  const select = settings.getByLabel('Language')
  // No language is partly translated now, so that group is left out.
  await expect(select.locator('optgroup')).toHaveCount(2)
  expect(await select.locator('optgroup').evaluateAll((els) => els.map((e) => e.label))).toEqual([
    'Translated',
    'Not translated yet',
  ])
  // A planned language is listed but cannot be chosen, and says why.
  const planned = select.locator('optgroup').nth(1).locator('option')
  expect(await planned.count()).toBeGreaterThan(0)
  for (const o of await planned.all()) {
    await expect(o).toBeDisabled()
    await expect(o).toHaveAttribute('title', /Not translated yet/)
  }

  // German, a translated language: the dialog redraws in it at once, with no note that
  // the rest is English, and the choice outlives a reload.
  await select.selectOption('de')
  const einstellungen = page.getByRole('dialog', { name: 'Einstellungen', exact: true })
  await expect(einstellungen.getByRole('tab', { name: 'Allgemein' })).toBeVisible()
  await expect(einstellungen.getByText(/Teilweise übersetzt/)).toHaveCount(0)
  await page.reload()
  // The app mounts once the German catalogue has loaded: until then there is no loading
  // overlay to wait for, so wait for the language itself.
  await expect.poll(() => page.evaluate(() => document.documentElement.lang)).toBe('de')
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await page.evaluate(() => localStorage.setItem('uiLanguage', 'en'))
  expect(errors).toEqual([])
})

test("Settings' advanced rows show with the footer switch", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('advancedSettingsExpanded', 'false'))
  await createProject(page)
  await page.getByRole('tab', { name: 'Other', exact: true }).click()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  // Storage has no advanced rows: the switch is greyed out there.
  await settings.getByRole('tab', { name: 'Storage' }).click()
  await expect(settings.getByLabel('Show advanced settings')).toBeDisabled()
  await settings.getByRole('tab', { name: 'Compute' }).click()
  await expect(settings.getByLabel('Show advanced settings')).toBeEnabled()
  await expect(settings.getByText('Compute workers')).toHaveCount(0)
  await expect(settings.locator('.advanced-note')).toHaveText(/1 advanced setting hidden/)
  await settings.getByLabel('Show advanced settings').check()
  await expect(settings.getByText('Compute workers')).toBeVisible()
  await settings.getByRole('tab', { name: 'Map & 3D' }).click()
  await expect(settings.getByText('3D near clipping distance')).toBeVisible()
  await expect(settings.getByText('Satellite imagery source')).toBeVisible()
})

test('the Guide tab strip scrolls sideways only, with Home fixed', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createProject(page)
  const ops = ['detect-features', 'match-features', 'sparse-reconstruction', 'depth-maps', 'dense-cloud']
  ops.push('mesh', 'texture-mesh', 'dem', 'orthophoto', 'georeferencing')
  const scroll = page.locator('.tab-strip .tab-scroll')
  // One at a time, as a user opens them: each new tab is scrolled into view.
  for (const [i, id] of ops.entries()) {
    await page.evaluate(async (op) => (await import('/src/stores/useGuideStore.js')).useGuideStore().openOp(op), id)
    await expect(scroll.locator('.gtab')).toHaveCount(i + 1)
  }
  await expect(scroll.locator('.gtab.active')).toBeInViewport()
  const m = await scroll.evaluate((el) => ({
    sw: el.scrollWidth,
    cw: el.clientWidth,
    sh: el.scrollHeight,
    ch: el.clientHeight,
    left: el.scrollLeft,
  }))
  expect(m.sw).toBeGreaterThan(m.cw) // ten tabs do not fit: the strip scrolls
  expect(m.sh).toBeLessThanOrEqual(m.ch) // but never vertically
  expect(m.left).toBeGreaterThan(0) // the last one opened was scrolled into view
  await expect(page.locator('.tab-strip .gtab-home')).toBeInViewport()
  expect(errors).toEqual([])
})

// The Guide's tabs (and the Glossary's, the same HelpTabStrip) move and close as the
// workspace's do: drag a tab, or right-click for the close menu.
test('Guide tabs reorder by dragging and close from their right-click menu', async ({ page }) => {
  await createProject(page)
  for (const id of ['detect-features', 'match-features', 'sparse-reconstruction'])
    await page.evaluate(async (op) => (await import('/src/stores/useGuideStore.js')).useGuideStore().openOp(op), id)
  const dialog = page.getByRole('dialog', { name: 'Guide' })
  const tabs = dialog.locator('.tab-scroll .gtab')
  const titles = () => tabs.evaluateAll((els) => els.map((e) => e.textContent.replace('×', '').trim()))
  await expect.poll(titles).toEqual(['Detect Features', 'Match Features', 'Sparse Reconstruction'])

  // Dropped onto a tab to its right, a tab lands after it.
  await tabs.nth(0).dragTo(tabs.nth(2))
  await expect.poll(titles).toEqual(['Match Features', 'Sparse Reconstruction', 'Detect Features'])

  const menu = page.locator('.tab-ctx-menu')
  await tabs.nth(1).click({ button: 'right' })
  await menu.getByRole('button', { name: 'Close others' }).click()
  await expect.poll(titles).toEqual(['Sparse Reconstruction'])
  await expect(menu).toHaveCount(0)

  // Escape closes the menu, not the Guide behind it.
  await tabs.nth(0).click({ button: 'right' })
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(dialog).toBeVisible()

  await tabs.nth(0).click({ button: 'right' })
  await menu.getByRole('button', { name: 'Close all' }).click()
  await expect(tabs).toHaveCount(0)
  await expect(dialog.getByRole('tab', { name: 'Home' })).toHaveClass(/active/)
})

test("What's New does not link glossary terms", async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createProject(page)
  await page.evaluate(async () => {
    const { useModalsStore } = await import('/src/stores/useModalsStore.js')
    useModalsStore().whatsNewOpen = true
  })
  const dialog = page.getByRole('dialog', { name: "What's new" })
  await expect(dialog.locator('.wn-release').first()).toBeVisible()
  await expect(dialog.locator('li').first()).toBeVisible()
  await expect(dialog.locator('a.glossary-link')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('System info copies a summary for a bug report, with nothing about the project', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  // What the app writes to the clipboard, kept: only Chromium lets a test grant the
  // clipboard permissions, and reading the real clipboard needs them.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (t) => void (window.__copied = t), readText: async () => window.__copied ?? '' },
    })
  })
  await createProject(page)
  await page.getByRole('tab', { name: 'Other', exact: true }).click()
  await page.getByRole('button', { name: 'System info', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'System info' })
  const copy = dialog.getByRole('button', { name: 'Copy for bug report' })
  await expect(copy).toBeEnabled()
  await copy.click()
  await expect.poll(() => page.evaluate(() => window.__copied ?? '')).toMatch(/^WebSfM /)
  const text = await page.evaluate(() => window.__copied)
  expect(text).toMatch(/^WebSfM \d+\.\d+\.\d+\nBrowser: \S[^\n]* on /)
  expect(text).toMatch(/\nGPU: /)
  expect(text).toMatch(/\nProject: in browser storage/)
  expect(errors).toEqual([])
})

test('settings export to a file, reset to their defaults, and come back from the file', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createProject(page)
  const openStorage = async () => {
    await page.getByRole('tab', { name: 'Other', exact: true }).click()
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
    await settings.getByRole('tab', { name: 'Storage' }).click()
    return settings
  }
  await page.evaluate(() => {
    localStorage.setItem('gridZ', 'max')
    localStorage.setItem('websfm.dense.memBudgetGb', '3')
  })

  let settings = await openStorage()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    settings.getByRole('button', { name: 'Export', exact: true }).click(),
  ])
  expect(download.suggestedFilename()).toBe('websfm-settings.json')
  const path = await download.path()
  const file = JSON.parse((await import('node:fs')).readFileSync(path, 'utf8'))
  expect(file).toMatchObject({ app: 'WebSfM', kind: 'settings', version: 1 })
  expect(file.preferences.gridZ).toBe('max')
  // This computer's memory limit stays here.
  expect(file.preferences['websfm.dense.memBudgetGb']).toBeUndefined()

  await settings.getByRole('button', { name: 'Reset', exact: true }).click()
  await page.getByRole('button', { name: 'Reset and reload' }).click()
  await page.waitForEvent('load')
  // On start is reset too, and the test fixture keeps it off: the project list shows.
  await page.locator('.project-main').first().click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  expect(
    await page.evaluate(() => [localStorage.getItem('gridZ'), localStorage.getItem('websfm.dense.memBudgetGb')]),
  ).toEqual([null, null])

  settings = await openStorage()
  await settings.locator('input[type=file]').setInputFiles(path)
  await page.getByRole('button', { name: 'Import and reload' }).click()
  await page.waitForEvent('load')
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('gridZ'))).toBe('max')
  expect(errors).toEqual([])
})

test('Project Settings changes the capture type, and the project keeps it', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createProject(page)
  const openProjectSettings = async () => {
    await page.evaluate(async () => {
      const { useModalsStore } = await import('/src/stores/useModalsStore.js')
      useModalsStore().projectSettingsOpen = true
    })
    return page.getByRole('dialog', { name: 'Project Settings', exact: true })
  }
  let dialog = await openProjectSettings()
  await expect(dialog.getByRole('heading', { name: 'Coordinate system' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Object capture', exact: true }).click()
  // An object capture has no map and no coordinate system.
  await expect(dialog.getByRole('heading', { name: 'Coordinate system' })).toHaveCount(0)
  await expect(page.locator('.tab').filter({ hasText: /^2D$/ })).toHaveCount(0)
  // The view changes at once, the write to project storage after: reload only once it landed.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const { readIndex, readProject } = await import('/src/utils/opfs.js')
        // Read outside the store's lock: in WebKit a read during the index's write can
        // find no file for a moment, so a null index is "not yet", and the poll goes on.
        const id = (await readIndex())?.lastOpenedId
        return id ? (await readProject(id))?.sceneType : null
      }),
    )
    .toBe('object')

  await page.reload()
  await page.locator('.project-main').first().click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  // The overlay may not be up yet right after the click: wait for the project itself.
  await expect
    .poll(() =>
      page.evaluate(async () => (await import('/src/stores/useProjectsStore.js')).useProjectsStore().currentSceneType),
    )
    .toBe('object')

  dialog = await openProjectSettings()
  await dialog.getByRole('button', { name: 'Aerial survey', exact: true }).click()
  await expect(page.locator('.tab').filter({ hasText: /^2D$/ })).toHaveCount(1)
  expect(errors).toEqual([])
})

test('Ctrl+S says everything is saved instead of saving the page', async ({ page }) => {
  await createProject(page)
  let downloads = 0
  page.on('download', () => downloads++)
  await page.keyboard.press('ControlOrMeta+s')
  await expect(page.locator('.toast', { hasText: 'All changes are saved' })).toBeVisible()
  // In a field too: the page is never saved.
  await page.getByRole('tab', { name: 'Other', exact: true }).click()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('dialog', { name: 'Settings', exact: true }).getByLabel('Language').focus()
  await page.keyboard.press('ControlOrMeta+s')
  await expect(page.locator('.toast', { hasText: 'All changes are saved' }).first()).toBeVisible()
  expect(downloads).toBe(0)
})

test('Settings lists the dialog presets, renames and deletes them', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createProject(page)
  await page.evaluate(async () => {
    const { writeDialogPresets } = await import('/src/composables/dialogPresets.js')
    await writeDialogPresets({
      'dem': [{ name: 'Fine', settings: { gsd: 0.05 } }],
      'dense-cloud': [
        { name: 'Fast', settings: {} },
        { name: 'Mine', settings: {} },
      ],
    })
  })
  await page.getByRole('tab', { name: 'Other', exact: true }).click()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings.getByRole('tab', { name: 'Storage' }).click()
  await expect(settings.getByText(/^3 presets/)).toBeVisible()

  const row = (name) => settings.locator('.preset-row').filter({ hasText: name })
  await row('Mine').getByRole('button', { name: 'Rename' }).click()
  const field = settings.getByLabel('New name of the preset')
  await field.fill('Fast')
  await field.press('Enter')
  await expect(settings.getByText('This dialog has a preset of that name already')).toBeVisible()
  await field.fill('Arch sites')
  await field.press('Enter')
  await expect(row('Arch sites')).toBeVisible()

  await row('Fine').getByRole('button', { name: 'Delete' }).click()
  await page
    .getByRole('dialog', { name: 'Delete preset?' })
    .getByRole('button', { name: 'Delete', exact: true })
    .click()
  await expect(settings.locator('.preset-row')).toHaveCount(2)

  // Kept in this browser's storage.
  await page.evaluate(async () => (await import('/src/utils/persistence.js')).flushPersistence())
  await page.reload()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  const saved = await page.evaluate(async () => (await import('/src/composables/dialogPresets.js')).loadDialogPresets())
  expect(saved).toEqual({
    'dense-cloud': [
      { name: 'Arch sites', settings: {} },
      { name: 'Fast', settings: {} },
    ],
  })
  expect(errors).toEqual([])
})

test('The bug button opens Report a problem: open issues ranked by the words typed, the report copied for the one chosen', async ({
  page,
  context,
}) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  // What the app writes to the clipboard, kept (only Chromium lets a test grant the permissions).
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (t) => void (window.__copied = t), readText: async () => window.__copied ?? '' },
    })
  })
  // GitHub stands in: the issue list, and the pages the dialog opens.
  await context.route('https://api.github.com/repos/fdahle/websfm/issues**', (route) =>
    route.fulfill({
      json: [
        {
          number: 11,
          title: 'Viewer is slow on large clouds',
          body: '',
          html_url: 'https://github.com/fdahle/websfm/issues/11',
          comments: 0,
          labels: [],
        },
        {
          number: 12,
          title: 'Fix the mesh',
          body: '',
          html_url: 'https://github.com/fdahle/websfm/pull/12',
          pull_request: {},
        },
        {
          number: 13,
          title: 'Crash when building the mesh',
          body: 'Out of memory',
          html_url: 'https://github.com/fdahle/websfm/issues/13',
          comments: 2,
          labels: [{ name: 'bug' }],
        },
      ],
    }),
  )
  await context.route('https://github.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>GitHub</title>' }),
  )
  await createProject(page)

  await page.locator('.bug-report-fab').click()
  const dialog = page.getByRole('dialog', { name: 'Report a problem', exact: true })
  await expect(dialog).toBeVisible()
  // The pull request is left out; with nothing typed, GitHub's order.
  await expect(dialog.locator('.issue-title')).toHaveText([/#11 Viewer/, /#13 Crash/])

  await dialog.getByLabel('What happened?').fill('Build Mesh crashes')
  await expect(dialog.locator('.issue-title').first()).toContainText('#13 Crash')
  await expect(dialog.locator('.issue.hit')).toHaveCount(1)
  // System info is in by default, the log is not.
  await expect(dialog.locator('.preview')).toContainText('### What happened')
  await expect(dialog.locator('.preview')).toContainText('### System')
  await expect(dialog.locator('.preview')).not.toContainText('Log (')

  const popup = page.waitForEvent('popup')
  await dialog.locator('.issue').first().getByRole('button', { name: 'Add to this issue' }).click()
  expect((await popup).url()).toBe('https://github.com/fdahle/websfm/issues/13')
  const copied = await page.evaluate(() => window.__copied ?? '')
  expect(copied).toMatch(/^### What happened\n\nBuild Mesh crashes\n\n### System\n/)
  await expect(dialog.locator('.paste-now')).toBeVisible()
  await dialog.screenshot({ path: test.info().outputPath('report-problem.png') })
  expect(errors).toEqual([])
})

test("the ribbon's search runs the command picked, and shows a greyed one's place and reason", async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createProject(page)
  const search = page.getByRole('combobox', { name: /Find a command/ })

  // An empty project: Depth Maps is found, greyed, with where it lives and why.
  await search.fill('depth maps')
  const list = page.getByRole('listbox')
  const depth = list.getByRole('option').filter({ hasText: 'Depth Maps' }).first()
  await expect(depth).toHaveAttribute('aria-disabled', 'true')
  await expect(depth).toContainText('Reconstruct ▸ Dense')
  await expect(depth).toContainText('Build the sparse model first')
  await expect(depth).toHaveAttribute('title', 'Build the sparse model first')

  // Enter runs the first match as its button would, and brings its tab to the front.
  await search.fill('glossary')
  await search.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Glossary' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Other', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(search).toHaveValue('')
  await page.keyboard.press('Escape')

  // A click on a row runs it too; a query that matches nothing says so.
  await search.fill('zzqq')
  await expect(list).toContainText('No command matches “zzqq”')
  await search.fill('shortcuts')
  await list.getByRole('option').filter({ hasText: 'Shortcuts' }).first().click()
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
  expect(errors).toEqual([])
})

test("the bug-report button stays left of the assistant's panel, also when it is resized", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('websfm.assistant.enabled', 'true')
    localStorage.setItem('websfm.assistant.keys', JSON.stringify({ anthropic: 'sk-ant-test-0000000000' }))
  })
  await createProject(page)
  const openPanel = (on) =>
    page.evaluate(async (v) => {
      const { assistantOpen } = await import('/src/composables/useAssistant.js')
      assistantOpen.value = v
    }, on)
  const fab = page.locator('.bug-report-fab')
  const panel = page.locator('aside.assistant')
  const closed = await fab.boundingBox()
  const gap = async () => {
    const [f, p] = [await fab.boundingBox(), await panel.boundingBox()]
    return Math.round(p.x - (f.x + f.width))
  }
  await openPanel(true)
  await expect(panel.locator('.compose .btn-primary')).toBeVisible()
  await expect.poll(gap).toBe(40)

  const before = await panel.boundingBox()
  await page.mouse.move(before.x, before.y + 200)
  await page.mouse.down()
  await page.mouse.move(before.x - 80, before.y + 200, { steps: 4 })
  await page.mouse.up()
  // Polled: a slow browser draws the new width after the mouse events are through.
  await expect.poll(async () => (await panel.boundingBox()).width).toBeGreaterThan(before.width + 50)
  await expect.poll(gap).toBe(40)

  await openPanel(false)
  await expect(panel).toHaveCount(0)
  await expect.poll(() => fab.boundingBox()).toEqual(closed)
})

test("the assistant's header is as tall as the workspace's tab bar beside it", async ({ page }) => {
  await createProject(page)
  await page.getByRole('tab', { name: 'Other', exact: true }).click()
  await page.getByRole('button', { name: 'Assistant', exact: true }).click()
  const head = page.locator('aside.assistant .head')
  await expect(head).toBeVisible()
  const [a, b] = await Promise.all([head.boundingBox(), page.locator('.tabstrip').boundingBox()])
  expect(a.y).toBe(b.y)
  expect(a.height).toBe(b.height)
})
