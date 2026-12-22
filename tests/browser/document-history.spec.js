import { test, expect } from './fixtures.js'

// Project Settings ▸ Edit History: the GCPs as they were before an edit are kept, with what
// changed since; Go back to this puts them back and reads the project again, and the version it replaced is kept too.

test('an earlier version of the GCPs is put back', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough')
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  const count = () =>
    page.evaluate(async () => {
      const { useGcpsStore } = await import('/src/stores/useGcpsStore.js')
      return useGcpsStore().gcps.length
    })
  // One GCP saved, then two more: the save of the second keeps the first as a version.
  await page.evaluate(async () => {
    const { useGcpsStore } = await import('/src/stores/useGcpsStore.js')
    const { flushPersistence } = await import('/src/utils/persistence.js')
    const gcps = useGcpsStore()
    gcps.addPoint({ name: 'Kept' })
    await flushPersistence()
    gcps.addPoint({ name: 'Later 1' })
    gcps.addPoint({ name: 'Later 2' })
    await flushPersistence()
  })
  expect(await count()).toBe(3)

  const openHistory = async () => {
    await page.getByRole('tab', { name: 'Other' }).click()
    await page.getByRole('button', { name: /Project\s*Settings/ }).click()
    await page.getByRole('button', { name: 'Open edit history…' }).click()
  }
  await openHistory()
  const dialog = page.getByRole('dialog', { name: 'Edit History' })
  await expect(page.getByRole('dialog', { name: 'Project Settings' })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'GCPs', exact: true }).click()
  await expect(dialog.locator('.ph-now')).toContainText('3 GCPs')
  const versions = dialog.locator('.ph-version')
  await expect(versions).toHaveCount(1)
  await expect(versions.first()).toContainText('1 GCP')
  await expect(versions.first()).toContainText('2 added since')
  await expect(versions.first()).toContainText(/today/i)

  await versions.first().getByRole('button', { name: 'Go back to this' }).click()
  await page
    .getByRole('dialog', { name: 'Go back to this version?' })
    .getByRole('button', { name: 'Go back', exact: true })
    .click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await expect.poll(count).toBe(1)

  await openHistory()
  await expect(dialog.locator('.ph-now')).toContainText('1 GCP')
  await expect(versions.first()).toContainText('3 GCPs')
  await expect(versions.first()).toContainText('2 removed since')
  expect(errors).toEqual([])
})
