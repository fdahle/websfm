import { test, expect } from './fixtures.js'
import { readFile } from 'node:fs/promises'

// Export Vector Layer as GeoPackage (SQLite, written in the export worker), Shapefile
// (a zip of .shp, .shx, .dbf, .cpg, .prj) and DXF, from image footprints in a project
// CRS. The files are kept in the test's output folder for an outside reader (GDAL).

async function download(page, click, testInfo) {
  const pending = page.waitForEvent('download')
  await click()
  const d = await pending
  const path = testInfo.outputPath(d.suggestedFilename())
  await d.saveAs(path)
  return { name: d.suggestedFilename(), bytes: await readFile(path) }
}

test('a vector layer exports as GeoPackage, Shapefile and DXF', async ({ page }, testInfo) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await page.evaluate(async () => {
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const { useFootprintsStore } = await import('/src/stores/useFootprintsStore.js')
    const projects = useProjectsStore()
    await projects.setProjectCrs(projects.currentProjectId, 'EPSG:32632')
    const ring = (x, y) => [
      [x, y],
      [x + 10, y],
      [x + 10, y + 10],
      [x, y + 10],
    ]
    await useFootprintsStore().addFootprints(
      [
        { name: 'IMG_1.jpg', imageName: 'IMG_1.jpg', rings: [ring(500000, 7000000)] },
        { name: 'Bild_ä.jpg', imageName: 'Bild_ä.jpg', rings: [ring(500020, 7000000)] },
      ],
      'EPSG:32632',
      'Footprints',
    )
  })
  await page.getByRole('button', { name: /Reference Data/ }).click()
  const open = async () => {
    await page.locator('.list-item').filter({ hasText: 'Footprints' }).click({ button: 'right' })
    await page.locator('.ctx-menu').getByRole('button', { name: 'Download…' }).click()
    return page.getByRole('dialog', { name: 'Export Vector Layer' })
  }

  let dialog = await open()
  await dialog.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="gpkg"]').click()
  const gpkg = await download(page, () => dialog.getByRole('button', { name: 'Export', exact: true }).click(), testInfo)
  expect(gpkg.name).toBe('Footprints.gpkg')
  expect(gpkg.bytes.subarray(0, 15).toString('latin1')).toBe('SQLite format 3')
  expect(gpkg.bytes.readUInt32BE(68)).toBe(0x47504b47) // 'GPKG'
  expect(gpkg.bytes.includes(Buffer.from('UTM zone 32N'))).toBe(true) // the CRS's definition

  dialog = await open()
  await dialog.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="shp"]').click()
  const shp = await download(page, () => dialog.getByRole('button', { name: 'Export', exact: true }).click(), testInfo)
  expect(shp.name).toBe('Footprints.zip')
  for (const ext of ['shp', 'shx', 'dbf', 'cpg', 'prj'])
    expect(shp.bytes.includes(Buffer.from(`Footprints.${ext}`))).toBe(true)

  dialog = await open()
  await dialog.getByRole('radiogroup', { name: 'Format' }).locator('[data-id="dxf"]').click()
  await expect(dialog).toContainText('A DXF names no CRS')
  const dxf = await download(page, () => dialog.getByRole('button', { name: 'Export', exact: true }).click(), testInfo)
  expect(dxf.name).toBe('Footprints.dxf')
  expect(dxf.bytes.toString().match(/\n\s*0\nPOLYLINE\n/g)).toHaveLength(2)
  expect(errors).toEqual([])
})
