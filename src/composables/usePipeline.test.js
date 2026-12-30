// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { it, expect, vi } from 'vitest'
import { render } from '../core/i18n/index.js'
import { ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { usePipeline } from './usePipeline.js'
import { runLocked } from './useRunLock.js'

const stub = () => vi.fn(async () => {})

it('closes the progress modal when a store run rejects before its own try', async () => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
  const generateDem = vi.fn(async () => {
    throw new Error('frame spec unavailable')
  })
  const p = usePipeline({
    images: ref([]),
    detectAll: stub(),
    matchAll: stub(),
    reconstruct: stub(),
    computeDepthMaps: stub(),
    densify: stub(),
    generateDem,
    generateOrtho: stub(),
    generateMesh: stub(),
    editClouds: stub(),
    textureMesh: stub(),
  })
  const run = p.runGenerateDem({})
  await vi.runAllTimersAsync()
  const result = await run
  expect(generateDem).toHaveBeenCalledOnce()
  expect(p.progressOpen.value).toBe(false)
  expect(result).toMatchObject({ ok: false, reason: 'frame spec unavailable' })
  expect(render(p.lastRun.value.title)).toBe('Building DEM')
  expect(p.lastRun.value.ok).toBe(false)
  vi.useRealTimers()
})

it('Cancel during a run cancels the workers once and closes the modal', async () => {
  setActivePinia(createPinia())
  const workers = await import('../workers/computeClient.js')
  const spy = vi.spyOn(workers, 'stopRun').mockReturnValue(1)
  let release
  const generateDem = vi.fn(
    () =>
      new Promise((resolve) => {
        release = resolve
      }),
  )
  const p = usePipeline({
    images: ref([]),
    detectAll: stub(),
    matchAll: stub(),
    reconstruct: stub(),
    computeDepthMaps: stub(),
    densify: stub(),
    generateDem,
    generateOrtho: stub(),
    generateMesh: stub(),
    editClouds: stub(),
    textureMesh: stub(),
  })
  const run = p.runGenerateDem({})
  await Promise.resolve()
  expect(p.progressOpen.value).toBe(true)
  p.cancelRun() // the Cancel button: must not call itself back
  expect(spy).toHaveBeenCalledOnce()
  expect(spy.mock.calls[0][0]).toBe('DEM cancelled')
  release()
  const result = await run
  expect(result).toMatchObject({ ok: false, cancelled: true })
  spy.mockRestore()
})

it("a dialog's own run (Read text) holds back another run until it ends", async () => {
  setActivePinia(createPinia())
  const { holdDialogRun } = await import('./useDialogBusy.js')
  const { msg } = await import('../core/i18n/msg.js')
  const editClouds = vi.fn(async () => ({ id: 'c' }))
  const p = usePipeline({
    images: ref([]),
    detectAll: stub(),
    matchAll: stub(),
    reconstruct: stub(),
    computeDepthMaps: stub(),
    densify: stub(),
    generateDem: stub(),
    generateOrtho: stub(),
    generateMesh: stub(),
    editClouds,
    textureMesh: stub(),
  })
  const release = holdDialogRun(msg('readText.title'))
  expect(await p.runEditClouds({ mode: 'filter' })).toMatchObject({ ok: false, reason: 'Another run is in progress' })
  expect(editClouds).not.toHaveBeenCalled()
  release()
  expect(await p.runEditClouds({ mode: 'filter' })).toMatchObject({ ok: true })
  expect(editClouds).toHaveBeenCalledOnce()
})

it('a job on the bare progress card is refused while another run holds it, and a typo in the console fails no run', async () => {
  setActivePinia(createPinia())
  const { useLog } = await import('./useLog.js')
  let finish
  const p = usePipeline({
    images: ref([]),
    detectAll: stub(),
    matchAll: stub(),
    reconstruct: stub(),
    computeDepthMaps: stub(),
    densify: stub(),
    generateDem: stub(),
    generateOrtho: stub(),
    generateMesh: stub(),
    editClouds: vi.fn(() => new Promise((r) => (finish = r))),
    textureMesh: stub(),
  })
  const run = p.runEditClouds({ mode: 'filter' })
  await Promise.resolve()
  expect(p.progressOpen.value).toBe(true)
  const title = p.progressTitle.value
  // Image quality and masks open the card themselves (progress.open): not over this run.
  expect(p.progress.open('Image quality', 3, null, { source: 'Images' })).toBe(false)
  expect(p.progressTitle.value).toBe(title)
  // An error typed beside the run is the console's, not the run's.
  useLog().log('Unknown command: flter.', 'error', 'Console')
  finish({ id: 'c' })
  expect(await run).toMatchObject({ ok: true })
  expect(p.lastRun.value).toMatchObject({ ok: true })
  expect(p.progress.open('Image quality', 3, null, { source: 'Images' })).toBe(true)
})

const pipelineWith = (generateDem) =>
  usePipeline({
    images: ref([]),
    detectAll: stub(),
    matchAll: stub(),
    reconstruct: stub(),
    computeDepthMaps: stub(),
    densify: stub(),
    generateDem,
    generateOrtho: stub(),
    generateMesh: stub(),
    editClouds: stub(),
    textureMesh: stub(),
  })

it('a run past its point of no return finishes when Cancel comes, and says so', async () => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
  const workers = await import('../workers/computeClient.js')
  const { useLog } = await import('./useLog.js')
  const stop = vi.spyOn(workers, 'stopRun')
  let release
  const p = pipelineWith(
    vi.fn(() => {
      workers.commitRun() // the result is being applied
      return new Promise((resolve) => (release = resolve))
    }),
  )
  const run = p.runGenerateDem({})
  await Promise.resolve()
  p.cancelRun()
  expect(stop).not.toHaveBeenCalled()
  expect(render(p.progressLabel.value)).toMatch(/too late to cancel/)
  expect(useLog().entries.value.at(-1)).toMatchObject({ level: 'info', source: 'Products' })
  release()
  await vi.runAllTimersAsync()
  expect(await run).toMatchObject({ ok: true, cancelled: false })
  // The run's end resets it: the next run can be cancelled again.
  expect(workers.runCommitted()).toBe(false)
  stop.mockRestore()
  vi.useRealTimers()
})

it('a Cancel that ended no job is forgotten when its run ends', async () => {
  setActivePinia(createPinia())
  const workers = await import('../workers/computeClient.js')
  let release
  const p = pipelineWith(vi.fn(() => new Promise((resolve) => (release = resolve))))
  const run = p.runGenerateDem({})
  await Promise.resolve()
  const reset = vi.spyOn(workers, 'resetRun')
  p.cancelRun() // nothing in flight (the fake run holds no job): its next job would be refused
  release()
  await run
  expect(reset).toHaveBeenCalled()
  reset.mockRestore()
})

it('edits wait while a step runs, and not for its full bar to go', async () => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
  let finish
  const p = usePipeline({
    images: ref([]),
    detectAll: stub(),
    matchAll: stub(),
    reconstruct: stub(),
    computeDepthMaps: stub(),
    densify: stub(),
    generateDem: vi.fn(() => new Promise((resolve) => (finish = resolve))),
    generateOrtho: stub(),
    generateMesh: stub(),
    editClouds: stub(),
    textureMesh: stub(),
  })
  const run = p.runGenerateDem({})
  await vi.advanceTimersByTimeAsync(1)
  expect(runLocked.value).toBe(true)
  finish()
  await vi.advanceTimersByTimeAsync(1)
  expect(p.progressComplete.value).toBe(true)
  expect(p.progressOpen.value).toBe(true)
  expect(runLocked.value).toBe(false)
  await vi.runAllTimersAsync()
  await run
  expect(p.progressOpen.value).toBe(false)
  vi.useRealTimers()
})

it('stopping a run that waits for its model files closes the question and ends it as cancelled', async () => {
  setActivePinia(createPinia())
  vi.stubGlobal('caches', { open: async () => ({ match: async () => undefined }) })
  const { useModelsStore } = await import('../stores/useModelsStore.js')
  const detectAll = stub()
  const p = usePipeline({ images: ref([{ id: 'a', enabled: true }]), detectAll })
  const run = p.runDetect({ detector: 'disk' })
  await vi.waitFor(() => expect(useModelsStore().request).not.toBeNull())
  p.cancelRun()
  expect(await run).toMatchObject({ ok: false, cancelled: true })
  expect(useModelsStore().request).toBeNull()
  expect(detectAll).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
})
