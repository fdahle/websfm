// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, vi, beforeEach } from 'vitest'

// The kernels are stand-ins: a map on the "GPU" fails where the test says so.
const calls = []
let gpuFails = () => false
vi.mock('../../core/dense/mvs.js', () => ({
  depthMapForImage: vi.fn(async (ref, _s, _p, _ds, backend) => {
    calls.push({ img: ref.name, gpu: !!backend })
    if (backend && gpuFails(ref.name)) throw new Error('device hiccup')
    return { ok: true }
  }),
  geomDepthMapForImage: vi.fn(async (ref, _s, _p, _ph, _sd, _ds, backend) => {
    calls.push({ img: ref.name, gpu: !!backend })
    return { ok: true }
  }),
}))
vi.mock('../gpu/device.js', () => ({ isGpuAvailable: () => true, ensureDevice: async () => ({}) }))
vi.mock('../gpu/depthMapGpu.js', () => ({ computeDepthMapGPU: vi.fn(), prepareDepthMapGPU: vi.fn() }))
vi.mock('../../core/sfm/reconstruction.js', () => ({ startThreadPool: vi.fn() }))

const { depthMapOnBackend } = await import('./depthBackend.js')

async function runMaps(names, bk, job = {}) {
  const lines = []
  for (const [k, name] of names.entries()) {
    await depthMapOnBackend(bk, {
      k: k + 1,
      total: names.length,
      img: { name },
      ref: { name, width: 10, height: 10 },
      sources: [],
      sparsePos: new Float64Array(0),
      srcUuids: ['x'],
      settingsFor: () => ({}),
      logHooks: {},
      geomInputs: null,
      canProbe: false,
      settings: {},
      emit: (_, line) => lines.push(line[0]),
      ...job,
    })
  }
  return lines
}

describe('depthMapOnBackend after a GPU error', () => {
  beforeEach(() => {
    calls.length = 0
  })

  it('computes the failed map on the CPU and tries the GPU again on the next', async () => {
    gpuFails = (n) => n === 'b'
    const bk = { backend: 'gpu', gpuFallbacks: 0, probe: null, gpuMaps: 0 }
    const lines = await runMaps(['a', 'b', 'c', 'd'], bk)
    expect(calls.map((c) => `${c.img}${c.gpu ? 'G' : 'C'}`)).toEqual(['aG', 'bG', 'bC', 'cG', 'dG'])
    expect(bk.backend).toBe('gpu')
    expect(lines.some((l) => /the next tries the GPU again/.test(l))).toBe(true)
  })

  it('keeps the rest on the CPU after two maps in a row fail on the GPU', async () => {
    gpuFails = (n) => n !== 'a'
    const bk = { backend: 'gpu', gpuFallbacks: 0, probe: null, gpuMaps: 0 }
    const lines = await runMaps(['a', 'b', 'c', 'd'], bk)
    expect(calls.map((c) => `${c.img}${c.gpu ? 'G' : 'C'}`)).toEqual(['aG', 'bG', 'bC', 'cG', 'cC', 'dC'])
    expect(bk.backend).toBeUndefined()
    expect(lines.some((l) => /stays on the CPU/.test(l))).toBe(true)
  })
})

describe('depthMapOnBackend on a slow GPU', () => {
  // Every map counts as slow.
  const slow = { canProbe: true, settings: { gpuProbeMs: -1 } }
  const names = ['a', 'b', 'c', 'd', 'e', 'f']
  const used = () => calls.map((c) => `${c.img}${c.gpu ? 'G' : 'C'}`)
  beforeEach(() => {
    calls.length = 0
    gpuFails = () => false
  })

  it('computes the third map on the CPU to compare', async () => {
    await runMaps(names, { backend: 'gpu', gpuFallbacks: 0, probe: null, gpuMaps: 0 }, slow)
    expect(used().slice(0, 3)).toEqual(['aG', 'bG', 'cC'])
  })

  it('stays on the GPU in the geometric pass, whose CPU map could not give up', async () => {
    const geomInputs = async () => ({ ph: { depth: new Float32Array(100) }, srcDepth: [] })
    const bk = { backend: 'gpu', gpuFallbacks: 0, probe: null, gpuMaps: 0 }
    const lines = await runMaps(names, bk, { ...slow, geomInputs })
    expect(used()).toEqual(names.map((n) => `${n}G`))
    expect(lines.some((l) => /to compare/.test(l))).toBe(false)
  })
})
