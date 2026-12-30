// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Throughput of the WebGPU matcher under the app's load shape, in a worker like the app
// (scripts/bench/checks/gpu-match-speed.mjs):
// many small subset-gate calls and fewer full 10,000 × 10,000 calls, `concurrency` in flight.
const worker = new Worker(new URL('./gpuMatchSpeedWorker.js', import.meta.url), { type: 'module' })
let seq = 0
const pending = new Map()
worker.onmessage = (e) => {
  const { id, result, error } = e.data
  const p = pending.get(id)
  pending.delete(id)
  error ? p.reject(new Error(error)) : p.resolve(result)
}
window.run = (opts) =>
  new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    worker.postMessage({ id, opts })
  })
window.checkReady = true
