// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { beforeAll, expect, it, vi } from 'vitest'
import initRecon from '../../wasm/reconstruction/reconstruction.js'
import {
  sparsePointMetrics,
  selectedSparseIndices,
  refineSparseSelection,
  anchorSparseModel,
  optimizeCameras,
  LENS_VARIANTS,
  lensBic,
} from './gradualSelection.js'
import { SparsePoints } from './sparsePoints.js'
// GCP anchoring triangulates through the wasm DLT.
beforeAll(async () => {
  const bytes = await readFile(
    fileURLToPath(new URL('../../wasm/reconstruction/reconstruction_bg.wasm', import.meta.url)),
  )
  await initRecon({ module_or_path: bytes })
})
const R = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  K = { fx: 100, fy: 100, cx: 0, cy: 0 }
const cameras = new Map([
  ['a', { R, t: [0, 0, 0], K }],
  ['b', { R, t: [-1, 0, 0], K }],
])
function records() {
  return Array.from({ length: 8 }, (_, i) => ({
    x: i / 10,
    y: 0,
    z: 10,
    views: new Map([
      ['a', i],
      ['b', i],
    ]),
    viewsPx: new Map([
      ['a', [i, i === 7 ? 30 : 0]],
      ['b', [i - 10, 0]],
    ]),
    color: [1, 2, 3],
  }))
}
const points = () => SparsePoints.fromRecords(records())
// Every view of point i as [uuid, kp, px, py].
const viewsOf = (pts, i) => {
  const out = []
  pts.forEachView(i, (u, kp, px, py) => out.push([u, kp, px, py]))
  return out
}
it('computes RMS, track length and maximum camera-ray angle', () => {
  const metrics = sparsePointMetrics(cameras, points())
  expect(metrics.count).toBe(8)
  expect(metrics.error).toBeInstanceOf(Float32Array)
  expect(metrics.error[0]).toBe(0)
  expect(metrics.track[0]).toBe(2)
  expect(metrics.angle[0]).toBeCloseTo(5.71059, 4)
  expect(selectedSparseIndices(metrics, { metric: 'error', threshold: 3 })).toEqual([7])
  expect(selectedSparseIndices(metrics, { metric: 'track', threshold: 3 })).toHaveLength(8)
})
it('leaves a point without stored pixels out of an error selection', () => {
  const pts = SparsePoints.fromRecords([
    ...Array.from({ length: 3 }, (_, i) => ({
      x: i,
      y: 0,
      z: 10,
      views: [
        ['a', i],
        ['b', i],
      ],
    })),
  ])
  const metrics = sparsePointMetrics(cameras, pts)
  expect(Number.isNaN(metrics.error[0])).toBe(true)
  expect(selectedSparseIndices(metrics, { metric: 'error', threshold: 0 })).toEqual([])
  expect(selectedSparseIndices(metrics, { metric: 'angle', threshold: 90 })).toEqual([0, 1, 2])
})
it('preserves tracks/colors, remaps BA observations and keeps the input untouched', async () => {
  const input = points()
  const solver = vi.fn(async (cams, intr, pos) => ({ cameras: cams, pos: pos.slice(), costBefore: 1, costAfter: 0.5 }))
  const result = await refineSparseSelection(cameras, input, { metric: 'error', threshold: 3 }, solver)
  expect(result.points).toHaveLength(7)
  expect(input).toHaveLength(8)
  expect(viewsOf(result.points, 0)).toEqual(viewsOf(input, 0))
  expect(result.points.colorAt(0)).toEqual([1, 2, 3])
  expect(solver.mock.calls[0][3]).toHaveLength(14)
  expect(solver.mock.calls[0][3].at(-1).ptIdx).toBe(6)
})
it('refuses unsupported cameras and solver regressions without mutating the original', async () => {
  const solver = vi.fn(async () => ({ costBefore: 1, costAfter: 3, pos: new Float64Array(0) }))
  await expect(refineSparseSelection(cameras, points(), { metric: 'error', threshold: 3 }, solver)).rejects.toThrow(
    'increased',
  )
  await expect(
    refineSparseSelection(cameras, points(), { metric: 'track', threshold: 3 }, solver),
  ).rejects.toMatchObject({ msg: { key: 'error.selection.sixPoints' } })
})
it('refuses deletion of the only bridge between otherwise supported camera groups', async () => {
  const cams = new Map([...cameras, ['c', cameras.get('a')], ['d', cameras.get('b')]])
  const groupA = records().slice(0, 6)
  const groupB = records()
    .slice(0, 6)
    .map((p) => ({
      ...p,
      views: new Map([
        ['c', 0],
        ['d', 0],
      ]),
      viewsPx: new Map([
        ['c', p.viewsPx.get('a')],
        ['d', p.viewsPx.get('b')],
      ]),
    }))
  const bridge = {
    x: 0,
    y: 0,
    z: 10,
    views: new Map([...cams.keys()].map((id) => [id, 0])),
    viewsPx: new Map([...cams.keys()].map((id) => [id, [999, 999]])),
  }
  const solver = vi.fn()
  await expect(
    refineSparseSelection(
      cams,
      SparsePoints.fromRecords([...groupA, ...groupB, bridge]),
      { metric: 'error', threshold: 3 },
      solver,
    ),
  ).rejects.toMatchObject({ msg: { key: 'error.selection.disconnect' } })
  expect(solver).not.toHaveBeenCalled()
})
it('holds the refinement to GCP anchors and camera priors (survey frame = 2×SfM + offset)', async () => {
  // Three non-collinear cameras (centres (0,0,0), (1,0,0), (0,1,0)); exact marks.
  const cams = new Map([
    ['a', { R, t: [0, 0, 0], K }],
    ['b', { R, t: [-1, 0, 0], K }],
    ['c', { R, t: [0, -1, 0], K }],
  ])
  const proj = (cam, [x, y, z]) => [(100 * (x + cam.t[0])) / (z + cam.t[2]), (100 * (y + cam.t[1])) / (z + cam.t[2])]
  const world = Array.from({ length: 9 }, (_, i) => [i / 10 - 0.4, (i % 3) / 10, 10 + (i % 2)])
  const pts = SparsePoints.fromRecords(
    world.map((w, i) => ({
      x: w[0],
      y: w[1],
      z: w[2],
      color: [1, 2, 3],
      views: new Map([...cams.keys()].map((id) => [id, i])),
      viewsPx: new Map([...cams].map(([id, c]) => [id, i === 8 ? [999, 999] : proj(c, w)])),
    })),
  )
  const toSurvey = ([x, y, z]) => [2 * x + 500, 2 * y + 1000, 2 * z + 50]
  const gcpWorld = [
    [0, 0, 10],
    [1, 0, 12],
    [0, 1, 11],
  ]
  const gcps = gcpWorld.map((w) => {
    const [x, y, z] = toSurvey(w)
    return {
      role: 'control',
      x,
      y,
      z,
      accuracyX: 0.05,
      accuracyY: 0.05,
      accuracyZ: 0.1,
      observations: [...cams].map(([uuid, c]) => {
        const [px, py] = proj(c, w)
        return { uuid, px, py, accuracyX: 1, accuracyY: 1 }
      }),
    }
  })
  const cameraPriors = [...cams].map(([uuid, c]) => {
    const [x, y, z] = toSurvey([-c.t[0], -c.t[1], -c.t[2]])
    return { uuid, x, y, z, accuracyX: 1, accuracyY: 1, accuracyZ: 2 }
  })
  // A constrained solve may raise the residual within the survey allowance.
  const solver = vi.fn(async (c, intr, p) => ({ cameras: c, pos: p.slice(), costBefore: 1, costAfter: 1.2 }))
  const result = await refineSparseSelection(cams, pts, { metric: 'error', threshold: 3 }, solver, {
    gcps,
    cameraPriors,
  })
  const opts = solver.mock.calls[0][4]
  expect(opts.gcpAnchors).toHaveLength(3)
  expect(opts.cameraPriors).toHaveLength(3)
  // Anchor targets land on the GCPs' SfM-frame positions; anchor points are scratch.
  opts.gcpAnchors.forEach((a, i) => a.target.forEach((v, k) => expect(v).toBeCloseTo(gcpWorld[i][k], 6)))
  expect(opts.gcpAnchors[0].ptIdx).toBe(8)
  expect(result.points).toHaveLength(8)
  expect(result.constraints).toMatchObject({ gcpAnchors: 3, cameraPriors: 3 })
  // The same +0.2 px is a regression when nothing constrains the solve.
  await expect(refineSparseSelection(cams, pts, { metric: 'error', threshold: 3 }, solver)).rejects.toThrow('increased')

  // Detected at a quarter of the size, a tie is one detection pixel = 4 native pixels:
  // weight 1/16 against the GCPs and positions, as in the run (tieWeightOf). The GCP
  // marks keep their own accuracy; Optimize cameras weighs ties the same way.
  const withK = vi.fn(async (c, intr, p) => ({
    cameras: c,
    pos: p.slice(),
    costBefore: 1,
    costAfter: 1,
    intrinsics: intr,
  }))
  for (const tool of ['selection', 'optimize']) {
    withK.mockClear()
    const constraints = { gcps, cameraPriors, detectScaleFactor: 4 }
    if (tool === 'selection')
      await refineSparseSelection(cams, pts, { metric: 'error', threshold: 3 }, withK, constraints)
    else await optimizeCameras(cams, pts, { refine: 'f', sensorOfUuid: { a: 0, b: 0, c: 0 } }, withK, constraints)
    const [, , , obs, o] = withK.mock.calls[0]
    const firstAnchor = o.gcpAnchors[0].ptIdx
    const ties = obs.filter((v) => v.ptIdx < firstAnchor),
      marks = obs.filter((v) => v.ptIdx >= firstAnchor)
    expect(ties.length).toBeGreaterThan(0)
    for (const o of ties) expect([o.weightX, o.weightY]).toEqual([1 / 16, 1 / 16])
    expect(marks.length).toBe(9)
    for (const o of marks) expect(o.weightX ?? 1).not.toBe(1 / 16)
  }
})

it('anchorSparseModel holds every camera of a finished model to its control, every point kept', async () => {
  const cams = new Map([
    ['a', { R, t: [0, 0, 0], K }],
    ['b', { R, t: [-1, 0, 0], K }],
    ['c', { R, t: [0, -1, 0], K }],
  ])
  const proj = (cam, [x, y, z]) => [(100 * (x + cam.t[0])) / (z + cam.t[2]), (100 * (y + cam.t[1])) / (z + cam.t[2])]
  const world = Array.from({ length: 9 }, (_, i) => [i / 10 - 0.4, (i % 3) / 10, 10 + (i % 2)])
  const pts = SparsePoints.fromRecords(
    world.map((w, i) => ({
      x: w[0],
      y: w[1],
      z: w[2],
      color: [1, 2, 3],
      views: new Map([...cams.keys()].map((id) => [id, i])),
      viewsPx: new Map([...cams].map(([id, c]) => [id, proj(c, w)])),
    })),
  )
  const cameraPriors = [...cams].map(([uuid, c]) => ({
    uuid,
    x: -c.t[0],
    y: -c.t[1],
    z: -c.t[2],
    accuracyX: 0.05,
    accuracyY: 0.05,
    accuracyZ: 0.1,
  }))
  const solver = vi.fn(async (c, intr, p) => ({ cameras: c, pos: p.slice(), costBefore: 1, costAfter: 1.05 }))
  const result = await anchorSparseModel(cams, pts, solver, { cameraPriors })
  expect(solver.mock.calls[0][4].cameraPriors).toHaveLength(3)
  expect(solver.mock.calls[0][4].refineIntrinsics).toBe('none')
  expect(result.points).toHaveLength(9)
  // Nothing to hold it to: refused, the model unchanged.
  await expect(anchorSparseModel(cams, pts, solver, {})).rejects.toMatchObject({ msg: { key: 'error.model.noAnchor' } })
})

it('optimizeCameras frees focal per sensor, keeps every point and pins the pinhole invariant', async () => {
  const input = points()
  const solver = vi.fn(async (cams, intr, pos) => ({
    cameras: cams,
    pos: pos.slice(),
    costBefore: 2,
    costAfter: 1,
    intrinsics: intr.map((k) => ({ ...k, fx: k.fx * 1.05, fy: k.fy * 1.05, k1: 0.3, k2: 0, k3: 0 })),
  }))
  const result = await optimizeCameras(cameras, input, { refine: 'f', sensorOfUuid: { a: 0, b: 0 } }, solver)
  const opts = solver.mock.calls[0][4]
  expect(opts.refineIntrinsics).toBe('f')
  expect(opts.sensorOfCam).toEqual([0, 0])
  expect(result.points).toHaveLength(8)
  expect(result.cameras.get('a').K).toEqual({ fx: 105, fy: 105, cx: 0, cy: 0 })
  // No radial term reaches the model even if the solver returned one.
  expect(result.cameras.get('a').K.k1).toBeUndefined()
  expect(input.x(0)).toBe(0)
})

it('optimizeCameras refuses a focal runaway and radial refinement', async () => {
  const runaway = vi.fn(async (cams, intr, pos) => ({
    cameras: cams,
    pos: pos.slice(),
    costBefore: 2,
    costAfter: 1,
    intrinsics: intr.map((k) => ({ ...k, fx: k.fx * 2, fy: k.fy * 2 })),
  }))
  await expect(optimizeCameras(cameras, points(), { refine: 'f' }, runaway)).rejects.toThrow('runaway')
  await expect(optimizeCameras(cameras, points(), { refine: 'f,k1' }, runaway)).rejects.toThrow('Unsupported')
})

it('optimizeCameras recovers a 4 % focal error through the real WASM bundle adjustment', async () => {
  const { bundleAdjust } = await import('./reconstruction.js')
  const trueK = { fx: 1000, fy: 1000, cx: 0, cy: 0 }
  const rotY = (a) => [
    [Math.cos(a), 0, Math.sin(a)],
    [0, 1, 0],
    [-Math.sin(a), 0, Math.cos(a)],
  ]
  // Five cameras on an arc looking at a box of points 10 units away.
  const cams = new Map(
    Array.from({ length: 5 }, (_, i) => {
      const a = (i - 2) * 0.12
      const R = rotY(-a)
      const C = [10 * Math.sin(a), 0.3 * i, 10 - 10 * Math.cos(a)]
      const t = R.map((row) => -(row[0] * C[0] + row[1] * C[1] + row[2] * C[2]))
      return [`c${i}`, { R, t, K: { ...trueK, fx: 960, fy: 960 } }]
    }),
  )
  const proj = (cam, [x, y, z]) => {
    const p = cam.R.map((row, k) => row[0] * x + row[1] * y + row[2] * z + cam.t[k])
    return [(trueK.fx * p[0]) / p[2], (trueK.fy * p[1]) / p[2]]
  }
  let seed = 3
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const pts = SparsePoints.fromRecords(
    Array.from({ length: 120 }, () => {
      const w = [rnd() * 6 - 3, rnd() * 4 - 2, 10 + rnd() * 4 - 2]
      return {
        x: w[0],
        y: w[1],
        z: w[2],
        views: new Map([...cams.keys()].map((id) => [id, 0])),
        viewsPx: new Map([...cams].map(([id, c]) => [id, proj(c, w)])),
      }
    }),
  )
  const sensorOfUuid = Object.fromEntries([...cams.keys()].map((id) => [id, 0]))
  const result = await optimizeCameras(cams, pts, { refine: 'f', sensorOfUuid }, bundleAdjust)
  const fx = result.cameras.get('c0').K.fx
  expect(Math.abs(fx / 1000 - 1)).toBeLessThan(0.005)
  expect(result.costAfter).toBeLessThan(result.costBefore)
  // Shared per sensor: one focal for all five.
  for (const c of result.cameras.values()) expect(c.K.fx).toBeCloseTo(fx, 6)
})

it('optimizeCameras solves fisheye cameras in recorded pixels and re-derives their observations', async () => {
  const { bundleAdjust } = await import('./reconstruction.js')
  const { distortPixel, undistortPixel } = await import('./distortion.js')
  const lens = { fisheye: true, k1: 0.03, k2: -0.004, k3: 0, k4: 0 }
  const trueK = { fx: 400, fy: 400, cx: 0, cy: 0 },
    seedK = { ...trueK, fx: 384, fy: 384 }
  const rotY = (a) => [
    [Math.cos(a), 0, Math.sin(a)],
    [0, 1, 0],
    [-Math.sin(a), 0, Math.cos(a)],
  ]
  const cams = new Map(
    Array.from({ length: 5 }, (_, i) => {
      const a = (i - 2) * 0.15
      const R = rotY(-a)
      const C = [10 * Math.sin(a), 0.4 * i, 10 - 10 * Math.cos(a)]
      const t = R.map((row) => -(row[0] * C[0] + row[1] * C[1] + row[2] * C[2]))
      return [`f${i}`, { R, t, K: seedK }]
    }),
  )
  // The lens recorded the true projection; the model holds it undistorted about the
  // seed K (what the reconstruction left behind).
  const recorded = (cam, [x, y, z]) => {
    const p = cam.R.map((row, k) => row[0] * x + row[1] * y + row[2] * z + cam.t[k])
    return distortPixel((trueK.fx * p[0]) / p[2], (trueK.fy * p[1]) / p[2], trueK, lens)
  }
  let seed = 5
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const raw = new Map([...cams.keys()].map((id) => [id, []]))
  const pts = SparsePoints.fromRecords(
    Array.from({ length: 150 }, (_, j) => {
      const w = [rnd() * 20 - 10, rnd() * 14 - 7, 10 + rnd() * 4 - 2] // rays out to ~45°
      const viewsPx = new Map(
        [...cams].map(([id, c]) => {
          const r = recorded(c, w)
          raw.get(id)[j] = r
          const q = undistortPixel(r.x, r.y, seedK, lens)
          return [id, [q.x, q.y]]
        }),
      )
      return { x: w[0], y: w[1], z: w[2], views: new Map([...cams.keys()].map((id) => [id, j])), viewsPx }
    }),
  )
  const ids = [...cams.keys()]
  const result = await optimizeCameras(
    cams,
    pts,
    {
      refine: 'f',
      sensorOfUuid: Object.fromEntries(ids.map((id) => [id, 0])),
      lensOfUuid: Object.fromEntries(ids.map((id) => [id, lens])),
    },
    bundleAdjust,
  )
  const K = result.cameras.get('f0').K
  expect(Math.abs(K.fx / 400 - 1)).toBeLessThan(0.005)
  // Every stored observation is the recorded pixel undistorted about the NEW K.
  let worst = 0
  for (let j = 0; j < result.points.length; j++) {
    result.points.forEachPixel(j, (id, px, py) => {
      const q = undistortPixel(raw.get(id)[j].x, raw.get(id)[j].y, result.cameras.get(id).K, lens)
      worst = Math.max(worst, Math.hypot(q.x - px, q.y - py))
    })
  }
  // The view pixels are Float32 columns (as on disk and in the worker transport):
  // ~1.5 k px here rounds to ~1e-4 px. A wrong K would miss by whole pixels.
  expect(worst).toBeLessThan(2e-4)
})

it('optimizeCameras with the full lens solves a lens the model did not have, and re-derives its view', async () => {
  const { bundleAdjust } = await import('./reconstruction.js')
  const { distortPixel, undistortPixel } = await import('./distortion.js')
  // The photos were taken through this lens; the model was stored as if there were none,
  // with a 3 % wrong focal and a shifted principal point.
  const lens = { k1: -0.08, k2: 0.012, k3: 0, p1: 0.0008, p2: -0.0005 }
  const trueK = { fx: 1000, fy: 1000, cx: 0, cy: 0 },
    seedK = { fx: 970, fy: 970, cx: 6, cy: -4 }
  const rot = (a, b) => {
    const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)]
    // Turn about Y by a, then about X by b.
    return [
      [ca, sa * sb, sa * cb],
      [0, cb, -sb],
      [-sa, ca * sb, ca * cb],
    ]
  }
  // Nine convergent views on a 3 × 3 grid, looking at a box of points 10 units away.
  const cams = new Map()
  for (let i = 0; i < 9; i++) {
    const a = ((i % 3) - 1) * 0.2,
      b = (Math.floor(i / 3) - 1) * 0.2
    const R = rot(-a, b)
    const C = [10 * Math.sin(a), -10 * Math.sin(b), 10 - 10 * Math.cos(a) * Math.cos(b)]
    const t = R.map((row) => -(row[0] * C[0] + row[1] * C[1] + row[2] * C[2]))
    cams.set(`b${i}`, { R, t, K: seedK })
  }
  const recorded = (cam, [x, y, z]) => {
    const p = cam.R.map((row, k) => row[0] * x + row[1] * y + row[2] * z + cam.t[k])
    return distortPixel((trueK.fx * p[0]) / p[2], (trueK.fy * p[1]) / p[2], trueK, lens)
  }
  let seed = 11
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const raw = new Map([...cams.keys()].map((id) => [id, []]))
  const pts = SparsePoints.fromRecords(
    Array.from({ length: 300 }, (_, j) => {
      const w = [rnd() * 14 - 7, rnd() * 10 - 5, 10 + rnd() * 6 - 3]
      const viewsPx = new Map(
        [...cams].map(([id, c]) => {
          const r = recorded(c, w)
          raw.get(id)[j] = r
          return [id, [r.x, r.y]] // no lens in the model: the view is the recorded pixel
        }),
      )
      return { x: w[0], y: w[1], z: w[2], views: new Map([...cams.keys()].map((id) => [id, j])), viewsPx }
    }),
  )
  const ids = [...cams.keys()]
  const sensorOfUuid = Object.fromEntries(ids.map((id) => [id, 0]))
  const result = await optimizeCameras(cams, pts, { refine: 'full', sensorOfUuid, lensOfUuid: {} }, bundleAdjust)
  const K = result.cameras.get('b0').K
  const got = result.lenses.b0
  expect(Math.abs(K.fx / 1000 - 1)).toBeLessThan(0.005)
  expect(got.k1).toBeCloseTo(lens.k1, 2)
  expect(got.p1).toBeCloseTo(lens.p1, 3)
  expect(result.costAfter).toBeLessThan(0.05)
  expect(result.costAfter).toBeLessThan(result.costBefore / 10)
  // Shared per sensor: one lens for all nine.
  for (const id of ids) expect(result.lenses[id]).toEqual(got)
  // The view is the recorded pixel undistorted with the new K and lens.
  let worst = 0
  for (let j = 0; j < result.points.length; j++) {
    result.points.forEachPixel(j, (id, px, py) => {
      const q = undistortPixel(raw.get(id)[j].x, raw.get(id)[j].y, result.cameras.get(id).K, got)
      worst = Math.max(worst, Math.hypot(q.x - px, q.y - py))
    })
  }
  expect(worst).toBeLessThan(5e-4)
  // Focal only, on the same model: the lens it lacks stays in the residual.
  const focal = await optimizeCameras(cams, pts, { refine: 'f', sensorOfUuid }, bundleAdjust)
  expect(focal.lenses).toBeUndefined()
  expect(focal.costAfter).toBeGreaterThan(10 * result.costAfter)
})

it("optimizeCameras with the full lens keeps a film frame's affinity b1, b2", async () => {
  const { bundleAdjust } = await import('./reconstruction.js')
  const { distortPixel, undistortPixel } = await import('./distortion.js')
  // The photos were taken through this lens, with a frame affinity (pixels); the model
  // holds that lens and a 3 % wrong focal, its views undistorted about them.
  const lens = { k1: -0.08, k2: 0.012, k3: 0, p1: 0.0008, p2: -0.0005, b1: 6, b2: -2.5 }
  const trueK = { fx: 1000, fy: 1000, cx: 0, cy: 0 },
    seedK = { fx: 970, fy: 970, cx: 0, cy: 0 }
  const cams = new Map()
  for (let i = 0; i < 9; i++) {
    const a = ((i % 3) - 1) * 0.2,
      b = (Math.floor(i / 3) - 1) * 0.2
    const [ca, sa, cb, sb] = [Math.cos(-a), Math.sin(-a), Math.cos(b), Math.sin(b)]
    const R = [
      [ca, sa * sb, sa * cb],
      [0, cb, -sb],
      [-sa, ca * sb, ca * cb],
    ]
    const C = [10 * Math.sin(a), -10 * Math.sin(b), 10 - 10 * Math.cos(a) * Math.cos(b)]
    cams.set(`f${i}`, { R, t: R.map((row) => -(row[0] * C[0] + row[1] * C[1] + row[2] * C[2])), K: seedK })
  }
  let seed = 5
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const pts = SparsePoints.fromRecords(
    Array.from({ length: 300 }, (_, j) => {
      const w = [rnd() * 14 - 7, rnd() * 10 - 5, 10 + rnd() * 6 - 3]
      const viewsPx = new Map(
        [...cams].map(([id, c]) => {
          const p = c.R.map((row, k) => row[0] * w[0] + row[1] * w[1] + row[2] * w[2] + c.t[k])
          const r = distortPixel((trueK.fx * p[0]) / p[2], (trueK.fy * p[1]) / p[2], trueK, lens)
          const q = undistortPixel(r.x, r.y, seedK, lens)
          return [id, [q.x, q.y]]
        }),
      )
      return { x: w[0], y: w[1], z: w[2], views: new Map([...cams.keys()].map((id) => [id, j])), viewsPx }
    }),
  )
  const ids = [...cams.keys()]
  const result = await optimizeCameras(
    cams,
    pts,
    {
      refine: 'full',
      sensorOfUuid: Object.fromEntries(ids.map((id) => [id, 0])),
      lensOfUuid: Object.fromEntries(ids.map((id) => [id, lens])),
    },
    bundleAdjust,
  )
  const got = result.lenses.f0
  expect(got.b1).toBe(lens.b1)
  expect(got.b2).toBe(lens.b2)
  // With the affinity held, the rest of the lens and the focal come back as they were.
  expect(Math.abs(result.cameras.get('f0').K.fx / 1000 - 1)).toBeLessThan(0.005)
  expect(got.k1).toBeCloseTo(lens.k1, 2)
  expect(result.costAfter).toBeLessThan(0.05)
})

it('optimizeCameras on the focal alone holds a Brown lens and re-derives the views about the new K', async () => {
  const { bundleAdjust } = await import('./reconstruction.js')
  const { distortPixel, undistortPixel } = await import('./distortion.js')
  // The model has the right lens but a 3 % wrong focal; its views were undistorted about it.
  const lens = { k1: -0.1, k2: 0.015, k3: 0, p1: 0.0006, p2: -0.0004 }
  const trueK = { fx: 1000, fy: 1000, cx: 0, cy: 0 },
    seedK = { fx: 970, fy: 970, cx: 0, cy: 0 }
  const cams = new Map()
  for (let i = 0; i < 9; i++) {
    const a = ((i % 3) - 1) * 0.2,
      b = (Math.floor(i / 3) - 1) * 0.2
    const [ca, sa, cb, sb] = [Math.cos(-a), Math.sin(-a), Math.cos(b), Math.sin(b)]
    const R = [
      [ca, sa * sb, sa * cb],
      [0, cb, -sb],
      [-sa, ca * sb, ca * cb],
    ]
    const C = [10 * Math.sin(a), -10 * Math.sin(b), 10 - 10 * Math.cos(a) * Math.cos(b)]
    cams.set(`g${i}`, { R, t: R.map((row) => -(row[0] * C[0] + row[1] * C[1] + row[2] * C[2])), K: seedK })
  }
  let seed = 23
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const raw = new Map([...cams.keys()].map((id) => [id, []]))
  const pts = SparsePoints.fromRecords(
    Array.from({ length: 300 }, (_, j) => {
      const w = [rnd() * 14 - 7, rnd() * 10 - 5, 10 + rnd() * 6 - 3]
      const viewsPx = new Map(
        [...cams].map(([id, c]) => {
          const p = c.R.map((row, k) => row[0] * w[0] + row[1] * w[1] + row[2] * w[2] + c.t[k])
          const r = distortPixel((trueK.fx * p[0]) / p[2], (trueK.fy * p[1]) / p[2], trueK, lens)
          raw.get(id)[j] = r
          const q = undistortPixel(r.x, r.y, seedK, lens)
          return [id, [q.x, q.y]]
        }),
      )
      return { x: w[0], y: w[1], z: w[2], views: new Map([...cams.keys()].map((id) => [id, j])), viewsPx }
    }),
  )
  const ids = [...cams.keys()]
  const result = await optimizeCameras(
    cams,
    pts,
    {
      refine: 'f',
      sensorOfUuid: Object.fromEntries(ids.map((id) => [id, 0])),
      lensOfUuid: Object.fromEntries(ids.map((id) => [id, lens])),
    },
    bundleAdjust,
  )
  expect(result.lenses).toBeUndefined() // the lens is held, not written
  expect(Math.abs(result.cameras.get('g0').K.fx / 1000 - 1)).toBeLessThan(0.002)
  expect(result.costAfter).toBeLessThan(0.05)
  // Each view is the recorded pixel undistorted with the same lens about the new K, as
  // dense undistorts the photo.
  let worst = 0
  for (let j = 0; j < result.points.length; j++) {
    result.points.forEachPixel(j, (id, px, py) => {
      const q = undistortPixel(raw.get(id)[j].x, raw.get(id)[j].y, result.cameras.get(id).K, lens)
      worst = Math.max(worst, Math.hypot(q.x - px, q.y - py))
    })
  }
  expect(worst).toBeLessThan(5e-4)
})

it('optimizeCameras with the full lens takes a view undistorted by two lenses back to the recorded pixels', async () => {
  const { bundleAdjust } = await import('./reconstruction.js')
  const { distortPixel, undistortPixel } = await import('./distortion.js')
  // The photos were taken through this lens; the model was stored as if there were none,
  // with a 3 % wrong focal and a shifted principal point.
  const lens = { k1: -0.08, k2: 0.012, k3: 0, p1: 0.0008, p2: -0.0005 }
  // What the model held: a sensor lens near it, and a radial correction on top.
  const sensorLens = { k1: -0.06, k2: 0, k3: 0, p1: 0.0008, p2: -0.0005 },
    correction = { k1: -0.015, k2: 0.01, k3: 0, p1: 0, p2: 0 }
  const trueK = { fx: 1000, fy: 1000, cx: 0, cy: 0 },
    seedK = { fx: 970, fy: 970, cx: 6, cy: -4 }
  const rot = (a, b) => {
    const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)]
    // Turn about Y by a, then about X by b.
    return [
      [ca, sa * sb, sa * cb],
      [0, cb, -sb],
      [-sa, ca * sb, ca * cb],
    ]
  }
  // Nine convergent views on a 3 × 3 grid, looking at a box of points 10 units away.
  const cams = new Map()
  for (let i = 0; i < 9; i++) {
    const a = ((i % 3) - 1) * 0.2,
      b = (Math.floor(i / 3) - 1) * 0.2
    const R = rot(-a, b)
    const C = [10 * Math.sin(a), -10 * Math.sin(b), 10 - 10 * Math.cos(a) * Math.cos(b)]
    const t = R.map((row) => -(row[0] * C[0] + row[1] * C[1] + row[2] * C[2]))
    cams.set(`b${i}`, { R, t, K: seedK })
  }
  const recorded = (cam, [x, y, z]) => {
    const p = cam.R.map((row, k) => row[0] * x + row[1] * y + row[2] * z + cam.t[k])
    return distortPixel((trueK.fx * p[0]) / p[2], (trueK.fy * p[1]) / p[2], trueK, lens)
  }
  let seed = 11
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const raw = new Map([...cams.keys()].map((id) => [id, []]))
  const pts = SparsePoints.fromRecords(
    Array.from({ length: 300 }, (_, j) => {
      // Inside a 1,400 × 1,000 px frame in every view, as a photo's points are: far past
      // it two undistortions in turn no longer invert, which no real photo asks of them.
      const w = [rnd() * 8 - 4, rnd() * 6 - 3, 10 + rnd() * 4 - 2]
      const viewsPx = new Map(
        [...cams].map(([id, c]) => {
          const r = recorded(c, w)
          raw.get(id)[j] = r
          // The model's view: the sensor's lens taken out, then an older run's correction.
          const a = undistortPixel(r.x, r.y, seedK, sensorLens)
          const q = undistortPixel(a.x, a.y, seedK, correction)
          return [id, [q.x, q.y]]
        }),
      )
      return { x: w[0], y: w[1], z: w[2], views: new Map([...cams.keys()].map((id) => [id, j])), viewsPx }
    }),
  )
  const ids = [...cams.keys()]
  const sensorOfUuid = Object.fromEntries(ids.map((id) => [id, 0]))
  const layered = {
    k1: sensorLens.k1 + correction.k1,
    k2: sensorLens.k2 + correction.k2,
    k3: 0,
    p1: sensorLens.p1,
    p2: sensorLens.p2,
    layers: [correction, sensorLens],
  }
  const lensOfUuid = Object.fromEntries(ids.map((id) => [id, layered]))
  const result = await optimizeCameras(cams, pts, { refine: 'full', sensorOfUuid, lensOfUuid }, bundleAdjust)
  const K = result.cameras.get('b0').K
  const got = result.lenses.b0
  expect(Math.abs(K.fx / 1000 - 1)).toBeLessThan(0.005)
  expect(got.k1).toBeCloseTo(lens.k1, 2)
  expect(got.p1).toBeCloseTo(lens.p1, 3)
  expect(result.costAfter).toBeLessThan(0.05)
  expect(result.costAfter).toBeLessThan(result.costBefore / 10)
  // Shared per sensor: one lens for all nine.
  for (const id of ids) expect(result.lenses[id]).toEqual(got)
  // The view is the recorded pixel undistorted with the new K and lens.
  let worst = 0
  for (let j = 0; j < result.points.length; j++) {
    result.points.forEachPixel(j, (id, px, py) => {
      const q = undistortPixel(raw.get(id)[j].x, raw.get(id)[j].y, result.cameras.get(id).K, got)
      worst = Math.max(worst, Math.hypot(q.x - px, q.y - py))
    })
  }
  expect(worst).toBeLessThan(5e-4)
})

it('a re-solve keeps the DEM hold and the camera rig the model was solved with', async () => {
  const cams = new Map([
    ['a', { R, t: [0, 0, 0], K }],
    ['b', { R, t: [-1, 0, 0], K }],
    ['c', { R, t: [0, -1, 0], K }],
  ])
  const proj = (cam, [x, y, z]) => [(100 * (x + cam.t[0])) / (z + cam.t[2]), (100 * (y + cam.t[1])) / (z + cam.t[2])]
  const world = Array.from({ length: 40 }, (_, i) => [(i % 8) / 4 - 1, Math.floor(i / 8) / 4 - 0.5, 10])
  const pts = SparsePoints.fromRecords(
    world.map((w, i) => ({
      x: w[0],
      y: w[1],
      z: w[2],
      color: [1, 2, 3],
      views: new Map([...cams.keys()].map((id) => [id, i])),
      viewsPx: new Map([...cams].map(([id, c]) => [id, proj(c, w)])),
    })),
  )
  // A flat reference at z = 10 in a survey frame equal to the model's.
  const grid = { x0: -5, y0: -5, dx: 1, dy: 1, w: 11, h: 11, z: new Float32Array(121).fill(10) }
  const demHold = {
    grid,
    sigma: 0.5,
    absolute: true,
    sim: {
      scale: 1,
      R: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      t: [0, 0, 0],
    },
  }
  const rig = {
    captureOf: { a: 0, b: 0, c: 1 },
    offsets: {
      b: {
        R: [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ],
        t: [-1, 0, 0],
      },
    },
  }
  const solver = vi.fn(async (c, intr, p) => ({ cameras: c, pos: p.slice(), costBefore: 1, costAfter: 1.05 }))
  const result = await anchorSparseModel(cams, pts, solver, {
    cameraPriors: [...cams].map(([uuid, c]) => ({
      uuid,
      x: -c.t[0],
      y: -c.t[1],
      z: -c.t[2],
      accuracyX: 0.05,
      accuracyY: 0.05,
      accuracyZ: 0.1,
    })),
    demHold,
    rig,
  })
  const opts = solver.mock.calls[0][4]
  expect(opts.gcpAnchors.length).toBeGreaterThan(20)
  expect([...opts.rig.captureOf]).toEqual([0, 0, 1])
  expect(opts.rig.offsets[1].t).toEqual([-1, 0, 0])
  expect(result.constraints).toMatchObject({ rig: true })
  expect(result.constraints.demAnchors).toBeGreaterThan(20)
})

// Optimize Cameras ▸ Best lens model: nine convergent views of a box of points, recorded
// through `lens` with 0.3 px of noise and stored without a lens; the lens variants are
// solved from the same start and the lowest BIC is kept.
async function lensBlock(lens) {
  const { distortPixel } = await import('./distortion.js')
  const trueK = { fx: 1000, fy: 1000, cx: 0, cy: 0 },
    seedK = { fx: 985, fy: 985, cx: 3, cy: -2 }
  const rot = (a, b) => {
    const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)]
    return [
      [ca, sa * sb, sa * cb],
      [0, cb, -sb],
      [-sa, ca * sb, ca * cb],
    ]
  }
  const cams = new Map()
  for (let i = 0; i < 9; i++) {
    const a = ((i % 3) - 1) * 0.2,
      b = (Math.floor(i / 3) - 1) * 0.2
    const R = rot(-a, b)
    const C = [10 * Math.sin(a), -10 * Math.sin(b), 10 - 10 * Math.cos(a) * Math.cos(b)]
    const t = R.map((row) => -(row[0] * C[0] + row[1] * C[1] + row[2] * C[2]))
    cams.set(`b${i}`, { R, t, K: seedK })
  }
  let seed = 23
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-12)) * Math.cos(2 * Math.PI * rnd())
  const pts = SparsePoints.fromRecords(
    Array.from({ length: 400 }, (_, j) => {
      const w = [rnd() * 14 - 7, rnd() * 10 - 5, 10 + rnd() * 6 - 3]
      const viewsPx = new Map(
        [...cams].map(([id, c]) => {
          const p = c.R.map((row, k) => row[0] * w[0] + row[1] * w[1] + row[2] * w[2] + c.t[k])
          const r = distortPixel((trueK.fx * p[0]) / p[2], (trueK.fy * p[1]) / p[2], trueK, lens)
          return [id, [r.x + 0.3 * gauss(), r.y + 0.3 * gauss()]]
        }),
      )
      return { x: w[0], y: w[1], z: w[2], views: new Map([...cams.keys()].map((id) => [id, j])), viewsPx }
    }),
  )
  const sensorOfUuid = Object.fromEntries([...cams.keys()].map((id) => [id, 0]))
  return { cams, pts, settings: { refine: 'best', sensorOfUuid, lensOfUuid: {} } }
}

it('Best lens model keeps the radial terms a lens has and leaves out the ones it lacks (BIC)', async () => {
  const { bundleAdjust } = await import('./reconstruction.js')
  const radial = await lensBlock({ k1: -0.08, k2: 0.012, k3: 0, p1: 0, p2: 0 })
  const r = await optimizeCameras(radial.cams, radial.pts, radial.settings, bundleAdjust)
  expect(r.lensChoice.chosen).toBe('k1k2')
  expect(r.lensChoice.variants.map((v) => v.id)).toEqual(LENS_VARIANTS.map((v) => v.id))
  // k1 alone leaves k2 in the residual; the larger models fit the noise a little better.
  const rms = Object.fromEntries(r.lensChoice.variants.map((v) => [v.id, v.rms]))
  expect(rms.k1).toBeGreaterThan(2 * rms.k1k2)
  expect(rms.brown).toBeLessThanOrEqual(rms.k1k2 + 1e-9)
  expect(r.lenses.b0.k2).toBeCloseTo(0.012, 2)
  expect(r.lenses.b0.p1).toBe(0)
  expect(r.lenses.b0.k3).toBe(0)

  const decentred = await lensBlock({ k1: -0.08, k2: 0.012, k3: 0, p1: 0.002, p2: -0.0015 })
  const d = await optimizeCameras(decentred.cams, decentred.pts, decentred.settings, bundleAdjust)
  expect(d.lensChoice.chosen).toBe('brown')
  expect(d.lenses.b0.p1).toBeCloseTo(0.002, 3)
})

it('lensBic charges ln(n) a term and is lower for the better fit', () => {
  const n = 1000
  expect(lensBic(1, n, 4)).toBeCloseTo(4 * Math.log(2 * n), 9)
  expect(lensBic(0.5, n, 4)).toBeLessThan(lensBic(1, n, 4))
  // One more term pays when it lowers 2n·ln(RMS²) by more than ln(2n).
  expect(lensBic(0.999, n, 5)).toBeGreaterThan(lensBic(1, n, 4))
  expect(lensBic(0.99, n, 5)).toBeLessThan(lensBic(1, n, 4))
  expect(lensBic(0, n, 4)).toBe(Infinity)
})
