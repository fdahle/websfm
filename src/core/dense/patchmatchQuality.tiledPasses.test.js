// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { beforeAll, describe, expect, it } from 'vitest'
import { PATCHMATCH_CASES, caseFailures } from '../../../tests/bench/patchmatchCases.js'
import { loadRustKernel, runTiled } from '../../../tests/bench/patchmatchRust.js'

// The tiled PatchMatch quality cases with a second pass (the planar prior, the geometric
// pass), and two tiled levels; the rest are in patchmatchQuality.tiled.test.js. The bounds
// are the untiled ones.
beforeAll(loadRustKernel)

const PASSES = new Set(['prior', 'geom'])

// Up to 19 s a case alone, on one thread; a full local run, every core busy, took one
// past the 30 s default.
describe('PatchMatch quality on synthetic scenes, tiled, with a second pass (Rust kernel)', { timeout: 90_000 }, () => {
  for (const c of PATCHMATCH_CASES.filter((x) => PASSES.has(x.id))) {
    it(c.label, async () => {
      const { score, logs } = await runTiled(c, 64, 16)
      expect(caseFailures(c, score)).toEqual([])
      expect(logs.some((m) => /160×120 in 6 tiles/.test(m))).toBe(true)
    })
  }
  it('two tiled levels, each seeded from the one above', async () => {
    const c = PATCHMATCH_CASES.find((x) => x.id === 'acmh')
    const { score, logs } = await runTiled(c, 48, 12)
    expect(caseFailures(c, score)).toEqual([])
    expect(logs.some((m) => /80×60 in 4 tiles/.test(m))).toBe(true)
    expect(logs.some((m) => /160×120 in 12 tiles/.test(m))).toBe(true)
  })
})
