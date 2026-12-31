// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { it, expect, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useProjectsStore } from './useProjectsStore.js'
import { useReconstructionStore } from './useReconstructionStore.js'
import * as workers from '../workers/computeClient.js'
import * as opfs from '../utils/opfs.js'
import { discardAllPersistenceFailures, flushPersistence, retryPersistence } from '../utils/persistence.js'
import { memoryDir, memoryNavigator, memoryPath } from '../utils/testing/memoryFs.js'
import { isSharedArray } from '../core/bigArray.js'

it('stages DEM points as a disposable transferable buffer without detaching the source', async () => {
  setActivePinia(createPinia())
  useProjectsStore().persistenceAvailable = false
  const store = useReconstructionStore()
  const pos = new Float64Array([7000000.01, 500000.01, 10, 7000000.02, 500000.02, 11])
  store.importCloud({ count: 2, pos }, 'survey.las')
  const generate = vi.spyOn(workers, 'generateDem').mockImplementation(async (input, options) => {
    expect(input.points.pos).toBeInstanceOf(Float64Array)
    expect(input.points.pos).toEqual(pos)
    expect(input.points.pos.buffer).not.toBe(pos.buffer)
    // A copy in shared memory where the pool may split the DEM (posted, never
    // transferred), else a plain one the worker takes by transfer.
    const shared = isSharedArray(input.points.pos)
    expect(options.transfer).toEqual(shared ? [] : [input.points.pos.buffer])
    expect(input.settings.demShares > 1).toBe(shared)
    // Exercise actual transfer semantics, as postMessage would in the browser.
    structuredClone(input, { transfer: options.transfer })
    return { width: 1, height: 1, data: new Float32Array([10]), mask: new Uint8Array([1]) }
  })
  await store.generateDem({ crs: 'local' })
  expect(generate).toHaveBeenCalledOnce()
  expect(store.reconStatus).toBe('done')
  expect(pos.byteLength).toBe(48)
  expect(store.clouds[0].pos[0]).toBe(7000000.01)
  generate.mockRestore()
})

it('puts a computed product on the map unless it has no preview, whatever its frame', async () => {
  setActivePinia(createPinia())
  useProjectsStore().persistenceAvailable = false
  const store = useReconstructionStore()
  const base = {
    id: 'd1',
    kind: 'dem',
    width: 2,
    height: 2,
    gsd: 1,
    originX: 0,
    originY: 2,
    data: new Float32Array(4),
    previewUrl: 'data:x',
  }
  store.rasterProducts = [{ ...base, crs: 'local', previewUrl: null }]
  expect(store.setProductVisible('d1', true)).toBe(false)
  expect(store.productLayers.d1).toBeUndefined()
  // A local-frame product may be requested: the model-frame map can place it.
  store.rasterProducts = [{ ...base, crs: 'local' }]
  expect(store.setProductVisible('d1', true)).toBe(true)
  store.setProductOpacity('d1', 0.3)
  expect(store.productLayers.d1).toEqual({ visible: true, opacity: 0.3 })
  // Hiding is always allowed, even once the product could no longer be placed.
  store.rasterProducts = [{ ...base, crs: 'local', previewUrl: null }]
  expect(store.setProductVisible('d1', false)).toBe(true)
  expect(store.productLayers.d1.visible).toBe(false)
})

it('puts a first-built product on the map, and a rebuild after removal again', async () => {
  setActivePinia(createPinia())
  useProjectsStore().persistenceAvailable = false
  const store = useReconstructionStore()
  const dem = {
    id: 'd1',
    kind: 'dem',
    width: 2,
    height: 2,
    gsd: 1,
    originX: 0,
    originY: 2,
    data: new Float32Array(4),
    previewUrl: 'data:x',
    crs: 'local',
  }
  store.rasterProducts = [dem]
  await nextTick()
  expect(store.productLayers.d1).toEqual({ visible: true, opacity: 1 })
  // Taken off the map, a rebuild in place keeps it off.
  store.setProductVisible('d1', false)
  store.rasterProducts = [{ ...dem }]
  await nextTick()
  expect(store.productLayers.d1.visible).toBe(false)
  // Removed, its layer state goes with it, and the next build is on the map again.
  expect(await store.removeProduct('d1')).toBe(true)
  expect(store.productLayers.d1).toBeUndefined()
  store.rasterProducts = [{ ...dem }]
  await nextTick()
  expect(store.productLayers.d1).toEqual({ visible: true, opacity: 1 })
})

it('a new main DEM takes the map place of the one before, which stays listed', async () => {
  setActivePinia(createPinia())
  useProjectsStore().persistenceAvailable = false
  const store = useReconstructionStore()
  const dem = {
    id: 'd1',
    kind: 'dem',
    width: 2,
    height: 2,
    gsd: 1,
    originX: 0,
    originY: 2,
    data: new Float32Array(4),
    previewUrl: 'data:x',
    crs: 'local',
    createdAt: 1,
  }
  store.rasterProducts = [dem]
  await nextTick()
  store.setProductOpacity('d1', 0.4)
  // A second build is the main one: it goes on at the first one's opacity, which leaves.
  store.rasterProducts = [dem, { ...dem, id: 'd2', createdAt: 2 }]
  await nextTick()
  expect(store.dem.id).toBe('d2')
  expect(store.productLayers.d2).toEqual({ visible: true, opacity: 0.4 })
  expect(store.productLayers.d1.visible).toBe(false)
  // Either one can be on the map, main or not.
  expect(store.setProductVisible('d1', true)).toBe(true)
  expect(store.productLayers.d1.visible).toBe(true)
  expect(store.productLayers.d2.visible).toBe(true)
})

it('adds a rebuilt DEM beside the old one as the main one, or replaces the main one', async () => {
  setActivePinia(createPinia())
  useProjectsStore().persistenceAvailable = false
  const store = useReconstructionStore()
  store.importCloud({ count: 2, pos: new Float64Array([0, 0, 1, 1, 1, 2]) }, 'survey.las')
  const generate = vi
    .spyOn(workers, 'generateDem')
    .mockResolvedValue({ width: 1, height: 1, data: new Float32Array([1]), mask: new Uint8Array([1]) })
  await store.generateDem({ crs: 'local' })
  await store.generateDem({ crs: 'local' })
  expect(store.rasterProducts.map((p) => p.name)).toEqual(['DEM', 'DEM 2'])
  expect(store.dem.name).toBe('DEM 2')
  // Built on the imported cloud, which has not changed: neither is outdated.
  expect(store.productStatus(store.rasterProducts[0]).outdated).toBe(false)
  store.setMainProduct(store.rasterProducts[0].id)
  expect(store.dem.name).toBe('DEM')
  // Replace puts the new one in the main one's place, under its name and id.
  const id = store.dem.id
  await store.generateDem({ crs: 'local', replaceMain: true })
  expect(store.rasterProducts.map((p) => p.name)).toEqual(['DEM', 'DEM 2'])
  expect(store.dem.id).toBe(id)
  // Removing the main one hands the role to the newest one left.
  await store.removeProduct(id)
  expect(store.dem.name).toBe('DEM 2')
  generate.mockRestore()
})

it('remembers which listed layers the Layers panel hides', () => {
  setActivePinia(createPinia())
  useProjectsStore().persistenceAvailable = false
  const store = useReconstructionStore()
  store.setMapLayerHidden('product:dem', true)
  store.setMapLayerHidden('vector:a', true)
  store.setMapLayerHidden('product:dem', true)
  expect(store.mapHidden).toEqual(['product:dem', 'vector:a'])
  store.setMapLayerHidden('product:dem', false)
  expect(store.mapHidden).toEqual(['vector:a'])
})

it('keeps an unreadable saved model on disk instead of saving an empty one over it', async () => {
  setActivePinia(createPinia())
  const projects = useProjectsStore()
  projects.persistenceAvailable = true
  projects.currentProjectId = 'unreadable'
  const store = useReconstructionStore()
  const spies = [
    vi.spyOn(opfs, 'loadReconstruction').mockRejectedValue(new Error('Incomplete saved reconstruction')),
    vi.spyOn(opfs, 'loadProducts').mockResolvedValue([]),
    vi.spyOn(opfs, 'loadDepthIndex').mockResolvedValue(null),
  ]
  const save = vi.spyOn(opfs, 'saveReconstruction').mockResolvedValue({ ok: true, files: {} })
  await store.restore({ projectId: 'unreadable' })
  expect(store.clouds).toEqual([])
  // A metadata change on the empty session must not reach the writer…
  store.setProductOpacity('dem', 0.5)
  await Promise.resolve()
  expect(save).not.toHaveBeenCalled()
  // …but real content does replace the unreadable document.
  store.importCloud({ count: 1, pos: new Float64Array([1, 2, 3]) }, 'survey.las')
  await vi.waitFor(() => expect(save).toHaveBeenCalled())
  for (const spy of [...spies, save]) spy.mockRestore()
})

it('saves nothing while a rerun has released the model, and reads the saved one back when no model lands', async () => {
  setActivePinia(createPinia())
  const projects = useProjectsStore()
  projects.persistenceAvailable = true
  projects.currentProjectId = 'big'
  const store = useReconstructionStore()
  const { SparsePoints } = await import('../core/sfm/sparsePoints.js')
  const points = SparsePoints.fromRecords([
    {
      x: 0,
      y: 0,
      z: 5,
      views: [
        ['a', 0],
        ['b', 0],
      ],
    },
    {
      x: 1,
      y: 0,
      z: 5,
      views: [
        ['a', 1],
        ['b', 1],
      ],
    },
  ])
  const cam = (tx) => ({ R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [tx, 0, 0], K: { f: 1000, cx: 500, cy: 500 } })
  const cameras = new Map([
    ['a', cam(0)],
    ['b', cam(1)],
  ])
  store.clouds = [{ id: 's1', kind: 'sparse', name: 'Sparse cloud', createdAt: 1, cameras, points }]
  store.mainSparseId = 's1'
  // (A georeference without matching evidence is dropped by its own watcher; the run
  // summary is released and restored the same way.)
  store.summary = { cameras: 2, points: 2 }
  // What a save writes is what the reload reads back.
  let saved = null
  const save = vi.spyOn(opfs, 'saveReconstruction').mockImplementation(async (_id, doc) => {
    // Only the first save, the model on disk; the release must never reach here.
    saved ??= doc
    return { ok: true, files: {} }
  })
  const spies = [
    vi.spyOn(opfs, 'loadReconstruction').mockImplementation(async () => saved),
    vi.spyOn(opfs, 'loadProducts').mockResolvedValue([]),
    vi.spyOn(opfs, 'loadDepthIndex').mockResolvedValue(null),
  ]
  store.setCloudVisible('s1', true)
  await vi.waitFor(() => expect(save).toHaveBeenCalled())
  save.mockClear()

  expect(store.releaseReplaceableModelForRerun().released).toBe(true)
  expect(store.clouds[0].cameras.size).toBe(0)
  expect(store.summary).toBeNull()
  // An ordinary action while the placeholder stands must not write it over the model.
  store.setCloudVisible('s1', false)
  store.renameCloud('s1', 'Renamed')
  await new Promise((r) => setTimeout(r, 10))
  expect(save).not.toHaveBeenCalled()

  // The run failed: the saved model, with what was released alongside, is back, and saving resumes.
  store.reconStatus = 'error'
  expect(await store.recoverReleasedModel()).toBe(true)
  expect(store.mainSparseCloud.cameras.size).toBe(2)
  expect(store.mainSparseCloud.points.length).toBe(2)
  expect(store.summary).toEqual({ cameras: 2, points: 2 })
  expect(store.reconStatus).toBe('error')
  expect(await store.recoverReleasedModel()).toBe(false)
  store.setCloudVisible('s1', false)
  await vi.waitFor(() => expect(save).toHaveBeenCalled())
  for (const spy of [...spies, save]) spy.mockRestore()
})

it('holds saves while switching projects, until the old project is cleared', async () => {
  setActivePinia(createPinia())
  const projects = useProjectsStore()
  projects.persistenceAvailable = true
  projects.projects = [
    { id: 'old', name: 'Old' },
    { id: 'new', name: 'New' },
  ]
  projects.currentProjectId = 'old'
  const lease = await import('../utils/projectLease.js')
  const spies = [
    vi.spyOn(lease, 'acquireProjectLease').mockResolvedValue(() => {}),
    vi.spyOn(opfs, 'readProject').mockResolvedValue({
      formatVersion: (await import('../core/projectFormat.js')).PROJECT_FORMAT_VERSION,
      images: [],
    }),
    vi.spyOn(opfs, 'readIndex').mockResolvedValue({ projects: [] }),
    vi.spyOn(opfs, 'writeIndex').mockResolvedValue(),
  ]
  const store = useReconstructionStore()
  const save = vi.spyOn(opfs, 'saveReconstruction').mockResolvedValue({ ok: true, files: {} })
  store.importCloud({ count: 1, pos: new Float64Array([1, 2, 3]) }, 'old.las')
  await vi.waitFor(() => expect(save).toHaveBeenCalled())
  save.mockClear()
  // The new id is committed; the old project's cloud is still in memory.
  await projects.switchProject('new')
  expect(projects.currentProjectId).toBe('new')
  expect(projects.isPersisting).toBe(false)
  store.setCloudVisible(store.clouds[0].id, false)
  await new Promise((r) => setTimeout(r, 10))
  // Nothing of the old project reached the new project's folder.
  expect(save).not.toHaveBeenCalled()
  store.clear()
  projects.endSwitch()
  expect(projects.isPersisting).toBe(true)
  for (const spy of [...spies, save]) spy.mockRestore()
})

it('keeps the photos’ IIIF address with the project, for its next Allmaps export', async () => {
  setActivePinia(createPinia())
  const projects = useProjectsStore()
  projects.persistenceAvailable = true
  projects.currentProjectId = 'iiif'
  const store = useReconstructionStore()
  let saved = null
  const spies = [
    vi.spyOn(opfs, 'saveReconstruction').mockImplementation(async (_id, doc) => {
      saved = doc
      return { ok: true, files: {} }
    }),
    vi.spyOn(opfs, 'loadProducts').mockResolvedValue([]),
    vi.spyOn(opfs, 'loadDepthIndex').mockResolvedValue(null),
  ]
  store.setIiifImages({ template: ' https://iiif.example.org/iiif/3/{stem} ', version: 3 })
  await vi.waitFor(() =>
    expect(saved?.iiifImages).toEqual({ template: 'https://iiif.example.org/iiif/3/{stem}', version: 3 }),
  )

  // Reopened, the project has it back; an older project without one has none.
  setActivePinia(createPinia())
  useProjectsStore().currentProjectId = 'iiif'
  const reopened = useReconstructionStore()
  const load = vi.spyOn(opfs, 'loadReconstruction').mockResolvedValue(saved)
  await reopened.restore({ projectId: 'iiif' })
  expect(reopened.iiifImages).toEqual({ template: 'https://iiif.example.org/iiif/3/{stem}', version: 3 })
  load.mockResolvedValue({ ...saved, iiifImages: undefined })
  await reopened.restore({ projectId: 'iiif' })
  expect(reopened.iiifImages).toBeNull()
  for (const spy of [...spies, load]) spy.mockRestore()
})

it('names a new product in the language the app shows when it is made', async () => {
  const { setLanguage } = await import('../composables/useI18n.js')
  setActivePinia(createPinia())
  useProjectsStore().persistenceAvailable = false
  const store = useReconstructionStore()
  await setLanguage('de')
  try {
    // The name a build dialog's Output step says a new product gets, as the insert gives it.
    expect(store.outputPlan('dense').newName).toBe('Dichte Punktwolke')
    expect(store.outputPlan('ortho').newName).toBe('Orthofoto')
  } finally {
    await setLanguage('en')
  }
  expect(store.outputPlan('dense').newName).toBe('Dense cloud')
  expect(store.outputPlan('mesh').newName).toBe('Mesh')
})

it('retries a failed save with the model as it is, also where a file it would reuse is gone', async () => {
  discardAllPersistenceFailures()
  const root = memoryDir()
  vi.stubGlobal('navigator', memoryNavigator(root))
  const open = () => {
    setActivePinia(createPinia())
    const projects = useProjectsStore()
    projects.persistenceAvailable = true
    projects.currentProjectId = 'retry'
    return useReconstructionStore()
  }
  const store = open()
  store.importCloud({ count: 1, pos: new Float64Array([1, 2, 3]) }, 'first.las')
  await flushPersistence()
  root.disk.refuse = () => {
    throw new Error('disk full')
  }
  store.importCloud({ count: 1, pos: new Float64Array([4, 5, 6]) }, 'second.las')
  await expect(flushPersistence()).rejects.toThrow('disk full')
  root.disk.refuse = null
  const dir = await memoryPath(root, 'websfm/projects/retry/reconstruction')
  for (const name of [...dir.files.keys()]) if (name.endsWith('.bin')) dir.files.delete(name)
  await retryPersistence()

  const reopened = open()
  await reopened.restore({ projectId: 'retry' })
  expect(reopened.clouds.map((c) => [...c.pos])).toEqual([
    [1, 2, 3],
    [4, 5, 6],
  ])
  vi.unstubAllGlobals()
})
