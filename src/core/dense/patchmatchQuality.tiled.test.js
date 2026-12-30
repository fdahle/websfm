// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { beforeAll, describe, expect, it } from 'vitest'
import { PATCHMATCH_CASES, caseFailures } from '../../../tests/bench/patchmatchCases.js'
import { loadRustKernel, runTiled } from '../../../tests/bench/patchmatchRust.js'

// The PatchMatch quality cases with the finest level cut into six tiles, for the cases
// without a second pass (tests/bench/patchmatchRust.js ▸ runTiled says what tiling does).
// The bounds are the untiled ones: tiling must not cost the search its quality, seams
// included. The planar prior and the geometric pass: patchmatchQuality.tiledPasses.test.js.
beforeAll(loadRustKernel)

const PASSES = new Set(['prior', 'geom'])

// Up to 19 s a case alone, on one thread; a full local run, every core busy, took one
// past the 30 s default.
describe('PatchMatch quality on synthetic scenes, tiled (Rust kernel)', { timeout: 90_000 }, () => {
  for (const c of PATCHMATCH_CASES.filter((x) => !PASSES.has(x.id))) {
    it(c.label, async () => {
      const { score, logs } = await runTiled(c, 64, 16)
      expect(caseFailures(c, score)).toEqual([])
      expect(logs.some((m) => /160×120 in 6 tiles/.test(m))).toBe(true)
    })
  }
})
