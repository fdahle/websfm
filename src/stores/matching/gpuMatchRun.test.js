// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, vi } from 'vitest'
import { createGpuMatchRun } from './gpuMatchRun.js'

const INIT = {
  ok: true,
  adapter: 'test gpu',
  budgetBytes: 2 ** 30,
  macPerDispatch: 2 ** 33,
  geometry: { tileA: 64, tileB: 64, workgroup: '16×16', microTile: '4×4', kChunk: 16 },
}
// Matches enough for a conclusive check (gpuMatchRun MIN_VALIDATE_MATCHES), and sets that
// disagree, or are too small to judge by.
const many = (n, off = 0) => Array.from({ length: n }, (_, i) => ({ ia: i, ib: i + off, dist: 1 }))
const AGREE = many(30)
const DISAGREE = many(30, 1)

// `gpu(args, n)` answers the n-th GPU call; `cpu(n)` the n-th WASM call. Both default to
// the same 30 matches, so a check passes.
function fakeClient({ init = INIT, gpu, cpu } = {}) {
  const calls = []
  const cpuCalls = []
  const client = {
    begin: vi.fn(async () => init),
    end: vi.fn(async () => ({
      uploads: 2,
      uploadBytes: 8 * 2 ** 20,
      hits: 3,
      misses: 0,
      evictions: 0,
      peakBytes: 8 * 2 ** 20,
      gpuMs: 50,
      selectMs: 5,
    })),
    cpuMatch: vi.fn(async (a, b, o, hooks) => {
      cpuCalls.push({ o, hooks })
      if (cpu) return cpu(cpuCalls.length)
      return { matches: AGREE, count: AGREE.length, cpu: true }
    }),
    gpuMatch: vi.fn(async (args) => {
      calls.push(args)
      if (gpu) return gpu(args, calls.length)
      return { matches: AGREE, count: AGREE.length, nA: 10, nB: 10, gpuMs: 1 }
    }),
  }
  return { client, calls, cpuCalls }
}

const D = new Float32Array(16)
const opts = (o = {}) => ({ dim: 16, ratioThreshold: 0.75, crossCheck: true, idA: 'a', idB: 'b', ...o })

describe('createGpuMatchRun', () => {
  it('returns null (and says why) when the GPU is unavailable', async () => {
    const log = vi.fn()
    const { client } = fakeClient({ init: { ok: false, reason: 'no WebGPU adapter' } })
    expect(await createGpuMatchRun({ client, log, cacheBudgetBytes: 2 ** 30 })).toBeNull()
    expect(log.mock.calls[0][0]).toMatch(/not available \(no WebGPU adapter\)/)
    expect(log.mock.calls[0][1]).toBe('warn')
  })

  it("checks the first full match on WASM beside the GPU, and sends each image's descriptors only once", async () => {
    const log = vi.fn()
    const { client, calls } = fakeClient()
    const run = await createGpuMatchRun({ client, log, cacheBudgetBytes: 2 ** 30, runId: 'r1' })
    await run.match(D, D, opts({ idA: 'a', idB: 'b' }))
    await run.match(D, D, opts({ idA: 'a', idB: 'c' }))
    await run.match(D, D, opts({ idA: 'b', idB: 'c' }))
    expect(calls[0]).toMatchObject({ idA: 'a', idB: 'b', runId: 'r1' })
    expect(calls[0].descA).toBe(D)
    expect(calls[1]).toMatchObject({ idA: 'a', idB: 'c', descA: null })
    expect(calls[1].descB).toBe(D) // c not yet uploaded
    expect(calls[2]).toMatchObject({ descA: null, descB: null })
    // One WASM match, the check's.
    expect(client.cpuMatch).toHaveBeenCalledTimes(1)
    expect(log.mock.calls.some(([m]) => /GPU validate \(full match.*PASS/.test(m))).toBe(true)
    const rec = await run.finish()
    expect(rec).toMatchObject({ backend: 'gpu', fallbacks: 0, gpuMatches: { full: 3, gate: 0 } })
    expect(client.end).toHaveBeenCalledWith({ runId: 'r1' })
  })

  it('matches the later pairs on the GPU while the check runs, and uses them only after it passed', async () => {
    let finishCheck
    const { client, calls } = fakeClient({
      cpu: () =>
        new Promise((resolve) => {
          finishCheck = () => resolve({ matches: AGREE, count: AGREE.length })
        }),
    })
    const run = await createGpuMatchRun({ client, log: vi.fn(), cacheBudgetBytes: 2 ** 30 })
    const done = []
    const pairs = ['b', 'c', 'd'].map((idB) => run.match(D, D, opts({ idB })).then((r) => done.push(r)))
    for (let k = 0; k < 10; k++) await Promise.resolve()
    expect(calls).toHaveLength(3) // all three on the GPU already
    expect(done).toHaveLength(0) // none answered before the verdict
    finishCheck()
    await Promise.all(pairs)
    expect(done).toHaveLength(3)
    expect(done.every((r) => !r.cpu)).toBe(true)
  })

  it('resends with buffers when the worker reports a cache miss', async () => {
    const { client, calls } = fakeClient({
      gpu: (args, n) => (n === 3 ? { needs: ['a'] } : { matches: AGREE, count: AGREE.length }),
    })
    const run = await createGpuMatchRun({ client, log: vi.fn(), cacheBudgetBytes: 2 ** 30 })
    await run.match(D, D, opts())
    await run.match(D, D, opts())
    expect(calls[1]).toMatchObject({ descA: null, descB: null })
    await run.match(D, D, opts()) // miss → resend
    expect(calls[3].descA).toBe(D)
    expect(calls[3].descB).toBe(D)
    expect(client.cpuMatch).toHaveBeenCalledTimes(1) // the check alone
  })

  it('answers every pair that waited, and the rest of the run, on WASM when the check fails', async () => {
    const log = vi.fn()
    const { client } = fakeClient({ gpu: () => ({ matches: DISAGREE, count: DISAGREE.length }) })
    const run = await createGpuMatchRun({ client, log, cacheBudgetBytes: 2 ** 30 })
    const [r1, r2] = await Promise.all([run.match(D, D, opts()), run.match(D, D, opts({ idB: 'c' }))])
    expect(r1).toMatchObject({ backend: 'wasm', matches: AGREE })
    expect(r2.cpu).toBe(true) // its GPU answer was thrown away
    const r3 = await run.match(D, D, opts({ idB: 'd' }))
    expect(r3.cpu).toBe(true)
    expect(client.gpuMatch).toHaveBeenCalledTimes(2) // the third never touched the GPU
    expect(log.mock.calls.some(([m, l]) => /FAIL/.test(m) && l === 'error')).toBe(true)
    const rec = await run.finish()
    expect(rec.backend).toBe('gpu→wasm')
    expect(rec.disabledReason).toMatch(/disagreement/)
    expect(rec.gpuMatches.full).toBe(0)
  })

  it('an inconclusive check (a pair with almost no matches) validates on the next pair instead', async () => {
    const log = vi.fn()
    const { client } = fakeClient({
      gpu: (args, n) => (n === 1 ? { matches: [], count: 0 } : { matches: AGREE, count: AGREE.length }),
      cpu: (n) => (n === 1 ? { matches: many(1), count: 1 } : { matches: AGREE, count: AGREE.length }),
    })
    const run = await createGpuMatchRun({ client, log, cacheBudgetBytes: 2 ** 30 })
    const [r1, r2, r3] = await Promise.all([
      run.match(D, D, opts()),
      run.match(D, D, opts({ idB: 'c' })),
      run.match(D, D, opts({ idB: 'd' })),
    ])
    expect(client.cpuMatch).toHaveBeenCalledTimes(2) // the first check and the second
    expect(log.mock.calls.some(([m]) => /inconclusive/.test(m))).toBe(true)
    expect(r1.backend).toBe('wasm') // too few to judge: the WASM answer
    expect(r2.cpu || r3.cpu).toBeFalsy()
    const rec = await run.finish()
    expect(rec.backend).toBe('gpu')
    expect(rec.disabledReason ?? null).toBeNull()
  })

  it('falls back per pair on a GPU error and logs only the first', async () => {
    const log = vi.fn()
    const { client } = fakeClient({
      gpu: (args, n) => {
        if (n > 1) throw new Error('device lost')
        return { matches: AGREE, count: AGREE.length }
      },
    })
    const run = await createGpuMatchRun({ client, log, cacheBudgetBytes: 2 ** 30 })
    await run.match(D, D, opts())
    const r2 = await run.match(D, D, opts())
    const r3 = await run.match(D, D, opts())
    expect(r2.cpu && r3.cpu).toBe(true)
    expect(log.mock.calls.filter(([m]) => /GPU matching failed on a pair: device lost/.test(m))).toHaveLength(1)
    const rec = await run.finish()
    expect(rec).toMatchObject({ backend: 'gpu→wasm', fallbacks: 2, disabledReason: null, firstError: 'device lost' })
  })

  it('after three GPU errors in a row the rest of the run stops trying the GPU', async () => {
    const { client, calls } = fakeClient({
      gpu: (args, n) => {
        if (n > 1) throw new Error('device lost')
        return { matches: AGREE, count: AGREE.length }
      },
    })
    const run = await createGpuMatchRun({ client, log: vi.fn(), cacheBudgetBytes: 2 ** 30 })
    for (let k = 0; k < 10; k++) await run.match(D, D, opts())
    // The validator, then three failures; the six pairs after go straight to WASM.
    expect(calls).toHaveLength(4)
    expect(client.cpuMatch).toHaveBeenCalledTimes(1 + 9) // the check, then nine pairs
    expect((await run.finish()).disabledReason).toMatch(/3 GPU errors in a row/)
  })

  it('a GPU error on the validating pair disables the GPU for that run, its check answering it', async () => {
    const { client } = fakeClient({
      gpu: () => {
        throw new Error('shader')
      },
    })
    const run = await createGpuMatchRun({ client, log: vi.fn(), cacheBudgetBytes: 2 ** 30 })
    const [r1, r2] = await Promise.all([run.match(D, D, opts()), run.match(D, D, opts())])
    expect(r1.cpu && r2.cpu).toBe(true)
    // The check's WASM match answers the validator; the waiter needs one of its own.
    expect(client.cpuMatch).toHaveBeenCalledTimes(2)
    expect((await run.finish()).disabledReason).toMatch(/first full match/)
  })

  it('validates subset-gate matches separately and never caches their samples', async () => {
    const { client, calls } = fakeClient()
    const run = await createGpuMatchRun({ client, log: vi.fn(), cacheBudgetBytes: 2 ** 30 })
    await run.match(D, D, opts({ kind: 'gate', idA: null, idB: null }))
    await run.match(D, D, opts({ kind: 'gate', idA: null, idB: null }))
    await run.match(D, D, opts())
    expect(client.cpuMatch).toHaveBeenCalledTimes(2) // one check per kind
    expect(calls[1].descA).toBe(D)
    expect(calls[1].descB).toBe(D)
    expect((await run.finish()).gpuMatches).toEqual({ full: 1, gate: 2 })
  })

  it('does not fall back to WASM when the GPU call fails because the run was cancelled', async () => {
    let cancelled = false
    let finishFirst
    const { client } = fakeClient({
      gpu: async (args, n) => {
        if (n === 1) return { matches: AGREE, count: AGREE.length }
        await new Promise((resolve) => {
          finishFirst = resolve
        })
        throw new Error('matching cancelled') // terminateAll rejects in-flight calls
      },
    })
    const run = await createGpuMatchRun({
      client,
      log: vi.fn(),
      cacheBudgetBytes: 2 ** 30,
      shouldCancel: () => cancelled,
    })
    await run.match(D, D, opts())
    const inFlight = run.match(D, D, opts({ idA: 'c', idB: 'd' }))
    await Promise.resolve()
    cancelled = true
    finishFirst()
    await expect(inFlight).rejects.toThrow(/cancel/)
    await expect(run.match(D, D, opts({ idA: 'e', idB: 'f' }))).rejects.toThrow(/cancel/)
    expect(client.cpuMatch).toHaveBeenCalledTimes(1) // the check alone, no fallback
    const rec = await run.finish({ cancelled: true })
    expect(rec.fallbacks).toBe(0)
  })

  it('pairs waiting for the verdict reject once the run is cancelled, without a WASM fallback', async () => {
    let cancelled = false
    let finishCheck
    const { client } = fakeClient({
      cpu: () =>
        new Promise((resolve) => {
          finishCheck = () => resolve({ matches: AGREE, count: AGREE.length })
        }),
    })
    const run = await createGpuMatchRun({
      client,
      log: vi.fn(),
      cacheBudgetBytes: 2 ** 30,
      shouldCancel: () => cancelled,
    })
    const first = run.match(D, D, opts())
    const waiting = run.match(D, D, opts({ idA: 'c', idB: 'd' }))
    for (let k = 0; k < 10; k++) await Promise.resolve()
    cancelled = true
    finishCheck()
    await expect(first).rejects.toThrow(/cancel/)
    await expect(waiting).rejects.toThrow(/cancel/)
    expect(client.cpuMatch).toHaveBeenCalledTimes(1)
  })

  it('does not contact the (terminated) worker when the run was cancelled', async () => {
    const { client } = fakeClient()
    const run = await createGpuMatchRun({ client, log: vi.fn(), cacheBudgetBytes: 2 ** 30 })
    const rec = await run.finish({ cancelled: true })
    expect(client.end).not.toHaveBeenCalled()
    expect(rec.cache).toBeNull()
  })
})
