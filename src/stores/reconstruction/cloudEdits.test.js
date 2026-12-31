// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, vi } from 'vitest'
import { markRaw, ref } from 'vue'

const editCalls = []
// Classify Points over the pool: each step runs in place; `fail` says what one throws.
const classify = { steps: [], fail: null }
// The survey constraints each bundle adjustment got, and a solve that changes nothing.
const adjustCalls = []
let adjustFailure = null
const solve = (packed, constraints) => {
  if (adjustFailure) throw adjustFailure
  adjustCalls.push(constraints)
  return { ...packed.result, removed: 0, costBefore: 1, costAfter: 1, constraints: {} }
}
vi.mock('../../workers/computeClient.js', () => ({
  editCloud: async (input) => {
    editCalls.push(input)
    const src = input.clouds[0]
    return {
      cloud: { count: src.count, pos: src.pos },
      extra: {
        rms: 0,
        transform: {
          scale: 1,
          R: [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
          ],
          t: [1, 2, 3],
        },
      },
    }
  },
  refineSparse: async (packed, _settings, constraints) => solve({ result: packed }, constraints),
  optimizeSparse: async (packed, _settings, constraints) => solve({ result: packed }, constraints),
  anchorSparse: async (packed, constraints) => solve({ result: packed }, constraints),
  classifyStep: async ({ step, input }, on) => {
    classify.steps.push({ step, worker: on.worker, input })
    const err = classify.fail?.(step)
    if (err) throw err
    return CLASSIFY_STEPS[step](input, on)
  },
  POOL_SIZE: 3,
  releaseIdleWorkers: () => true,
  throwIfCancelled: () => {},
  isAbort: (err) => err?.name === 'AbortError',
}))
const { createCloudEdits } = await import('./cloudEdits.js')
const { render } = await import('../../core/i18n/index.js')
const { SparsePoints } = await import('../../core/sfm/sparsePoints.js')
const { CLASSIFY_STEPS } = await import('../../core/products/classifyTiled.js')

describe('replaceDerivedCloud', () => {
  it('keeps the identity but not the octree of the old points', () => {
    const old = {
      id: 'd1',
      name: 'Mine',
      kind: 'dense',
      derived: true,
      createdAt: 1,
      count: 2,
      style: { field: 'elevation' },
      pos: new Float32Array(6),
      attributes: { classification: new Uint8Array(2) },
      lod: { dataFile: 'd1-a.lod', hierarchyFile: 'd1-a.hier', points: 2, cloudCreatedAt: 1 },
    }
    const clouds = ref([old])
    const { replaceDerivedCloud } = createCloudEdits({ clouds, selectedCloudId: ref(null) })
    const flat = { count: 2, pos: new Float32Array(6), attributes: { classification: Uint8Array.from([2, 6]) } }
    const next = replaceDerivedCloud(old, flat)
    expect(next.id).toBe('d1')
    expect(next.style).toEqual({ field: 'elevation' })
    expect('lod' in next).toBe(false)
    expect(next.createdAt).not.toBe(1)
    expect(next.col).toBe(null) // a colourless result (markRaw(null) would throw)
    expect(clouds.value[0]).toStrictEqual(next)
  })
})

describe('Classify Points of a cloud too large for one worker', () => {
  // 40 × 40 m of ground with a roof 6 m up, already classified once.
  function setup() {
    const xyz = []
    for (let x = 0; x <= 40; x += 0.5)
      for (let y = 0; y <= 40; y += 0.5) xyz.push(x, y, x > 14 && x < 26 && y > 14 && y < 26 ? 6 : 0)
    const count = xyz.length / 3
    const source = markRaw({
      id: 'd',
      name: 'Dense',
      kind: 'dense',
      count,
      visible: true,
      pos: Float32Array.from(xyz),
      nrm: new Float32Array(3 * count),
      attributes: { classification: new Uint8Array(count).fill(5), intensity: new Uint16Array(count) },
    })
    const clouds = ref([source])
    const reconStatus = ref('idle')
    const log = vi.fn()
    const { editClouds } = createCloudEdits({
      clouds,
      selectedCloudId: ref(null),
      reconStatus,
      log,
      makeCloudId: () => 'new',
      save: async () => {},
    })
    // A budget so small that one worker's share of it does not hold these points.
    const settings = { aboveGround: { buildings: true }, extent: 'all', memBudgetBytes: 1_000_000 }
    const run = (more) =>
      editClouds({
        mode: 'classify-ground',
        sourceIds: ['d'],
        settings: { ...settings, ...more },
        style: { field: 'attribute:classification' },
      })
    classify.steps = []
    classify.fail = null
    editCalls.length = 0
    return { source, clouds, reconStatus, log, run }
  }

  it("adds the classes to the source's own points, and leaves the source's classes", async () => {
    const { source, clouds, reconStatus, run } = setup()
    const cloud = await run()
    expect(editCalls).toEqual([])
    expect(new Set(classify.steps.map((s) => s.worker)).size).toBe(3)
    // Every worker reads and writes the same memory: nothing is copied to it.
    for (const { input } of classify.steps) expect(input.cloud.pos.buffer).toBeInstanceOf(SharedArrayBuffer)
    expect(clouds.value).toHaveLength(2)
    expect(cloud).toMatchObject({ id: 'new', derived: true, classifiedBy: { ground: true, buildings: true } })
    expect(cloud.style).toEqual({ field: 'attribute:classification' })
    expect(cloud.pos).toBe(source.pos)
    expect(cloud.nrm).toBe(source.nrm)
    expect(cloud.attributes.intensity).toBe(source.attributes.intensity)
    const classes = cloud.attributes.classification
    expect([classes.filter((c) => c === 6).length, classes.filter((c) => c === 2).length]).toEqual([23 * 23, 6032])
    expect(cloud.attributes.heightAboveGround).toHaveLength(source.count)
    expect(source.attributes.classification.every((c) => c === 5)).toBe(true)
    expect(source.visible).toBe(false)
    expect(reconStatus.value).toBe('done')
  })

  it.each([
    ['a failure', new Error('Array buffer allocation failed'), 'error', 'error'],
    ['a Cancel', Object.assign(new Error('cancelled'), { name: 'AbortError' }), 'idle', 'info'],
  ])('keeps the cloud and its classes as they were after %s', async (_, err, status, level) => {
    const { source, clouds, reconStatus, log, run } = setup()
    classify.fail = (step) => (step === 'classes' ? err : null)
    expect(await run()).toBeNull()
    expect(clouds.value).toHaveLength(1)
    expect(source.attributes.classification.every((c) => c === 5)).toBe(true)
    expect(source.visible).toBe(true)
    expect(reconStatus.value).toBe(status)
    expect(log.mock.calls.at(-1)[1]).toBe(level)
  })

  it('stays with one worker for a cloud that fits it', async () => {
    const { run } = setup()
    await run({ memBudgetBytes: 2 ** 33 })
    expect(classify.steps).toEqual([])
    expect(editCalls).toHaveLength(1)
  })
})

describe('an alignment against a streamed reference', () => {
  it('reads the reference around the source, and aligns to that', async () => {
    const source = { id: 's', name: 'Dense', kind: 'dense', count: 2, pos: Float32Array.from([0, 0, 0, 10, 20, 5]) }
    const survey = { id: 'r', name: 'LiDAR', kind: 'dense', count: 9e7, pos: null, lod: { points: 9e7 } }
    const clouds = ref([source, survey])
    const asked = []
    const extractCloudPoints = async (cloud, opts) => {
      asked.push({ cloud, opts })
      return {
        cloud: { count: 3, pos: Float64Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]), col: null, attributes: {} },
        plan: { complete: true, spacing: 0.1 },
      }
    }
    const logs = []
    const { editClouds } = createCloudEdits({
      clouds,
      selectedCloudId: ref(null),
      reconStatus: ref('idle'),
      log: (m, l) => logs.push([m, l]),
      makeCloudId: () => 'new',
      save: async () => {},
      extractCloudPoints,
    })
    editCalls.length = 0
    await editClouds({ mode: 'icp', sourceIds: ['s', 'r'], settings: { maxDistance: 2 } })
    // The box: the source's extent grown by the search radius.
    expect(asked[0].cloud.id).toBe(survey.id)
    expect(asked[0].opts.box).toEqual({ min: [-2, -2, -2], max: [12, 22, 7] })
    expect(editCalls[0].clouds[1].count).toBe(3)
    expect(logs.some(([m]) => /read 3 points of the streamed reference "LiDAR"/.test(m))).toBe(true)
  })
})

describe('an alignment of a streamed source', () => {
  it('aligns a sample of it, then moves every point by the streamed Transform', async () => {
    const survey = {
      id: 's',
      name: 'LiDAR',
      kind: 'dense',
      count: 9e7,
      pos: null,
      lod: { points: 9e7, bounds: { min: [0, 0, 0], max: [900, 1000, 50] } },
    }
    const target = { id: 'r', name: 'Dense', kind: 'dense', count: 2, pos: Float32Array.from([0, 0, 0, 10, 20, 5]) }
    const clouds = ref([survey, target])
    const asked = []
    const extractCloudPoints = async (cloud, opts) => {
      asked.push({ cloud, opts })
      return {
        cloud: { count: 3, pos: Float64Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]), col: null, attributes: {} },
        plan: { complete: false, spacing: 0.5 },
      }
    }
    const streamedEdits = []
    const editStreamedCloud = async (source, edit) => {
      streamedEdits.push({ source, edit })
      return { id: 'moved', name: edit.name, kind: 'dense', count: source.count, pos: null, lod: {} }
    }
    const logs = []
    const { editClouds } = createCloudEdits({
      clouds,
      selectedCloudId: ref(null),
      reconStatus: ref('idle'),
      log: (m, l) => logs.push([m, l]),
      makeCloudId: () => 'new',
      save: async () => {},
      extractCloudPoints,
      editStreamedCloud,
    })
    editCalls.length = 0
    const out = await editClouds({ mode: 'icp', sourceIds: ['s', 'r'], settings: { maxDistance: 0 }, name: 'aligned' })
    expect(asked[0].cloud.id).toBe('s')
    expect(asked[0].opts.maxPoints).toBe(2_000_000)
    // The sample is aligned, with the whole cloud's automatic radius (10× its spacing).
    expect(editCalls[0].clouds[0].count).toBe(3)
    expect(editCalls[0].settings.maxDistance).toBeCloseTo(10 * Math.cbrt((900 * 1000 * 50) / 9e7))
    expect(streamedEdits[0].source.id).toBe('s')
    expect(streamedEdits[0].edit).toEqual({
      mode: 'transform',
      settings: {
        transform: {
          scale: 1,
          R: [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
          ],
          t: [1, 2, 3],
        },
      },
      name: 'aligned',
    })
    expect(out.id).toBe('moved')
    expect(clouds.value[0].visible).toBe(false)
  })
})

describe('undo and redo of point edits', () => {
  const labels = (h) => ({ undo: h.undo && render(h.undo), redo: h.redo && render(h.redo) })
  const setup = (cloud) => {
    const clouds = ref([cloud])
    const logs = []
    let saves = 0
    const edits = createCloudEdits({
      clouds,
      selectedCloudId: ref(null),
      reconStatus: ref('idle'),
      log: (m, l, s, o) => logs.push([m, l, o?.command ?? null]),
      makeCloudId: () => 'copy',
      save: async () => void saves++,
    })
    return { clouds, logs, edits, saves: () => saves }
  }
  const mask = (n) => ({ mask: new Uint8Array(n).fill(1), keepSelected: false })

  it('puts a working copy’s points back, and the edit again', async () => {
    const pos = Float32Array.from([0, 0, 0, 1, 1, 1])
    const { clouds, logs, edits } = setup({ id: 'd', name: 'Mine', kind: 'dense', derived: true, count: 2, pos })
    await edits.editClouds({ mode: 'mask', sourceIds: ['d'], settings: mask(2) })
    const edited = clouds.value[0].pos
    expect(edited).not.toBe(pos)
    expect(labels(edits.cloudHistory.value)).toEqual({ undo: 'delete the selected points', redo: null })

    await edits.undoCloudEdit()
    expect(clouds.value).toHaveLength(1)
    expect(clouds.value[0].pos).toBe(pos)
    expect(labels(edits.cloudHistory.value)).toEqual({ undo: null, redo: 'delete the selected points' })
    expect(logs.at(-1)).toEqual([expect.stringMatching(/^Undid: delete the selected points/), 'info', 'cloud undo'])

    await edits.redoCloudEdit()
    expect(clouds.value[0].pos).toBe(edited)
    expect(labels(edits.cloudHistory.value)).toEqual({ undo: 'delete the selected points', redo: null })
  })

  it('removes the copy a first edit made and shows the source, and brings the copy back', async () => {
    const source = { id: 'c', name: 'Dense', kind: 'dense', count: 2, pos: new Float32Array(6), visible: true }
    const { clouds, edits } = setup(source)
    await edits.editClouds({ mode: 'mask', sourceIds: ['c'], settings: mask(2) })
    expect(clouds.value.map((c) => [c.id, c.visible !== false])).toEqual([
      ['c', false],
      ['copy', true],
    ])
    await edits.undoCloudEdit()
    expect(clouds.value.map((c) => [c.id, c.visible !== false])).toEqual([['c', true]])
    await edits.redoCloudEdit()
    expect(clouds.value.map((c) => [c.id, c.visible !== false])).toEqual([
      ['c', false],
      ['copy', true],
    ])
  })

  it('waits with undo while an edit runs, which would write over what it put back', async () => {
    const pos = Float32Array.from([0, 0, 0, 1, 1, 1, 2, 2, 2])
    const { clouds, edits } = setup({ id: 'd', name: 'Mine', kind: 'dense', derived: true, count: 3, pos })
    await edits.editClouds({
      mode: 'mask',
      sourceIds: ['d'],
      settings: { mask: Uint8Array.of(1, 0, 0), keepSelected: false },
    })
    const afterA = clouds.value[0].pos
    const running = edits.editClouds({
      mode: 'mask',
      sourceIds: ['d'],
      settings: { mask: new Uint8Array(clouds.value[0].count).fill(1), keepSelected: false },
    })
    expect(edits.cloudEditsRunning.value).toBe(1)
    const refused = edits.undoCloudEdit()
    expect(clouds.value[0].pos).toBe(afterA)
    expect(labels(edits.cloudHistory.value).undo).toBe('delete the selected points')
    await running
    expect(await refused).toBeNull()
    expect(edits.cloudEditsRunning.value).toBe(0)
    const afterB = clouds.value[0].pos
    expect(afterB).not.toBe(afterA)
    await edits.undoCloudEdit()
    expect(clouds.value[0].pos).toBe(afterA)
  })

  it('has nothing to undo once the cloud is removed', async () => {
    const { clouds, edits } = setup({
      id: 'd',
      name: 'Mine',
      kind: 'dense',
      derived: true,
      count: 2,
      pos: new Float32Array(6),
    })
    await edits.editClouds({ mode: 'mask', sourceIds: ['d'], settings: mask(2) })
    clouds.value = []
    await Promise.resolve()
    await new Promise((r) => setTimeout(r))
    expect(edits.cloudHistory.value).toEqual({ undo: null, redo: null })
    expect(await edits.undoCloudEdit()).toBeNull()
  })
})

describe('undo of a streamed cloud’s point edits', () => {
  const lod = (name) => ({ dataFile: `${name}.lod`, hierarchyFile: `${name}.hier`, points: 10 })
  const setup = (first) => {
    const clouds = ref([first])
    let n = 0
    // As cloudLod.js editStreamedCloud: a new derived cloud with an octree of its own.
    const editStreamedCloud = async (source, { name }) => {
      const cloud = { id: `e${++n}`, name, kind: 'dense', derived: true, count: 5, pos: null, lod: lod(`e${n}`) }
      clouds.value.push(cloud)
      return cloud
    }
    const edits = createCloudEdits({
      clouds,
      selectedCloudId: ref(null),
      reconStatus: ref('idle'),
      log: () => {},
      save: async () => {},
      editStreamedCloud,
    })
    return { clouds, edits }
  }
  const selection = { selection: [{ kind: 'rect' }], keepSelected: false }

  it('puts the replaced cloud back, octree and all, and holds its files meanwhile', async () => {
    const working = { id: 'w', name: 'Mine', kind: 'dense', derived: true, count: 10, pos: null, lod: lod('w') }
    const { clouds, edits } = setup(working)
    await edits.editClouds({ mode: 'mask', sourceIds: ['w'], settings: selection })
    expect(clouds.value.map((c) => c.id)).toEqual(['e1'])
    // The replaced cloud's files are held for its undo.
    expect(edits.heldLodFiles()).toEqual(['w.lod', 'w.hier'])

    await edits.undoCloudEdit()
    expect(clouds.value).toEqual([working])
    expect(clouds.value[0].lod).toEqual(lod('w'))
    expect(edits.heldLodFiles()).toEqual(['e1.lod', 'e1.hier'])

    await edits.redoCloudEdit()
    expect(clouds.value.map((c) => c.id)).toEqual(['e1'])
    expect(edits.heldLodFiles()).toEqual(['w.lod', 'w.hier'])
  })

  it('removes the copy a first edit made and keeps its octree for redo', async () => {
    const big = { id: 'b', name: 'Survey', kind: 'dense', count: 10, pos: null, lod: lod('b'), visible: true }
    const { clouds, edits } = setup(big)
    await edits.editClouds({ mode: 'mask', sourceIds: ['b'], settings: selection })
    expect(clouds.value.map((c) => [c.id, c.visible !== false])).toEqual([
      ['b', false],
      ['e1', true],
    ])
    await edits.undoCloudEdit()
    expect(clouds.value.map((c) => [c.id, c.visible !== false])).toEqual([['b', true]])
    expect(edits.heldLodFiles()).toEqual(['e1.lod', 'e1.hier'])
    await edits.redoCloudEdit()
    expect(clouds.value.find((c) => c.id === 'e1').lod).toEqual(lod('e1'))
  })
})

describe('what an adjustment of the sparse model takes from its run', () => {
  const R = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]
  // Two captures of a two-band camera, detected at half the photo's size.
  const bandPhotos = [0, 1].flatMap((capture) =>
    [1, 2].map((index) => ({
      uuid: `c${capture}b${index}`,
      detectScale: 0.5,
      meta: {
        make: 'MicaSense',
        model: 'RedEdge',
        band: { captureId: `c${capture}`, index, name: `B${index}`, rigRef: 1 },
      },
    })),
  )
  const sameRig = {
    captureOf: { c0b1: 0, c0b2: 0, c1b1: 1, c1b2: 1 },
    offsets: expect.any(Object),
  }
  const setup = ({ summary, imported = false }) => {
    const model = {
      id: 'm',
      kind: 'sparse',
      name: 'Sparse',
      createdAt: 1,
      imported,
      cameras: new Map(bandPhotos.map((p) => [p.uuid, { R, t: [0, 0, 0], K: { fx: 1, fy: 1, cx: 0, cy: 0 } }])),
      points: SparsePoints.empty(),
    }
    const mainSparseCloud = ref(model)
    const summaryRef = ref(summary)
    const logs = []
    const make = () =>
      createCloudEdits({
        clouds: ref([]),
        selectedCloudId: ref(null),
        reconStatus: ref('done'),
        summary: summaryRef,
        sensors: ref([]),
        healthDirty: ref(0),
        imagesStore: { images: bandPhotos },
        projects: { currentProjectId: 'p' },
        mainSparseCloud,
        surveyConstraintInput: async () => ({ gcps: [], cameraPriors: [] }),
        invalidateSparseDependents: async () => {},
        upsertSparseCloud: (cameras, points) => (mainSparseCloud.value = { ...model, cameras, points }),
        save: async () => true,
        log: (m, l) => logs.push([m, l]),
      })
    let edits = make()
    return {
      summary: summaryRef,
      model: mainSparseCloud,
      logs,
      // What a save writes of the summary, read back into a new store.
      reopen: () => {
        summaryRef.value = JSON.parse(JSON.stringify(summaryRef.value))
        edits = make()
      },
      adjust: async (mode, settings) => {
        adjustCalls.length = 0
        await edits.editClouds({ mode, sourceIds: ['m'], settings: { createdAt: 1, ...settings } })
        return adjustCalls[0]
      },
    }
  }
  const run = { nCameras: 4, gates: { detectScaleFactor: 2.5 }, rig: { bands: [], placed: 0 } }
  const adjustments = [
    ['gradual selection', 'sparse', { metric: 'error', threshold: 2 }],
    ['Optimize cameras', 'optimize', { refine: 'f' }],
    ['the solve over merged pieces', 'anchor', {}],
  ]

  it.each(adjustments)('%s keeps the weight and the rig through edits and a reopen', async (_n, mode, settings) => {
    const store = setup({ summary: structuredClone(run) })
    const expected = { detectScaleFactor: 2.5, rig: sameRig }
    expect(await store.adjust(mode, settings)).toMatchObject(expected)
    // Optimize cameras after a first edit reads what that edit left of the summary.
    expect(await store.adjust('optimize', { refine: 'f' })).toMatchObject(expected)
    expect(await store.adjust(mode, settings)).toMatchObject(expected)
    store.reopen()
    expect(await store.adjust(mode, settings)).toMatchObject(expected)
  })

  it.each(adjustments)(
    '%s takes them again from the photos of a project saved without them',
    async (_n, mode, settings) => {
      // What an edit left of the summary in the versions before.
      const store = setup({ summary: { selfCalDistortion: [], fiducialTransforms: [], refraction: [] } })
      const expected = { detectScaleFactor: 2, rig: sameRig }
      expect(await store.adjust(mode, settings)).toMatchObject(expected)
      expect(store.logs.some(([m]) => m.includes('×2.00'))).toBe(true)
      store.reopen()
      expect(await store.adjust('optimize', { refine: 'f' })).toMatchObject(expected)
    },
  )

  it('takes nothing from the photos for an imported model', async () => {
    const store = setup({ summary: null, imported: true })
    const got = await store.adjust('optimize', { refine: 'f' })
    expect(got.detectScaleFactor).toBe(null)
    expect(got.rig).toBeUndefined()
  })

  it.each([
    ['fails', new Error('out of memory')],
    ['is cancelled', Object.assign(new Error('cancelled'), { name: 'AbortError' })],
  ])('an adjustment that %s leaves the model and its summary as they were', async (_n, failure) => {
    const store = setup({ summary: structuredClone(run) })
    const before = store.model.value
    adjustFailure = failure
    try {
      await store.adjust('sparse', { metric: 'error', threshold: 2 })
    } finally {
      adjustFailure = null
    }
    expect(store.model.value).toBe(before)
    expect(store.summary.value).toEqual(run)
  })
})
