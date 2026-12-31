// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, vi } from 'vitest'
import { ref } from 'vue'

const failure = vi.hoisted(() => ({ error: null }))
vi.mock('../../workers/computeClient.js', () => ({
  POOL_SIZE: 1,
  isAbort: (err) => err?.name === 'AbortError',
  releaseIdleWorkers: () => true,
  meshify: async () => {
    throw failure.error
  },
}))

const { createMeshRun } = await import('./meshRun.js')
const { markNeedsLowerQuality } = await import('../../core/products/meshQuality.js')
const { MESH_PRESETS } = await import('../../core/defaults.user.js')

function setup() {
  const dense = { id: 'd', name: 'Dense', kind: 'dense', count: 1, pos: new Float32Array(3), nrm: new Float32Array(3) }
  const clouds = ref([dense, { id: 'm', kind: 'mesh' }])
  const deps = {
    cancelled: () => false,
    clipToRegion: () => null,
    clouds,
    denseSummary: ref(null),
    log: vi.fn(),
    meshSources: ref([dense]),
    meshSource: ref(dense),
    reconStatus: ref('idle'),
    save: vi.fn(),
    upsertMeshCloud: vi.fn(),
  }
  return { deps, run: createMeshRun(deps) }
}

describe('Build Mesh that does not fit the solver', () => {
  it.each([
    [MESH_PRESETS.high, 'medium'],
    [{}, 'low'],
    [MESH_PRESETS.low, null],
  ])('offers the next coarser quality (%o) and keeps the mesh there was', async (settings, quality) => {
    failure.error = markNeedsLowerQuality(new Error('unreachable'), 10)
    const { deps, run } = setup()
    const before = [...deps.clouds.value]
    const { error } = await run.generateMesh({ ...settings })
    expect(error).toMatchObject({ code: 'mesh-needs-lower-quality', depth: 10, suggestedQuality: quality })
    // What the offer lays over the run's settings gives a coarser mesh than they did.
    const next = { ...settings, ...error.suggestedSettings }
    if (quality) expect(next).toMatchObject({ depth: 0, ...MESH_PRESETS[quality] })
    else expect(next.depth).toBe(9)
    expect(deps.upsertMeshCloud).not.toHaveBeenCalled()
    expect(deps.save).not.toHaveBeenCalled()
    expect(deps.clouds.value).toEqual(before)
    expect(deps.reconStatus.value).toBe('error')
  })

  it('returns nothing for another failure', async () => {
    failure.error = new Error('index out of bounds')
    const { run } = setup()
    expect(await run.generateMesh({})).toBeUndefined()
  })
})
