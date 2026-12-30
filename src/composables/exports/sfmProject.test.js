// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Export ▸ Undistorted Images: the .zip's cameras, tie points and photos agree.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const { saved, asked } = vi.hoisted(() => ({ saved: {}, asked: [] }))
vi.mock('../../utils/download.js', () => ({
  downloadBlob: (name, blob) => Object.assign(saved, { name, blob }),
}))
// The photo's pixels are the worker's part: here it halves them and crops a margin.
const GRID = { outScale: 0.5, rect: { x: 6, y: 4 }, width: 488, height: 367 }
vi.mock('../../workers/computeClient.js', () => ({
  undistortImage: async (args) => {
    asked.push(args)
    const { K } = args
    return {
      ...GRID,
      bytes: new Uint8Array(8).buffer,
      K: { fx: K.fx / 2, fy: K.fy / 2, cx: (K.cx + 0.5) / 2 - 0.5 - 6, cy: (K.cy + 0.5) / 2 - 0.5 - 4 },
    }
  },
}))

import { createSfmProjectExports } from './sfmProject.js'
import { projectPoint } from '../../core/sfm/geometry.js'
import { SparsePoints } from '../../core/sfm/sparsePoints.js'
import { parseColmapModelBin, quatToRotation } from '../../core/io/colmapModel.js'
import { unzipStore } from '../../utils/zip.js'

// Three photos straight down from 50 m at 10 m/s, read in 30 ms: 6 px from the first row to the last.
const K = { fx: 1000, fy: 1000, cx: 499.5, cy: 374.5 }
const R = [
  [1, 0, 0],
  [0, -1, 0],
  [0, 0, -1],
]
const cameras = (moving) =>
  new Map(
    [0, 15, 30].map((x, i) => [
      `u${i}`,
      { R, t: [-x, 0, 50], K, ...(moving ? { rs: { v: [10, 0, 0], h: 750, tau: 0.03 } } : {}) },
    ]),
  )
function sparse(moving) {
  const cams = cameras(moving)
  const records = []
  for (let x = -20; x <= 50; x += 5)
    for (let y = -17; y <= 17; y += 4) {
      const z = 0.3 * Math.sin(x) * Math.cos(y)
      const views = [...cams].flatMap(([uuid, cam]) => {
        const { u, v } = projectPoint(cam, x, y, z)
        return u > 0 && v > 0 && u < 999 && v < 749 ? [{ uuid, kpIdx: 0, px: u, py: v }] : []
      })
      if (views.length > 1) records.push({ xyz: [x, y, z], views })
    }
  const at = records.flatMap((r) => r.views)
  const uuids = [...cams.keys()]
  const points = new SparsePoints({
    pos: Float64Array.from(records.flatMap((r) => r.xyz)),
    viewUuids: uuids,
    vcount: Uint32Array.from(records, (r) => r.views.length),
    vcam: Uint32Array.from(at, (v) => uuids.indexOf(v.uuid)),
    vkp: new Uint32Array(at.length),
    vx: Float32Array.from(at, (v) => v.px),
    vy: Float32Array.from(at, (v) => v.py),
  })
  return { cameras: cams, points }
}

async function exported(moving) {
  const cloud = sparse(moving)
  const { doExportUndistorted } = createSfmProjectExports({
    images: ref([...cloud.cameras.keys()].map((uuid) => ({ uuid, name: `${uuid}.jpg`, url: 'blob:x' }))),
    sensors: ref([]),
    sparseCloud: () => cloud,
    projectBase: () => 'flight',
    log: () => {},
  })
  await doExportUndistorted()
  const files = unzipStore(new Uint8Array(await saved.blob.arrayBuffer()))
  const of = (name) => files.find((f) => f.name === name).data
  return parseColmapModelBin(
    Object.fromEntries(['cameras.bin', 'images.bin', 'points3D.bin'].map((n) => [n, of(`sparse/${n}`)])),
  )
}

// The largest distance (px) from an exported observation to where its PINHOLE camera projects its point.
function worst({ cameras, images, points3D }) {
  const by = (list, key) => new Map(list.map((x) => [x[key], x]))
  const [cams, imgs] = [by(cameras, 'cameraId'), by(images, 'imageId')]
  let most = 0,
    count = 0
  for (const p of points3D)
    for (const [id, k] of p.track) {
      const im = imgs.get(id)
      const [fx, fy, cx, cy] = cams.get(im.cameraId).params
      const at = projectPoint({ R: quatToRotation(im.q), t: im.t, K: { fx, fy, cx, cy } }, ...p.xyz)
      const [x, y] = im.points2D[k]
      most = Math.max(most, Math.hypot(at.u - x, at.v - y))
      count++
    }
  return { most, count }
}

describe('Export ▸ Undistorted Images', () => {
  beforeEach(() => void (asked.length = 0))

  it('puts the tie points where the pinhole cameras see them', async () => {
    const { most, count } = worst(await exported(false))
    expect(count).toBeGreaterThan(100)
    expect(most).toBeLessThan(0.001)
    expect(asked[0].rs).toBeNull()
  })

  it('moves them with the photo when it corrects a rolling shutter', async () => {
    const { most, count } = worst(await exported(true))
    expect(count).toBeGreaterThan(100)
    // Off the plane through the ground by 0.3 m of 50: a hundredth of a pixel.
    expect(most).toBeLessThan(0.03)
    expect(asked[0].rs.tau).toBe(0.03)
  })
})

describe('Export ▸ SfM Project in a format with one focal length per camera', () => {
  async function warnings(format, fy) {
    const cloud = sparse(false)
    for (const cam of cloud.cameras.values()) cam.K = { ...K, fy }
    const lines = []
    const { doExportColmap } = createSfmProjectExports({
      images: ref(
        [...cloud.cameras.keys()].map((uuid) => ({ uuid, name: `${uuid}.jpg`, meta: { width: 1000, height: 750 } })),
      ),
      sensors: ref([]),
      sparseCloud: () => cloud,
      projectBase: () => 'flight',
      imagesStore: { readKeypoints: async () => [] },
      saveJson: () => {},
      log: (text, level) => level === 'warn' && lines.push(text),
    })
    await doExportColmap({ format })
    return lines
  }

  it.each(['nvm', 'openmvg'])('%s: says how far a camera with two is off', async (format) => {
    const [line, ...more] = await warnings(format, 1020)
    // 2% of the 375 px from the middle to the edge.
    expect(line).toMatch(/3 cameras .* up to 7\.5 px off/)
    expect(more).toEqual([])
    expect(await warnings(format, 1000.5)).toEqual([])
  })
})
