// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFusionRun } from './fusionRun.js'
import { createMeshRun } from './meshRun.js'
import { cancelRun, densify as workerDensify } from '../../workers/computeClient.js'

vi.mock('../../workers/computeClient.js', () => ({
  POOL_SIZE: 8,
  cancelRun: vi.fn(() => 1),
  releaseIdleWorkers: vi.fn(() => true),
  recycleWorker: vi.fn(() => true),
  densify: vi.fn(),
  fusePlanAnswer: vi.fn(),
  isAbort: (err) => err?.name === 'AbortError',
  meshify: vi.fn(),
  meshPrepare: vi.fn(),
  meshTile: vi.fn(),
  meshFinish: vi.fn(),
}))

// Two reference rasters decoded in the page, as Find GCPs leaves them.
const RASTER_BYTES = 1_800_000_000
vi.mock('../useExternalStore.js', () => ({ useExternalStore: () => ({ heldBytes: () => RASTER_BYTES }) }))

beforeEach(() => vi.clearAllMocks())

describe('what the open project holds in the tab', () => {
  it('counts the reference rasters beside the clouds, in the buffer pool', () => {
    const cloud = { pos: new Float32Array(1000), col: new Uint8Array(1000), attributes: {}, points: null }
    const { pageHeldBytes } = createMeshRun({ clouds: { value: [cloud] } })
    expect(pageHeldBytes()).toEqual({ pageBytes: RASTER_BYTES + 5000, pagePoolBytes: RASTER_BYTES + 5000 })
  })
})

describe('fusion over the pool', () => {
  const plan = {
    nMaps: 16,
    workers: 2,
    slabs: Array.from({ length: 6 }, (_, i) => ({ lo: i, hi: i + 1, cells: 100 })),
  }
  const runs = () =>
    createFusionRun({
      cancelled: () => false,
      log: vi.fn(),
      reconStatus: { value: 'idle' },
      withRegion: (s) => s,
    })

  it('stops every other slab once one fails, and reports that failure', async () => {
    const started = []
    let rejectFirst, resolveSecond
    workerDensify.mockImplementation((req) => {
      if (req.mode === 'plan') return Promise.resolve({ plan })
      started.push(req.slab)
      // The first slab fails while the second is still fusing.
      if (started.length === 1) return new Promise((_, rej) => (rejectFirst = rej))
      if (started.length === 2) return new Promise((res) => (resolveSecond = res))
      return Promise.resolve({ part: { count: 0 }, counters: {}, stream: {} })
    })
    const run = runs().densifyParallel([], {}, 16e9, 2, null, () => true)
    await vi.waitFor(() => expect(started.length).toBe(2))
    rejectFirst(new Error('Array buffer allocation failed'))
    await expect(run).rejects.toThrow('Array buffer allocation failed')
    expect(cancelRun).toHaveBeenCalledTimes(1)
    // The second worker finishes its slab and takes no other.
    resolveSecond({ part: { count: 0 }, counters: {}, stream: {} })
    await new Promise((r) => setTimeout(r, 10))
    expect(started).toHaveLength(2)
  })

  it('runs every slab when none fails', async () => {
    workerDensify.mockImplementation(async (req) => {
      if (req.mode === 'plan') return { plan }
      return { part: { count: 0 }, counters: {}, stream: {} }
    })
    // The join of these empty parts may fail; only the slabs started matter here.
    await runs()
      .densifyParallel([], {}, 16e9, 2, null, () => true)
      .catch(() => {})
    const slabs = workerDensify.mock.calls.filter(([r]) => r.mode === 'slab').map(([r]) => r.slab)
    expect(slabs.sort()).toEqual([0, 1, 2, 3, 4, 5])
    expect(cancelRun).not.toHaveBeenCalled()
  })

  it('sweeps the scene from one end to the other, whatever the sizes of the slabs', async () => {
    const uneven = { ...plan, slabs: plan.slabs.map((s, i) => ({ ...s, cells: [100, 104, 98, 103, 99, 101][i] })) }
    const open = []
    let widest = 0
    workerDensify.mockImplementation(async (req) => {
      if (req.mode === 'plan') return { plan: uneven }
      open.push(req.slab)
      widest = Math.max(widest, Math.max(...open) - Math.min(...open))
      await new Promise((r) => setTimeout(r, 1))
      open.splice(open.indexOf(req.slab), 1)
      return { part: { count: 0 }, counters: {}, stream: {} }
    })
    await runs()
      .densifyParallel([], {}, 16e9, 2, null, () => true)
      .catch(() => {})
    const slabs = workerDensify.mock.calls.filter(([r]) => r.mode === 'slab').map(([r]) => r.slab)
    expect(slabs).toEqual([0, 1, 2, 3, 4, 5])
    // Two workers are never further apart than neighbours.
    expect(widest).toBe(1)
  })
})

describe('fusion on one worker', () => {
  // One in-memory map: fusion runs on one worker, its buffers transferred there.
  const map = () => ({
    uuid: 'a',
    width: 2,
    height: 1,
    depth: new Float32Array(2),
    cost: new Float32Array(2),
    rgb: new Uint8Array(6),
  })
  const runs = (log, reconStatus, recovered) =>
    createFusionRun({
      // As dense.js words it: a cancel is logged at info and leaves the status idle.
      cancelled: (err, what, area) => {
        if (err?.name !== 'AbortError') return false
        log(`${what} cancelled`, 'info', area)
        reconStatus.value = 'idle'
        return true
      },
      depthMapInput: async () => ({ streamed: false, maps: [map()] }),
      depthMaps: { value: new Map() },
      images: { value: [] },
      loadDepthIndexIntoMeta: async () => recovered,
      log,
      mainSparseCloud: { value: {} },
      pageHeldBytes: () => ({ pageBytes: 0, pagePoolBytes: 0 }),
      projects: { currentProjectId: 'p', currentSceneType: null },
      reconStatus,
      withRegion: (s) => s,
    })

  it('logs a Cancel as a cancel, not a failure, and says when the maps went with it', async () => {
    workerDensify.mockRejectedValue(Object.assign(new Error('densify cancelled'), { name: 'AbortError' }))
    const log = vi.fn(),
      reconStatus = { value: 'idle' }
    await runs(log, reconStatus, false).densify({ position: 'own' })
    const levels = log.mock.calls.map(([, level]) => level)
    expect(levels).not.toContain('error')
    expect(log).toHaveBeenCalledWith('Dense cloud cancelled', 'info', 'Dense')
    expect(log.mock.calls.some(([m, l]) => l === 'warn' && /Depth Maps again/.test(m))).toBe(true)
    expect(reconStatus.value).toBe('idle')
  })

  it('still reports a real failure as one', async () => {
    workerDensify.mockRejectedValue(new Error('out of memory'))
    const log = vi.fn(),
      reconStatus = { value: 'idle' }
    await runs(log, reconStatus, true).densify({ position: 'own' })
    expect(log.mock.calls.some(([m, l]) => l === 'error' && /Dense cloud failed: out of memory/.test(m))).toBe(true)
    expect(reconStatus.value).toBe('error')
  })
})
