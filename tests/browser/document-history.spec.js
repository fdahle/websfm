import { test, expect } from './fixtures.js'

// Other ▸ Earlier Versions: the GCPs as they were before an edit are kept, Restore puts
// them back and reads the project again, and the version it replaced is kept too.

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

  await page.getByRole('tab', { name: 'Other' }).click()
  await page.getByRole('button', { name: /Earlier\s*Versions/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Earlier Versions' })
  const gcpVersions = dialog.locator('[data-doc="gcps.json"] .ph-item')
  await expect(gcpVersions).toHaveCount(1)
  await expect(gcpVersions.first()).toContainText('1 GCP')

  await gcpVersions.first().getByRole('button', { name: 'Restore' }).click()
  await page
    .getByRole('dialog', { name: 'Restore an earlier version?' })
    .getByRole('button', { name: 'Restore' })
    .click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await expect.poll(count).toBe(1)

  await page.getByRole('button', { name: /Earlier\s*Versions/ }).click()
  await expect(dialog.locator('[data-doc="gcps.json"] .ph-item').first()).toContainText('3 GCPs')
  expect(errors).toEqual([])
})
