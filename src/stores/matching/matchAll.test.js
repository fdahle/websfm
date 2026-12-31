// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A matching run over the real stores and an in-memory storage, saved and reopened. The
// matcher is a fake that answers by the pair: each pair has its own number of matches.
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import * as opfs from '../../utils/opfs.js'
import { discardAllPersistenceFailures, flushPersistence, retryPersistence } from '../../utils/persistence.js'
import * as workers from '../../workers/computeClient.js'
import { keypointsFromObjects } from '../../core/features/keypoints.js'
import { memoryDir, memoryNavigator } from '../../utils/testing/memoryFs.js'
import { useMatchesStore } from '../useMatchesStore.js'
import { useProjectsStore } from '../useProjectsStore.js'

const PROJECT = 'p1'
const KEYPOINTS = 700 // more than the subset gate samples
const DIM = 128
const F = [
  [0, -0.3, 0.2],
  [0.4, 0, -1.1],
  [-0.25, 0.9, 0.05],
]
const uuidsOf = (n) => [...'abcdefgh'.slice(0, n)]

// The pairs end one after another, in the order their matching started: a pair is answered
// once the one before it has ended and its checkpoint is saved. The passes after the pairs
// save none, so there every pair is answered at once.
function inTurns() {
  const waiting = new Map() // pair → { promise, go }
  let inPairs = true
  const next = () => waiting.values().next().value?.go()
  return {
    turn(pair) {
      if (!inPairs) return
      if (!waiting.has(pair)) {
        let go
        waiting.set(pair, { promise: new Promise((resolve) => (go = resolve)), go })
        if (waiting.size === 1) next()
      }
      return waiting.get(pair).promise
    },
    saved({ phase }) {
      inPairs = phase === 'pairs'
      waiting.delete(waiting.keys().next().value)
      next()
    },
  }
}

// What the matcher finds in a pair of photos (by their letters), of the gate's samples or in full.
let found
beforeEach(() => {
  vi.stubGlobal('navigator', memoryNavigator(memoryDir()))
  found = () => 150
  const turns = inTurns()
  const saveJournal = opfs.saveRunJournal
  vi.spyOn(opfs, 'saveRunJournal').mockImplementation(async (project, journal) => {
    await saveJournal(project, journal)
    turns.saved(journal)
  })
  vi.spyOn(workers, 'matchDescriptors').mockImplementation(async (dA, dB) => {
    const pair = uuidsOf(8)[dA[0]] + uuidsOf(8)[dB[0]]
    const inFull = dA.length === KEYPOINTS * DIM
    if (inFull) await turns.turn(pair)
    const n = found(pair, inFull)
    return { matches: Array.from({ length: n }, (_, i) => ({ ia: i, ib: i, dist: 1 })), count: n }
  })
  vi.spyOn(workers, 'verifyPointPairs').mockImplementation(async (ptsA) => {
    const n = ptsA.length / 2
    return { F, inlierCount: n, hInlierCount: 0, inlierMask: new Float32Array(n).fill(1) }
  })
})
afterEach(() => {
  discardAllPersistenceFailures()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function open() {
  setActivePinia(createPinia())
  const projects = useProjectsStore()
  projects.persistenceAvailable = true
  projects.currentProjectId = PROJECT
  const store = useMatchesStore()
  await store.restore({ projectId: PROJECT })
  return store
}

// The records of `n` photos, their features saved.
async function photos(n) {
  const kps = keypointsFromObjects(
    Array.from({ length: KEYPOINTS }, (_, i) => ({ x: (i % 35) * 50, y: Math.floor(i / 35) * 50, nx: 0, ny: 0 })),
  )
  for (const [i, uuid] of uuidsOf(n).entries()) {
    await opfs.saveKeypoints(PROJECT, uuid, kps)
    await opfs.saveDescriptors(PROJECT, uuid, new Uint8Array(KEYPOINTS * DIM).fill(i))
  }
  const record = { kpStatus: 'done', kpCount: KEYPOINTS, descDim: DIM, descNorm: 'root' }
  return uuidsOf(n).map((uuid) => ({ id: `id-${uuid}`, uuid, name: `${uuid}.jpg`, ...record }))
}

const run = (store, imgs, { resume = null, ...settings } = {}) =>
  store.matchAll(
    imgs,
    { strategy: 'exhaustive', repairSplits: false, _journalMs: 0, subsetGateMinPairs: 0, ...settings },
    () => {},
    () => false,
    { resume },
  )

// What a project keeps of each pair.
const contents = async (store) => {
  const out = {}
  for (const [pid, e] of store.matchStore) {
    const { status, rawCount, inlierCount, enabled, weak, gated = false } = e
    const matches = (await store.readPairMatches(pid)).length / 2
    out[pid] = { status, rawCount, inlierCount, enabled, weak, gated, hasF: !!e.F, matches }
  }
  return out
}

it.each([
  // [what ends the last pair, its matches in the gate's samples and in full]
  ['the subset gate', 0, 0],
  ['too few raw matches', 150, 5],
])('a reopened project holds every pair when %s ends the last one after a checkpoint', async (_name, gate, full) => {
  const imgs = await photos(3)
  found = (pair, inFull) => (pair === 'bc' ? (inFull ? full : gate) : 150)
  const store = await open()
  await run(store, imgs, { subsetGateRescueDegree: 0, subsetGateNearMiss: 0 })
  const matched = await contents(store)
  expect(Object.keys(matched)).toHaveLength(3)
  expect(matched['b--c'].inlierCount).toBe(0)
  expect(await contents(await open())).toEqual(matched)
})

it('a gated run killed after its pairs rescues the same pairs when it is continued', async () => {
  const imgs = await photos(4)
  // The gate stops each pair of photo d, whose full match is good.
  found = (pair, inFull) => (!inFull && pair.includes('d') ? 1 : 150)
  const whole = await open()
  await run(whole, imgs)
  const expected = await contents(whole)
  expect(expected['a--d']).toMatchObject({ gated: false, inlierCount: 150 })

  vi.stubGlobal('navigator', memoryNavigator(memoryDir()))
  await photos(4)
  const killed = await open()
  const save = opfs.saveRunJournal.getMockImplementation()
  await new Promise((afterPairs) => {
    opfs.saveRunJournal.mockImplementation(async (project, journal) => {
      await save(project, journal)
      // The tab dies here: this write never comes back to the run.
      if (journal.phase === 'post') await new Promise(() => afterPairs())
    })
    run(killed, imgs)
  })
  opfs.saveRunJournal.mockImplementation(save)
  const store = await open()
  expect((await contents(store))['a--d']).toMatchObject({ gated: true, inlierCount: 0 })
  await run(store, imgs, { resume: await opfs.loadRunJournal(PROJECT, 'match') })
  expect(await contents(store)).toEqual(expected)
})

it('opens a document saved with marks of pairs that its other columns lack, and saves it whole', async () => {
  const imgs = await photos(3)
  const store = await open()
  await run(store, imgs)
  const matched = await contents(store)
  // As an earlier version left it: one more row in the marks, of a pair without a result.
  const { meta, buffers, files } = await opfs.loadMatchIndex(PROJECT, ['flags', 'hf'])
  const longer = (T, old, row) => new T([row, ...new T(old)])
  await opfs.saveMatchDocument(PROJECT, meta, {
    ...Object.fromEntries(['pairs', 'counts', 'F', 'matches'].map((key) => [key, { reuse: files[key] }])),
    flags: longer(Uint8Array, buffers.flags, 0),
    hf: longer(Float32Array, buffers.hf, NaN),
  })
  const mended = await open()
  expect(await contents(mended)).toEqual(matched)
  mended.setPairEnabled('a--b', false)
  await flushPersistence()
  expect((await opfs.loadMatchIndex(PROJECT, ['flags'])).buffers.flags.byteLength).toBe(3)
  matched['a--b'].enabled = false
  expect(await contents(await open())).toEqual(matched)
})

it('excluding a pair of a reopened project writes the marks alone', async () => {
  await run(await open(), await photos(3))
  const store = await open()
  const before = (await opfs.loadMatchIndex(PROJECT, [])).files
  store.setPairEnabled('a--b', false)
  await flushPersistence()
  const { files } = await opfs.loadMatchIndex(PROJECT, [])
  expect(files.matches).toEqual(before.matches)
  expect(files.flags).not.toEqual(before.flags)
  expect((await contents(await open()))['a--b'].enabled).toBe(false)
})

it('a Retry of a failed save writes the pairs of now, not those of then', async () => {
  const store = await open()
  await run(store, await photos(3))
  const { disk } = await navigator.storage.getDirectory()
  disk.refuse = () => {
    throw new Error('disk full')
  }
  store.removeMatchesForImage('a')
  await expect(flushPersistence()).rejects.toThrow('disk full')
  store.clear()
  disk.refuse = null
  await retryPersistence()
  expect(await contents(await open())).toEqual({})
})
