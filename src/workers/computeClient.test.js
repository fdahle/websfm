// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, vi, beforeAll } from 'vitest'

// A stand-in Worker: records what the pool does with it, never answers.
const made = []
class FakeWorker {
  constructor() {
    this.dead = false
    this.sent = []
    made.push(this)
  }
  postMessage(msg) {
    this.sent.push(msg)
  }
  terminate() {
    this.dead = true
  }
}

let client
beforeAll(async () => {
  vi.stubGlobal('Worker', FakeWorker)
  client = await import('./computeClient.js')
})

describe('releaseIdleWorkers', () => {
  it('keeps the slots it is told to and gives every other slot a fresh worker', async () => {
    // A job pinned to the GPU match slot creates the pool and stays pending (the fake
    // never answers).
    const job = client.matchGpuBegin({})
    job.catch(() => {})
    const pool = made.slice()
    expect(pool.length).toBe(client.POOL_SIZE)
    if (client.POOL_SIZE === 1) return
    const busy = client.GPU_MATCH_WORKER
    // Replacing the busy slot would cancel its job: refused, nothing terminated.
    expect(client.releaseIdleWorkers({ keep: [busy === 0 ? 1 : 0] })).toBe(false)
    expect(pool.some((w) => w.dead)).toBe(false)
    // Keeping it: every other slot is terminated and replaced, the kept one untouched.
    expect(client.releaseIdleWorkers({ keep: [busy] })).toBe(true)
    pool.forEach((w, i) => expect(w.dead).toBe(i !== busy))
    expect(made.length).toBe(2 * client.POOL_SIZE - 1)
    // Without `keep`, a pending job still blocks the whole release.
    expect(client.releaseIdleWorkers()).toBe(false)
  })

  it('recycles one slot only when nothing is pending on it', () => {
    if (client.POOL_SIZE === 1) return
    const busy = client.GPU_MATCH_WORKER
    const idle = busy === 0 ? 1 : 0
    const dead = () => made.filter((w) => w.dead).length
    const [n0, d0] = [made.length, dead()]
    // The pending GPU job from above still sits on `busy`: refused, nothing changes.
    expect(client.recycleWorker(busy)).toBe(false)
    expect([made.length, dead()]).toEqual([n0, d0])
    // An idle slot: its worker goes, one fresh worker takes its place.
    expect(client.recycleWorker(idle)).toBe(true)
    expect([made.length, dead()]).toEqual([n0 + 1, d0 + 1])
  })
})

describe('a worker whose WebAssembly trapped', () => {
  it('is replaced, its other jobs fail, and the next call goes to a fresh worker', async () => {
    client.terminateAll('reset for this test')
    // Two jobs pinned to the GPU match slot; the first traps.
    const a = client.matchGpuBegin({}).catch((e) => e)
    const b = client.matchGpuBegin({}).catch((e) => e)
    const w = made.at(-client.POOL_SIZE + client.GPU_MATCH_WORKER)
    expect(w.sent).toHaveLength(2)
    w.onmessage({ data: { id: w.sent[0].id, ok: false, error: 'RuntimeError: unreachable', fatal: true } })
    expect((await a).message).toContain('unreachable')
    expect((await b).message).toMatch(/restarted/)
    expect(w.dead).toBe(true)
    // The next call on the slot is posted to a fresh worker.
    client.matchGpuBegin({}).catch(() => {})
    const fresh = made.at(-1)
    expect(fresh).not.toBe(w)
    expect(fresh.sent).toHaveLength(1)
  })
})

describe('cancelRun', () => {
  it('resets only the workers running the run, and rejects its jobs as a cancel', async () => {
    client.terminateAll('reset for this test')
    if (client.POOL_SIZE === 1) return
    // A run job pinned to slot 0, and background work (a DEM window for the map) beside it.
    const run = client.matchGpuBegin({}).catch((e) => e)
    const pool = made.slice(-client.POOL_SIZE)
    let bgDone = false
    client.readDemWindow({}).then(
      () => (bgDone = true),
      () => (bgDone = 'rejected'),
    )
    const bgWorker = pool.find((w) => w.sent.some((m) => m.op === 'readDemWindow'))
    expect(bgWorker).not.toBe(pool[client.GPU_MATCH_WORKER])
    expect(client.cancelRun('matching cancelled')).toBe(1)
    const err = await run
    expect(err.name).toBe('AbortError')
    expect(client.isAbort(err)).toBe(true)
    expect(pool[client.GPU_MATCH_WORKER].dead).toBe(true)
    // The background job's worker runs on, its job still pending.
    expect(bgWorker.dead).toBe(false)
    await Promise.resolve()
    expect(bgDone).toBe(false)
  })

  it('leaves alone a job that is called as background work, and lets the next one of it through', async () => {
    client.terminateAll('reset for this test')
    client.resetRun()
    // An octree build runs in the background for a new cloud, and in the foreground for
    // an import: the call says which.
    client.buildLod({}, { worker: 0, background: true }).catch(() => {})
    const w = made.at(-client.POOL_SIZE)
    expect(client.stopRun('DEM cancelled')).toBe(0)
    expect(w.dead).toBe(false)
    client.buildLodChunk({}, { worker: 0, background: true }).catch(() => {})
    expect(w.sent.map((m) => m.op)).toEqual(['buildLod', 'buildLodChunk'])
    client.resetRun()
    client.buildLod({}, { worker: 0 }).catch(() => {})
    expect(client.cancelRun('import cancelled')).toBe(1)
    client.terminateAll('reset for this test')
  })
})

describe("stopRun (a run's Cancel button)", () => {
  it('refuses the next job of a run that had none in flight, once, as a cancel', async () => {
    client.terminateAll('reset for this test')
    client.resetRun()
    // Nothing in flight (the run is reading files): no slot reset, the next job refused.
    expect(client.stopRun('reconstruction cancelled')).toBe(0)
    const err = await client.matchGpuBegin({}).catch((e) => e)
    expect(client.isAbort(err)).toBe(true)
    expect(err.message).toBe('reconstruction cancelled')
    // Once: the clean-up after it reaches the workers.
    const sent = made.flatMap((w) => w.sent).length
    client.matchGpuBegin({}).catch(() => {})
    expect(made.flatMap((w) => w.sent).length).toBe(sent + 1)
    client.terminateAll('reset for this test')
  })

  it('does not refuse background work, nor anything after the run ended', async () => {
    client.terminateAll('reset for this test')
    client.resetRun()
    client.stopRun('cancelled')
    const sent = made.flatMap((w) => w.sent).length
    client.readDemWindow({}).catch(() => {})
    expect(made.flatMap((w) => w.sent).length).toBe(sent + 1)
    client.resetRun()
    client.matchGpuBegin({}).catch(() => {})
    expect(made.flatMap((w) => w.sent).length).toBe(sent + 2)
    client.terminateAll('reset for this test')
  })

  it("aborts the run's signal, which its checkpoints throw, until the next run", () => {
    client.terminateAll('reset for this test')
    client.resetRun()
    const signal = client.runSignal()
    expect(signal.aborted).toBe(false)
    expect(() => client.throwIfCancelled()).not.toThrow()
    let heard = 0
    signal.addEventListener('abort', () => heard++)
    client.stopRun('depth maps cancelled')
    expect(signal.aborted).toBe(true)
    expect(heard).toBe(1)
    const err = (() => {
      try {
        client.throwIfCancelled()
      } catch (e) {
        return e
      }
    })()
    expect(client.isAbort(err)).toBe(true)
    expect(err.message).toBe('depth maps cancelled')
    // Every later checkpoint of the same run throws too (the latch on jobs is once).
    expect(() => client.throwIfCancelled()).toThrow('depth maps cancelled')
    // The next run has a fresh token.
    client.resetRun()
    expect(client.runSignal()).not.toBe(signal)
    expect(client.runSignal().aborted).toBe(false)
    expect(() => client.throwIfCancelled()).not.toThrow()
    // A committed run is not aborted by a late Cancel.
    client.commitRun()
    client.stopRun('cancelled')
    expect(client.runSignal().aborted).toBe(false)
    expect(() => client.throwIfCancelled()).not.toThrow()
    client.resetRun()
    client.terminateAll('reset for this test')
  })

  it('leaves a committed run alone, and an internal cancelRun never refuses a job', async () => {
    client.terminateAll('reset for this test')
    client.resetRun()
    client.commitRun()
    expect(client.runCommitted()).toBe(true)
    client.stopRun('cancelled')
    let sent = made.flatMap((w) => w.sent).length
    client.matchGpuBegin({}).catch(() => {})
    expect(made.flatMap((w) => w.sent).length).toBe(sent + 1)
    client.terminateAll('reset for this test')
    client.resetRun()
    expect(client.runCommitted()).toBe(false)
    // A failed slab ends its siblings (cancelRun) and the run goes on with the next job.
    client.cancelRun('fusion stopped: another slab failed')
    sent = made.flatMap((w) => w.sent).length
    client.matchGpuBegin({}).catch(() => {})
    expect(made.flatMap((w) => w.sent).length).toBe(sent + 1)
    client.terminateAll('reset for this test')
  })
})

describe('a worker that errors', () => {
  it('is respawned on its next call, at most three times in a row, then calls fail with the cause', async () => {
    client.terminateAll('reset for this test')
    const job = client.matchGpuBegin({}).catch((e) => e)
    const slot = client.GPU_MATCH_WORKER
    let w = made.at(-client.POOL_SIZE + slot)
    for (let k = 0; k < 3; k++) {
      if (k) w = made.at(-1)
      w.onerror({ message: 'module script failed' })
      expect(w.dead).toBe(true)
      const n = made.length
      if (k < 2) {
        // Nothing respawns by itself; the next call to the slot does.
        client.matchGpuBegin({}).catch(() => {})
        expect(made.length).toBe(n + 1)
      }
    }
    expect((await job).message).toBe('module script failed')
    await expect(client.matchGpuBegin({})).rejects.toThrow(/failed 3 times in a row \(module script failed\)/)
    expect(slot).toBe(0)
  })

  it('leaves a slot that gave up out of the unpinned calls while another worker lives', async () => {
    if (client.POOL_SIZE === 1) return
    // Slot 0 failed three times in a row (above): it holds no worker and no job, so it
    // looked the least loaded and took every other call, which then failed.
    const results = await Promise.all(
      Array.from({ length: 2 * client.POOL_SIZE }, () => {
        const job = client.readDemWindow({})
        const sent = new Promise((r) => setTimeout(() => r('sent'), 0))
        return Promise.race([
          job.then(
            () => 'answered',
            (e) => e.message,
          ),
          sent,
        ])
      }),
    )
    expect(results.filter((r) => /failed 3 times/.test(r))).toEqual([])
    client.terminateAll('reset for this test')
  })

  it('fails its jobs when a reply cannot be read, instead of leaving them pending', async () => {
    client.terminateAll('reset for this test')
    const job = client.matchGpuBegin({}).catch((e) => e)
    made.at(-client.POOL_SIZE + client.GPU_MATCH_WORKER).onmessageerror()
    expect((await job).message).toMatch(/could not be read/)
  })
})

describe('a worker that never loads', () => {
  it('is reported as a load failure, a crash after it answered is not', async () => {
    client.terminateAll('reset for this test')
    const seen = []
    const off = client.onWorkerLoadError((m) => seen.push(m))
    client.matchGpuBegin({}).catch(() => {})
    const w = made.at(-client.POOL_SIZE + client.GPU_MATCH_WORKER)
    w.onerror({ message: 'Failed to fetch module' })
    expect(seen).toEqual(['Failed to fetch module'])
    // A worker that answered once and then errors is a crash, not a stale file.
    const job = client.matchGpuBegin({}).catch(() => {})
    const w2 = made.at(-1)
    w2.onmessage({ data: { id: w2.sent[0].id, ok: true, result: {} } })
    await job
    w2.onerror({ message: 'out of memory' })
    expect(seen).toHaveLength(1)
    off()
  })
})
