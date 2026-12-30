// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// GPU vs WASM brute-force matching on planted descriptors (scripts/bench/checks/gpu-match-check.mjs).
// Each case plants `shared` near-duplicate rows in B and compares the WebGPU matcher's
// matches with the WASM crate's, for float descriptors, stored bytes and a pair of one of
// each: the same pairs at the same distances, bit for bit. They must agree; a pair wider than one 64×64
// tile returning 0 on the GPU is the 2026-10 Vulkan/NVIDIA `acc` zero-init miscompile
// (match.wgsl).
import { beginGpuMatchRun, matchDescriptorsGpu, endGpuMatchRun } from '/src/workers/gpu/matchGpu.js'
import { matchDescriptors } from '/src/core/features/bruteforce.js'
import { descriptorsAsFloat } from '/src/core/features/siftDescriptors.js'
import { ensureDevice } from '/src/workers/gpu/device.js'
let s = 12345
const rnd = () => {
  s = (s * 1664525 + 1013904223) >>> 0
  return s / 2 ** 32
}
function planted(nA, nB, dim, shared) {
  const A = new Float32Array(nA * dim),
    B = new Float32Array(nB * dim)
  for (let i = 0; i < A.length; i++) A[i] = Math.floor(rnd() * 64)
  for (let i = 0; i < B.length; i++) B[i] = Math.floor(rnd() * 64)
  for (let k = 0; k < shared; k++) for (let d = 0; d < dim; d++) B[k * dim + d] = A[k * dim + d] + Math.floor(rnd() * 3)
  return [A, B]
}
// The same as stored uint8 RootSIFT; `full` plants rows of 255, the largest dot product.
function plantedBytes(nA, nB, dim, shared, full) {
  const bytes = (n) => Uint8Array.from({ length: n * dim }, () => Math.floor(rnd() * rnd() * 256))
  const A = bytes(nA)
  const B = bytes(nB)
  for (let k = 0; k < shared * dim; k++) B[k] = Math.min(255, A[k] + Math.floor(rnd() * 6))
  if (full) {
    A.fill(255, 0, 2 * dim)
    B.fill(255, 0, dim)
  }
  return [A, B]
}
const list = (r) => r.matches.map((m) => `${m.ia}:${m.ib}:${m.dist}`).join()
window.check = async () => {
  const st = await ensureDevice()
  const i = st?.info ?? {}
  const out = {
    adapter: st ? `${i.vendor ?? '?'} / ${i.architecture ?? '?'}${st.isFallback ? ' [software]' : ''}` : null,
    limits: st && {
      maxStorage: st.device.limits.maxStorageBufferBindingSize,
      wgStorage: st.device.limits.maxComputeWorkgroupStorageSize,
    },
  }
  const b = await beginGpuMatchRun({ runId: 'p', cacheBudgetBytes: 256 * 2 ** 20 })
  out.begin = b.ok ? `ok, bytes ${b.bytesDirect ? 'direct' : 'widened to floats'}` : b.reason
  const cases = []
  for (const [nA, nB, shared, ids, cross, kind = 'f32'] of [
    [390, 387, 200, false, true],
    [390, 387, 200, true, true],
    [390, 387, 200, false, false],
    [64, 64, 40, false, true],
    [2000, 2000, 1000, true, true],
    [9000, 9000, 3000, true, true],
    [390, 387, 200, false, true, 'u8'],
    [390, 387, 200, false, false, 'u8'],
    [64, 64, 40, false, true, 'u8'],
    [2000, 2000, 1000, true, true, 'u8 at 255'],
    [9000, 9000, 3000, true, true, 'u8'],
    [2001, 1999, 1000, true, true, 'u8 × f32'],
    [1999, 2001, 1000, false, true, 'f32 × u8'],
  ]) {
    const [A, B] =
      kind === 'f32' ? planted(nA, nB, 128, shared) : plantedBytes(nA, nB, 128, shared, kind.endsWith('255'))
    const fA = descriptorsAsFloat(A)
    const fB = descriptorsAsFloat(B)
    const o = { dim: 128, ratioThreshold: 0.8, crossCheck: cross }
    const cpu = await matchDescriptors(fA, fB, o)
    let gpu,
      err = null
    try {
      gpu = await matchDescriptorsGpu({
        runId: 'p',
        idA: ids ? `a${kind}${nA}` : null,
        idB: ids ? `b${kind}${nB}` : null,
        descA: kind.startsWith('f32') ? fA : A,
        descB: kind.endsWith('f32') ? fB : B,
        ...o,
      })
    } catch (e) {
      err = String(e?.message ?? e)
    }
    cases.push({
      nA,
      nB,
      shared,
      ids,
      cross,
      kind,
      cpu: cpu.matches.length,
      gpu: gpu?.matches?.length ?? null,
      err,
      ok: !err && list(gpu) === list(cpu) && gpu.matches.length > 0,
    })
  }
  out.cases = cases
  out.ok = cases.every((c) => c.ok)
  endGpuMatchRun({ runId: 'p' })
  return out
}
window.checkReady = true
