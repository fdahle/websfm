// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { beginGpuMatchRun, matchDescriptorsGpu, endGpuMatchRun } from '/src/workers/gpu/matchGpu.js'
import { ensureDevice } from '/src/workers/gpu/device.js'
let s = 12345
const rnd = () => {
  s = (s * 1664525 + 1013904223) >>> 0
  return s / 2 ** 32
}
const desc = (n, dim, kind) => {
  if (kind === 'u8') return Uint8Array.from({ length: n * dim }, () => Math.floor(rnd() * rnd() * 256))
  const d = new Float32Array(n * dim)
  for (let i = 0; i < d.length; i++) d[i] = rnd()
  return d
}
async function run({
  images = 24,
  full = 10000,
  gate = 800,
  gateCalls = 400,
  fullCalls = 120,
  concurrency = 8,
  kind = 'u8',
}) {
  const st = await ensureDevice()
  const info = st?.info ?? {}
  const dim = 128
  const b = await beginGpuMatchRun({ runId: 'speed', cacheBudgetBytes: 1024 * 2 ** 20 })
  if (!b.ok) return { error: b.reason }
  const F = Array.from({ length: images }, () => desc(full, dim, kind))
  const G = Array.from({ length: images }, () => desc(gate, dim, kind))
  // Warm the cache: every image uploaded once (the app uploads once per run too).
  for (let i = 0; i < images; i++) {
    await matchDescriptorsGpu({
      runId: 'speed',
      idA: `f${i}`,
      idB: `f${(i + 1) % images}`,
      descA: F[i],
      descB: F[(i + 1) % images],
      dim,
      ratioThreshold: 0.8,
      crossCheck: true,
    })
    await matchDescriptorsGpu({
      runId: 'speed',
      idA: `g${i}`,
      idB: `g${(i + 1) % images}`,
      descA: G[i],
      descB: G[(i + 1) % images],
      dim,
      ratioThreshold: 0.8,
      crossCheck: true,
    })
  }
  const jobs = []
  for (let k = 0; k < gateCalls; k++) jobs.push(['g', k % images, (k * 7 + 1) % images])
  for (let k = 0; k < fullCalls; k++)
    jobs.splice(Math.floor((k * jobs.length) / fullCalls), 0, ['f', k % images, (k * 5 + 3) % images])
  let next = 0
  let gpuMs = 0
  const t0 = performance.now()
  const drain = async () => {
    for (;;) {
      const j = jobs[next++]
      if (!j) return
      const [kind, a, bb] = j
      const r = await matchDescriptorsGpu({
        runId: 'speed',
        idA: `${kind}${a}`,
        idB: `${kind}${bb === a ? (a + 1) % images : bb}`,
        descA: null,
        descB: null,
        dim,
        ratioThreshold: 0.8,
        crossCheck: true,
      })
      if (r.needs) throw new Error('cache miss')
      gpuMs += r.gpuMs
    }
  }
  await Promise.all(Array.from({ length: concurrency }, drain))
  const wall = performance.now() - t0
  endGpuMatchRun({ runId: 'speed' })
  return {
    adapter: `${info.vendor ?? '?'} ${info.architecture ?? ''}`,
    kind,
    calls: jobs.length,
    concurrency,
    wallS: +(wall / 1000).toFixed(2),
    callsPerS: +((jobs.length * 1000) / wall).toFixed(1),
    meanGpuMs: +(gpuMs / jobs.length).toFixed(1),
  }
}
self.onmessage = async (e) => {
  const { id, opts } = e.data
  try {
    self.postMessage({ id, result: await run(opts) })
  } catch (err) {
    self.postMessage({ id, error: String(err?.message ?? err) })
  }
}
