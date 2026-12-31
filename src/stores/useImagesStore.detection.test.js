// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useImagesStore } from './useImagesStore.js'
import { useProjectsStore } from './useProjectsStore.js'
import { useMatchesStore } from './useMatchesStore.js'
import { useModelsStore } from './useModelsStore.js'
import { memoryDir, memoryNavigator } from '../utils/testing/memoryFs.js'
import { useLog } from '../composables/useLog.js'
import { detectKeypoints } from '../workers/computeClient.js'
vi.mock('../workers/computeClient.js', async (importOriginal) => ({
  ...(await importOriginal()),
  POOL_SIZE: 4,
  detectKeypoints: vi.fn(),
}))
beforeEach(() => {
  setActivePinia(createPinia())
  vi.resetAllMocks()
  useProjectsStore().persistenceAvailable = false
})
const result = () => ({ keypoints: [{ x: 1, y: 2 }], descriptors: new Float32Array(128), ms: 1 })
function setup(n = 6) {
  const store = useImagesStore()
  store.images = Array.from({ length: n }, (_, i) => ({
    id: `i${i}`,
    uuid: `u${i}`,
    name: `${i}.png`,
    url: `blob:${i}`,
    meta: { width: 1200, height: 1200 },
    kpStatus: null,
  }))
  return store
}
it('runs four SIFT jobs at once and reports each completion once', async () => {
  const store = setup(),
    progress = vi.fn()
  let active = 0,
    peak = 0
  detectKeypoints.mockImplementation(async () => {
    active++
    peak = Math.max(peak, active)
    await new Promise((r) => setTimeout(r, 5))
    active--
    return result()
  })
  await store.detectAll({ maxDim: 1200 }, undefined, progress)
  expect(peak).toBe(4)
  expect(progress.mock.calls.map((c) => c[0])).toEqual([1, 2, 3, 4, 5, 6])
  expect(store.images.every((i) => i.kpStatus === 'done')).toBe(true)
})
it('cancels all in-flight jobs without counting them or pulling more work', async () => {
  const store = setup(),
    progress = vi.fn()
  let cancelled = false
  const pending = []
  detectKeypoints.mockImplementation(() => new Promise((resolve) => pending.push(resolve)))
  const run = store.detectAll({ maxDim: 1200 }, undefined, progress, () => cancelled)
  await vi.waitFor(() => expect(pending).toHaveLength(4))
  cancelled = true
  pending.forEach((resolve) => resolve(result()))
  await run
  expect(detectKeypoints).toHaveBeenCalledTimes(4)
  expect(progress).not.toHaveBeenCalled()
  expect(store.images.every((i) => i.kpStatus === null)).toBe(true)
})
it('keeps learned detection serial and continues past an individual SIFT failure', async () => {
  const store = setup(3)
  vi.spyOn(useModelsStore(), 'ensureReady').mockResolvedValue(true)
  let active = 0,
    peak = 0
  detectKeypoints.mockImplementation(async () => {
    active++
    peak = Math.max(peak, active)
    await Promise.resolve()
    active--
    return result()
  })
  await store.detectAll({ detector: 'superpoint' })
  expect(peak).toBe(1)
  detectKeypoints.mockRejectedValueOnce(new Error('decode failed'))
  await store.detectAll({ overwrite: true, maxDim: 1200 })
  expect(store.images[0].kpStatus).toBe('error')
  expect(store.images.slice(1).every((i) => i.kpStatus === 'done')).toBe(true)
})
it('drops the in-memory descriptors once a persistent project has saved them, keeps them if the save fails', async () => {
  const opfs = await import('../utils/opfs.js')
  const projects = useProjectsStore()
  projects.persistenceAvailable = true
  projects.currentProjectId = 'p1'
  const failFor = 'u1'
  let settle
  const saved = new Promise((resolve) => {
    settle = resolve
  })
  let calls = 0
  vi.spyOn(opfs, 'saveKeypoints').mockResolvedValue()
  vi.spyOn(opfs, 'saveColors').mockResolvedValue()
  vi.spyOn(opfs, 'saveDescriptors').mockImplementation(async (pid, uuid) => {
    if (++calls === 2) settle()
    if (uuid === failFor) throw new Error('quota')
  })
  const store = setup(2)
  detectKeypoints.mockImplementation(async () => result())
  await store.detectAll({ maxDim: 1200 })
  await saved
  await new Promise((r) => setTimeout(r, 0))
  expect(store.images[0].kpStatus).toBe('done')
  expect(store.images[0].descriptors).toBeNull()
  expect(store.images[1].descriptors).toBeInstanceOf(Float32Array)
})

it('keeps a fresh detection resident and pinned until both keypoint sidecars are saved', async () => {
  const opfs = await import('../utils/opfs.js')
  const projects = useProjectsStore()
  projects.persistenceAvailable = true
  projects.currentProjectId = 'p1'
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  vi.spyOn(opfs, 'saveKeypoints').mockImplementation(() => gate)
  vi.spyOn(opfs, 'saveColors').mockResolvedValue()
  vi.spyOn(opfs, 'saveDescriptors').mockResolvedValue()
  vi.spyOn(opfs, 'writeProject').mockResolvedValue()
  const store = setup(1)
  detectKeypoints.mockResolvedValue({
    keypoints: { data: new Float32Array(12), rgb: null },
    descriptors: new Float32Array(256),
    ms: 1,
  })
  await store.detectAll({ maxDim: 1200 })
  const img = store.images[0]
  expect(img).toMatchObject({ kpStatus: 'done', kpCount: 2, kpRev: 1 })
  expect(img.keypoints).toBeUndefined()
  expect(store.residentKeypoints(img).length).toBe(2)
  expect(store.keypointCacheStats()).toMatchObject({ pinned: 1, pinnedBytes: 48 })
  release()
  await vi.waitFor(() => expect(store.keypointCacheStats().pinned).toBe(0))
  expect(store.residentKeypoints(img).length).toBe(2) // still resident, now evictable
})

// One closing line per run (docs/conventions.md ▸ The console): what came of the photos.
it('counts only the photos with features, and a run without any as failed', async () => {
  const last = () =>
    useLog()
      .entries.value.filter((l) => l.source === 'Detection')
      .at(-1)
  let store = setup(5)
  let n = 0
  detectKeypoints.mockImplementation(async () => {
    if (n++ < 2) throw new Error('the photo cannot be read')
    return result()
  })
  await store.detectAll({ maxDim: 1200 })
  expect(last()).toMatchObject({ level: 'success' })
  expect(last().message).toMatch(/features on 3 of 5 images in .*; 2 failed/)
  expect(store.detectRun).toMatchObject({ images: 3 })
  setActivePinia(createPinia())
  useProjectsStore().persistenceAvailable = false
  store = setup(5)
  detectKeypoints.mockRejectedValue(new Error('the photo cannot be read'))
  await store.detectAll({ maxDim: 1200 })
  expect(last()).toMatchObject({ level: 'error' })
  expect(last().message).toMatch(/none of 5 images got features/)
})

// A tab that dies while photos are detected (again), over an in-memory disk: what was written
// until then is all that the next tab finds.
describe('a detection in a tab that dies', () => {
  const PROJECT = 'p1'
  const never = new Promise(() => {})
  // `n` keypoints, and descriptors that say so.
  const features = (n) => ({
    keypoints: { data: new Float32Array(6 * n).fill(n), rgb: null },
    descriptors: new Uint8Array(128 * n).fill(n),
    ms: 1,
  })
  let opfs, root
  // The browser of the next tab, over `disk`.
  function browser(disk) {
    root = disk
    vi.stubGlobal('navigator', memoryNavigator(root))
    vi.spyOn(opfs, 'loadImageBlob').mockResolvedValue(new Blob(['pixels'], { type: 'image/jpeg' }))
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:photo')
    detectKeypoints.mockReset()
    detectKeypoints.mockImplementation(async () => features(2))
  }
  beforeEach(async () => {
    vi.restoreAllMocks()
    opfs = await import('../utils/opfs.js')
    browser(memoryDir())
  })
  afterEach(() => vi.unstubAllGlobals())

  async function open() {
    setActivePinia(createPinia())
    const projects = useProjectsStore()
    projects.persistenceAvailable = true
    projects.projects = [{ id: PROJECT, name: 'test', sceneType: 'object' }]
    projects.currentProjectId = PROJECT
    const store = useImagesStore()
    const saved = await opfs.readProject(PROJECT)
    if (saved) await store.restoreImages(saved.images, PROJECT)
    await useMatchesStore().restore({ projectId: PROJECT })
    return store
  }

  it('takes the photos that were being detected in the next run', async () => {
    const store = await open()
    store.images = setup(3).images
    let calls = 0
    detectKeypoints.mockImplementation(async () => (++calls === 1 ? features(2) : never))
    store.detectAll({ maxDim: 1200 })
    await vi.waitFor(async () => expect((await opfs.readProject(PROJECT))?.images[0].kpStatus).toBe('done'))
    expect(store.images.map((im) => im.kpStatus)).toEqual(['done', 'running', 'running'])
    browser(root.copy())
    const next = await open()
    expect(next.images.map((im) => im.kpStatus)).toEqual(['done', 'idle', 'idle'])
    await next.detectAll({ maxDim: 1200 })
    expect(detectKeypoints).toHaveBeenCalledTimes(2)
    expect(next.images.every((im) => im.kpStatus === 'done')).toBe(true)
  })

  it('opens a project that an earlier version saved with photos running', async () => {
    const store = await open()
    store.images = setup(2).images
    await store.detectAll({ maxDim: 1200 })
    await vi.waitFor(async () => expect((await opfs.readProject(PROJECT))?.images[1].kpStatus).toBe('done'))
    const saved = await opfs.readProject(PROJECT)
    saved.images[0].kpStatus = 'running' // detected again: its features of before are there
    Object.assign(saved.images[1], { kpStatus: 'running', kpCount: 0 })
    await opfs.writeProject(PROJECT, saved)
    expect((await open()).images.map((im) => im.kpStatus)).toEqual(['done', 'idle'])
  })
})
