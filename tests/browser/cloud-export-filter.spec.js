import { test, expect } from './fixtures.js'
import { readFile } from 'node:fs/promises'

// Export Point Cloud ▸ Points (core/products/exportFilter.js): unticked classes are left
// out of the file, the cloud itself stays whole, and unticking every class blocks Export.

async function download(page, click) {
  const pending = page.waitForEvent('download')
  await click()
  const d = await pending
  return { name: d.suggestedFilename(), text: (await readFile(await d.path())).toString('latin1') }
}

test('unticked classes are left out of a point-cloud export', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  // 3,000 points: classes 1, 2 and 7 (low noise) in turn.
  await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    const n = 3000
    const pos = new Float64Array(3 * n),
      classification = new Uint8Array(n)
    for (let i = 0; i < n; i++) {
      pos[3 * i] = i
      pos[3 * i + 1] = 2 * i
      pos[3 * i + 2] = (i % 3) * 10
      classification[i] = [1, 2, 7][i % 3]
    }
    useReconstructionStore().importCloud({ count: n, pos, attributes: { classification } }, 'site.las')
  })

  await page.getByRole('button', { name: /Reference Data/ }).click()
  await page.locator('.list-item').filter({ hasText: 'site.las' }).click({ button: 'right' })
  await page.locator('.ctx-menu').getByRole('button', { name: 'Download…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export Point Cloud' })
  await dialog.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="ply-ascii"]').click()
  const classes = dialog.getByRole('group', { name: 'Classes to write' })
  await expect(classes.getByRole('checkbox')).toHaveCount(3)
  // No Region is set, so the step offers none.
  await expect(dialog.getByText('Only inside the Region')).toHaveCount(0)

  // Every class unticked: nothing to write.
  for (const name of [/Unclassified/, /Ground/, /Low noise/]) await classes.getByRole('checkbox', { name }).uncheck()
  const exportButton = dialog.getByRole('button', { name: 'Export', exact: true })
  await expect(exportButton).toBeDisabled()
  await expect(exportButton).toHaveAttribute('title', /at least one class/)

  await classes.getByRole('checkbox', { name: /Unclassified/ }).check()
  await expect(dialog).toContainText('Leaves out 2,000 points by class.')
  const file = await download(page, () => exportButton.click())
  expect(file.name).toMatch(/\.ply$/)
  expect(file.text).toMatch(/element vertex 1000\b/)
  // Only class 1 is left: its points are those with z = 0.
  const body = file.text.split('end_header')[1].trim().split('\n')
  expect(body).toHaveLength(1000)
  expect(body.every((l) => Number(l.trim().split(/\s+/)[2]) === 0)).toBe(true)

  // The cloud itself keeps every point.
  const count = await page.evaluate(async () => {
    const { useReconstructionStore } = await import('/src/stores/useReconstructionStore.js')
    return useReconstructionStore().clouds.find((c) => c.name.includes('site.las'))?.count
  })
  expect(count).toBe(3000)
  expect(errors).toEqual([])
})
