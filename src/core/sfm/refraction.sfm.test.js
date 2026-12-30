// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, it, expect } from 'vitest'
import initRecon from '../../wasm/reconstruction/reconstruction.js'
import { aerialBlock } from './syntheticScene.testutil.js'
import { reconstruct } from './sfm.js'
import { cameraCenter } from './geometry.js'
import { fitSimilarity, applySimilarity } from '../products/georef.js'
import { refractionK } from './refraction.js'

beforeAll(async () => {
  const wasmUrl = new URL('../../wasm/reconstruction/reconstruction_bg.wasm', import.meta.url)
  await initRecon({ module_or_path: await readFile(fileURLToPath(wasmUrl)) })
})

// End to end: an oblique block photographed through the standard atmosphere. The scene's
// unit is taken as 100 m, so the cameras fly 6 km over ground within ±500 m of the datum,
// each looking 35° off the nadir, the strips in turn forward and back; every keypoint and
// GCP mark is bent by the K of its own point, the lens is known and held. The same scene
// without the bend (same noise, same points) is solved as the reference: with the survey
// frame given, Sparse Model removes the refraction per photo and lands on it; without, the
// bend stays in the block.
describe('atmospheric refraction in Sparse Model', () => {
  const M = 100
  const scene = (refraction) =>
    aerialBlock({
      seed: 21,
      rows: 4,
      cols: 6,
      nPoints: 1500,
      gcps: 8,
      calibrated: true,
      dist: { k1: 0, k2: 0 },
      noisePx: 0.02,
      tiltDeg: 35,
      refraction,
    })
  const clean = scene(null),
    bent = scene({ metresPerUnit: M })
  const run = (sc, refractionFrame) =>
    reconstruct(
      {
        images: sc.images,
        pairs: sc.pairs,
        gcps: sc.gcps,
        refractionFrame,
        settings: { secondaryModels: false, refineIntrinsics: 'none' },
      },
      { onLog: () => {} },
    )
  // RMS distance of a solve's camera centres from the reference solve's, after the best
  // similarity: the shape the refraction gives the block, however it is placed.
  const centreRms = (out, ref) => {
    const refBy = new Map(ref.cameras.map((c) => [c.uuid, cameraCenter(c)]))
    const pairs = out.cameras
      .filter((c) => refBy.has(c.uuid))
      .map((c) => ({ src: cameraCenter(c), dst: refBy.get(c.uuid), weight: 1 }))
    const sim = fitSimilarity(pairs)
    const r2 = pairs.map((p) => {
      const q = applySimilarity(sim, p.src)
      return (q[0] - p.dst[0]) ** 2 + (q[1] - p.dst[1]) ** 2 + (q[2] - p.dst[2]) ** 2
    })
    return Math.sqrt(r2.reduce((a, b) => a + b, 0) / r2.length)
  }

  it('removes it photo by photo, and the block takes the shape it has without it', async () => {
    const reference = await run(clean, null)
    const off = await run(bent, null)
    const on = await run(bent, { earthRadius: 6.371e6 / M, metresPerUnit: M })
    for (const out of [reference, off, on]) expect(out.status).toBe('done')
    expect(on.cameras.length).toBe(reference.cameras.length)
    // Every placed photo got a warp, with the K of about 6 km over the ground it sees.
    const rows = on.summary.refraction
    expect(rows.length).toBe(on.cameras.length)
    for (const r of rows) {
      expect(r.k).toBeGreaterThan(refractionK(5500, 300))
      expect(r.k).toBeLessThan(refractionK(6500, -300))
    }
    expect(off.summary.refraction).toEqual([])
    expect(centreRms(on, reference)).toBeLessThan(centreRms(off, reference) / 3)
  }, 300_000)
})
