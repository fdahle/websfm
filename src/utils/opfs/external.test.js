// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as opfs from '../opfs.js'
import { discardAllPersistenceFailures } from '../persistence.js'
import { memoryDir, memoryPath } from '../testing/memoryFs.js'

// A project with one reference raster ('old': its index entry, original and plane).
let dir, told
beforeEach(async () => {
  const root = memoryDir()
  vi.stubGlobal('navigator', { storage: { getDirectory: async () => root } })
  dir = await memoryPath(root, 'websfm/projects/p/external')
  dir.put('index.json', { version: 1, rasters: [{ id: 'old', name: 'Survey DEM' }] })
  dir.put('old.src', 'original')
  dir.put('old.bin', 'plane')
  told = []
  opfs.onUnreadableDocument((x) => told.push(x))
})
afterEach(() => {
  discardAllPersistenceFailures()
  vi.unstubAllGlobals()
})
const files = () => [...dir.files.keys()].sort()
// What the store does after an import and at the next open.
const importNew = async () => {
  dir.put('new.src', 'original')
  await opfs.saveExternalIndex('p', { version: 1, rasters: [{ id: 'new' }] })
}
const reopen = async () => {
  const index = await opfs.loadExternalIndex('p')
  if (index?.rasters?.length) await opfs.pruneExternalPlanes('p', new Set(index.rasters.map((r) => r.id)))
  return index
}

describe('reference rasters whose index cannot be read', () => {
  it('held by another program: not written over, and all there at the next open', async () => {
    dir.locked.add('index.json')
    expect(await reopen()).toBeNull()
    expect(told).toMatchObject([{ name: 'external/index.json', keptAs: null }])
    await expect(importNew()).rejects.toThrow(/reopen the project/)
    dir.locked.clear()
    expect((await reopen()).rasters.map((r) => r.id)).toEqual(['old'])
    expect(files()).toEqual(expect.arrayContaining(['old.src', 'old.bin']))
  })

  it('damaged: kept beside a new one, and the rasters it lists keep their files', async () => {
    dir.put('index.json', '{"version":1,"rast')
    expect(await reopen()).toBeNull()
    expect(told).toMatchObject([{ name: 'external/index.json', keptAs: 'index.unreadable.json' }])
    await importNew()
    expect((await reopen()).rasters.map((r) => r.id)).toEqual(['new'])
    expect(files()).toEqual(['index.json', 'index.unreadable.json', 'new.src', 'old.bin', 'old.src'])
  })

  it('files of a raster removed from a readable index still go', async () => {
    dir.put('gone.src', 'original')
    await reopen()
    expect(files()).toEqual(['index.json', 'old.bin', 'old.src'])
  })

  it('removing all of them removes the damaged index too', async () => {
    dir.put('index.json', '{"version":1,"rast')
    await reopen()
    await opfs.deleteExternalAll('p')
    expect(files()).toEqual([])
  })
})
