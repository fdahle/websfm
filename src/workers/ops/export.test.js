// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import init from '../../wasm/lazcodec/lazcodec.js'
import { readLasHeader } from '../../core/io/las.js'
import { makeLazCodec } from './laz.js'
import { makeExportOps } from './export.js'

// One buffer of positions holds two points here, so three are past the wall.
vi.mock('../../core/bufferLimit.js', async (original) => ({ ...(await original()), MAX_FLOAT64_XYZ_POINTS: 2 }))

let ops
beforeAll(async () => {
  const wasm = new URL('../../wasm/lazcodec/lazcodec_bg.wasm', import.meta.url)
  await init({ module_or_path: await readFile(fileURLToPath(wasm)) })
  ops = makeExportOps({ lazCodec: makeLazCodec() })
})

const IDENTITY = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
]
const sim = { scale: 1, R: IDENTITY, t: [500000, 7100000, 800] }
const cloud = () => ({ count: 3, pos: new Float32Array([0, 0, 0, 10, 20, 4, -10, -20, -4]) })

const write = async (format, more = {}) =>
  (await ops.exportCloud([{ cloud: cloud(), format, sim, ...more }], { emit: () => {} })).result.blob

// Past one plane the georeferenced positions are relative to the centre of their box.
describe('a georeferenced cloud past one plane of positions', () => {
  it.each([
    ['copc', {}],
    ['copc', { cell: 0.5 }],
    ['las', {}],
    ['laz', {}],
  ])('is written where it is on the earth: %s %o', async (format, more) => {
    const header = readLasHeader(new Uint8Array(await (await write(format, more)).arrayBuffer()))
    expect(header.bounds.min).toEqual([499990, 7099980, 796])
    expect(header.bounds.max).toEqual([500010, 7100020, 804])
  })
})
