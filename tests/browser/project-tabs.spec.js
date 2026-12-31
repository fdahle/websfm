// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'

// Two tabs of WebSfM: the second tab's project list marks the project the first has
// open, and a rename in the first shows in the second's list with a notice. Only one tab
// opens a project: the other says so, and goes on once the first has closed it.

test('another tab sees a project opened and renamed in the first', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough')
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  const name = await page.evaluate(async () => {
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    return useProjectsStore().currentProjectName
  })

  const other = await context.newPage()
  other.on('pageerror', (e) => errors.push(e.message))
  await other.goto('/')
  const row = other.locator('.project-item', { hasText: name })
  await expect(row.locator('.project-elsewhere')).toHaveText('open in another tab')

  await page.evaluate(async () => {
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const projects = useProjectsStore()
    await projects.renameProject(projects.currentProjectId, 'Renamed elsewhere')
  })
  await expect(other.getByText(`“${name}” was renamed to “Renamed elsewhere” in another tab`)).toBeVisible()
  await expect(other.locator('.project-item', { hasText: 'Renamed elsewhere' })).toHaveCount(1)

  const question = other.getByRole('dialog', { name: 'Project open in another tab' })
  const openHere = async () => {
    await other.locator('.project-item', { hasText: 'Renamed elsewhere' }).click()
    await expect(question).toContainText('“Renamed elsewhere” is open in another tab')
  }
  const openedHere = () =>
    other.evaluate(async () => {
      const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
      return useProjectsStore().currentProjectName
    })
  await openHere()
  await question.getByRole('button', { name: 'Cancel' }).click()
  await expect(question).toHaveCount(0)
  expect(await openedHere()).toBeNull()

  // The last project opens by itself on start, but nobody asked for it here: the list shows.
  await other.evaluate(
    (id) => {
      localStorage.setItem('websfm.ui.openLastProject', 'true')
      localStorage.setItem('websfm.ui.lastProject', id)
    },
    await page.evaluate(
      async () => (await import('/src/stores/useProjectsStore.js')).useProjectsStore().currentProjectId,
    ),
  )
  await other.reload()
  await expect(row.or(other.locator('.project-item', { hasText: 'Renamed elsewhere' }))).toHaveCount(1)
  await expect(question).toHaveCount(0)

  // The first tab leaves the project: the mark goes.
  await openHere()
  await page.close()
  await expect
    .poll(() => other.evaluate(async () => (await navigator.locks.query()).held.map((l) => l.name).join()))
    .not.toContain('project-session')
  await question.getByRole('button', { name: 'Try again' }).click()
  await expect.poll(openedHere).toBe('Renamed elsewhere')
  await expect(other.locator('.project-elsewhere')).toHaveCount(0)
  expect(errors).toEqual([])
})
