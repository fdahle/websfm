// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Conservative scheduling estimate, not a measurement of browser peak memory.
// Allow room for the SIFT pyramid/scratch arrays and full-size image decoding.
import { resolveDetectMaxDim } from './detectResolution.js'
import { isLearnedDetector } from './learnedDetectors.js'

// Without a machine budget: a quarter of the reported device memory, at most 1 GB.
// `navigator.deviceMemory` reads at most 8, so this caps every machine at 1 GB in
// total, which ran native-resolution SIFT on South Building one image at a time.
const fallbackBudget = (deviceMemoryGB) => Math.min(1024, deviceMemoryGB > 0 ? deviceMemoryGB * 256 : 512) * 1024 ** 2

// `settings.memBudgetBytes` is the machine compute budget (Settings ▸ Compute, the one
// dense and DEM size themselves to), injected at run() like theirs; the jobs together
// must fit it. Each job runs in its own worker, so they never share wasm memory. Within
// the budget every worker of the pool takes a job: a fixed cap of four (from when the
// budget was at most 1 GB) left half of an 8-worker pool idle, quarry 347 detected in
// 161 s instead of 86 s.
export function detectionConcurrency(images, settings, poolSize, deviceMemoryGB = null) {
  if (isLearnedDetector(settings.detector) || !images.length) return 1
  const budget = settings.memBudgetBytes > 0 ? settings.memBudgetBytes : fallbackBudget(deviceMemoryGB)
  let largest = 1
  for (const image of images) {
    const w = image.meta?.width,
      h = image.meta?.height
    if (!(w > 0 && h > 0)) return 1
    const maxDim = resolveDetectMaxDim(Math.max(w, h), settings).maxDim
    const scale = Math.min(1, maxDim > 0 ? maxDim / Math.max(w, h) : 1)
    largest = Math.max(largest, w * h * (8 + 80 * scale * scale))
  }
  return Math.max(1, Math.min(poolSize, images.length, Math.floor(budget / largest)))
}

// Fiducial detection decodes every scan at full resolution (the native refine
// crops from the bitmap), so its peak is the decoded RGBA plus decode transients —
// ~8 B/px, i.e. ~780 MB for a 97 MP film scan — not the SIFT pyramid. Each scan runs
// in its own worker, and the jobs together must fit the machine compute budget, as SIFT
// batches do: on the 1 GB fallback alone, any scan over ~67 MP ran one at a time
// however much memory the machine had.
export function fiducialDetectionConcurrency(images, poolSize, { memBudgetBytes = 0, deviceMemoryGB = null } = {}) {
  if (!images.length) return 1
  const budget = memBudgetBytes > 0 ? memBudgetBytes : fallbackBudget(deviceMemoryGB)
  let largest = 1
  for (const image of images) {
    const w = image.meta?.width,
      h = image.meta?.height
    if (!(w > 0 && h > 0)) return 1
    largest = Math.max(largest, w * h * 8)
  }
  return Math.max(1, Math.min(poolSize, images.length, Math.floor(budget / largest)))
}
