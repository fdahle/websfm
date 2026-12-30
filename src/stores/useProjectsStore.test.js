// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useProjectsStore } from './useProjectsStore.js'
import * as opfs from '../utils/opfs.js'
import { discardAllPersistenceFailures, persistenceFailures, retryPersistence } from '../utils/persistence.js'
import { memoryDir, memoryPath } from '../utils/testing/memoryFs.js'

const archive = vi.hoisted(() => ({ exportProjectArchive: vi.fn() }))
vi.mock('../utils/projectFile.js', async (original) => ({ ...(await original()), ...archive }))

let websfm
const entry = (id, over = {}) => ({
  id,
  name: `Project ${id}`,
  sceneType: 'aerial',
  crs: 'EPSG:32633',
  createdAt: `2026-01-0${id.length}T00:00:00.000Z`,
  lastModified: '2026-02-01T00:00:00.000Z',
  ...over,
})
const names = (store) => store.projects.map((p) => p.id)

beforeEach(async () => {
  const root = memoryDir()
  websfm = await memoryPath(root, 'websfm')
  vi.stubGlobal('navigator', { storage: { getDirectory: async () => root } })
  setActivePinia(createPinia())
})
afterEach(() => {
  discardAllPersistenceFailures()
  vi.unstubAllGlobals()
})

async function storeProjects(...ids) {
  for (const id of ids)
    (await memoryPath(websfm, `projects/${id}`)).put('project.json', { ...entry(id), images: [{ id: 1 }] })
  websfm.put('index.json', { version: 1, lastOpenedId: ids[0], projects: ids.map((id) => entry(id)) })
}

describe('the project list while its file cannot be read', () => {
  it('a save fails and keeps the list, and works once the file is free again', async () => {
    await storeProjects('a', 'bb')
    const store = useProjectsStore()
    await store.loadIndex()
    websfm.locked.add('index.json')
    await expect(store.renameProject('a', 'New name')).rejects.toThrow(/project list could not be read/)
    expect(names(store)).toEqual(['a', 'bb'])
    expect(persistenceFailures.value.map((f) => f.key)).toEqual(['project-index'])
    websfm.locked.clear()
    await retryPersistence()
    expect(websfm.json('index.json').projects.map((p) => p.name)).toEqual(['New name', 'Project bb'])
  })

  it('an app start that cannot read the list adds to it later instead of replacing it', async () => {
    await storeProjects('a', 'bb')
    websfm.locked.add('index.json')
    const store = useProjectsStore()
    expect(await store.loadIndex()).toBeNull()
    expect(store.projects).toEqual([])
    websfm.locked.clear()
    const id = await store.createProject('Third', 'aerial')
    expect(websfm.json('index.json').projects.map((p) => p.id)).toEqual(['a', 'bb', id])
    expect(names(store)).toEqual(['a', 'bb', id])
  })
})

describe('a project list that is damaged or gone', () => {
  it('damaged while the app runs, the next save writes the list this tab knows', async () => {
    await storeProjects('a', 'bb')
    const store = useProjectsStore()
    await store.loadIndex()
    websfm.put('index.json', '{"version":1,"proj')
    await store.renameProject('a', 'New name')
    expect(websfm.json('index.json').projects.map((p) => p.name)).toEqual(['New name', 'Project bb'])
    expect(websfm.text('index.unreadable.json')).toBe('{"version":1,"proj')
  })

  it.each([
    ['damaged', () => websfm.put('index.json', '{"version":1,"proj')],
    ['missing', () => websfm.files.delete('index.json')],
    ['empty', () => websfm.put('index.json', { version: 1, projects: [] })],
  ])('%s at the start, it is rebuilt from the stored projects', async (_what, spoil) => {
    await storeProjects('a', 'bb')
    await memoryPath(websfm, 'projects/half-made') // no project.json: not a project
    spoil()
    const store = useProjectsStore()
    await store.loadIndex()
    expect(store.projects).toEqual([entry('a'), entry('bb')])
    expect(websfm.json('index.json').projects).toEqual([entry('a'), entry('bb')])
  })

  it('a first start has no projects and writes nothing', async () => {
    const store = useProjectsStore()
    expect(await store.loadIndex()).toBeNull()
    expect(store.projects).toEqual([])
    expect(websfm.files.size).toBe(0)
  })
})

describe('project.json while it cannot be read', () => {
  it('a change is an unsaved one, not a lost one', async () => {
    await storeProjects('a')
    const dir = await memoryPath(websfm, 'projects/a')
    dir.locked.add('project.json')
    await expect(opfs.updateProject('a', (d) => ({ ...d, name: 'New' }))).rejects.toThrow(/locked/)
    dir.locked.clear()
    await retryPersistence()
    expect(dir.json('project.json')).toMatchObject({ name: 'New', images: [{ id: 1 }] })
  })

  it('a file let go within a moment is read', async () => {
    await storeProjects('a')
    const dir = await memoryPath(websfm, 'projects/a')
    dir.locked.add('project.json')
    setTimeout(() => dir.locked.clear(), 100)
    expect(await opfs.readProject('a')).toMatchObject({ id: 'a' })
  })
})

describe('exporting a project to a file', () => {
  it('keeps the export date when the list is read anew meanwhile', async () => {
    await storeProjects('a', 'bb')
    const store = useProjectsStore()
    await store.loadIndex()
    archive.exportProjectArchive.mockImplementationOnce(async () => {
      await store.loadIndex() // another tab changed the list during a long export
      return { cancelled: false }
    })
    await store.exportProject('a')
    const saved = (id) => websfm.json('index.json').projects.find((p) => p.id === id).lastExportedAt
    expect(Date.parse(saved('a'))).toBeGreaterThan(Date.now() - 60_000)
    expect(store.projects.find((p) => p.id === 'a').lastExportedAt).toBe(saved('a'))
    expect(saved('bb')).toBeUndefined()
  })
})
