// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { test, expect } from './fixtures.js'

// Where a project is kept: a project file opened into a folder, and a save that finds
// browser storage full. The "folder" is an OPFS subdirectory: a real
// FileSystemDirectoryHandle, returned by a stubbed showDirectoryPicker (as in
// storage-move.spec.js).

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.showDirectoryPicker = async () => {
      const root = await navigator.storage.getDirectory()
      return root.getDirectoryHandle(`picked-${Date.now()}`, { create: true })
    }
  })
})

test('a project file opened into a folder is unpacked there, never into browser storage', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'folders on disk are Chromium-only')
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByPlaceholder('My Project').fill('Packed')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)

  // The open project, as a .websfm file in memory.
  await page.evaluate(async () => {
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const { exportProjectArchive } = await import('/src/utils/projectFile.js')
    const { buildManifest } = await import('/src/core/io/projectArchive.js')
    const projects = useProjectsStore()
    const chunks = []
    const openSink = () => ({
      streaming: false,
      write: (c) => chunks.push(c.slice()),
      close: async () => {},
      abort: () => {},
    })
    await exportProjectArchive({
      projectId: projects.currentProjectId,
      manifest: buildManifest({ project: projects.currentProject }),
      fileName: 'packed.websfm',
      openSink,
    })
    window.__packed = new File(chunks, 'packed.websfm')
  })

  // Not awaited: the open waits for the answer below.
  await page.evaluate(() => {
    document.querySelector('#app').__vue_app__._instance.setupState.importProjectFile(window.__packed)
  })
  const ask = page.getByRole('dialog', { name: 'Open project file' })
  await expect(ask).toContainText('Keep it in this browser, or in a folder on your disk?')
  await ask.getByRole('button', { name: 'In a folder…' }).click()
  await expect(page.locator('.toast', { hasText: 'Project opened' })).toBeVisible()

  const where = await page.evaluate(async () => {
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const projects = useProjectsStore()
    const p = projects.currentProject
    const opfs = await import('/src/utils/opfs.js')
    const inBrowser = await opfs
      .getOpfsProjectDir(p.id)
      .then(() => true)
      .catch(() => false)
    const root = await navigator.storage.getDirectory()
    const projectJson = await root
      .getDirectoryHandle(p.folderName ?? '-')
      .then((folder) => folder.getFileHandle('project.json'))
      .then(() => true)
      .catch(() => false)
    return { name: p.name, storage: p.storage, inBrowser, projectJson }
  })
  expect(where).toEqual({ name: 'Packed (imported)', storage: 'folder', inBrowser: false, projectJson: true })
  expect(errors).toEqual([])
})

test('a save that finds browser storage full offers a folder, and is saved there', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)

  // A save that the browser refuses until the project is in its folder.
  await page.evaluate(async () => {
    const { trackPersistence } = await import('/src/utils/persistence.js')
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    const projects = useProjectsStore()
    const id = projects.currentProjectId
    window.__save = trackPersistence('test-save', async () => {
      if (!projects.projects.find((p) => p.id === id)?.folderName)
        throw Object.assign(new Error('Storage is full'), { name: 'QuotaExceededError' })
    }).catch(() => {})
  })
  // It asks at once; "Not now" leaves the save on the card, which says why.
  const ask = page.getByRole('dialog', { name: 'Browser storage is full' })
  await expect(ask).toContainText('the last changes could not be saved')
  await ask.getByRole('button', { name: 'Not now' }).click()
  const card = page.getByRole('alert').filter({ hasText: 'Browser storage is full' })
  await expect(card).toContainText('1 change could not be saved')
  await card.getByRole('button', { name: 'Move to folder…' }).click()
  await expect(page.locator('.toast', { hasText: 'Project moved to folder' })).toBeVisible()
  // Retried in the folder after the move: the card goes.
  await expect(card).toHaveCount(0)
  const storage = await page.evaluate(
    async () => (await import('/src/stores/useProjectsStore.js')).useProjectsStore().currentProject.storage,
  )
  expect(storage).toBe('folder')
})

test('cancelling Project folder… on the start screen leaves the project list open', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  // Reloaded, the app opens on the project list with no project open.
  await page.reload()
  await expect(page.locator('.project-picker')).toBeVisible()
  await page.evaluate(() => {
    window.showDirectoryPicker = async () => {
      throw new DOMException('The user aborted a request.', 'AbortError')
    }
  })
  await page.getByRole('button', { name: /Project folder…/ }).click()
  await expect(page.locator('.project-picker')).toBeVisible()
  await expect(page.locator('.project-backdrop')).toBeVisible()
})

test('cancelling Reconnect project folder with no project open goes back to the project list', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.project-picker')).toBeVisible()
  // As opening a folder project whose permission lapsed does: the picker closes and
  // the reconnect prompt asks for the grant.
  await page.evaluate(async () => {
    const { useModalsStore } = await import('/src/stores/useModalsStore.js')
    const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
    useModalsStore().projectPickerOpen = false
    const id = useProjectsStore().projects[0].id
    document.querySelector('#app').__vue_app__._instance.setupState.folderPrompt = {
      id,
      action: 'reconnect',
      error: '',
    }
  })
  const prompt = page.getByRole('dialog', { name: 'Reconnect project folder' })
  await expect(prompt).toBeVisible()
  await prompt.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(prompt).toHaveCount(0)
  await expect(page.locator('.project-picker')).toBeVisible()
})

test('without folder access, the folder choices are shown disabled with the browsers they need', async ({ page }) => {
  // As in Firefox and Safari, in every engine: runs after the stub above.
  await page.addInitScript(() => {
    window.showDirectoryPicker = undefined
  })
  await page.goto('/')
  const card = page.getByRole('button', { name: /In a folder…/ })
  await expect(card).toBeDisabled()
  await expect(card).toContainText('Needs Chrome, Edge or another Chromium-based browser')
  await expect(page.getByRole('button', { name: /In this browser/ })).toBeEnabled()
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)
})

test('images/index.csv names each stored photo, and follows a rename', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page.locator('.loading-overlay')).toHaveCount(0)

  const readIndex = () =>
    page.evaluate(async () => {
      const { flushPersistence } = await import('/src/utils/persistence.js')
      const { useProjectsStore } = await import('/src/stores/useProjectsStore.js')
      await flushPersistence()
      const root = await navigator.storage.getDirectory()
      const projects = await (await root.getDirectoryHandle('websfm')).getDirectoryHandle('projects')
      const project = await projects.getDirectoryHandle(useProjectsStore().currentProjectId)
      const images = await project.getDirectoryHandle('images')
      return (await (await images.getFileHandle('index.csv')).getFile()).text()
    })
  const uuids = await page.evaluate(async () => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const png = async (name) => {
      const c = new OffscreenCanvas(64, 48)
      c.getContext('2d').fillRect(0, 0, 8, 8)
      return new File([await c.convertToBlob({ type: 'image/png' })], name, { type: 'image/png' })
    }
    const images = useImagesStore()
    await images.addImages([await png('DSC_0001.png'), await png('north, east.png')])
    return images.images.map((img) => img.uuid)
  })
  expect(await readIndex()).toBe(
    `file,name,original_name\n${uuids[0]},DSC_0001.png,DSC_0001.png\n${uuids[1]},"north, east.png","north, east.png"\n`,
  )

  await page.evaluate(async () => {
    const { useImagesStore } = await import('/src/stores/useImagesStore.js')
    const images = useImagesStore()
    images.renameImage(images.images[0].id, 'first')
  })
  expect((await readIndex()).split('\n')[1]).toBe(`${uuids[0]},first,DSC_0001.png`)
})
