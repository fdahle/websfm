import { test, expect } from './fixtures.js'

// Other ▸ Check and Repair…: keypoints of a photo no longer in the project are listed as
// left over, Repair removes them, and the check afterwards finds nothing.

test('Check and Repair finds the files of a removed photo and removes them', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough')
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await page.evaluate(async () => {
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const { getSubDir, writeFileIn } = await import('/src/utils/opfs/base.js')
    const id = useProjectsStore().currentProjectId
    await writeFileIn(
      await getSubDir(id, 'keypoints'),
      '0b1e7f52-9c4d-4a8e-b2f1-6d3c5a7e9f10.bin',
      new Float32Array(600),
    )
    // Files younger than a few minutes may belong to a run still saving: move the clock on.
    const now = Date.now.bind(Date)
    Date.now = () => now() + 60 * 60 * 1000
  })
  await page.getByRole('tab', { name: 'Other' }).click()
  await page.getByRole('button', { name: /Check and\s*Repair/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Check and Repair Project' })
  const item = dialog.locator('[data-kind="orphanPhotoFiles"]')
  await expect(item).toContainText('1 file')
  await expect(item).toContainText('Left over')

  await dialog.getByRole('button', { name: /Repair 1 item/ }).click()
  await expect(dialog.getByText(/1 item repaired, 2\.\d KB freed\./)).toBeVisible()
  await expect(dialog.getByText('Everything the project refers to is there')).toBeVisible()
  expect(
    await page.evaluate(async () => {
      const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
      const { getSubDir } = await import('/src/utils/opfs/base.js')
      const dir = await getSubDir(useProjectsStore().currentProjectId, 'keypoints')
      return dir.getFileHandle('0b1e7f52-9c4d-4a8e-b2f1-6d3c5a7e9f10.bin').then(
        () => true,
        () => false,
      )
    }),
  ).toBe(false)
  expect(errors).toEqual([])
})
