// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Stage A over the worker pool (stores/reconstruction/depthRun.js). On the CPU path each
// depth map is one single-threaded WASM PatchMatch, so a run spreads its images over
// the pool's workers, each with its share of the memory budget. On the GPU one worker
// feeds the device, which is the bottleneck there.

import { upperMedian } from '../stats.js'
/**
 * How many workers to split `n` depth maps over: at most `poolSize`, at least
 * `minPerWorker` maps each (a worker re-decodes the source photos its neighbours'
 * chunks also use), and no more than `budget` holds when each worker peaks at
 * `perWorkerBytes`.
 */
export function depthWorkerCount({ n, poolSize, budget, perWorkerBytes, minPerWorker = 4 }) {
  const byWork = Math.floor(n / minPerWorker)
  const byMemory = perWorkerBytes > 0 ? Math.floor(budget / perWorkerBytes) : poolSize
  return Math.max(1, Math.min(poolSize, byWork, byMemory))
}

/**
 * How the cross-view depth filter splits `n` maps (core/dense/geomFilter.js): each worker
 * judges one reference at a time, holding its depth and cost (8 B/px), its mask (1 B/px)
 * and, as a rule, all of its `views` candidate depth planes (4 B/px each). Where even one
 * worker cannot hold that within `budget`, a worker takes the candidates one at a time
 * (`byView`: one plane in flight, one cached, 3 B/px of counts). `planeBytes` is the largest
 * map's depth plane; the 1.25 leaves room for the cache and the reads. At most `poolSize`
 * workers, at least `mapsPerWorker` maps each.
 * → { workers, byView, perWorker }
 */
export function filterSplit({ n, views, planeBytes, budget, poolSize, mapsPerWorker = 16 }) {
  const resident = Math.max(1, (Math.max(0, views) + 2.25) * planeBytes * 1.25)
  const byView = resident > budget
  const perWorker = byView ? Math.max(1, 5 * planeBytes * 1.25) : resident
  const workers = Math.max(1, Math.min(poolSize, Math.floor(n / mapsPerWorker), Math.floor(budget / perWorker)))
  return { workers, byView, perWorker }
}

/**
 * `n` indices in `parts` contiguous chunks of near-equal size. Contiguous, because
 * neighbouring captures share source views, so each worker decodes fewer photos.
 */
export function contiguousChunks(n, parts) {
  return Array.from({ length: parts }, (_, w) => {
    const a = Math.floor((w * n) / parts),
      b = Math.floor(((w + 1) * n) / parts)
    return Array.from({ length: b - a }, (_, k) => a + k)
  })
}

// The upper median, or null for no values.
const median = (vals) => (vals.length ? upperMedian(vals) : null)

/**
 * One Stage A summary from the workers' results (`{ summary, perImage }` each), as a
 * single worker would have reported it: counts summed, medians over every image,
 * the wall time of the whole run, and the peak memory of all workers together.
 */
export function mergeDepthSummaries(parts, { totalMs, nImages }) {
  const per = parts.flatMap((p) => p.perImage ?? [])
  const sums = (key) => parts.reduce((s, p) => s + (p.summary?.[key] ?? 0), 0)
  const fallbacks = sums('gpuFallbacks')
  const startedOnGpu = parts.some((p) => p.summary?.backend?.startsWith('gpu'))
  return {
    ...parts[0].summary,
    nMaps: sums('nMaps'),
    nImages,
    backend: startedOnGpu ? (fallbacks ? 'gpu→wasm' : 'gpu') : 'wasm',
    gpuFallbacks: fallbacks,
    workers: parts.length,
    medianMsPerImage: median(per.map((p) => p.ms)),
    totalMs,
    medianCoveragePct: median(per.map((p) => p.coveragePct)),
    medianCostMedian: median(per.map((p) => p.costMedian)),
    projectedPeakBytes: sums('projectedPeakBytes'),
    budgetBytes: sums('budgetBytes'),
  }
}
