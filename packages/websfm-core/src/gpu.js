// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The package's entry websfm-core/gpu: matching with WebGPU, many times faster than on the
// CPU and with the same result.
import { beginGpuMatchRun, endGpuMatchRun, matchDescriptorsGpu } from '../../../src/workers/gpu/matchGpu.js'
import { matchDescriptors } from '../../../src/core/features/bruteforce.js'
import { compareMatchSets } from '../../../src/core/features/nnSelect.js'
import { matchWith } from './match.js'

// A check of the GPU's first answer counts only with enough matches to judge by.
const MIN_TO_JUDGE = 20

let runs = 0

/**
 * A matcher on the GPU, or null where there is none (Node, a browser without WebGPU). One at
 * a time per worker. Its first full match is checked against the CPU's; if they disagree, or
 * the GPU fails, the CPU does the rest.
 */
export async function createGpuMatcher({ cacheMB = 1024, onLog = () => {} } = {}) {
  const runId = `websfm-core-${++runs}`
  const started = await beginGpuMatchRun({ runId, cacheBudgetBytes: cacheMB * 2 ** 20 })
  if (!started.ok) {
    onLog({ level: 'warn', message: `Matching on the GPU is not available: ${started.reason}` })
    return null
  }
  const ids = new WeakMap()
  let photos = 0,
    checked = false,
    backend = 'gpu'
  const idOf = (descriptors) => {
    if (!ids.has(descriptors)) ids.set(descriptors, String(++photos))
    return ids.get(descriptors)
  }
  const toCpu = (reason) => {
    if (backend === 'gpu') onLog({ level: 'warn', message: `${reason}; the CPU matches the rest` })
    backend = 'cpu'
  }

  async function search(descA, descB, { dim, ratioThreshold, crossCheck }, kind) {
    const onCpu = () => matchDescriptors(descA, descB, { dim, ratioThreshold, crossCheck })
    if (backend === 'cpu') return onCpu()
    // The samples of quickReject are new arrays each time, so they are not kept on the GPU.
    const [idA, idB] = kind === 'full' ? [idOf(descA), idOf(descB)] : [null, null]
    let found
    try {
      found = await matchDescriptorsGpu({ runId, idA, idB, descA, descB, dim, ratioThreshold, crossCheck })
    } catch (err) {
      toCpu(`Matching on the GPU failed: ${err.message}`)
      return onCpu()
    }
    if (checked || kind !== 'full') return found
    const reference = await onCpu()
    const verdict = compareMatchSets(reference.matches, found.matches)
    if (Math.max(verdict.nCpu, verdict.nGpu) < MIN_TO_JUDGE) return reference
    checked = true
    if (verdict.pass) return found
    toCpu(`The GPU found ${verdict.nGpu} matches where the CPU found ${verdict.nCpu}`)
    return reference
  }

  return {
    adapter: started.adapter,
    get backend() {
      return backend
    },
    match: (a, b, options) => matchWith(search, a, b, options),
    /** Frees the GPU's memory. */
    close: () => void endGpuMatchRun({ runId }),
  }
}
