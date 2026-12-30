// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { GPU_UPLOAD_CHUNK_BYTES } from './upload.js'

// A fake WebGPU device that models the FIFO queue and BAR1 staging reclamation:
//   • writeBuffer stages `size` bytes into `liveStaging`;
//   • submit([]) while no compute pass is running immediately finishes DMA and frees
//     liveStaging (an idle queue);
//   • submit([cmd]) with a compute pass keeps the pass and any later writeBuffer staging
//     pinned until the caller advances the GPU clock (`stepGpu()`), matching how wgpu
//     holds staging buffers behind an in-flight compute dispatch.
function createFakeDevice() {
  const queueWork = [] // pending compute batches, each with release callbacks
  let liveStaging = 0
  let peakStaging = 0
  let waitCalls = 0
  let destroyed = 0

  const bumpStaging = (n) => {
    liveStaging += n
    if (liveStaging > peakStaging) peakStaging = liveStaging
  }

  const device = {
    limits: {
      maxBufferSize: 2 ** 31 - 4,
      maxStorageBufferBindingSize: 2 ** 31 - 4,
      maxComputeWorkgroupStorageSize: 32768,
      maxComputeWorkgroupsPerDimension: 65535,
    },
    createShaderModule: () => ({}),
    createComputePipeline: () => ({ getBindGroupLayout: () => ({}) }),
    createBindGroup: () => ({}),
    pushErrorScope: () => {},
    popErrorScope: async () => null,
    createBuffer: ({ size }) => {
      const backing = new ArrayBuffer(size)
      return {
        size,
        destroy: () => {
          destroyed++
        },
        mapAsync: () =>
          new Promise((resolve) => {
            if (!queueWork.length) resolve()
            else queueWork[queueWork.length - 1].waiters.push(resolve)
          }),
        getMappedRange: () => backing,
        unmap: () => {},
      }
    },
    createCommandEncoder: () => {
      let hasCompute = false
      return {
        beginComputePass: () => ({
          setPipeline: () => {},
          setBindGroup: () => {},
          dispatchWorkgroups: () => {
            hasCompute = true
          },
          end: () => {},
        }),
        copyBufferToBuffer: () => {},
        finish: () => ({ hasCompute }),
      }
    },
    queue: {
      writeBuffer: (_buf, _off, data, dataOff = 0, size) => {
        const len = size ?? data.byteLength - dataOff
        bumpStaging(len)
      },
      submit: (cmds) => {
        const hasCompute = cmds.some((c) => c?.hasCompute)
        if (hasCompute) {
          queueWork.push({ waiters: [] })
        } else if (queueWork.length === 0) {
          // Idle queue: DMA finishes before the next upload slice arrives.
          liveStaging = 0
        }
      },
      onSubmittedWorkDone: () => {
        waitCalls++
        if (!queueWork.length) {
          liveStaging = 0
          return Promise.resolve()
        }
        return new Promise((resolve) => {
          queueWork[queueWork.length - 1].waiters.push(resolve)
        })
      },
    },
    // Finish all currently queued GPU work, releasing mapAsync and onSubmittedWorkDone waiters.
    stepGpu: () => {
      const batch = queueWork.splice(0)
      liveStaging = 0
      for (const item of batch) for (const w of item.waiters) w()
    },
    hasPendingGpuWork: () => queueWork.length > 0,
    stats: () => ({ liveStaging, peakStaging, waitCalls, destroyed, inQueue: queueWork.length }),
  }
  return device
}

let fakeDevice
vi.mock('./device.js', () => ({
  ensureDevice: async () => ({ device: fakeDevice, info: { vendor: 'fake' }, isFallback: false }),
  lossDetailSoon: async () => '',
}))

describe('matchGpu BAR1 staging discipline', () => {
  let beginGpuMatchRun, endGpuMatchRun, matchDescriptorsGpu

  beforeEach(async () => {
    vi.stubGlobal('GPUBufferUsage', { STORAGE: 1, COPY_DST: 2, COPY_SRC: 4, UNIFORM: 8, MAP_READ: 16 })
    vi.stubGlobal('GPUMapMode', { READ: 1 })
    fakeDevice = createFakeDevice()
    ;({ beginGpuMatchRun, endGpuMatchRun, matchDescriptorsGpu } = await import('./matchGpu.js'))
  })

  async function pumpUntilDone(promise) {
    let settled = false
    const tracked = promise.finally(() => {
      settled = true
    })
    for (let guard = 0; !settled && guard < 200; guard++) {
      await new Promise((r) => setTimeout(r, 0))
      if (fakeDevice.hasPendingGpuWork()) fakeDevice.stepGpu()
    }
    return tracked
  }

  it('caps live BAR1 staging to one 4 MiB slice across concurrent 25k-keypoint uploads', async () => {
    const init = await beginGpuMatchRun({ runId: 'r-burst', cacheBudgetBytes: 512 * 2 ** 20 })
    expect(init.ok).toBe(true)

    const dim = 128
    const kp = 25_000 // ~12.2 MiB widened float32 per image (> 3× GPU_UPLOAD_CHUNK_BYTES)
    const imgs = Array.from({ length: 6 }, (_, i) => ({
      id: `img-${i}`,
      desc: new Uint8Array(kp * dim),
    }))

    // Pair 0 validates first, leaving img-0 and img-1 cached.
    await pumpUntilDone(
      matchDescriptorsGpu({
        runId: 'r-burst',
        idA: imgs[0].id,
        idB: imgs[1].id,
        descA: imgs[0].desc,
        descB: imgs[1].desc,
        dim,
        ratioThreshold: 0.8,
        crossCheck: true,
      }),
    )

    // After validation opens the gate, 5 concurrent pairs arrive at once on Worker 0,
    // including duplicate resends of img-2 before its upload finishes.
    const burst = Promise.all([
      matchDescriptorsGpu({
        runId: 'r-burst',
        idA: imgs[0].id,
        idB: imgs[2].id,
        descA: null,
        descB: imgs[2].desc,
        dim,
        ratioThreshold: 0.8,
        crossCheck: true,
      }),
      matchDescriptorsGpu({
        runId: 'r-burst',
        idA: imgs[0].id,
        idB: imgs[3].id,
        descA: null,
        descB: imgs[3].desc,
        dim,
        ratioThreshold: 0.8,
        crossCheck: true,
      }),
      matchDescriptorsGpu({
        runId: 'r-burst',
        idA: imgs[1].id,
        idB: imgs[2].id,
        descA: null,
        descB: imgs[2].desc,
        dim,
        ratioThreshold: 0.8,
        crossCheck: true,
      }),
      matchDescriptorsGpu({
        runId: 'r-burst',
        idA: imgs[0].id,
        idB: imgs[4].id,
        descA: null,
        descB: imgs[4].desc,
        dim,
        ratioThreshold: 0.8,
        crossCheck: true,
      }),
      matchDescriptorsGpu({
        runId: 'r-burst',
        idA: imgs[0].id,
        idB: imgs[5].id,
        descA: null,
        descB: imgs[5].desc,
        dim,
        ratioThreshold: 0.8,
        crossCheck: true,
      }),
    ])
    await pumpUntilDone(burst)

    const s = fakeDevice.stats()
    // Peak live staging never exceeds one 4 MiB upload chunk plus small per-pair uniforms.
    expect(s.peakStaging).toBeLessThanOrEqual(GPU_UPLOAD_CHUNK_BYTES + 16 * 1024)
    const runStats = endGpuMatchRun({ runId: 'r-burst' })
    // Each of the 6 images was uploaded once, even though two concurrent calls carried img-2.
    expect(runStats.uploads).toBe(6)
  })

  it('pipelines cached pairs onto the GPU queue without waiting on onSubmittedWorkDone', async () => {
    await beginGpuMatchRun({ runId: 'r-pipe', cacheBudgetBytes: 128 * 2 ** 20 })
    const dim = 128
    const small = new Uint8Array(64 * dim)
    await pumpUntilDone(
      matchDescriptorsGpu({
        runId: 'r-pipe',
        idA: 'a',
        idB: 'b',
        descA: small,
        descB: small,
        dim,
        ratioThreshold: 0.8,
        crossCheck: true,
      }),
    )
    const waitsBefore = fakeDevice.stats().waitCalls

    // Three cached calls fired together must all enqueue on the GPU before the GPU ticks.
    const p1 = matchDescriptorsGpu({
      runId: 'r-pipe',
      idA: 'a',
      idB: 'b',
      descA: null,
      descB: null,
      dim,
      ratioThreshold: 0.8,
      crossCheck: true,
    })
    const p2 = matchDescriptorsGpu({
      runId: 'r-pipe',
      idA: 'b',
      idB: 'a',
      descA: null,
      descB: null,
      dim,
      ratioThreshold: 0.8,
      crossCheck: true,
    })
    const p3 = matchDescriptorsGpu({
      runId: 'r-pipe',
      idA: 'a',
      idB: 'b',
      descA: null,
      descB: null,
      dim,
      ratioThreshold: 0.8,
      crossCheck: false,
    })
    expect(fakeDevice.stats().inQueue).toBe(3)
    expect(fakeDevice.stats().waitCalls).toBe(waitsBefore)
    fakeDevice.stepGpu()
    await Promise.all([p1, p2, p3])
    endGpuMatchRun({ runId: 'r-pipe' })
  })

  // The WGSL itself runs in scripts/bench/checks/gpu-match-check.mjs; these hold which
  // kernel a pair takes and what it uploads.
  describe('with packed integer dot products', () => {
    const dim = 128
    const n = 100
    const u8 = () => new Uint8Array(n * dim).fill(3)
    const f32 = () => new Float32Array(n * dim).fill(3 / 512)
    const pair = (runId, idA, descA, idB, descB) =>
      pumpUntilDone(matchDescriptorsGpu({ runId, idA, idB, descA, descB, dim, ratioThreshold: 0.8, crossCheck: true }))
    let passes
    const begin = async (runId, features = ['packed_4x8_integer_dot_product']) => {
      vi.stubGlobal('navigator', { gpu: { wgslLanguageFeatures: new Set(features) } })
      passes = []
      fakeDevice.createShaderModule = ({ code }) => ({ bytes: code.includes('dot4U8Packed') })
      fakeDevice.createComputePipeline = ({ compute }) => ({
        name: compute.entryPoint + (compute.module.bytes ? ' bytes' : ''),
        getBindGroupLayout: () => ({}),
      })
      const encoder = fakeDevice.createCommandEncoder
      fakeDevice.createCommandEncoder = () => {
        const enc = encoder()
        const begin = enc.beginComputePass
        enc.beginComputePass = () => ({ ...begin(), setPipeline: (p) => passes.push(p.name) })
        return enc
      }
      return beginGpuMatchRun({ runId, cacheBudgetBytes: 128 * 2 ** 20 })
    }
    afterEach(() => vi.unstubAllGlobals())

    it('uploads stored bytes as they are and matches them on the byte kernel', async () => {
      expect((await begin('r-u8')).bytesDirect).toBe(true)
      await pair('r-u8', 'a', u8(), 'b', u8())
      expect(passes).toEqual(['nn2Tile bytes', 'colReduce'])
      expect(endGpuMatchRun({ runId: 'r-u8' }).uploadBytes).toBe(2 * n * (dim + 4))
    })

    it('widens the bytes of a mixed pair on the GPU, once per image', async () => {
      await begin('r-mix')
      await pair('r-mix', 'a', u8(), 'f', f32())
      await pair('r-mix', 'f', null, 'a', null)
      expect(passes).toEqual(['widen', 'nn2Tile', 'colReduce', 'nn2Tile', 'colReduce'])
      const s = endGpuMatchRun({ runId: 'r-mix' })
      expect(s.uploads).toBe(2)
      expect(s.peakBytes).toBe(n * (dim + 4) + n * (dim + 1) * 4 + n * dim * 4)
    })

    it('matches on floats in a browser without them, or one that refuses the shader', async () => {
      expect((await begin('r-old', [])).bytesDirect).toBe(false)
      await pair('r-old', 'a', u8(), 'b', u8())
      expect(passes).toEqual(['nn2Tile', 'colReduce'])
      endGpuMatchRun({ runId: 'r-old' })

      fakeDevice = createFakeDevice()
      const verdicts = [null, { message: 'unknown function' }]
      fakeDevice.popErrorScope = async () => verdicts.shift() ?? null
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const init = await begin('r-refused')
      expect(init).toMatchObject({ ok: true, bytesDirect: false })
      expect(warn).toHaveBeenCalledOnce()
      warn.mockRestore()
      await pair('r-refused', 'a', u8(), 'b', u8())
      expect(passes).toEqual(['nn2Tile', 'colReduce'])
      endGpuMatchRun({ runId: 'r-refused' })
    })
  })

  it('reports a cache miss without uploading the other side prematurely', async () => {
    await beginGpuMatchRun({ runId: 'r-miss', cacheBudgetBytes: 128 * 2 ** 20 })
    const dim = 128
    const descA = new Uint8Array(100 * dim)
    const res = await matchDescriptorsGpu({
      runId: 'r-miss',
      idA: 'new-a',
      idB: 'evicted-b',
      descA,
      descB: null,
      dim,
      ratioThreshold: 0.8,
      crossCheck: true,
    })
    expect(res).toEqual({ needs: ['evicted-b'] })
    const stats = endGpuMatchRun({ runId: 'r-miss' })
    expect(stats.uploads).toBe(0)
    expect(stats.misses).toBe(1)
  })
})
