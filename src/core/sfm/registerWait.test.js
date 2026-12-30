// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, beforeAll } from 'vitest'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import initRecon from '../../wasm/reconstruction/reconstruction.js'
import { reconstruct } from './sfm.js'
import { aerialBlock } from './syntheticScene.testutil.js'

beforeAll(async () => {
  const wasmUrl = new URL('../../wasm/reconstruction/reconstruction_bg.wasm', import.meta.url)
  await initRecon({ module_or_path: await readFile(fileURLToPath(wasmUrl)) })
})

const run = async (scene, registerWeakCorrFactor) => {
  const lines = []
  const out = await reconstruct(
    { images: scene.images, pairs: scene.pairs, settings: { ...(scene.settings ?? {}), registerWeakCorrFactor } },
    { onLog: (m) => lines.push(String(m)) },
  )
  return {
    names: out.cameras.map((c) => scene.images.find((im) => im.uuid === c.uuid)?.name).sort(),
    waits: lines.filter((l) => / waits: /.test(l)).length,
  }
}

// Best next view within a registration pass (tuning.js registerWeakCorrFactor): a photo
// with few correspondences waits while stronger photos register in the same pass, and is
// tried again once it is the best one left. It changes the order only: every photo that
// registers without the wait registers with it.
describe('a weakly linked photo waits for stronger ones', () => {
  it('waits on a sparse strip, and the same photos register', async () => {
    const scene = aerialBlock({ seed: 9, rows: 1, cols: 10, nPoints: 300, calibrated: true })
    const waiting = await run(scene, 2)
    const inTurn = await run(scene, 0)
    expect(waiting.waits).toBeGreaterThan(0)
    expect(inTurn.waits).toBe(0)
    expect(waiting.names).toEqual(inTurn.names)
  }, 300_000)
})
