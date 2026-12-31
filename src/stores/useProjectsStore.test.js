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
const handles = vi.hoisted(() => new Map())
vi.mock('../utils/handleStore.js', async (original) => ({
  ...(await original()),
  saveProjectHandle: async (id, dir) => !!handles.set(id, dir),
  loadProjectHandle: async (id) => handles.get(id) ?? null,
  deleteProjectHandle: async (id) => void handles.delete(id),
}))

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
  handles.clear()
  opfs.clearProjectRoot('a')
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

// The project is where the list on disk says, whole, whatever interrupts a move.
describe('a move between browser storage and a folder', () => {
  const FILES = { 'project.json': 'the project', 'keypoints/u1.u8': 'its keypoints', 'images/u1.jpg': 'a photo' }
  const full = () => Object.assign(new Error('No room'), { name: 'QuotaExceededError' })
  const fill = async (dir) => {
    for (const [path, text] of Object.entries(FILES)) await opfs.writeFileAt(dir, path, text)
  }
  async function contentOf(dir, prefix = '') {
    const out = {}
    for (const name of dir.files.keys()) out[prefix + name] = dir.text(name)
    for (const [name, d] of dir.dirs) Object.assign(out, await contentOf(d, `${prefix}${name}/`))
    return out
  }
  const inBrowser = (root = websfm) => root.dirs.get('projects').dirs.get('a')
  const listed = (root = websfm) => root.json('index.json').projects[0]
  const folderHandle = () =>
    Object.assign(memoryDir('survey'), { queryPermission: async () => 'granted', isSameEntry: async () => false })

  let folder, store
  async function project({ inFolder = false } = {}) {
    folder = folderHandle()
    await storeProjects('a')
    if (inFolder) {
      websfm.dirs.get('projects').dirs.delete('a')
      websfm.put('index.json', {
        version: 1,
        lastOpenedId: 'a',
        projects: [entry('a', { storage: 'folder', folderName: 'survey' })],
      })
      handles.set('a', folder)
      opfs.setProjectRoot('a', folder)
      await fill(folder)
    } else await fill(inBrowser())
    store = useProjectsStore()
    await store.loadIndex()
  }
  const move = (toFolder, opts) =>
    toFolder ? store.moveProjectToFolder('a', folder, opts) : store.moveProjectToBrowser('a', opts)

  describe.each([
    ['to a folder', true],
    ['to browser storage', false],
  ])('%s', (_, toFolder) => {
    const from = () => (toFolder ? inBrowser() : folder)
    beforeEach(() => project({ inFolder: !toFolder }))

    it('leaves a whole project where the list has it at every moment', async () => {
      const broken = []
      let moments = 0
      const look = async (browser, dir) => {
        const there = listed(browser).storage === 'folder' ? dir : inBrowser(browser)
        moments++
        if (
          JSON.stringify(Object.entries(await contentOf(there)).sort()) !== JSON.stringify(Object.entries(FILES).sort())
        )
          broken.push(listed(browser).storage)
      }
      const looks = []
      const snap = () => looks.push(look(websfm.copy(), folder.copy()))
      websfm.disk.onChange = snap
      folder.disk.onChange = snap
      expect(await move(toFolder)).toMatchObject({ ok: true, files: 3 })
      await Promise.all(looks)
      expect(moments).toBeGreaterThan(5)
      expect(broken).toEqual([])
      expect(listed().storage).toBe(toFolder ? 'folder' : 'opfs')
      expect(listed().browserCopyLeft).toBeUndefined()
      expect(!!inBrowser()).toBe(!toFolder)
      expect(handles.has('a')).toBe(toFolder)
    })

    it('is undone when the list cannot be saved, and works when tried again', async () => {
      const before = JSON.stringify(store.projects[0])
      websfm.locked.add('index.json')
      expect((await move(toFolder)).ok).toBe(false)
      expect(JSON.stringify(store.projects[0])).toBe(before)
      expect(await contentOf(from())).toEqual(FILES)
      expect(toFolder ? [...folder.files.keys(), ...folder.dirs.keys()] : inBrowser()).toEqual(
        toFolder ? [] : undefined,
      )
      expect(handles.has('a')).toBe(!toFolder)
      expect(persistenceFailures.value).toEqual([])
      // What is saved next goes to the old place.
      await opfs.writeProjectFile('a', 'later.txt', 'later')
      expect(from().text('later.txt')).toBe('later')
      websfm.locked.clear()
      expect((await move(toFolder)).ok).toBe(true)
      expect(await contentOf(toFolder ? folder : inBrowser())).toEqual({ ...FILES, 'later.txt': 'later' })
    })

    it('is undone when the copy runs out of room', async () => {
      const target = toFolder ? folder : websfm
      target.disk.refuse = (name) => {
        if (name === 'u1.u8') throw full()
      }
      expect((await move(toFolder)).ok).toBe(false)
      expect(await contentOf(from())).toEqual(FILES)
      expect(toFolder ? [...folder.files.keys(), ...folder.dirs.keys()] : inBrowser()).toEqual(
        toFolder ? [] : undefined,
      )
      expect(persistenceFailures.value).toEqual([])
      target.disk.refuse = null
      expect((await move(toFolder)).ok).toBe(true)
    })

    it('takes along what is saved during it', async () => {
      const source = from()
      const onProgress = ({ label }) => {
        if (label === 'images/u1.jpg') source.dirs.get('images').put('u1.jpg', 'A PHOTO') // once it is copied
      }
      expect((await move(toFolder, { onProgress })).ok).toBe(true)
      expect((await contentOf(toFolder ? folder : inBrowser()))['images/u1.jpg']).toBe('A PHOTO')
    })

    it('that is undone keeps an edit of the list that was not saved', async () => {
      websfm.locked.add('index.json')
      await store.renameProject('a', 'New name').catch(() => {})
      expect((await move(toFolder)).ok).toBe(false)
      expect(persistenceFailures.value.map((f) => f.key)).toEqual(['project-index'])
      websfm.locked.clear()
      await retryPersistence()
      expect(listed()).toMatchObject({ name: 'New name' })
      expect(listed().storage ?? 'opfs').toBe(toFolder ? 'opfs' : 'folder')
    })
  })

  it('leaves the files that were in the folder before', async () => {
    await project()
    folder.put('notes.txt', 'mine')
    websfm.locked.add('index.json')
    expect((await move(true)).needsConfirm).toBe(true)
    expect((await move(true, { confirmed: true })).ok).toBe(false)
    expect(await contentOf(folder)).toEqual({ 'notes.txt': 'mine' })
  })

  it('works on a browser storage that takes nothing more', async () => {
    await project()
    await store.renameProject('a', 'Before') // a saved list keeps some room for the next
    // Full: a write needs the room that a removed file left.
    const sizeOf = (dir) =>
      [...dir.files.values()].reduce((n, b) => n + b.length, 0) +
      [...dir.dirs.values()].reduce((n, d) => n + sizeOf(d), 0)
    const quota = sizeOf(websfm)
    websfm.disk.refuse = () => {
      if (sizeOf(websfm) >= quota) throw full()
    }
    expect((await move(true)).ok).toBe(true)
    expect(listed()).toMatchObject({ storage: 'folder', name: 'Before' })
    expect(await contentOf(folder)).toMatchObject({ 'images/u1.jpg': 'a photo' })
    expect(persistenceFailures.value).toEqual([])
  })
})
