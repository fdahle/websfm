import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import initRecon from '../../wasm/reconstruction/reconstruction.js'
import { computeDepthMap } from '../sfm/reconstruction.js'
import { depthMapForImage } from './mvs.js'
import { packSparseForDense } from './sparseInput.js'
import { DENSE_TUNING } from '../tuning.js'
import { PATCHMATCH_CASES, runPatchmatchCase, caseFailures, planeScene } from '../../../tests/bench/patchmatchCases.js'

// The Rust PatchMatch kernel (mvs.rs) against the truth on the synthetic cases the WebGPU
// kernel is held to as well (tests/bench/patchmatchCases.js; the GPU side runs in the
// nightly browser suite, tests/browser/gpu-depth.spec.js). A change to the search that
// loses quality fails here; the same bounds catch it in the other kernel. PM_PRINT=1
// prints each case's scores, for setting the bounds.
beforeAll(async () => {
  const wasmUrl = new URL('../../wasm/reconstruction/reconstruction_bg.wasm', import.meta.url)
  await initRecon({ module_or_path: await readFile(fileURLToPath(wasmUrl)) })
})

describe('PatchMatch quality on synthetic scenes (Rust kernel)', () => {
  for (const c of PATCHMATCH_CASES) {
    it(c.label, async () => {
      const { score, check } = await runPatchmatchCase(c, computeDepthMap)
      if (process.env.PM_PRINT)
        process.stderr.write(`${c.id} ${JSON.stringify(score)} check ${JSON.stringify(check)}\n`)
      expect(caseFailures(c, score)).toEqual([])
      // The run's handed-on cost is the Rust cost of its own final planes.
      expect(check.rms).toBeLessThan(1e-4)
    })
  }
})

// The same cases with the finest level cut into six tiles (depthTiles.js), each its own
// small reference image with its sources cropped to what can match it, seeded from the
// whole coarser level, the planar prior drawn from the whole map's support. The bounds are
// the untiled ones: tiling must not cost the search its quality, seams included. A tile
// must be wider than a textureless area it cuts (the strip here is 36 px; at 48 px tiles
// the prior pass loses it), which the 4,096 px tiles of a real run are.
describe('PatchMatch quality on synthetic scenes, tiled (Rust kernel)', () => {
  const run = async (c, tilePx, tileOverlap) => {
    const logs = []
    const { score } = await runPatchmatchCase(
      { ...c, settings: { ...c.settings, tilePx, tileOverlap } },
      computeDepthMap,
      { onLog: (m) => logs.push(m) },
    )
    if (process.env.PM_PRINT) process.stderr.write(`tiled ${tilePx} ${c.id} ${JSON.stringify(score)}\n`)
    return { score, logs }
  }
  for (const c of PATCHMATCH_CASES) {
    it(c.label, async () => {
      const { score, logs } = await run(c, 64, 16)
      expect(caseFailures(c, score)).toEqual([])
      expect(logs.some((m) => /160×120 in 6 tiles/.test(m))).toBe(true)
    })
  }
  it('two tiled levels, each seeded from the one above', async () => {
    const c = PATCHMATCH_CASES.find((x) => x.id === 'acmh')
    const { score, logs } = await run(c, 48, 12)
    expect(caseFailures(c, score)).toEqual([])
    expect(logs.some((m) => /80×60 in 4 tiles/.test(m))).toBe(true)
    expect(logs.some((m) => /160×120 in 12 tiles/.test(m))).toBe(true)
  })
})

// The run-time GPU check's verdict (depthMapForImage hooks.validate → dm.gpuCheck), on a
// stand-in GPU kernel: the Rust one with its handed-on cost changed. Hardware rounding
// leaves the median difference near 1e-5–1e-4; a kernel that computes something else
// moves it by far more, and the run then moves to the CPU (workers/ops/dense.js).
describe('the GPU check verdict', () => {
  const verdict = async (perturb) => {
    const s = planeScene()
    const kernel = async (...args) => {
      const dm = await computeDepthMap(...args)
      if (dm) dm.cost = dm.cost.map((c, i) => c + perturb(i))
      return dm
    }
    const dm = await depthMapForImage(
      s.ref,
      s.sources,
      packSparseForDense(s.points).pos,
      { coarseLong: 1000 },
      kernel,
      {
        validate: true,
      },
    )
    return dm.gpuCheck
  }

  it('passes a kernel within hardware rounding', async () => {
    // Most pixels a few 1e-6 off, one in fifty far off (low-texture pixels on a sampler).
    const g = await verdict((i) => (i % 50 === 0 ? 0.05 : (i % 7) * 1e-6))
    expect(g.ok).toBe(true)
    expect(g.median).toBeLessThan(DENSE_TUNING.gpuCheckWarn)
    expect(g.rms).toBeGreaterThan(5e-3) // the old RMS check would have failed it
  })

  it('fails a kernel whose cost is off everywhere', async () => {
    const g = await verdict(() => 2e-2)
    expect(g.ok).toBe(false)
  })
})
