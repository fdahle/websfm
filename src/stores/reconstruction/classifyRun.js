// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import {
  classifyStep as workerClassifyStep,
  POOL_SIZE,
  releaseIdleWorkers,
  throwIfCancelled,
} from '../../workers/computeClient.js'
import { classifyInTiles, tilePointsFor, CLASSIFY_BYTES_PER_POINT } from '../../core/products/classifyTiled.js'
import { bigArrayCaps, isSharedArray, sharedArrays } from '../../core/bigArray.js'
import { DEFAULT_BUDGET_BYTES } from '../../core/dense/memBudget.js'

// Classify Points of a large resident cloud, split over the pool
// (core/products/classifyTiled.js). One worker needs a copy of the cloud and several times
// its size beside it, which a big cloud does not leave room for: a copy past 2 GiB
// cannot be posted, and the tab's buffers together end at 16 GiB (core/bufferLimit.js).

// From here on one worker's arrays would pass this share of the memory budget, or this
// many bytes whatever the budget. The result is the same on both sides of it.
const ONE_WORKER_SHARE = 1 / 4
const ONE_WORKER_BYTES = 2 ** 31

export function splitsClassify(count, settings = {}) {
  const budget = settings.memBudgetBytes > 0 ? settings.memBudgetBytes : DEFAULT_BUDGET_BYTES
  // Without shared memory every worker would need its own copy of the cloud.
  return (
    bigArrayCaps().shared && count * CLASSIFY_BYTES_PER_POINT > Math.min(budget * ONE_WORKER_SHARE, ONE_WORKER_BYTES)
  )
}

// The positions and colours in shared memory: the cloud's own arrays where they are
// (a cloud past 2 GiB, or one read from storage), else one copy, for this run.
function sharedPoints({ count, pos, col }) {
  if (isSharedArray(pos) && (!col || isSharedArray(col))) return { count, pos, col }
  const [p, c] = sharedArrays(
    [
      [pos.constructor, 3 * count],
      [Uint8Array, col ? 3 * count : 0],
    ],
    { minBytes: 0 },
  )
  p.set(pos.subarray(0, 3 * count))
  if (col) c.set(col.subarray(0, 3 * count))
  return { count, pos: p, col: col ? c : null }
}

/**
 * → the classified cloud as a flat cloud, or undefined where one worker does it
 * (`settings.split === false`, a small cloud, no shared memory). It holds the source's own
 * points, colours and normals, not copies: a cloud's arrays are replaced, never written.
 */
export async function classifyOnPool(source, settings, { log, onProgress }) {
  if (settings.split === false || !splitsClassify(source.count, settings)) return undefined
  const t0 = performance.now()
  if (source.attributes?.classification)
    log("Ground filter: replacing the cloud's existing classification", 'warn', 'Products')
  // Fresh workers: idle ones keep their last run's garbage charged to the tab's buffers.
  releaseIdleWorkers()
  const budget = settings.memBudgetBytes > 0 ? settings.memBudgetBytes : DEFAULT_BUDGET_BYTES
  // Plain settings: the frame and the cameras may be reactive, which a post refuses.
  const result = await classifyInTiles(sharedPoints(source), JSON.parse(JSON.stringify(settings)), {
    workers: POOL_SIZE,
    tilePoints: tilePointsFor(budget, POOL_SIZE),
    onLog: (m, l = 'info') => log(m, l, 'Products'),
    onProgress,
    run: (step, input, { onProgress: progress, ...at }) => {
      throwIfCancelled()
      return workerClassifyStep(
        { step, input },
        { ...at, onLog: (m, l, c) => log(m, l, c ?? 'Products'), onProgress: (f) => progress?.(f) },
      )
    },
  })
  releaseIdleWorkers()
  if (!result) throw new Error('no point lies inside the classified extent')
  throwIfCancelled()
  log(
    `Classify points: ${source.count.toLocaleString('en')} points in ${((performance.now() - t0) / 1000).toFixed(1)} s`,
    'info',
    'Products',
  )
  return {
    count: source.count,
    pos: source.pos,
    col: source.col ?? null,
    nrm: source.nrm ?? null,
    attributes: {
      ...source.attributes,
      classification: result.classes,
      heightAboveGround: result.heightAboveGround,
    },
  }
}
