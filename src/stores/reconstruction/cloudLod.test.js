// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, vi } from 'vitest'
import { ref } from 'vue'

const worker = vi.hoisted(() => ({ buildLod: null, extractLod: null, run: null, filesMissing: true }))
vi.mock('../../utils/opfs.js', () => ({
  loadLodFile: vi.fn(async () => {
    if (!worker.filesMissing) return {}
    const e = new Error('not found')
    e.name = 'NotFoundError'
    throw e
  }),
  lodDir: async () => ({}),
  lodBuildLock: (name) => name,
  pruneLodFiles: async () => 0,
}))
vi.mock('../../workers/computeClient.js', () => ({
  POOL_SIZE: 1,
  buildLod: (...args) => worker.buildLod(...args),
  extractLod: (...args) => worker.extractLod(...args),
  isAbort: (err) => err?.name === 'AbortError',
  runSignal: () => worker.run.signal,
}))
const abort = () => Object.assign(new Error('cancelled'), { name: 'AbortError' })

const { createCloudLod, lodWait } = await import('./cloudLod.js')

const lod = { dataFile: 'c-a.lod', hierarchyFile: 'c-a.hier', points: 2 }
function setup(cloud) {
  const clouds = ref([cloud])
  const log = vi.fn()
  const store = createCloudLod({
    clouds,
    log,
    save: vi.fn(),
    projectId: () => 'p1',
    makeCloudId: () => 'x',
    selectedCloudId: ref(null),
  })
  return { clouds, log, store }
}

describe('openCloudLod with unreadable octree files', () => {
  it('drops the octree of a resident cloud so it is drawn whole and rebuilt', async () => {
    const { clouds, log, store } = setup({
      id: 'c',
      name: 'Big',
      kind: 'dense',
      count: 2,
      pos: new Float32Array(6),
      lod,
    })
    expect(await store.openCloudLod(clouds.value[0])).toBe(null)
    expect('lod' in clouds.value[0]).toBe(false)
    expect(clouds.value[0].id).toBe('c')
    expect(log).toHaveBeenCalledWith(expect.stringContaining('could not be read'), 'warn', 'Products')
  })

  it('keeps the octree of a streamed cloud, which has nothing else', async () => {
    const { clouds, store } = setup({ id: 'c', name: 'Big', kind: 'dense', count: 2, pos: null, streamed: true, lod })
    expect(await store.openCloudLod(clouds.value[0])).toBe(null)
    expect(clouds.value[0].lod).toEqual(lod)
  })
})

describe('a read of the octree of a cloud that has none yet', () => {
  const big = () => ({ id: 'c', name: 'Big', kind: 'dense', count: 2, pos: new Float32Array(6) })
  // A build that ends when the test says so.
  function pendingBuild() {
    let finish
    worker.buildLod = vi.fn(() => new Promise((resolve) => (finish = resolve)))
    worker.extractLod = vi.fn(async () => ({ cloud: { count: 2 } }))
    worker.filesMissing = false
    worker.run = new AbortController()
    return () => finish(lod)
  }

  it('waits for the build that is running, and says so meanwhile', async () => {
    const finish = pendingBuild()
    const { clouds, store } = setup(big())
    const background = store.buildCloudLod('c')
    const labels = []
    const read = store.extractCloudPoints(clouds.value[0], {}, (_d, _t, label) => labels.push(label.key))
    await vi.waitFor(() => expect(worker.buildLod).toHaveBeenCalled())
    expect(lodWait.value).toEqual({ cloudId: 'c', name: 'Big', points: 2 })
    expect(labels).toEqual(['progress.label.buildingOctree'])
    expect(worker.extractLod).not.toHaveBeenCalled()
    finish()
    await background
    expect(await read).toEqual({ cloud: { count: 2 } })
    expect(worker.buildLod).toHaveBeenCalledTimes(1)
    expect(lodWait.value).toBe(null)
  })

  it('stops at a Cancel given during the wait, and the build goes on', async () => {
    const finish = pendingBuild()
    const { clouds, log, store } = setup(big())
    const read = store.extractCloudPoints(clouds.value[0])
    await vi.waitFor(() => expect(worker.buildLod).toHaveBeenCalled())
    // The pool leaves this job alone when a run is cancelled (computeClient.js).
    expect(worker.buildLod.mock.calls[0][1].background).toBe(true)
    worker.run.abort(abort())
    await expect(read).rejects.toMatchObject({ name: 'AbortError' })
    expect(worker.extractLod).not.toHaveBeenCalled()
    expect(lodWait.value).toBe(null)
    expect(clouds.value[0].lod).toBeUndefined()
    finish()
    await vi.waitFor(() => expect(clouds.value[0].lod?.points).toBe(2))
    expect(log.mock.calls.filter(([, level]) => level === 'error')).toEqual([])
    // The next read finds it.
    worker.run = new AbortController()
    expect(await store.extractCloudPoints(clouds.value[0])).toEqual({ cloud: { count: 2 } })
    expect(worker.buildLod).toHaveBeenCalledTimes(1)
  })

  it('starts the build over when a Cancel took down the worker it shared with a run', async () => {
    pendingBuild()
    worker.buildLod = vi.fn(async () => lod)
    worker.buildLod.mockRejectedValueOnce(abort())
    const { clouds, log, store } = setup(big())
    await store.buildCloudLod('c')
    expect(worker.buildLod).toHaveBeenCalledTimes(2)
    expect(clouds.value[0].lod?.points).toBe(2)
    expect(log.mock.calls.filter(([, level]) => level === 'error')).toEqual([])
  })
})
