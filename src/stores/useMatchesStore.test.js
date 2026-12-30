// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useProjectsStore } from './useProjectsStore.js'
import { useMatchesStore } from './useMatchesStore.js'
import * as opfs from '../utils/opfs.js'
import { useLog } from '../composables/useLog.js'
import { memoryDir, memoryPath } from '../utils/testing/memoryFs.js'
import * as workers from '../workers/computeClient.js'
import { packMatchDocument, toMatchArray } from '../core/features/matchStorage.js'
import { keypointsFromObjects as K } from '../core/features/keypoints.js'

// Keypoints are not on the image records: the matches store asks the images store,
// which reads them from OPFS per image (useImagesStore.ensureKeypoints).
let kpFiles
beforeEach(() => {
  vi.restoreAllMocks()
  setActivePinia(createPinia())
  const projects = useProjectsStore()
  projects.currentProjectId = 'match-test'
  projects.persistenceAvailable = true
  vi.spyOn(opfs, 'appendLog').mockResolvedValue()
  kpFiles = new Map()
  vi.spyOn(opfs, 'loadKeypoints').mockImplementation(async (_p, uuid) => kpFiles.get(uuid)?.data ?? null)
  vi.spyOn(opfs, 'loadColors').mockResolvedValue(null)
})
const withKeypoints = (uuid, list, dim = 128) => {
  kpFiles.set(uuid, K(list))
  return { uuid, name: uuid, kpStatus: 'done', kpCount: list.length, descDim: dim }
}
const image = (uuid, dim = 128) => withKeypoints(uuid, [{ x: 1, y: 1 }], dim)

// A committed document as the writer leaves it: the index columns + the matches Blob.
const commit = (entries) => {
  const d = packMatchDocument(entries)
  return { meta: d.meta, buffers: { ...d.buffers, matches: new Blob(d.matchParts) } }
}
const asIndex = (disk) => ({ meta: disk.meta, buffers: disk.buffers, files: {}, matchesFile: disk.buffers.matches })
const u32 = async (blob) => [...new Uint32Array(await blob.arrayBuffer())]

// The store and the saved document always agree on which result a pair has: the new one
// once there is one, the earlier one while there is not (a failed or cancelled rematch).
it.each(['rejected', 'cancelled', 'missing'])('a pair matched again: %s', async (outcome) => {
  // The one packed match document (core/features/matchStorage.js), holding the old a–b result.
  let disk = commit(
    new Map([
      [
        'a--b',
        { idA: 'a', idB: 'b', rawCount: 1, inlierCount: 1, matches: toMatchArray([[0, 0]]), F: null, status: 'done' },
      ],
    ]),
  )
  vi.spyOn(opfs, 'saveMatchDocument').mockImplementation(async (_project, meta, buffers) => {
    // A column named by its earlier file is not written again (binaryDocument.js).
    const written = Object.entries(buffers).map(([key, v]) => [key, 'reuse' in Object(v) ? disk.buffers[key] : v])
    disk = { meta, buffers: Object.fromEntries(written) }
    return { files: {} }
  })
  vi.spyOn(opfs, 'loadDescriptors').mockResolvedValue(outcome === 'missing' ? null : new Float32Array(128))
  vi.spyOn(opfs, 'loadMatchIndex').mockImplementation(async () => asIndex(disk))
  const match = vi.spyOn(workers, 'matchDescriptors')
  if (outcome === 'cancelled') match.mockRejectedValue(new Error('Cancelled'))
  else match.mockResolvedValue({ matches: [] })
  const store = useMatchesStore()
  await store.restore({ projectId: 'match-test' })
  await store.matchPair(image('a'), image('b'), { subsetGate: false })
  if (outcome === 'rejected') {
    // A rejected pair is kept, as tried, with no matches: the old ones are gone from disk at once.
    expect(disk.meta.count).toBe(1)
    expect([...new Uint32Array(disk.buffers.counts)]).toEqual([0, 0, 0])
    await store.restore({ projectId: 'match-test' })
    expect(store.getMatch('a', 'b')).toMatchObject({ status: 'done', inlierCount: 0, nMatches: 0 })
  } else {
    expect(store.getMatch('a', 'b')).toMatchObject({ status: 'done', inlierCount: 1 })
    expect(disk.meta.count).toBe(1)
    await store.restore({ projectId: 'match-test' })
    expect(store.getMatch('a', 'b')).toMatchObject({ status: 'done', inlierCount: 1, nMatches: 1 })
    expect([...(await store.readPairMatches('a--b'))]).toEqual([0, 0])
  }
})

describe('saved matches that cannot be read', () => {
  // The real document in an in-memory project folder, held by another program at open.
  let dir, store
  const pair = (idA, idB) => ({
    idA,
    idB,
    rawCount: 1,
    inlierCount: 1,
    matches: toMatchArray([[0, 0]]),
    F: null,
    status: 'done',
  })
  beforeEach(async () => {
    const project = memoryDir('match-test')
    opfs.setProjectRoot('match-test', project)
    dir = await memoryPath(project, 'matches')
    const { meta, buffers } = commit(new Map([['a--b', pair('a', 'b')]]))
    await opfs.saveMatchDocument('match-test', meta, buffers)
    dir.locked.add('matches.json')
    store = useMatchesStore()
    await store.restore({ projectId: 'match-test' })
  })
  afterEach(() => opfs.clearProjectRoot('match-test'))

  it('stay on disk, whatever is saved without new matches, and read at the next open', async () => {
    expect(useLog().entries.value.some((l) => l.level === 'error' && /left on disk unchanged/.test(l.message))).toBe(
      true,
    )
    dir.locked.clear()
    vi.spyOn(opfs, 'loadDescriptors').mockResolvedValue(null) // a run that matches nothing
    await store.matchPair(image('a'), image('c'), { subsetGate: false })
    await store.restore({ projectId: 'match-test' })
    expect(store.getMatch('a', 'b')).toMatchObject({ inlierCount: 1, nMatches: 1 })
  })

  it('are replaced by the first new match', async () => {
    dir.locked.clear()
    vi.spyOn(opfs, 'loadDescriptors').mockResolvedValue(new Float32Array(128))
    vi.spyOn(workers, 'matchDescriptors').mockResolvedValue({ matches: [] })
    await store.matchPair(image('a'), image('c'), { subsetGate: false })
    await store.restore({ projectId: 'match-test' })
    expect([...store.matchStore.keys()]).toEqual(['a--c'])
  })
})

it("posts only the putatives' packed coordinates to verification", async () => {
  vi.spyOn(opfs, 'saveMatchDocument').mockResolvedValue({ files: {} })
  const n = 20
  const kps = (dx) => Array.from({ length: 50 }, (_, i) => ({ x: i * 10 + dx, y: i * 3, nx: 0, ny: 0 }))
  const a = withKeypoints('a', kps(0))
  const b = withKeypoints('b', kps(5))
  vi.spyOn(opfs, 'loadDescriptors').mockResolvedValue(new Float32Array(50 * 128))
  vi.spyOn(workers, 'matchDescriptors').mockResolvedValue({
    matches: Array.from({ length: n }, (_, i) => ({ ia: i, ib: 49 - i, dist: 1 })),
  })
  const verify = vi.spyOn(workers, 'verifyPointPairs').mockResolvedValue(null)
  await useMatchesStore().matchPair(a, b, { subsetGate: false })
  expect(verify).toHaveBeenCalledTimes(1)
  const [ptsA, ptsB] = verify.mock.calls[0]
  expect(ptsA).toBeInstanceOf(Float32Array)
  expect(ptsA).toHaveLength(2 * n)
  expect([ptsA[2], ptsA[3]]).toEqual([10, 3]) // a's keypoint 1
  expect([ptsB[2], ptsB[3]]).toEqual([485, 144]) // b's keypoint 48
})

it('matches in image-name order and stores the result in uuid order', async () => {
  // uuid order a < b, name order "alpha" (b) < "zeta" (a): b plays A in matching.
  vi.spyOn(opfs, 'saveMatchDocument').mockResolvedValue({ files: {} })
  const n = 20
  const kps = (dx) => Array.from({ length: 50 }, (_, i) => ({ x: i * 10 + dx, y: (i * 7) % 300, nx: 0, ny: 0 }))
  const a = { ...withKeypoints('a', kps(0)), name: 'zeta.jpg' }
  const b = { ...withKeypoints('b', kps(5)), name: 'alpha.jpg' }
  // Distinguishable after RootSIFT: a's rows are e0, b's rows e1.
  const rows = (k) => Float32Array.from({ length: 50 * 128 }, (_, i) => (i % 128 === k ? 1 : 0))
  const descOf = { a: rows(0), b: rows(1) }
  vi.spyOn(opfs, 'loadDescriptors').mockImplementation(async (_p, uuid) => descOf[uuid])
  const match = vi.spyOn(workers, 'matchDescriptors').mockResolvedValue({
    matches: Array.from({ length: n }, (_, i) => ({ ia: i, ib: 49 - i, dist: 1 })),
  })
  const F = [
    [0, -0.3, 0.2],
    [0.4, 0, -1.1],
    [-0.25, 0.9, 0.05],
  ]
  const verify = vi.spyOn(workers, 'verifyPointPairs').mockResolvedValue({
    F,
    inlierMask: new Float32Array(n).fill(1),
    inlierCount: n,
    hInlierCount: 0,
  })
  const store = useMatchesStore()
  await store.matchPair(a, b, { subsetGate: false })
  // Matching saw b first: its descriptors and keypoints in the A role.
  expect([match.mock.calls[0][0][0], match.mock.calls[0][0][1]]).toEqual([0, 1])
  expect([verify.mock.calls[0][0][2], verify.mock.calls[0][0][3]]).toEqual([15, 7]) // b's keypoint 1
  // Stored in uuid order: [a index, b index] and F for x_b·F·x_a = 0.
  const entry = store.getMatch('a', 'b')
  expect(entry.idA).toBe('a')
  expect([...store.residentPairMatches('a--b')].slice(0, 4)).toEqual([49, 0, 48, 1])
  expect(entry.F).toEqual([
    [0, 0.4, -0.25],
    [-0.3, 0, 0.9],
    [0.2, -1.1, 0.05],
  ])
})

it('folds SIFT orientation siblings onto one keypoint before verification', async () => {
  vi.spyOn(opfs, 'saveMatchDocument').mockResolvedValue({ files: {} })
  // 30 features; in both images keypoint 30+i is the second-orientation sibling of i.
  const kps = (dx) => {
    const base = Array.from({ length: 30 }, (_, i) => ({ x: i * 10 + dx, y: i * 3, scale: 2, nx: 0, ny: 0 }))
    return [...base, ...base.map((k) => ({ ...k }))]
  }
  const a = withKeypoints('a', kps(0))
  const b = withKeypoints('b', kps(5))
  vi.spyOn(opfs, 'loadDescriptors').mockResolvedValue(new Float32Array(60 * 128))
  vi.spyOn(workers, 'matchDescriptors').mockResolvedValue({
    matches: [
      ...Array.from({ length: 20 }, (_, i) => ({ ia: i, ib: i, dist: 1 })),
      ...Array.from({ length: 20 }, (_, i) => ({ ia: 30 + i, ib: 30 + i, dist: 0.5 })), // same features again
      { ia: 55, ib: 25, dist: 1 }, // feature 25, matched only through its secondary orientation in A
    ],
  })
  const verify = vi.spyOn(workers, 'verifyPointPairs').mockResolvedValue(null)
  const store = useMatchesStore()
  await store.matchPair(a, b, { subsetGate: false })
  const [ptsA] = verify.mock.calls[0]
  expect(ptsA).toHaveLength(2 * 21) // 20 merged + 1 re-expressed, no duplicates
  const entry = store.getMatch('a', 'b')
  expect(entry).toMatchObject({ rawCount: 21, siblingMerged: 20, siblingAmbiguous: 0 })
})

it.each(['dimensions', 'length', 'detector'])('refuses incompatible descriptor %s before dispatch', async (reason) => {
  vi.spyOn(opfs, 'saveMatchDocument').mockResolvedValue({ files: {} })
  vi.spyOn(opfs, 'loadDescriptors').mockResolvedValue(new Float32Array(reason === 'length' ? 127 : 128))
  const match = vi.spyOn(workers, 'matchDescriptors').mockResolvedValue({ matches: [] })
  const b = image('b', reason === 'dimensions' ? 256 : 128)
  if (reason === 'detector') b.detector = 'superpoint'
  await useMatchesStore().matchPair(image('a'), b, { subsetGate: false })
  expect(match).not.toHaveBeenCalled()
  expect(useMatchesStore().getMatch('a', 'b').status).toBe('error')
})

it('fails a pair whose keypoint file is missing instead of matching against nothing', async () => {
  vi.spyOn(opfs, 'saveMatchDocument').mockResolvedValue({ files: {} })
  vi.spyOn(opfs, 'loadDescriptors').mockResolvedValue(new Float32Array(128))
  const match = vi.spyOn(workers, 'matchDescriptors').mockResolvedValue({ matches: [] })
  const b = image('b')
  kpFiles.delete('b')
  await useMatchesStore().matchPair(image('a'), b, { subsetGate: false })
  expect(match).not.toHaveBeenCalled()
  expect(useMatchesStore().getMatch('a', 'b').status).toBe('error')
  expect(b).toMatchObject({ kpStatus: 'error', kpCount: 0 })
})

it('keeps matches as a flat Uint32Array and rewrites only the flags when a pair is excluded', async () => {
  const saves = []
  vi.spyOn(opfs, 'saveMatchDocument').mockImplementation(async (_p, meta, buffers) => {
    saves.push(buffers)
    return {
      files: {
        pairs: { name: 'p', bytes: 8 },
        counts: { name: 'c', bytes: 12 },
        flags: { name: 'f', bytes: 1 },
        F: { name: 'F', bytes: 72 },
        matches: { name: 'm', bytes: 8 },
      },
    }
  })
  vi.spyOn(opfs, 'loadMatchesFile').mockImplementation(async () => saves.at(-1).matches)
  const store = useMatchesStore()
  await store.importMatches([{ uuidA: 'b', uuidB: 'a', matches: [[5, 7]] }])
  const entry = store.getMatch('a', 'b')
  expect(entry.nMatches).toBe(1)
  expect(entry.matches).toBeUndefined() // the summary never carries the buffer
  expect([...store.residentPairMatches('a--b')]).toEqual([7, 5]) // flipped into the sorted-uuid order
  expect(saves.at(-1).matches).toBeInstanceOf(Blob)
  expect(await u32(saves.at(-1).matches)).toEqual([7, 5])
  // Committed: the pair now has a home in the document and its copy is evictable.
  expect(entry.src).toMatchObject({ off: 0 })
  expect(store.matchCacheStats().pinned).toBe(0)
  store.setPairEnabled('a--b', false)
  await new Promise((r) => setTimeout(r, 0))
  const last = saves.at(-1)
  expect(last.matches).toEqual({ reuse: { name: 'm', bytes: 8 } })
  expect([...last.flags]).toEqual([1])
})

it('keeps a pair excluded when it is matched again or its matches are imported over it', async () => {
  vi.spyOn(opfs, 'saveMatchDocument').mockResolvedValue({ files: {} })
  vi.spyOn(opfs, 'loadDescriptors').mockResolvedValue(new Float32Array(128))
  vi.spyOn(workers, 'matchDescriptors').mockResolvedValue({ matches: [] })
  const store = useMatchesStore()
  await store.importMatches([{ uuidA: 'a', uuidB: 'b', matches: [[0, 0]] }])
  await store.importMatches([{ uuidA: 'a', uuidB: 'c', matches: [[0, 0]] }])
  store.setPairEnabled('a--b', false)
  await store.matchPair(image('a'), image('b'), { subsetGate: false })
  expect(store.getMatch('a', 'b').enabled).toBe(false)
  await store.importMatches([{ uuidA: 'b', uuidB: 'a', matches: [[1, 1]] }], { replace: true })
  expect(store.getMatch('a', 'b').enabled).toBe(false)
  // A pair the user never excluded starts and stays included.
  await store.matchPair(image('a'), image('c'), { subsetGate: false })
  expect(store.getMatch('a', 'c').enabled).toBe(true)
})

it("opens on the index alone and reads each pair's matches from its byte range on demand", async () => {
  const disk = commit(
    new Map([
      [
        'a--b',
        {
          idA: 'a',
          idB: 'b',
          rawCount: 9,
          inlierCount: 3,
          F: null,
          matches: toMatchArray([
            [1, 2],
            [3, 4],
            [5, 6],
          ]),
          status: 'done',
        },
      ],
      [
        'a--c',
        {
          idA: 'a',
          idB: 'c',
          rawCount: 4,
          inlierCount: 1,
          F: null,
          matches: toMatchArray([[7, 8]]),
          status: 'done',
          weak: true,
        },
      ],
      [
        'b--c',
        {
          idA: 'b',
          idB: 'c',
          rawCount: 4,
          inlierCount: 2,
          F: null,
          matches: toMatchArray([
            [9, 10],
            [11, 12],
          ]),
          status: 'done',
        },
      ],
    ]),
  )
  const blob = disk.buffers.matches
  const reads = []
  const file = {
    size: blob.size,
    slice: vi.fn((s, e) => {
      reads.push([s, e])
      return blob.slice(s, e)
    }),
  }
  vi.spyOn(opfs, 'loadMatchIndex').mockResolvedValue({ ...asIndex(disk), matchesFile: file })
  const store = useMatchesStore()
  await store.restore({ projectId: 'match-test' })

  // Restore read nothing from the matches column; the summaries are all there.
  expect(reads).toEqual([])
  expect(store.matchStore.size).toBe(3)
  expect(store.getMatch('a', 'b')).toMatchObject({ nMatches: 3, inlierCount: 3 })
  expect(store.getMatch('a', 'c')).toMatchObject({ nMatches: 1, weak: true })
  expect(store.usableMatchCount).toBe(3)
  expect(store.residentPairMatches('a--b')).toBeNull()
  expect(store.matchCacheStats().entries).toBe(0)

  // One pair: exactly its byte range, then kept.
  expect([...(await store.ensurePairMatches('a--c'))]).toEqual([7, 8])
  expect(reads).toEqual([[24, 32]])
  expect([...(await store.ensurePairMatches('a--c'))]).toEqual([7, 8])
  expect(reads).toHaveLength(1)
  // A read-through does not displace the cache.
  expect([...(await store.readPairMatches('b--c'))]).toEqual([9, 10, 11, 12])
  expect(store.residentPairMatches('b--c')).toBeNull()

  // A bulk pass in document order: one read for the non-resident run.
  reads.length = 0
  const seen = []
  await store.streamPairMatches([...store.matchStore.values()], (e, m) => {
    seen.push([`${e.idA}--${e.idB}`, [...m]])
  })
  expect(seen).toEqual([
    ['a--b', [1, 2, 3, 4, 5, 6]],
    ['a--c', [7, 8]],
    ['b--c', [9, 10, 11, 12]],
  ])
  expect(reads).toEqual([
    [0, 24],
    [32, 48],
  ]) // a--c came from memory, so the run splits around it
})

it('rewrites the document from resident pairs plus slices of the previous generation', async () => {
  const disk = commit(
    new Map([
      [
        'a--b',
        {
          idA: 'a',
          idB: 'b',
          rawCount: 9,
          inlierCount: 3,
          F: null,
          matches: toMatchArray([
            [1, 2],
            [3, 4],
          ]),
          status: 'done',
        },
      ],
    ]),
  )
  vi.spyOn(opfs, 'loadMatchIndex').mockResolvedValue(asIndex(disk))
  let saved = null
  vi.spyOn(opfs, 'saveMatchDocument').mockImplementation(async (_p, meta, buffers) => {
    saved = { meta, buffers }
    return { files: { matches: { name: 'm2', bytes: buffers.matches.size } } }
  })
  vi.spyOn(opfs, 'loadMatchesFile').mockImplementation(async () => saved.buffers.matches)
  const store = useMatchesStore()
  await store.restore({ projectId: 'match-test' })
  await store.importMatches([{ uuidA: 'a', uuidB: 'c', matches: [[5, 6]] }])
  expect(saved.meta.count).toBe(2)
  expect(await u32(saved.buffers.matches)).toEqual([1, 2, 3, 4, 5, 6])
  // Both pairs now point into the new generation; nothing is pinned any more.
  expect(store.getMatch('a', 'c').src).toMatchObject({ off: 4 })
  expect(store.matchCacheStats().pinnedBytes).toBe(0)
  expect([...(await store.readPairMatches('a--b'))]).toEqual([1, 2, 3, 4])
})

it('refuses an unreadable document instead of opening an empty graph silently', async () => {
  vi.spyOn(opfs, 'loadMatchIndex').mockRejectedValue(new Error('Incomplete saved buffer: counts'))
  const store = useMatchesStore()
  await store.restore({ projectId: 'match-test' })
  expect(store.matchStore.size).toBe(0)
})

// PRJ-20: a project from before the packed document (format 1) keeps one file per pair,
// which this version no longer reads. It opens, and the log says to match again.
it('says so when a project holds only per-pair match files of the old layout', async () => {
  vi.spyOn(opfs, 'loadMatchIndex').mockResolvedValue(null)
  vi.spyOn(opfs, 'countLegacyPairFiles').mockResolvedValue(1234)
  const { entries } = useLog()
  const store = useMatchesStore()
  await store.restore({ projectId: 'match-test' })
  expect(store.matchStore.size).toBe(0)
  expect(entries.value.at(-1)).toMatchObject({
    level: 'warn',
    source: 'Matching',
    message:
      'The matches of 1,234 pairs were saved in an older layout this version no longer reads — run Match Features again',
  })
})

it('says nothing of an old layout for a project never matched, or one with a match document', async () => {
  const count = vi.spyOn(opfs, 'countLegacyPairFiles').mockResolvedValue(0)
  const { entries } = useLog()
  const before = entries.value.length
  const store = useMatchesStore()
  vi.spyOn(opfs, 'loadMatchIndex').mockResolvedValue(null)
  await store.restore({ projectId: 'match-test' })
  vi.spyOn(opfs, 'loadMatchIndex').mockResolvedValue(asIndex(commit(new Map())))
  await store.restore({ projectId: 'match-test' })
  expect(count).toHaveBeenCalledTimes(1) // not asked when the document is there
  expect(entries.value.slice(before).some((e) => /older layout/.test(e.message))).toBe(false)
})

it('re-points at the copy when the file it read from went away (a storage move)', async () => {
  const disk = commit(
    new Map([
      [
        'a--b',
        {
          idA: 'a',
          idB: 'b',
          rawCount: 9,
          inlierCount: 2,
          F: null,
          matches: toMatchArray([
            [1, 2],
            [3, 4],
          ]),
          status: 'done',
        },
      ],
    ]),
  )
  const blob = disk.buffers.matches
  const gone = { size: blob.size, slice: () => ({ arrayBuffer: () => Promise.reject(new Error('NotFoundError')) }) }
  vi.spyOn(opfs, 'loadMatchIndex').mockResolvedValue({
    ...asIndex(disk),
    files: { matches: { name: 'm', bytes: blob.size } },
    matchesFile: gone,
  })
  const refetch = vi.spyOn(opfs, 'loadMatchesFile').mockResolvedValue(blob)
  const store = useMatchesStore()
  await store.restore({ projectId: 'match-test' })
  expect([...(await store.readPairMatches('a--b'))]).toEqual([1, 2, 3, 4])
  expect(refetch).toHaveBeenCalledWith('match-test', { name: 'm', bytes: blob.size })
  expect(store.getMatch('a', 'b').src.file).toBe(blob)
})

it('Continue matches a pair that errored before the stop', async () => {
  vi.spyOn(opfs, 'saveMatchDocument').mockResolvedValue({ files: {} })
  const journals = []
  vi.spyOn(opfs, 'saveRunJournal').mockImplementation(async (_p, j) => journals.push(structuredClone(j)))
  const kps = (dx) => Array.from({ length: 50 }, (_, i) => ({ x: i * 10 + dx, y: (i * 7) % 300, nx: 0, ny: 0 }))
  const imgs = ['a', 'b', 'c'].map((u, k) => ({ ...withKeypoints(u, kps(k)), name: `${u}.jpg` }))
  // Each image's rows are one unit vector (e0, e1, e2), so a call says which pair it is.
  const rows = (k) => Float32Array.from({ length: 50 * 128 }, (_, i) => (i % 128 === k ? 1 : 0))
  vi.spyOn(opfs, 'loadDescriptors').mockImplementation(async (_p, uuid) => rows({ a: 0, b: 1, c: 2 }[uuid]))
  const which = (d) => [0, 1, 2].find((k) => d[k] > 0)
  // Pair a–c fails in the worker (a crash, or Cancel terminating the pool).
  let failAC = true
  const match = vi.spyOn(workers, 'matchDescriptors').mockImplementation(async (dA, dB) => {
    if (failAC && [which(dA), which(dB)].sort().join() === '0,2') throw new Error('worker lost')
    return { matches: Array.from({ length: 20 }, (_, i) => ({ ia: i, ib: i, dist: 1 })) }
  })
  vi.spyOn(workers, 'verifyPointPairs').mockResolvedValue({
    F: [
      [0, -0.3, 0.2],
      [0.4, 0, -1.1],
      [-0.25, 0.9, 0.05],
    ],
    inlierMask: new Float32Array(20).fill(1),
    inlierCount: 20,
    hInlierCount: 0,
  })
  const store = useMatchesStore()
  const settings = { strategy: 'exhaustive', subsetGate: false, _journalMs: 0 }
  await store.matchAll(
    imgs,
    settings,
    () => {},
    () => false,
  )
  expect(store.getMatch('a', 'c')?.status).toBe('error')
  // No checkpoint ever lists the failed pair as done.
  const listed = new Set(journals.filter((j) => j.phase === 'pairs').flatMap((j) => j.done))
  expect(listed.size).toBeLessThanOrEqual(2)
  // Continue from a save that (as before the fix) listed every pair: the one without a
  // stored result is matched again, the others keep theirs.
  const stopped = { ...journals.find((j) => j.phase === 'pairs'), done: [0, 1, 2] }
  failAC = false
  match.mockClear()
  await store.matchAll(
    imgs,
    settings,
    () => {},
    () => false,
    { resume: stopped },
  )
  expect(match).toHaveBeenCalledTimes(1)
  expect(store.getMatch('a', 'c')?.status).toBe('done')
})

// Matching every pair again (Match only new pairs off) over a matched project.
describe('a second run over matched pairs', () => {
  let store, imgs, journals, fail, cancel
  const line = (level) =>
    useLog()
      .entries.value.filter((l) => l.source === 'Matching' && l.level === level)
      .at(-1)
  const run = (opts) =>
    store.matchAll(
      imgs,
      { strategy: 'exhaustive', subsetGate: false, _journalMs: 0 },
      () => {},
      () => cancel,
      opts,
    )
  const inliers = () => Object.fromEntries([...store.matchStore].map(([pid, e]) => [pid, e.inlierCount]))
  beforeEach(async () => {
    vi.spyOn(opfs, 'saveMatchDocument').mockResolvedValue({ files: {} })
    vi.spyOn(opfs, 'deleteRunJournal').mockResolvedValue()
    journals = []
    vi.spyOn(opfs, 'saveRunJournal').mockImplementation(async (_p, j) => journals.push(structuredClone(j)))
    const kps = (dx) => Array.from({ length: 50 }, (_, i) => ({ x: i * 10 + dx, y: (i * 7) % 300, nx: 0, ny: 0 }))
    imgs = ['a', 'b', 'c'].map((u, k) => ({ ...withKeypoints(u, kps(k)), name: `${u}.jpg` }))
    const rows = (k) => Float32Array.from({ length: 50 * 128 }, (_, i) => (i % 128 === k ? 1 : 0))
    vi.spyOn(opfs, 'loadDescriptors').mockImplementation(async (_p, uuid) => rows('abc'.indexOf(uuid)))
    let n = 20
    fail = () => false
    cancel = false
    vi.spyOn(workers, 'matchDescriptors').mockImplementation(async (dA, dB) => {
      const pid = [dA, dB]
        .map((d) => 'abc'[[0, 1, 2].find((k) => d[k] > 0)])
        .sort()
        .join('--')
      if (fail(pid)) throw new Error(cancel ? 'matching cancelled' : 'worker lost')
      return { matches: Array.from({ length: n }, (_, i) => ({ ia: i, ib: i, dist: 1 })) }
    })
    vi.spyOn(workers, 'verifyPointPairs').mockImplementation(async (ptsA) => ({
      F: [
        [0, -0.3, 0.2],
        [0.4, 0, -1.1],
        [-0.25, 0.9, 0.05],
      ],
      inlierMask: new Float32Array(ptsA.length / 2).fill(1),
      inlierCount: ptsA.length / 2,
      hInlierCount: 0,
    }))
    store = useMatchesStore()
    await run()
    expect(inliers()).toEqual({ 'a--b': 20, 'a--c': 20, 'b--c': 20 })
    n = 30
    journals.length = 0
  })

  it('a pair that fails keeps its earlier matches, and the run says so', async () => {
    fail = (pid) => pid === 'a--c'
    await run()
    expect(inliers()).toEqual({ 'a--b': 30, 'a--c': 20, 'b--c': 30 })
    expect(store.residentPairMatches('a--c')).toHaveLength(40)
    expect(store.matchRun).toMatchObject({ nPairs: 3, accepted: 2, inliers: 60 })
    expect(line('success').message).toMatch(/2 accepted.*1 failed \(earlier matches kept for 1\)/)
    // The journal does not take the kept result for this run's, in either phase.
    const failedAt = 1 // a–c, the second of the exhaustive pairs
    for (const j of journals.filter((x) => x.phase === 'pairs')) expect(j.done).not.toContain(failedAt)
    const post = journals.find((j) => j.phase === 'post')
    expect(post.failed).toEqual([failedAt])
    fail = () => false
    workers.matchDescriptors.mockClear()
    await run({ resume: post })
    expect(workers.matchDescriptors).toHaveBeenCalledTimes(1)
    expect(inliers()).toEqual({ 'a--b': 30, 'a--c': 30, 'b--c': 30 })
  })

  it('a run in which every pair fails changes nothing and closes as an error', async () => {
    fail = () => true
    const summary = store.matchRun
    await run()
    expect(store.matchRun).toBe(summary) // no output for a workflow to go on with
    expect(inliers()).toEqual({ 'a--b': 20, 'a--c': 20, 'b--c': 20 })
    expect(line('error').message).toMatch(/none of the 3 pairs could be matched.*earlier matches of 3 pairs are kept/)
  })

  it('a cancelled run leaves the pairs it did not match as they were', async () => {
    fail = () => (cancel = true)
    await run()
    expect(inliers()).toEqual({ 'a--b': 20, 'a--c': 20, 'b--c': 20 })
    expect(line('info').message).toMatch(/3 pairs not matched again keep their earlier matches/)
  })

  it('a photo whose features change meanwhile does not get the old features’ matches back', async () => {
    fail = (pid) => {
      if (pid === 'a--c') store.matchStore.delete(pid)
      return false
    }
    await run()
    expect(inliers()).toEqual({ 'a--b': 30, 'b--c': 30 })
  })
})
