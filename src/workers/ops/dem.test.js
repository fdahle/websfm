// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, vi } from 'vitest'
import { makeDemOps } from './dem.js'
import { sharedArray, isSharedArray } from '../../core/bigArray.js'

// The preview is a canvas encode (OffscreenCanvas), which Node lacks.
vi.mock('../rasterPreview.js', () => ({ rasterToPng: async () => new Blob(['png']) }))

// Call the ops as compute.worker.js does: it reads `{ result }` from every op's answer.
function workerOps() {
  const ops = makeDemOps()
  return Object.fromEntries(
    Object.entries(ops).map(([name, op]) => [
      name,
      async (...args) => {
        const answer = await op(...args)
        expect(answer, `${name} must answer { result }`).toHaveProperty('result')
        return answer.result
      },
    ]),
  )
}

// A DEM past one plane (more than 4,096 cells a side), so it is built in blocks of 2,048:
// rolling terrain over a long strip, at a chosen cell size.
const n = 60_000
function terrain() {
  let seed = 11
  const random = () => {
    seed = (1664525 * seed + 1013904223) >>> 0
    return seed / 4294967296
  }
  const pos = new Float64Array(3 * n)
  for (let i = 0; i < n; i++) {
    const x = random() * 100,
      y = random() * 6
    pos[3 * i] = x
    pos[3 * i + 1] = y
    pos[3 * i + 2] = 20 + 3 * Math.sin(x / 7) + Math.cos(y) + 0.1 * random()
  }
  return pos
}
const frame = { origin: [0, 0, 0], east: [1, 0, 0], north: [0, 1, 0], up: [0, 0, 1], crs: 'local', unit: 'model' }
const input = (pos, settings) => ({
  points: { pos, count: n },
  cameras: [],
  frame,
  settings: { gsd: 0.02, extent: 'all', aggregate: 'median', fillRadius: 2, memBudgetBytes: 2 ** 31, ...settings },
})
const emit = () => {}

describe('a DEM in blocks on several workers', () => {
  it('gives the record and the GeoTIFF one worker gives', async () => {
    const ops = workerOps()
    const one = await ops.generateDem([input(terrain(), { demShares: 1 })], { emit })
    expect(one.split).toBeUndefined()
    expect(one.fullWidth).toBeGreaterThan(4096)

    // Split: the points in shared memory, the blocks built elsewhere and added back in
    // another order than they were made.
    const pos = sharedArray(Float64Array, 3 * n, { minBytes: 0 })
    expect(isSharedArray(pos)).toBe(true)
    pos.set(terrain())
    const logs = []
    const first = await ops.generateDem([input(pos, { demShares: 2 })], {
      emit: (ev, a) => ev === 'log' && logs.push(a[0]),
    })
    expect(first.split).toMatchObject({ nBlocks: 3, workers: 2 })
    expect(logs).toContain('DEM: 3 blocks of 2048² on 2 workers')
    const { plan, geom, opts, nBlocks } = first.split
    const next = new Int32Array(new SharedArrayBuffer(4))
    const blocks = []
    const took = []
    for (let w = 0; w < 2; w++) {
      const res = await ops.demBlocks([pos, plan, geom, opts, next], {
        emit: (ev, args) => ev === 'block' && blocks.push(args[0]),
      })
      took.push(res.blocks)
    }
    expect(took).toEqual([nBlocks, 0]) // the first took every block before the second asked
    for (const b of blocks.reverse()) await ops.demCogAdd([b])
    const split = await ops.demFinish([], { emit })

    for (const k of ['width', 'height', 'gsd', 'fullWidth', 'fullHeight', 'fullGsd', 'count', 'filled', 'zMin', 'zMax'])
      expect(split[k], k).toBe(one[k])
    expect(split.data).toEqual(one.data)
    expect(split.mask).toEqual(one.mask)
    expect(split.support).toEqual(one.support)
    expect(new Uint8Array(await split.cog.arrayBuffer())).toEqual(new Uint8Array(await one.cog.arrayBuffer()))
  }, 90_000) // ~14 s alone; past 30 s beside the full suite on every core

  it('stays on one worker when its points are not in shared memory', async () => {
    const ops = workerOps()
    const res = await ops.generateDem([input(terrain(), { demShares: 4 })], { emit })
    expect(res.split).toBeUndefined()
    expect(res.cog).toBeInstanceOf(Blob)
  })

  it('takes no more workers than the memory budget holds', async () => {
    const ops = workerOps()
    const pos = sharedArray(Float64Array, 3 * n, { minBytes: 0 })
    pos.set(terrain())
    // Room beside the points for one window's working memory only.
    const res = await ops.generateDem([input(pos, { demShares: 4, memBudgetBytes: 3 * n * 8 + 160 * 2 ** 20 })], {
      emit,
    })
    expect(res.split).toBeUndefined()
    expect(res.cog).toBeInstanceOf(Blob)
  })
})
