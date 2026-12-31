// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, it, expect } from 'vitest'

import initRecon from '../../wasm/reconstruction/reconstruction.js'
import { RUN_BUDGET } from './progressPlan.js'
import {
  reconstruct,
  retriangulatePairs,
  mergeSplitTracks,
  pruneFinalTwoViewTracks,
  completeTracks,
  cloneSfmInput,
} from './sfm.js'
import { resolveK } from './reconstruction.js'
import { distortPixel, undistortPixel } from './distortion.js'
import { projectPoint, cameraCenter } from './geometry.js'
import { applySimilarity } from '../products/georef.js'
import { aerialBlock } from './syntheticScene.testutil.js'
import { Uint32PairList } from './matchCodec.js'
import { buildDemHoldGrid } from './demHoldGrid.js'
import { canonicalFrame } from './fiducials.js'
import { keypointSetFrom, mapPositions } from './keypointSet.js'
import { tracksFrom, pointsOf } from './trackStore.testutil.js'

beforeAll(async () => {
  const wasmUrl = new URL('../../wasm/reconstruction/reconstruction_bg.wasm', import.meta.url)
  await initRecon({ module_or_path: await readFile(fileURLToPath(wasmUrl)) })
})

// ── tiny linear algebra ───────────────────────────────────────────────────────
const mul = (A, B) => {
  const C = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ]
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) C[i][j] += A[i][k] * B[k][j]
  return C
}
const T = (M) => [
  [M[0][0], M[1][0], M[2][0]],
  [M[0][1], M[1][1], M[2][1]],
  [M[0][2], M[1][2], M[2][2]],
]
const mv = (M, v) => [
  M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2],
  M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2],
  M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2],
]
const skew = (t) => [
  [0, -t[2], t[1]],
  [t[2], 0, -t[0]],
  [-t[1], t[0], 0],
]
const rotY = (a) => {
  const c = Math.cos(a),
    s = Math.sin(a)
  return [
    [c, 0, s],
    [0, 1, 0],
    [-s, 0, c],
  ]
}

// Deterministic PRNG so the synthetic scene is fixed across runs.
function mulberry32(seed) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// One sensor for all images → one known K (matches core resolveK from this meta).
const META = { width: 1000, height: 800, focalLength35: 35 }
const FX = resolveK(META).fx
const K = [
  [FX, 0, META.width / 2],
  [0, FX, META.height / 2],
  [0, 0, 1],
]
const KINV = [
  [1 / FX, 0, -(META.width / 2) / FX],
  [0, 1 / FX, -(META.height / 2) / FX],
  [0, 0, 1],
]
const Kobj = { fx: FX, fy: FX, cx: META.width / 2, cy: META.height / 2 }

// Project a world point through pose [R|t] to pixel coords (or null if behind).
function project(R, t, X) {
  const c = mv(R, X).map((v, i) => v + t[i])
  if (c[2] <= 0) return null
  return { x: K[0][0] * (c[0] / c[2]) + K[0][2], y: K[1][1] * (c[1] / c[2]) + K[1][2] }
}

// Fundamental matrix for the pair (A,B): F = K_B^{-T} · [t_rel]_x R_rel · K_A^{-1}
// with x_B = R_rel·x_A + t_rel. Same K for both cameras here.
function fundamental(Ri, ti, Rj, tj) {
  const Rrel = mul(Rj, T(Ri))
  const trel = tj.map((v, k) => v - mv(Rrel, ti)[k])
  const E = mul(skew(trel), Rrel)
  return mul(mul(T(KINV), E), KINV) // K_B^{-T} E K_A^{-1}
}

// The D1 scene: three cameras, 80 points, pure radial k1 (Brown r²) on every image —
// exactly BA's shared-k1 model, so self-cal can capture it fully. No `sensor` →
// ingest does NOT undistort; BA must self-calibrate. `sensorId` groups the images
// (null: each camera is its own self-calibration group); `focal35` gives each camera
// its own (true and EXIF) 35 mm-equivalent focal — the lens bag stays the same.
function k1Scene(sensorId, { focal35 = [35, 35, 35] } = {}) {
  const rng = mulberry32(7)
  const N = 80
  const world = Array.from({ length: N }, () => [(rng() - 0.5) * 4, (rng() - 0.5) * 3, 8 + rng() * 4])
  const centers = [
    [0, 0, 0],
    [2, 0, 0],
    [-2, 0, 0],
  ]
  const Rs = [rotY(0), rotY(0.15), rotY(-0.15)]
  const ts = Rs.map((R, i) => mv(R, centers[i]).map((v) => -v))
  const uuids = ['c0', 'c1', 'c2']
  const metas = focal35.map((f) => ({ ...META, focalLength35: f }))
  const Ks = metas.map((m) => resolveK(m))
  const Kinv = (k) => [
    [1 / k.fx, 0, -k.cx / k.fx],
    [0, 1 / k.fy, -k.cy / k.fy],
    [0, 0, 1],
  ]
  const dist = { k1: -0.05, k2: 0, k3: 0, p1: 0, p2: 0 }
  const distorted = uuids.map((uuid, ci) =>
    world.map((X) => {
      const c = mv(Rs[ci], X).map((v, i) => v + ts[ci][i])
      const k = Ks[ci]
      return distortPixel(k.fx * (c[0] / c[2]) + k.cx, k.fy * (c[1] / c[2]) + k.cy, k, dist)
    }),
  )
  const matches = world.map((_, i) => [i, i])
  const pairs = []
  for (let a = 0; a < 3; a++)
    for (let b = a + 1; b < 3; b++) {
      const Rrel = mul(Rs[b], T(Rs[a]))
      const trel = ts[b].map((v, k) => v - mv(Rrel, ts[a])[k])
      pairs.push({
        idA: uuids[a],
        idB: uuids[b],
        F: mul(mul(T(Kinv(Ks[b])), mul(skew(trel), Rrel)), Kinv(Ks[a])),
        matches,
        inlierCount: N,
        status: 'done',
      })
    }
  const images = uuids.map((uuid, ci) => ({
    uuid,
    name: uuid,
    kpStatus: 'done',
    meta: metas[ci],
    sensor: null,
    sensorId,
    keypoints: distorted[ci].map((p) => ({ x: p.x, y: p.y })),
  }))
  return { images, pairs, uuids }
}

describe('reconstruct (incremental SfM, synthetic 3-view scene)', () => {
  it('registers all three cameras with near-zero reprojection error', async () => {
    const rng = mulberry32(42)

    // 60 non-planar world points well in front of the rig.
    const N = 60
    const world = Array.from({ length: N }, () => [
      (rng() - 0.5) * 4, // x ∈ [-2, 2]
      (rng() - 0.5) * 3, // y ∈ [-1.5, 1.5]
      8 + rng() * 4, // z ∈ [8, 12]
    ])

    // True camera poses (x_cam = R·X + t, t = -R·C for centre C). A reference rig
    // with lateral baselines + small yaw → comfortable parallax.
    const centers = [
      [0, 0, 0],
      [2, 0, 0],
      [-2, 0, 0],
    ]
    const Rs = [rotY(0), rotY(0.15), rotY(-0.15)]
    const ts = Rs.map((R, i) => mv(R, centers[i]).map((v) => -v))
    const uuids = ['c0', 'c1', 'c2']

    // Per-image keypoints: every point projects into every camera (verified > 0).
    const images = uuids.map((uuid, ci) => ({
      uuid,
      name: uuid,
      kpStatus: 'done',
      meta: META,
      keypoints: world.map((X) => project(Rs[ci], ts[ci], X)),
    }))
    for (const img of images) expect(img.keypoints.every(Boolean)).toBe(true)

    // All three pairs; matches are identity (point i ↔ point i), all inliers.
    const matches = world.map((_, i) => [i, i])
    const pairs = []
    for (let a = 0; a < 3; a++)
      for (let b = a + 1; b < 3; b++) {
        pairs.push({
          idA: uuids[a],
          idB: uuids[b],
          F: fundamental(Rs[a], ts[a], Rs[b], ts[b]),
          matches,
          inlierCount: N,
          status: 'done',
        })
      }

    const logs = []
    const progress = []
    // baIterations: 0 isolates init + incremental registration + triangulation +
    // track merging deterministically. The LM bundle-adjustment path is exercised
    // by the noisy end-to-end test below and by the Rust crate's BA unit tests.
    const out = await reconstruct(
      { images, pairs, settings: { baIterations: 0 } },
      {
        onLog: (m, level, cat) => logs.push([level, cat, m]),
        onProgress: (d, total, label, fraction) => progress.push([d, total, label, fraction]),
      },
    )

    expect(out.status).toBe('done')
    expect(out.cameras).toHaveLength(3)
    expect(new Set(out.cameras.map((c) => c.uuid))).toEqual(new Set(uuids))
    expect(out.points.length).toBeGreaterThan(30)
    // Progress is phase-weighted, not a camera count (core/sfm/progressPlan.js): the
    // run ends on the finalize phase with every camera counted. The bar value must be
    // monotonic and must NOT be full at the end of registration — that premature 100%
    // is exactly what the phase plan replaced.
    expect(progress.at(-1).slice(0, 2)).toEqual([3, 3])
    const fractions = progress.map((p) => p[3]).filter((f) => f != null)
    expect(fractions.length).toBeGreaterThan(0)
    for (let i = 1; i < fractions.length; i++) {
      expect(fractions[i]).toBeGreaterThanOrEqual(fractions[i - 1])
    }
    expect(fractions.at(-1)).toBeCloseTo(RUN_BUDGET.primary[1], 10)
    const lastRegister = progress.filter((p) => /Registering /.test(p[2] ?? '')).at(-1)
    if (lastRegister) expect(lastRegister[3]).toBeLessThan(0.5)

    // Reprojection check: project each reconstructed point into every camera that
    // sees it and compare to the stored keypoint. Noise-free input + a faithful
    // pipeline ⇒ sub-pixel residuals.
    const camByUuid = new Map(out.cameras.map((c) => [c.uuid, c]))
    const residuals = []
    for (let i = 0; i < out.points.length; i++) {
      const X = out.points.xyz(i)
      out.points.forEachView(i, (uuid, kpIdx) => {
        const cam = camByUuid.get(uuid)
        const c = mv(cam.R, X).map((v, i) => v + cam.t[i])
        const u = Kobj.fx * (c[0] / c[2]) + Kobj.cx
        const v = Kobj.fy * (c[1] / c[2]) + Kobj.cy
        const kp = images.find((im) => im.uuid === uuid).keypoints[kpIdx]
        residuals.push(Math.hypot(u - kp.x, v - kp.y))
      })
    }
    residuals.sort((a, b) => a - b)
    const median = residuals[residuals.length >> 1]
    expect(median).toBeLessThan(1.0)

    // Track merging: all 60 points are visible in all 3 cameras with identity
    // matches, so observations must collapse into 3-view tracks — not a pile of
    // 2-view duplicates (which is what the pre-merge pipeline produced, ~2× the
    // point count). Guards both the extension step and the no-duplicate invariant.
    expect(out.points.length).toBeLessThanOrEqual(N)
    const threePlus = out.points.indicesWhere((i) => out.points.viewCount(i) >= 3).length
    expect(threePlus).toBeGreaterThan(30)
    for (let i = 0; i < out.points.length; i++) {
      const seen = []
      out.points.forEachView(i, (u) => seen.push(u))
      expect(new Set(seen).size).toBe(seen.length) // no camera twice in a track
      expect(seen.length).toBeLessThanOrEqual(3) // never more views than cameras
    }
  })

  // WS1 — weak-pair registration bridge. A third camera whose only links to the model
  // are WEAK pairs (valid F below the accept gate) must still register via PnP, but weak
  // pairs must never seed initialization or triangulate fresh structure.
  it('registers a camera linked to the model only through weak PnP bridges', async () => {
    const rng = mulberry32(123)
    const N = 60
    const world = Array.from({ length: N }, () => [(rng() - 0.5) * 4, (rng() - 0.5) * 3, 8 + rng() * 4])
    const centers = [
      [0, 0, 0],
      [2, 0, 0],
      [-2, 0, 0],
    ]
    const Rs = [rotY(0), rotY(0.15), rotY(-0.15)]
    const ts = Rs.map((R, i) => mv(R, centers[i]).map((v) => -v))
    const uuids = ['c0', 'c1', 'c2']
    const images = uuids.map((uuid, ci) => ({
      uuid,
      name: uuid,
      kpStatus: 'done',
      meta: META,
      keypoints: world.map((X) => project(Rs[ci], ts[ci], X)),
    }))
    const matches = world.map((_, i) => [i, i])
    // Only c0↔c1 is strong (seeds init + triangulates all structure). Both links to c2
    // are marked weak, so c2 can register only by PnP against points triangulated from
    // the strong pair.
    const mk = (a, b, weak) => ({
      idA: uuids[a],
      idB: uuids[b],
      F: fundamental(Rs[a], ts[a], Rs[b], ts[b]),
      matches,
      inlierCount: N,
      status: 'done',
      weak,
    })
    const pairs = [mk(0, 1, false), mk(0, 2, true), mk(1, 2, true)]

    const out = await reconstruct({ images, pairs, settings: { baIterations: 0 } }, { onLog: () => {} })
    expect(out.status).toBe('done')
    // All three register: c0/c1 from the strong seed, c2 via the weak PnP bridges.
    expect(new Set(out.cameras.map((c) => c.uuid))).toEqual(new Set(uuids))
  })

  it('cannot seed initialization from weak pairs alone', async () => {
    const rng = mulberry32(321)
    const N = 60
    const world = Array.from({ length: N }, () => [(rng() - 0.5) * 4, (rng() - 0.5) * 3, 8 + rng() * 4])
    const centers = [
      [0, 0, 0],
      [2, 0, 0],
      [-2, 0, 0],
    ]
    const Rs = [rotY(0), rotY(0.15), rotY(-0.15)]
    const ts = Rs.map((R, i) => mv(R, centers[i]).map((v) => -v))
    const uuids = ['c0', 'c1', 'c2']
    const images = uuids.map((uuid, ci) => ({
      uuid,
      name: uuid,
      kpStatus: 'done',
      meta: META,
      keypoints: world.map((X) => project(Rs[ci], ts[ci], X)),
    }))
    const matches = world.map((_, i) => [i, i])
    // Every pair weak → no strong pair to seed init. The reconstruction can't bootstrap.
    const pairs = []
    for (let a = 0; a < 3; a++)
      for (let b = a + 1; b < 3; b++) {
        pairs.push({
          idA: uuids[a],
          idB: uuids[b],
          F: fundamental(Rs[a], ts[a], Rs[b], ts[b]),
          matches,
          inlierCount: N,
          status: 'done',
          weak: true,
        })
      }
    const out = await reconstruct({ images, pairs, settings: { baIterations: 0 } }, { onLog: () => {} })
    // No strong pair ⇒ init returns 'idle', no cameras committed.
    expect(out.status).toBe('idle')
    expect(out.cameras).toHaveLength(0)
  })

  it('runs LM bundle adjustment end-to-end on a noisy scene', async () => {
    const rng = mulberry32(7)
    const N = 60
    const world = Array.from({ length: N }, () => [(rng() - 0.5) * 4, (rng() - 0.5) * 3, 8 + rng() * 4])
    const centers = [
      [0, 0, 0],
      [2, 0, 0],
      [-2, 0, 0],
    ]
    const Rs = [rotY(0), rotY(0.15), rotY(-0.15)]
    const ts = Rs.map((R, i) => mv(R, centers[i]).map((v) => -v))
    const uuids = ['c0', 'c1', 'c2']

    // ±~0.4px keypoint noise (sum of two uniforms) so BA + filtering has real work.
    const noise = () => rng() - 0.5 + rng() - 0.5
    const images = uuids.map((uuid, ci) => ({
      uuid,
      name: uuid,
      kpStatus: 'done',
      meta: META,
      keypoints: world.map((X) => {
        const p = project(Rs[ci], ts[ci], X)
        return { x: p.x + noise(), y: p.y + noise() }
      }),
    }))
    const matches = world.map((_, i) => [i, i])
    const pairs = []
    for (let a = 0; a < 3; a++)
      for (let b = a + 1; b < 3; b++) {
        pairs.push({
          idA: uuids[a],
          idB: uuids[b],
          F: fundamental(Rs[a], ts[a], Rs[b], ts[b]),
          matches,
          inlierCount: N,
          status: 'done',
        })
      }

    const out = await reconstruct({ images, pairs, settings: { baIterations: 25 } }, { onLog: () => {} })
    expect(out.status).toBe('done')
    expect(out.cameras).toHaveLength(3)

    // The Q3 run summary is populated and internally consistent: BA drove the
    // post-BA median below the (looser) pre-BA p95, and the model is well-formed.
    expect(out.summary).toBeTruthy()
    expect(out.summary.nCameras).toBe(3)
    expect(out.summary.postBaMedianPx).toBeLessThan(1.5)
    expect(out.summary.preBaP95px).toBeGreaterThanOrEqual(out.summary.postBaMedianPx)
    expect(out.summary.perPairInitReproj.length).toBeGreaterThan(0)
  })

  it('undistorts keypoints from a sensor with known radial distortion', async () => {
    const rng = mulberry32(99)
    const N = 60
    const world = Array.from({ length: N }, () => [(rng() - 0.5) * 4, (rng() - 0.5) * 3, 8 + rng() * 4])
    const centers = [
      [0, 0, 0],
      [2, 0, 0],
      [-2, 0, 0],
    ]
    const Rs = [rotY(0), rotY(0.15), rotY(-0.15)]
    const ts = Rs.map((R, i) => mv(R, centers[i]).map((v) => -v))
    const uuids = ['c0', 'c1', 'c2']
    const dist = { k1: -0.08, k2: 0.01, k3: 0, p1: 0, p2: 0 }
    const sensor = { focal: FX, focalUnit: 'px', cx: META.width / 2, cy: META.height / 2, ...dist }

    // Observed keypoints = ideal pinhole projection pushed through the lens.
    const distorted = uuids.map((uuid, ci) =>
      world.map((X) => distortPixel(project(Rs[ci], ts[ci], X).x, project(Rs[ci], ts[ci], X).y, Kobj, dist)),
    )
    const matches = world.map((_, i) => [i, i])
    const pairs = []
    for (let a = 0; a < 3; a++)
      for (let b = a + 1; b < 3; b++) {
        pairs.push({
          idA: uuids[a],
          idB: uuids[b],
          F: fundamental(Rs[a], ts[a], Rs[b], ts[b]), // the ideal (pinhole) epipolar geometry
          matches,
          inlierCount: N,
          status: 'done',
        })
      }
    const build = (withSensor) =>
      uuids.map((uuid, ci) => ({
        uuid,
        name: uuid,
        kpStatus: 'done',
        meta: META,
        sensor: withSensor ? sensor : null,
        keypoints: distorted[ci].map((p) => ({ x: p.x, y: p.y })),
      }))

    // With the sensor's k1/k2, keypoints are undistorted at ingest → clean pinhole
    // model. Without it, the lens error leaks straight into the reconstruction.
    const corrected = await reconstruct(
      { images: build(true), pairs, settings: { baIterations: 20 } },
      { onLog: () => {} },
    )
    const uncorrected = await reconstruct(
      { images: build(false), pairs, settings: { baIterations: 20 } },
      { onLog: () => {} },
    )

    expect(corrected.status).toBe('done')
    expect(corrected.cameras).toHaveLength(3)
    expect(corrected.summary.postBaMedianPx).toBeLessThan(1.0)
    // The correction demonstrably helps: uncorrected residual is much worse.
    expect(uncorrected.summary.postBaMedianPx).toBeGreaterThan(2 * corrected.summary.postBaMedianPx)
  })

  it('reconstructs a wide fisheye from its calibrated Kannala–Brandt model', async () => {
    // Rays up to ~65° off-axis: no pinhole lens covers that field. The image records
    // them through an OPENCV_FISHEYE lens; a handful sit past the ingest limit (~79°)
    // and must be dropped, not let poison the model.
    const rng = mulberry32(7)
    const world = Array.from({ length: 90 }, () => [(rng() - 0.5) * 30, (rng() - 0.5) * 24, 8 + rng() * 4])
    for (let i = 0; i < 6; i++) world.push([40 + rng() * 5, (rng() - 0.5) * 4, 7 + rng()])
    const N = world.length
    const centers = [
      [0, 0, 0],
      [1.5, 0, 0],
      [-1.5, 0.4, 0],
    ]
    const Rs = [rotY(0), rotY(0.1), rotY(-0.1)]
    const ts = Rs.map((R, i) => mv(R, centers[i]).map((v) => -v))
    const uuids = ['f0', 'f1', 'f2']
    const f = 320 // ~180° across the 1000 px frame's width
    const K = { fx: f, fy: f, cx: META.width / 2, cy: META.height / 2 }
    const lens = { fisheye: true, k1: 0.04, k2: -0.006, k3: 0.001, k4: -0.0002 }
    const sensor = {
      focal: f,
      focalUnit: 'px',
      cx: K.cx,
      cy: K.cy,
      width: META.width,
      height: META.height,
      distortionModel: 'fisheye',
      k1: lens.k1,
      k2: lens.k2,
      k3: lens.k3,
      k4: lens.k4,
    }
    const projectK = (R, t, X) => {
      const c = mv(R, X).map((v, i) => v + t[i])
      return { x: (K.fx * c[0]) / c[2] + K.cx, y: (K.fy * c[1]) / c[2] + K.cy }
    }
    const recorded = uuids.map((_, ci) =>
      world.map((X) => {
        const p = projectK(Rs[ci], ts[ci], X)
        return distortPixel(p.x, p.y, K, lens)
      }),
    )
    const matches = world.map((_, i) => [i, i])
    const pairs = []
    for (let a = 0; a < 3; a++)
      for (let b = a + 1; b < 3; b++) {
        pairs.push({
          idA: uuids[a],
          idB: uuids[b],
          F: fundamental(Rs[a], ts[a], Rs[b], ts[b]),
          matches,
          inlierCount: N,
          status: 'done',
        })
      }
    const build = (withSensor) =>
      uuids.map((uuid, ci) => ({
        uuid,
        name: uuid,
        kpStatus: 'done',
        meta: META,
        sensor: withSensor ? sensor : { focal: f, focalUnit: 'px', cx: K.cx, cy: K.cy },
        keypoints: recorded[ci].map((p) => ({ x: p.x, y: p.y })),
      }))
    const logs = []
    const settings = { baIterations: 20, refineIntrinsics: 'none' }
    const fisheye = await reconstruct({ images: build(true), pairs, settings }, { onLog: (m) => logs.push(String(m)) })
    const pinhole = await reconstruct({ images: build(false), pairs, settings }, { onLog: () => {} })

    expect(fisheye.status).toBe('done')
    expect(fisheye.cameras).toHaveLength(3)
    expect(fisheye.summary.postBaMedianPx).toBeLessThan(0.5)
    expect(logs.some((m) => /dropped \d+ of \d+ fisheye keypoint/i.test(m))).toBe(true)
    // Read as a pinhole, the same keypoints cannot fit one model.
    expect(pinhole.status !== 'done' || pinhole.summary.postBaMedianPx > 5 * fisheye.summary.postBaMedianPx).toBe(true)
  })

  it('self-calibrates a fisheye lens in its recorded pixels', async () => {
    // The sensor table says equidistant (k1 = 0) with a focal 6% short. Refining
    // 'f,k1' solves the fisheye's own k1 in recorded pixels (bundle.rs Kannala–Brandt
    // residuals), never a Brown bag; the run records the refined lens, and the model's
    // pinhole frame stays tied to the CURRENT K and lens (selfCalFold.js re-map): a
    // model observation is the recorded keypoint undistorted about exactly those.
    const rng = mulberry32(11)
    const world = Array.from({ length: 300 }, () => {
      const az = rng() * 2 * Math.PI,
        el = 0.2 + rng() * 1.1,
        d = 5 + rng() * 15
      return [d * Math.cos(el) * Math.cos(az), d * Math.cos(el) * Math.sin(az), d * Math.sin(el)]
    })
    // Cameras look straight up (camera z = world z), each yawed and tilted a little.
    const rotZ = (a) => {
      const c = Math.cos(a),
        s = Math.sin(a)
      return [
        [c, -s, 0],
        [s, c, 0],
        [0, 0, 1],
      ]
    }
    const yaw = [0, 0.5, -0.5, 1.0, -1.0, 0.25]
    const Rs = yaw.map((a, i) => mul(rotY((i % 2 ? 1 : -1) * 0.2), rotZ(a)))
    const centers = [
      [0, 0, 0],
      [1.2, 0, 0],
      [-1.2, 0.3, 0],
      [0.3, 1.3, 0],
      [0.6, -1.1, 0.2],
      [-0.8, -0.9, 0.1],
    ]
    const ts = Rs.map((R, i) => mv(R, centers[i]).map((v) => -v))
    const uuids = centers.map((_, i) => `g${i}`)
    const f = 320
    const K = { fx: f, fy: f, cx: META.width / 2, cy: META.height / 2 }
    const lens = { fisheye: true, k1: 0.04, k2: -0.006, k3: 0, k4: 0 }
    const sensor = {
      focal: f * 0.94,
      focalUnit: 'px',
      cx: K.cx,
      cy: K.cy,
      width: META.width,
      height: META.height,
      distortionModel: 'fisheye2',
      k1: 0,
      k2: lens.k2,
    }
    const recorded = uuids.map((_, ci) =>
      world.map((X) => {
        const c = mv(Rs[ci], X).map((v, i) => v + ts[ci][i])
        return c[2] > 0.5 ? distortPixel((K.fx * c[0]) / c[2] + K.cx, (K.fy * c[1]) / c[2] + K.cy, K, lens) : null
      }),
    )
    const images = uuids.map((uuid, ci) => ({
      uuid,
      name: uuid,
      kpStatus: 'done',
      meta: META,
      sensorId: 's1',
      sensor,
      keypoints: recorded[ci].map((p) => p ?? { x: NaN, y: NaN }),
    }))
    const pairs = []
    for (let a = 0; a < uuids.length; a++)
      for (let b = a + 1; b < uuids.length; b++) {
        const matches = world.map((_, i) => [i, i]).filter(([i]) => recorded[a][i] && recorded[b][i])
        pairs.push({
          idA: uuids[a],
          idB: uuids[b],
          F: fundamental(Rs[a], ts[a], Rs[b], ts[b]),
          matches,
          inlierCount: matches.length,
          status: 'done',
        })
      }
    const logs = []
    const out = await reconstruct(
      { images, pairs, settings: { baIterations: 30, refineIntrinsics: 'f,k1' } },
      { onLog: (m) => logs.push(String(m)) },
    )
    expect(out.status).toBe('done')
    expect(logs.some((m) => /re-derived \d+ images?. keypoints from the recorded pixels/.test(m))).toBe(true)
    expect(logs.some((m) => /folded self-calibrated distortion/.test(m))).toBe(false)

    const camByUuid = new Map(out.cameras.map((c) => [c.uuid, c]))
    expect(Math.abs(camByUuid.get('g0').K.fx - f) / f).toBeLessThan(0.01)
    const row = out.summary.selfCalDistortion.find((d) => d.fisheye)
    expect(row).toMatchObject({ sensorId: 's1', fisheye: true })
    expect(Math.abs(row.k1 - lens.k1)).toBeLessThan(0.005)
    expect(row.k2).toBeCloseTo(lens.k2, 6) // a term the solve did not refine stays at the seed
    const refinedLens = { fisheye: true, k1: row.k1, k2: row.k2, k3: row.k3, k4: row.k4 }
    // Each observation the model holds is the recorded keypoint undistorted about the
    // camera's FINAL K and the refined lens — what dense pairs them with.
    let worst = 0,
      n = 0
    for (let i = 0; i < out.points.length; i++) {
      out.points.forEachPixel(i, (uuid, px, py) => {
        const kpIdx = out.points.kpOf(i, uuid)
        const raw = recorded[uuids.indexOf(uuid)][kpIdx]
        const p = undistortPixel(raw.x, raw.y, camByUuid.get(uuid).K, refinedLens)
        worst = Math.max(worst, Math.hypot(p.x - px, p.y - py))
        n++
      })
    }
    expect(n).toBeGreaterThan(300)
    expect(worst).toBeLessThan(0.01)
  }, 30_000)

  it('folds self-calibrated k1 back into the keypoints, keeping the model pinhole (D1)', async () => {
    // Shared sensor id on every image so the run reports one self-cal group (D2).
    const { images, pairs } = k1Scene('sensorA')

    const logs = []
    // Wide filter gate so the (still-distorted) pre-self-cal residuals survive the
    // filter passes and self-cal actually runs on the full set.
    const out = await reconstruct(
      { images, pairs, settings: { baIterations: 40, refineIntrinsics: 'f,k1', filterMaxReprojPx: 30 } },
      { onLog: (m, level, cat) => logs.push([level, cat, m]) },
    )

    expect(out.status).toBe('done')
    expect(out.cameras).toHaveLength(3)
    // The lens lives in the run's lens state and the keypoints are its pinhole view,
    // not left stranded on the model: every camera K is pinhole (k1 = 0) at the end.
    for (const c of out.cameras) expect(c.K.k1 || 0).toBe(0)
    // Pinhole reprojection stats are now consistent with BA's own RMS — the point of
    // D1. With a stranded k1 this would stay large and the filter would gut the model.
    expect(out.summary.postBaMedianPx).toBeLessThan(1.0)
    expect(out.points.length).toBeGreaterThan(30)
    expect(logs.some(([, , m]) => /re-derived \d+ images?. keypoints from the recorded pixels/.test(m))).toBe(true)

    // D2: the run exports the solved lens so dense can reproduce the view: one sensor
    // group's whole lens, a k1 near the true −0.05 that BA recovered; k2/k3 = 0 (not
    // refined).
    expect(out.summary.selfCalDistortion).toHaveLength(1)
    const [scd] = out.summary.selfCalDistortion
    expect(scd.sensorId).toBe('sensorA')
    expect(scd.k1).toBeLessThan(0) // barrel, matching the injected sign
    expect(Math.abs(scd.k1 - -0.05)).toBeLessThan(0.02)
    expect(scd.k2).toBe(0)
    expect(scd.k3).toBe(0)
    expect(scd.fitRmsPx).toBeLessThan(0.5)
  })

  it('self-calibrates and folds a 2-coefficient radial bag (k1,k2) (WS2)', async () => {
    const rng = mulberry32(11)
    const N = 90
    const world = Array.from({ length: N }, () => [(rng() - 0.5) * 4, (rng() - 0.5) * 3, 8 + rng() * 4])
    const centers = [
      [0, 0, 0],
      [2, 0.2, 0],
      [-2, -0.2, 0],
      [0.5, 1.5, 0.3],
    ]
    const Rs = [rotY(0), rotY(0.15), rotY(-0.15), rotY(0.08)]
    const ts = Rs.map((R, i) => mv(R, centers[i]).map((v) => -v))
    const uuids = ['c0', 'c1', 'c2', 'c3']
    const dist = { k1: -0.12, k2: 0.04, k3: 0, p1: 0, p2: 0 }
    const distorted = uuids.map((uuid, ci) =>
      world.map((X) => {
        const p = project(Rs[ci], ts[ci], X)
        return distortPixel(p.x, p.y, Kobj, dist)
      }),
    )
    const matches = world.map((_, i) => [i, i])
    const pairs = []
    for (let a = 0; a < 4; a++)
      for (let b = a + 1; b < 4; b++) {
        pairs.push({
          idA: uuids[a],
          idB: uuids[b],
          F: fundamental(Rs[a], ts[a], Rs[b], ts[b]),
          matches,
          inlierCount: N,
          status: 'done',
        })
      }
    const images = uuids.map((uuid, ci) => ({
      uuid,
      name: uuid,
      kpStatus: 'done',
      meta: META,
      sensor: null,
      sensorId: 'sensorA',
      keypoints: distorted[ci].map((p) => ({ x: p.x, y: p.y })),
    }))

    const out = await reconstruct(
      { images, pairs, settings: { baIterations: 50, refineIntrinsics: 'f,k1,k2', filterMaxReprojPx: 30 } },
      { onLog: () => {} },
    )
    expect(out.status).toBe('done')
    // Model stays pinhole (all radial folded into keypoints).
    for (const c of out.cameras) {
      expect(c.K.k1 || 0).toBe(0)
      expect(c.K.k2 || 0).toBe(0)
    }
    expect(out.summary.postBaMedianPx).toBeLessThan(1.0)
    // Composed bag recovers both injected coefficients.
    expect(out.summary.selfCalDistortion).toHaveLength(1)
    const [scd] = out.summary.selfCalDistortion
    expect(Math.abs(scd.k1 - -0.12)).toBeLessThan(0.03)
    expect(Math.abs(scd.k2 - 0.04)).toBeLessThan(0.03)
    expect(scd.fitRmsPx).toBeLessThan(0.5)
  })

  it('returns status "idle" when fewer than two images have keypoints', async () => {
    const out = await reconstruct(
      {
        images: [{ uuid: 'c0', name: 'c0', kpStatus: 'done', meta: META, keypoints: [{ x: 1, y: 2 }] }],
        pairs: [],
        settings: {},
      },
      {},
    )
    expect(out.status).toBe('idle')
    expect(out.cameras).toHaveLength(0)
    expect(out.points).toHaveLength(0)
  })
})

describe('reconstruct — GCP-anchored bundle adjustment (F2)', () => {
  // Same noise-free 3-camera rig as the first describe block, plus 3 "GCPs" (world
  // points 0/1/2, observed in cameras 0+1) whose surveyed position is their exact
  // true world position — this synthetic rig's SfM frame coincides with the true
  // world frame, so the anchor should hold with near-zero residual and not break
  // the reconstruction.
  it('runs the GCP-anchored BA pass end-to-end without regressing the model', async () => {
    const rng = mulberry32(42)
    const N = 60
    const world = Array.from({ length: N }, () => [(rng() - 0.5) * 4, (rng() - 0.5) * 3, 8 + rng() * 4])
    const centers = [
      [0, 0, 0],
      [2, 0, 0],
      [-2, 0, 0],
    ]
    const Rs = [rotY(0), rotY(0.15), rotY(-0.15)]
    const ts = Rs.map((R, i) => mv(R, centers[i]).map((v) => -v))
    const uuids = ['c0', 'c1', 'c2']

    const images = uuids.map((uuid, ci) => ({
      uuid,
      name: uuid,
      kpStatus: 'done',
      meta: META,
      keypoints: world.map((X) => project(Rs[ci], ts[ci], X)),
    }))
    const matches = world.map((_, i) => [i, i])
    const pairs = []
    for (let a = 0; a < 3; a++)
      for (let b = a + 1; b < 3; b++) {
        pairs.push({
          idA: uuids[a],
          idB: uuids[b],
          F: fundamental(Rs[a], ts[a], Rs[b], ts[b]),
          matches,
          inlierCount: N,
          status: 'done',
        })
      }

    const gcps = [0, 1, 2].map((i) => ({
      x: world[i][0],
      y: world[i][1],
      z: world[i][2],
      accuracyX: 0.1,
      accuracyY: 0.1,
      accuracyZ: 0.1,
      observations: [
        { uuid: 'c0', px: images[0].keypoints[i].x, py: images[0].keypoints[i].y },
        { uuid: 'c1', px: images[1].keypoints[i].x, py: images[1].keypoints[i].y },
      ],
    }))

    const logs = []
    const out = await reconstruct(
      { images, pairs, gcps, settings: { baIterations: 25 } },
      { onLog: (m, level, cat) => logs.push([level, cat, m]) },
    )

    expect(out.status).toBe('done')
    expect(out.cameras).toHaveLength(3)
    expect(logs.some(([, , m]) => m.includes('GCP-anchored bundle adjustment RMS'))).toBe(true)
    expect(logs.some(([level, , m]) => level === 'warn' && m.includes('GCP anchoring'))).toBe(false)

    // Reconstruction quality is unaffected (still sub-pixel median reprojection).
    const camByUuid = new Map(out.cameras.map((c) => [c.uuid, c]))
    const residuals = []
    for (let i = 0; i < out.points.length; i++) {
      const X = out.points.xyz(i)
      out.points.forEachView(i, (uuid, kpIdx) => {
        const cam = camByUuid.get(uuid)
        const c = mv(cam.R, X).map((v, i) => v + cam.t[i])
        const u = Kobj.fx * (c[0] / c[2]) + Kobj.cx
        const v = Kobj.fy * (c[1] / c[2]) + Kobj.cy
        const kp = images.find((im) => im.uuid === uuid).keypoints[kpIdx]
        residuals.push(Math.hypot(u - kp.x, v - kp.y))
      })
    }
    residuals.sort((a, b) => a - b)
    expect(residuals[residuals.length >> 1]).toBeLessThan(1.0)
  })

  it('skips anchoring quietly with fewer than 3 qualifying GCPs', async () => {
    const rng = mulberry32(42)
    const N = 60
    const world = Array.from({ length: N }, () => [(rng() - 0.5) * 4, (rng() - 0.5) * 3, 8 + rng() * 4])
    const centers = [
      [0, 0, 0],
      [2, 0, 0],
      [-2, 0, 0],
    ]
    const Rs = [rotY(0), rotY(0.15), rotY(-0.15)]
    const ts = Rs.map((R, i) => mv(R, centers[i]).map((v) => -v))
    const uuids = ['c0', 'c1', 'c2']
    const images = uuids.map((uuid, ci) => ({
      uuid,
      name: uuid,
      kpStatus: 'done',
      meta: META,
      keypoints: world.map((X) => project(Rs[ci], ts[ci], X)),
    }))
    const matches = world.map((_, i) => [i, i])
    const pairs = []
    for (let a = 0; a < 3; a++)
      for (let b = a + 1; b < 3; b++) {
        pairs.push({
          idA: uuids[a],
          idB: uuids[b],
          F: fundamental(Rs[a], ts[a], Rs[b], ts[b]),
          matches,
          inlierCount: N,
          status: 'done',
        })
      }
    // Only 2 GCPs — below the ≥3 threshold to attempt a similarity fit.
    const gcps = [0, 1].map((i) => ({
      x: world[i][0],
      y: world[i][1],
      z: world[i][2],
      observations: [
        { uuid: 'c0', px: images[0].keypoints[i].x, py: images[0].keypoints[i].y },
        { uuid: 'c1', px: images[1].keypoints[i].x, py: images[1].keypoints[i].y },
      ],
    }))
    const logs = []
    const out = await reconstruct(
      { images, pairs, gcps, settings: { baIterations: 25 } },
      { onLog: (m, level, cat) => logs.push([level, cat, m]) },
    )
    expect(out.status).toBe('done')
    expect(logs.some(([, , m]) => m.includes('GCP anchoring skipped'))).toBe(true)
  })
})

describe('reconstruct — held to a reference DEM (F13)', () => {
  // The GCP rig again, its points on a tilted plane that a "reference DEM" (the plane
  // itself, demHoldGrid.js) describes: the pass runs both rounds in the GCPs' frame,
  // holds the points to it, and records what it did in the summary.
  const ground = (x, y) => 10 + 0.2 * x - 0.1 * y
  // `offLine`: c0 moved 1 off the line of the others, so camera positions place it.
  function scene(withGcps, { offLine = false } = {}) {
    const rng = mulberry32(7)
    const N = 80
    const world = Array.from({ length: N }, () => {
      const x = (rng() - 0.5) * 4,
        y = (rng() - 0.5) * 3
      return [x, y, ground(x, y)]
    })
    const centers = [
      [0, offLine ? 1 : 0, 0],
      [2, 0, 0],
      [-2, 0, 0],
    ]
    const Rs = [rotY(0), rotY(0.15), rotY(-0.15)]
    const ts = Rs.map((R, i) => mv(R, centers[i]).map((v) => -v))
    const uuids = ['c0', 'c1', 'c2']
    const images = uuids.map((uuid, ci) => ({
      uuid,
      name: uuid,
      kpStatus: 'done',
      meta: META,
      keypoints: world.map((X) => project(Rs[ci], ts[ci], X)),
    }))
    const matches = world.map((_, i) => [i, i])
    const pairs = []
    for (let a = 0; a < 3; a++)
      for (let b = a + 1; b < 3; b++)
        pairs.push({
          idA: uuids[a],
          idB: uuids[b],
          F: fundamental(Rs[a], ts[a], Rs[b], ts[b]),
          matches,
          inlierCount: N,
          status: 'done',
        })
    const gcps = withGcps
      ? [0, 1, 2, 3].map((i) => ({
          x: world[i][0],
          y: world[i][1],
          z: world[i][2],
          accuracyX: 0.05,
          accuracyY: 0.05,
          accuracyZ: 0.05,
          observations: [0, 1, 2].map((c) => ({
            uuid: uuids[c],
            px: images[c].keypoints[i].x,
            py: images[c].keypoints[i].y,
          })),
        }))
      : []
    const grid = buildDemHoldGrid({ x0: -4, y0: -3, x1: 4, y1: 3 }, ground, { maxSide: 81 })
    return { images, pairs, gcps, centers, demHold: { grid, sigma: 0.05, reference: 'plane' } }
  }

  it('holds the tie points to the DEM in the frame of the GCPs', async () => {
    const logs = []
    const out = await reconstruct(
      { ...scene(true), settings: { baIterations: 25 } },
      { onLog: (m, level, cat) => logs.push([level, cat, m]) },
    )
    expect(out.status).toBe('done')
    expect(logs.some(([, , m]) => m.startsWith('Hold to a reference DEM (round 2/2)'))).toBe(true)
    const rec = out.summary.demHold
    expect(rec).toMatchObject({ reference: 'plane', frame: 'gcps' })
    expect(rec.rounds).toHaveLength(2)
    expect(rec.rounds[0].used).toBeGreaterThan(50)
    expect(rec.after.nmad).toBeLessThan(0.02)
    expect(Math.abs(rec.after.median)).toBeLessThan(0.02)
  })

  // Drone GPS: the three camera positions all 0.5 m too high, σ 1 m, no GCPs. The DEM
  // (σ 0.05 m) must set the heights: the solve lowers the block onto it, and the frame
  // it was held in is kept for every round and returned, not refitted to the cameras
  // (a refit lifted the block back each round: median +0.5 m, as PUTI showed).
  it('sets the heights from the DEM when loose camera positions place the model', async () => {
    const { centers, ...sc } = scene(false, { offLine: true })
    const cameraPriors = ['c0', 'c1', 'c2'].map((uuid, i) => ({
      uuid,
      x: centers[i][0],
      y: centers[i][1],
      z: centers[i][2] + 0.5,
      accuracyX: 1,
      accuracyY: 1,
      accuracyZ: 1,
    }))
    const logs = []
    const out = await reconstruct(
      { ...sc, cameraPriors, settings: { baIterations: 25 } },
      { onLog: (m, level, cat) => logs.push([level, cat, m]) },
    )
    expect(out.status).toBe('done')
    const rec = out.summary.demHold
    expect(rec).toMatchObject({ frame: 'cameras' })
    expect(rec.rounds).toHaveLength(2)
    expect(Math.abs(rec.rounds[0].median - 0.5)).toBeLessThan(0.05)
    expect(Math.abs(rec.after.median)).toBeLessThan(0.05)
    // The frame it was held in (the store places the model in it): the cameras no
    // longer sit on their positions, which a refit to them would restore.
    expect(rec.sim.scale).toBeGreaterThan(0)
    const off = out.cameras.map((cam) => {
      const prior = cameraPriors.find((p) => p.uuid === cam.uuid)
      const q = applySimilarity(rec.sim, cameraCenter(cam))
      return q[2] - prior.z
    })
    expect(Math.max(...off.map(Math.abs))).toBeGreaterThan(0.02)
  })

  // The same positions, all 0.5 m too high: the DEM moves the block, it does not resize it.
  // Nothing in the photos tells a block set too high from a larger one, whose ground lies
  // further below its cameras, so a solve given both heights meets them by its size.
  it('keeps the size of the block when all the positions are too high', async () => {
    const { centers, ...sc } = scene(false, { offLine: true })
    const cameraPriors = ['c0', 'c1', 'c2'].map((uuid, i) => ({
      uuid,
      x: centers[i][0],
      y: centers[i][1],
      z: centers[i][2] + 0.5,
      accuracyX: 1,
      accuracyY: 1,
      accuracyZ: 1,
    }))
    const out = await reconstruct({ ...sc, cameraPriors, settings: { baIterations: 25 } }, {})
    const { sim, after } = out.summary.demHold
    const at = new Map(out.cameras.map((cam) => [cam.uuid, applySimilarity(sim, cameraCenter(cam))]))
    // c1 and c2 stand 4 m apart.
    expect(Math.hypot(...at.get('c1').map((v, k) => v - at.get('c2')[k]))).toBeCloseTo(4, 2)
    expect(Math.abs(after.median)).toBeLessThan(0.05)
  })

  // Photos without a focal length start from a guess, here twice the true one, which puts
  // the ground twice as far below the cameras. Only the DEM's height tells it.
  it('finds a guessed focal by the height of the DEM', async () => {
    const f = 500,
      size = 1000,
      depth = 40
    const relief = (x, y) => depth + 2 * Math.sin(x / 8) + 1.5 * Math.cos(y / 6)
    const rng = mulberry32(23)
    const world = Array.from({ length: 300 }, () => {
      const x = (rng() - 0.5) * 40,
        y = (rng() - 0.5) * 30
      return [x, y, relief(x, y)]
    })
    const centers = [
      [-6, -3],
      [6, -3],
      [-6, 3],
      [6, 3],
    ]
    const images = centers.map(([cx, cy], i) => ({
      uuid: `v${i}`,
      name: `v${i}`,
      kpStatus: 'done',
      meta: { width: size, height: size },
      sensorId: 's',
      keypoints: world.map(([x, y, z]) => ({ x: size / 2 + (f * (x - cx)) / z, y: size / 2 + (f * (y - cy)) / z })),
    }))
    expect(resolveK(images[0].meta).source).toMatch(/^default/)
    const pairs = []
    for (let a = 0; a < 4; a++)
      for (let b = a + 1; b < 4; b++) {
        // Two views side by side without rotation: the epipolar lines run along the
        // baseline (tx, ty), whatever the focal.
        const tx = centers[b][0] - centers[a][0],
          ty = centers[b][1] - centers[a][1]
        const matches = world.map((_, i) => [i, i])
        const F = [
          [0, 0, ty],
          [0, 0, -tx],
          [-ty, tx, 0],
        ]
        pairs.push({ idA: `v${a}`, idB: `v${b}`, F, matches, inlierCount: world.length, status: 'done' })
      }
    const cameraPriors = centers.map(([x, y], i) => ({
      uuid: `v${i}`,
      x,
      y,
      z: 0,
      accuracyX: 0.5,
      accuracyY: 0.5,
      accuracyZ: 0.5,
    }))
    const grid = buildDemHoldGrid({ x0: -40, y0: -40, x1: 40, y1: 40 }, relief, { maxSide: 161 })
    const out = await reconstruct(
      { images, pairs, gcps: [], cameraPriors, demHold: { grid, sigma: 0.5, reference: 'relief' } },
      {},
    )
    expect(out.status).toBe('done')
    const { after } = out.summary.demHold
    expect(after?.nmad).toBeLessThan(0.3)
    expect(Math.abs(after.median)).toBeLessThan(0.1)
    for (const cam of out.cameras) expect(Math.abs(cam.K.fx / f - 1)).toBeLessThan(0.05)
  })

  // The same, with the heights in no common known datum: the DEM holds the shape only,
  // the cameras keep the block's height, and no frame is handed on for placement.
  it('holds the shape only when the heights are not in one known datum', async () => {
    const { centers, demHold, ...sc } = scene(false, { offLine: true })
    const cameraPriors = ['c0', 'c1', 'c2'].map((uuid, i) => ({
      uuid,
      x: centers[i][0],
      y: centers[i][1],
      z: centers[i][2] + 0.5,
      accuracyX: 1,
      accuracyY: 1,
      accuracyZ: 1,
    }))
    const logs = []
    const out = await reconstruct(
      { ...sc, demHold: { ...demHold, absolute: false }, cameraPriors, settings: { baIterations: 25 } },
      { onLog: (m, level, cat) => logs.push([level, cat, m]) },
    )
    expect(out.status).toBe('done')
    const rec = out.summary.demHold
    expect(rec).toMatchObject({ frame: 'cameras' })
    expect(rec.sim).toBeUndefined()
    expect(Math.abs(rec.after.median - 0.5)).toBeLessThan(0.05)
    expect(rec.after.nmad).toBeLessThan(0.02)
    expect(logs.some(([, , m]) => m.includes('held the shape only'))).toBe(true)
  })

  it('says it is skipped with nothing to place the model', async () => {
    const logs = []
    const out = await reconstruct(
      { ...scene(false), settings: { baIterations: 25 } },
      { onLog: (m, level, cat) => logs.push([level, cat, m]) },
    )
    expect(out.status).toBe('done')
    expect(out.summary.demHold).toBeUndefined()
    expect(logs.some(([level, , m]) => level === 'warn' && m.startsWith('Hold to a reference DEM skipped'))).toBe(true)
  })
})

// A3: retriangulation + track merging (pure helpers, tested directly).
describe('reconstruct — control check and precision', () => {
  // A 4×6 block with camera positions at 5 cm, one of them 1 m off (20 σ): the check
  // finds it, leaves it out and solves again; the others pass, and the summary carries
  // the precision of the held solve.
  it('leaves out the wrong camera position and reports the precision', async () => {
    const sc = aerialBlock({ seed: 11, rows: 4, cols: 6, nPoints: 2500, priors: true })
    const wrong = sc.cameraPriors[9]
    const cameraPriors = sc.cameraPriors.map((p) => (p === wrong ? { ...p, x: p.x + 1 } : p))
    const name = sc.images.find((im) => im.uuid === wrong.uuid).name
    const logs = []
    const out = await reconstruct(
      { images: sc.images, pairs: sc.pairs, cameraPriors, settings: { secondaryModels: false } },
      { onLog: (m, level) => logs.push([level, String(m)]) },
    )
    expect(out.status).toBe('done')
    const warned = logs.filter(([l, m]) => l === 'warn' && m.startsWith('Control check'))
    expect(warned).toHaveLength(1)
    expect(warned[0][1]).toContain(name)
    const p = out.summary.precision
    expect(p.status).toBe('ok')
    expect(p.positions.filter((q) => q.verdict === 'excluded').map((q) => q.uuid)).toEqual([wrong.uuid])
    expect(p.positions.filter((q) => q.verdict === 'fail')).toEqual([])
    expect(out.summary.positionsLeftOut).toEqual([wrong.uuid])
    // Where the photos put it: about 1 m west of its given position.
    const out1 = p.positions.find((q) => q.uuid === wrong.uuid)
    expect(out1.d[0]).toBeLessThan(-0.7)
    expect(out1.d[0]).toBeGreaterThan(-1.3)
    expect(p.cameras).toHaveLength(24)
    expect(p.cameraStats.e).toBeGreaterThan(0)
    expect(p.cameraStats.e).toBeLessThan(0.05)
    expect(p.ties.n).toBeGreaterThan(500)
    expect(logs.some(([l, m]) => l === 'info' && m.startsWith('A posteriori precision'))).toBe(true)
  }, 120_000)
})

describe('retriangulatePairs / mergeSplitTracks (A3)', () => {
  // Three cameras looking at a world point W; keypoint index 0 in each is W's
  // exact projection, so reprojection is zero and gates always pass.
  const W = [0, 0, 10]
  const Rs = [rotY(0), rotY(0.15), rotY(-0.15)]
  const centers = [
    [0, 0, 0],
    [2, 0, 0],
    [-2, 0, 0],
  ]
  const ts = Rs.map((R, i) => mv(R, centers[i]).map((v) => -v))
  const uuids = ['c0', 'c1', 'c2']
  const cameras = new Map(uuids.map((u, i) => [u, { R: Rs[i], t: ts[i], K: Kobj }]))
  const kpSets = uuids.map((u, i) => keypointSetFrom([project(Rs[i], ts[i], W)])) // one kp each
  const keypointsAt = (img) => kpSets[img] ?? null

  it('retriangulates an unassigned match into a new 2-view point', async () => {
    const { tracks, ids } = tracksFrom([], uuids)
    const triangulate = async () => [{ x: W[0], y: W[1], z: W[2], srcIdx: 0 }]
    const { added } = await retriangulatePairs({
      tracks,
      ids,
      cameras,
      pairs: [{ idA: 'c0', idB: 'c1', matches: [[0, 0]] }],
      keypointsAt,
      maxReprojPx: 2,
      triangulate,
    })
    expect(added).toBe(1)
    const pts = pointsOf(tracks, ids)
    expect(pts).toHaveLength(1)
    expect([...pts[0].views.entries()].sort()).toEqual([
      ['c0', 0],
      ['c1', 0],
    ])
  })

  it('rejects a retriangulated point that reprojects outside the gate', async () => {
    const { tracks, ids } = tracksFrom([], uuids)
    const triangulate = async () => [{ x: 5, y: 5, z: 10, srcIdx: 0 }] // wrong position
    const { added } = await retriangulatePairs({
      tracks,
      ids,
      cameras,
      pairs: [{ idA: 'c0', idB: 'c1', matches: [[0, 0]] }],
      keypointsAt,
      maxReprojPx: 2,
      triangulate,
    })
    expect(added).toBe(0)
    expect(tracks.liveCount()).toBe(0)
  })

  it('rejects a low-parallax point even when it reprojects perfectly', async () => {
    const { tracks, ids } = tracksFrom([], uuids)
    const triangulate = async () => [{ x: W[0], y: W[1], z: W[2], srcIdx: 0 }]
    const { added, lowParallax } = await retriangulatePairs({
      tracks,
      ids,
      cameras,
      pairs: [{ idA: 'c0', idB: 'c1', matches: [[0, 0]] }],
      keypointsAt,
      maxReprojPx: 2,
      minTriAngleDeg: 20,
      triangulate,
    })
    expect(added).toBe(0)
    expect(lowParallax).toBe(1)
    expect(tracks.liveCount()).toBe(0)
  })

  it('solves a rolling-shutter pair through the cameras each row was read by', async () => {
    const { triangulateDlt } = await import('./reconstruction.js')
    // The camera moves 0.6 units across one readout, 10 units from the points: its edge
    // rows are seen from well off the frame's middle pose.
    const rs = { v: [12, 0, 0], h: META.height, tau: 0.05 }
    const rsCams = new Map(uuids.map((u, i) => [u, { R: Rs[i], t: ts[i], K: Kobj, rs }]))
    const world = []
    for (let i = 0; i < 25; i++) world.push([((i % 5) - 2) * 1.2, (Math.floor(i / 5) - 2) * 1.2, 10])
    const seen = (u) => world.map((X) => projectPoint(rsCams.get(u), ...X)).map((p) => ({ x: p.u, y: p.v }))
    const sets = [keypointSetFrom(seen('c0')), keypointSetFrom(seen('c1'))]
    const { tracks, ids } = tracksFrom([], uuids)
    const { added } = await retriangulatePairs({
      tracks,
      ids,
      cameras: rsCams,
      pairs: [{ idA: 'c0', idB: 'c1', matches: world.map((_, i) => [i, i]) }],
      keypointsAt: (img) => sets[img] ?? null,
      maxReprojPx: 1,
      triangulate: triangulateDlt,
    })
    expect(added).toBe(world.length)
    let worst = 0
    for (const p of pointsOf(tracks, ids)) {
      const X = world[p.views.get('c0')]
      worst = Math.max(worst, Math.hypot(p.x - X[0], p.y - X[1], p.z - X[2]))
    }
    expect(worst).toBeLessThan(1e-6)
  })

  it('triangulates only the matches `only` accepts (the rescue’s pass for stalled photos)', async () => {
    const triangulate = async () => [{ x: W[0], y: W[1], z: W[2], srcIdx: 0 }]
    const run = async (only) => {
      const { tracks, ids } = tracksFrom([], uuids)
      const seen = []
      const { added } = await retriangulatePairs({
        tracks,
        ids,
        cameras,
        pairs: [{ idA: 'c0', idB: 'c1', matches: [[0, 0]] }],
        keypointsAt,
        maxReprojPx: 2,
        triangulate,
        only: (iA, a, iB, b) => (seen.push([iA, a, iB, b]), only(ids, iA, a, iB, b)),
      })
      return { added, seen, ids }
    }
    const refused = await run(() => false)
    expect(refused.added).toBe(0)
    // It is asked about each match with both endpoints (image index, keypoint index).
    expect(refused.seen).toEqual([[refused.ids.img('c0'), 0, refused.ids.img('c1'), 0]])
    // Wanted when one endpoint is a keypoint of c1 (a photo a stalled one matches).
    const wanted = await run((ids, iA, a, iB, b) => iB === ids.img('c1') && b === 0)
    expect(wanted.added).toBe(1)
  })

  it('merges two points that are the same feature split across a match', () => {
    const p1 = {
      ...ptAt(W),
      views: new Map([
        ['c0', 0],
        ['c1', 0],
      ]),
    }
    const p2 = { ...ptAt(W), views: new Map([['c2', 0]]) }
    const { tracks, ids } = tracksFrom([p1, p2], uuids)
    const res = mergeSplitTracks({
      tracks,
      ids,
      cameras,
      pairs: [{ idA: 'c0', idB: 'c2', matches: [[0, 0]] }], // links p1(c0) ↔ p2(c2)
      keypointsAt,
      maxReprojPx: 2,
    })
    expect(res.merged).toBe(1)
    const pts = pointsOf(tracks, ids)
    expect(pts).toHaveLength(1)
    expect([...pts[0].views.keys()].sort()).toEqual(['c0', 'c1', 'c2'])
  })

  it('does not merge when the union would put two keypoints in one image', () => {
    const p1 = {
      ...ptAt(W),
      views: new Map([
        ['c0', 0],
        ['c2', 0],
      ]),
    }
    const p2 = { ...ptAt(W), views: new Map([['c2', 1]]) } // c2 already in p1 at kp 0
    const { tracks, ids } = tracksFrom([p1, p2], uuids)
    const res = mergeSplitTracks({
      tracks,
      ids,
      cameras,
      pairs: [{ idA: 'c0', idB: 'c2', matches: [[0, 1]] }],
      // c2's keypoint 1 sits at W's projection too.
      keypointsAt: (img) =>
        img === 2 ? keypointSetFrom([project(Rs[2], ts[2], W), project(Rs[2], ts[2], W)]) : keypointsAt(img),
      maxReprojPx: 2,
    })
    expect(res.merged).toBe(0)
    expect(tracks.liveCount()).toBe(2)
  })
})

// COLMAP-style track completion (one-endpoint-assigned matches), tested directly.
describe('completeTracks', () => {
  // Four cameras around world point W. Keypoint 0 in each image is W's exact
  // projection; keypoint 1 is a decoy 40 px away (a wrong match).
  const W = [0, 0, 10]
  const Rs = [rotY(0), rotY(0.15), rotY(-0.15), rotY(0.3)]
  const centers = [
    [0, 0, 0],
    [2, 0, 0],
    [-2, 0, 0],
    [4, 0, 1],
  ]
  const ts = Rs.map((R, i) => mv(R, centers[i]).map((v) => -v))
  const uuids = ['c0', 'c1', 'c2', 'c3']
  const cameras = new Map(uuids.map((u, i) => [u, { R: Rs[i], t: ts[i], K: Kobj }]))
  const kpSets = uuids.map((u, i) => {
    const k = project(Rs[i], ts[i], W)
    return keypointSetFrom([k, { x: k.x + 40, y: k.y }])
  })
  const keypointsAt = (img) => kpSets[img] ?? null
  const twoView = () => ({
    ...ptAt(W),
    views: new Map([
      ['c0', 0],
      ['c1', 0],
    ]),
  })
  // A store holding `points`, and completeTracks over it; returns the result and the
  // points read back.
  const run = (points, { pairs, cameras: cams = cameras, maxRounds, keypointsAt: kpAt = keypointsAt }) => {
    const { tracks, ids } = tracksFrom(points, uuids)
    const res = completeTracks({ tracks, ids, cameras: cams, pairs, keypointsAt: kpAt, maxReprojPx: 2, maxRounds })
    return { res, pts: pointsOf(tracks, ids), tracks, ids }
  }

  it('adds the unassigned endpoint of a one-endpoint match and counts the lift', () => {
    const { res, pts } = run([twoView()], { pairs: [{ idA: 'c0', idB: 'c2', matches: [[0, 0]] }] })
    expect(res).toMatchObject({ added: 1, lifted: 1 })
    expect([...pts[0].views.entries()].sort()).toEqual([
      ['c0', 0],
      ['c1', 0],
      ['c2', 0],
    ])
  })

  it('chains across rounds (A↔C enables C↔D) until nothing more is added', () => {
    // c2↔c3 comes first, so in round 1 neither endpoint is assigned yet.
    const pairs = [
      { idA: 'c2', idB: 'c3', matches: [[0, 0]] },
      { idA: 'c0', idB: 'c2', matches: [[0, 0]] },
    ]
    const one = run([twoView()], { pairs, maxRounds: 1 })
    expect(one.res.added).toBe(1)
    expect(one.pts[0].views.has('c3')).toBe(false)
    const many = run([twoView()], { pairs, maxRounds: 5 })
    expect(many.res).toMatchObject({ added: 2, rounds: 3, lifted: 1 })
    expect([...many.pts[0].views.keys()].sort()).toEqual(['c0', 'c1', 'c2', 'c3'])
  })

  it('rejects an observation outside the reprojection gate', () => {
    const { res, pts } = run([twoView()], { pairs: [{ idA: 'c0', idB: 'c2', matches: [[0, 1]] }] })
    expect(res.added).toBe(0)
    expect(pts[0].views.has('c2')).toBe(false)
  })

  it('never gives a track a second keypoint in the same image, and skips both/neither-assigned matches', () => {
    const pt = {
      ...ptAt(W),
      views: new Map([
        ['c0', 0],
        ['c2', 0],
      ]),
    }
    const other = { ...ptAt(W), views: new Map([['c1', 1]]) }
    const { res, pts } = run([pt, other], {
      pairs: [
        { idA: 'c0', idB: 'c2', matches: [[0, 1]] }, // c2 already in the track (kp 0)
        { idA: 'c0', idB: 'c1', matches: [[0, 1]] }, // both endpoints assigned → merge's job
        { idA: 'c1', idB: 'c3', matches: [[0, 0]] }, // neither assigned → retriangulation's job
      ],
      // c2's keypoint 1 is no decoy here: it sits on W's projection as well.
      keypointsAt: (img) =>
        img === 2 ? mapPositions(kpSets[2], (x, y, k) => (k === 1 ? { x: x - 40, y } : { x, y })) : keypointsAt(img),
    })
    expect(res.added).toBe(0)
    expect(pts[0].views.get('c2')).toBe(0)
  })

  it('ignores pairs with an unregistered image', () => {
    const partial = new Map([...cameras].filter(([u]) => u !== 'c3'))
    const { res, pts } = run([twoView()], {
      cameras: partial,
      pairs: [
        { idA: 'c0', idB: 'c3', matches: [[0, 0]] }, // c3 not registered
        { idA: 'c1', idB: 'c2', matches: [[0, 0]] },
      ],
    })
    expect(res).toMatchObject({ added: 1 })
    expect(pts[0].views.has('c3')).toBe(false)
    expect(pts[0].views.get('c2')).toBe(0)
  })

  it("claims the added keypoint in the store's live index", () => {
    const { tracks, ids } = run([twoView()], { pairs: [{ idA: 'c1', idB: 'c2', matches: [[0, 0]] }] })
    expect(tracks.pointAt(ids.img('c2'), 0)).toBe(0)
  })
})

describe('cloneSfmInput', () => {
  const input = () => ({
    images: [{ uuid: 'a', kp: keypointSetFrom([{ x: 1, y: 2 }]), descU8: new Uint8Array(128).fill(7) }],
    pairs: [{ idA: 'a', idB: 'b', matches: new Uint32PairList(Uint32Array.from([0, 0, 1, 1])) }],
  })

  it('shares the immutable descriptors and keypoint sets, copies everything a run mutates', () => {
    const src = input()
    const copy = cloneSfmInput(src)
    expect(copy.images[0].descU8).toBe(src.images[0].descU8) // shared, not cloned
    expect(copy.images[0].kp).toBe(src.images[0].kp) // shared too: sets are never written
    expect(copy.images[0]).not.toBe(src.images[0])
    copy.images[0].kp = mapPositions(copy.images[0].kp, (x, y) => ({ x: x + 98, y })) // a fold…
    expect(src.images[0].kp.xy[0]).toBe(1) // …replaces the copy's set; the pristine input is intact
    expect(src.images[0].descU8).toBeInstanceOf(Uint8Array) // the original still has it
    expect(copy.pairs[0].matches).toBeInstanceOf(Uint32PairList)
  })

  it('re-wraps packed matches when cloning a bare pair list (secondary jobs)', () => {
    const pairs = cloneSfmInput(input().pairs)
    expect(pairs[0].matches).toBeInstanceOf(Uint32PairList)
    expect(pairs[0].matches.length).toBe(2)
  })

  it('shares descriptors when cloning a bare image list', () => {
    const src = input().images
    expect(cloneSfmInput(src)[0].descU8).toBe(src[0].descU8)
  })
})

describe('pruneFinalTwoViewTracks', () => {
  const track = (views) => ({ x: 0, y: 0, z: 1, views: new Map(views.map((u, i) => [u, i])) })

  it('removes uncorroborated 2-view points when a healthy multi-view core exists', () => {
    const strong = Array.from({ length: 80 }, () => track(['a', 'b', 'c']))
    const fragile = Array.from({ length: 20 }, () => track(['a', 'b']))
    const { tracks, ids } = tracksFrom([...strong, ...fragile], ['a', 'b', 'c'])
    const res = pruneFinalTwoViewTracks(tracks)
    expect(res.applied).toBe(true)
    expect(res.removed).toBe(20)
    const pts = pointsOf(tracks, ids)
    expect(pts).toHaveLength(80)
    expect(pts.every((pt) => pt.views.size >= 3)).toBe(true)
  })

  it('keeps a 2-view point that is the only coverage of its image area', () => {
    // 80 corroborated tracks all observed in the left half of every image; 20 two-view
    // points in the empty right half of image a, 20 more inside the covered half.
    const kpsByImg = { a: [], b: [], c: [] }
    const at = (img, x, y) => {
      kpsByImg[img].push({ x, y })
      return kpsByImg[img].length - 1
    }
    const pts = []
    for (let i = 0; i < 80; i++) {
      const x = 10 + (i % 8) * 50,
        y = 10 + Math.floor(i / 8) * 90
      pts.push({
        x: 0,
        y: 0,
        z: 1,
        views: new Map([
          ['a', at('a', x, y)],
          ['b', at('b', x, y)],
          ['c', at('c', x, y)],
        ]),
      })
    }
    for (let i = 0; i < 20; i++)
      pts.push({
        x: 0,
        y: 0,
        z: 1,
        views: new Map([
          ['a', at('a', 600 + i * 15, 400)],
          ['b', at('b', 600 + i * 15, 400)],
        ]),
      })
    for (let i = 0; i < 20; i++)
      pts.push({
        x: 0,
        y: 0,
        z: 1,
        views: new Map([
          ['a', at('a', 12 + (i % 8) * 50, 12 + Math.floor(i / 8) * 90)],
          ['b', at('b', 12 + (i % 8) * 50, 12 + Math.floor(i / 8) * 90)],
        ]),
      })
    const { tracks, ids } = tracksFrom(pts, ['a', 'b', 'c'], { kpCount: 200 })
    const sets = Object.fromEntries(Object.entries(kpsByImg).map(([k, v]) => [k, keypointSetFrom(v)]))
    const keypointsAt = (img) => sets[ids.uuid(img)]
    const res = pruneFinalTwoViewTracks(tracks, { keypointsAt, coverageGrid: 4 })
    expect(res.applied).toBe(true)
    expect(res.keptForCoverage).toBe(20)
    expect(res.removed).toBe(20)
    expect(tracks.liveCount()).toBe(100)
  })

  it('keeps 2-view points when pruning would erase a weak or tiny model', () => {
    const strong = Array.from({ length: 10 }, () => track(['a', 'b', 'c']))
    const fragile = Array.from({ length: 90 }, () => track(['a', 'b']))
    const { tracks } = tracksFrom([...strong, ...fragile], ['a', 'b', 'c'])
    const res = pruneFinalTwoViewTracks(tracks)
    expect(res.applied).toBe(false)
    expect(res.removed).toBe(0)
    expect(tracks.liveCount()).toBe(100)
  })
})

function ptAt([x, y, z]) {
  return { x, y, z }
}

// ── F4: fiducial interior orientation ─────────────────────────────────────────
// A synthetic film scene: each "scan" is a rotated/offset copy of the same
// canonical camera. The pipeline must fit each image's scan→canonical affine
// from the clicked fiducials, reconstruct in the shared canonical frame, and
// report a canonical K equal to focalMm ÷ pitch.
describe('reconstruct (film scans, fiducial interior orientation)', () => {
  const FID = {
    marks: [
      { id: 'F1', xMm: -106, yMm: -106 },
      { id: 'F2', xMm: 106, yMm: -106 },
      { id: 'F3', xMm: 106, yMm: 106 },
      { id: 'F4', xMm: -106, yMm: 106 },
    ],
    ppxMm: 0,
    ppyMm: 0,
    focalMm: 153,
  }
  const SLOTS = ['corner-tl', 'corner-tr', 'corner-br', 'corner-bl']
  const CAL = {
    ...FID,
    transform: 'affine',
    slotMap: Object.fromEntries(SLOTS.map((slot, i) => [slot, FID.marks[i].id])),
  }
  const PITCH = 0.02 // mm/px
  const frame = canonicalFrame(FID, PITCH)
  const cK = frame.K // { fx = 153/0.02 = 7650, fy, cx, cy }
  const cKINV = [
    [1 / cK.fx, 0, -cK.cx / cK.fx],
    [0, 1 / cK.fy, -cK.cy / cK.fy],
    [0, 0, 1],
  ]

  // Project world point through pose into the CANONICAL pixel frame.
  const projC = (R, t, X) => {
    const c = mv(R, X).map((v, i) => v + t[i])
    if (c[2] <= 0) return null
    return { x: cK.fx * (c[0] / c[2]) + cK.cx, y: cK.fy * (c[1] / c[2]) + cK.cy }
  }
  // canonical px → camera mm (inverse of canonicalFrame's mm→px map).
  const c2mm = (p) => [frame.originX + p.x * PITCH, frame.originY + p.y * PITCH]
  // camera mm → scan px for a scanner placement (rotation θ, offset ox/oy).
  const mm2scan = (mm, th, ox, oy) => {
    const c = Math.cos(th),
      s = Math.sin(th)
    return { x: (c * mm[0] - s * mm[1]) / PITCH + ox, y: (s * mm[0] + c * mm[1]) / PITCH + oy }
  }
  // Fundamental in the canonical frame (keypoints land there after the fiducial move).
  const fundC = (Ri, ti, Rj, tj) => {
    const Rrel = mul(Rj, T(Ri))
    const trel = tj.map((v, k) => v - mv(Rrel, ti)[k])
    const E = mul(skew(trel), Rrel)
    return mul(mul(T(cKINV), E), cKINV)
  }

  it('registers all film cameras and reports canonical K = focal ÷ pitch', async () => {
    const rng = mulberry32(11)
    const N = 60
    const world = Array.from({ length: N }, () => [(rng() - 0.5) * 4, (rng() - 0.5) * 3, 8 + rng() * 4])
    const centers = [
      [0, 0, 0],
      [2, 0, 0],
      [-2, 0, 0],
    ]
    const Rs = [rotY(0), rotY(0.15), rotY(-0.15)]
    const ts = Rs.map((R, i) => mv(R, centers[i]).map((v) => -v))
    const uuids = ['f0', 'f1', 'f2']
    // Each scan gets its own placement: rotation + offset (the scanner geometry
    // the fit must remove). Noise-free ⇒ the fit is exact, so post-move keypoints
    // land exactly in the canonical frame.
    const scan = [
      { th: 0.0, ox: 40, oy: -25 },
      { th: 0.08, ox: -60, oy: 30 },
      { th: -0.05, ox: 15, oy: 55 },
    ]

    const images = uuids.map((uuid, ci) => {
      const kpCanon = world.map((X) => projC(Rs[ci], ts[ci], X))
      const { th, ox, oy } = scan[ci]
      return {
        uuid,
        name: uuid,
        kpStatus: 'done',
        meta: { width: frame.width, height: frame.height },
        sensor: { kind: 'film', fiducialCalibration: CAL },
        // Keypoints are stored in SCAN space (what the app persists).
        keypoints: kpCanon.map((p) => mm2scan(c2mm(p), th, ox, oy)),
        // Detection stores anonymous raster slots; calibration assigns metric IDs.
        fiducialDetections: FID.marks.map((m, i) => {
          const s = mm2scan([m.xMm, m.yMm], th, ox, oy)
          return { slot: SLOTS[i], px: s.x, py: s.y, confidence: 1 }
        }),
      }
    })
    for (const img of images) expect(img.keypoints.every(Boolean)).toBe(true)

    const matches = world.map((_, i) => [i, i])
    const pairs = []
    for (let a = 0; a < 3; a++)
      for (let b = a + 1; b < 3; b++) {
        pairs.push({
          idA: uuids[a],
          idB: uuids[b],
          F: fundC(Rs[a], ts[a], Rs[b], ts[b]),
          matches,
          inlierCount: N,
          status: 'done',
        })
      }

    const out = await reconstruct(
      { images, pairs, settings: { baIterations: 0 } },
      { onLog: () => {}, onProgress: () => {} },
    )

    expect(out.status).toBe('done')
    expect(out.cameras).toHaveLength(3)
    // Canonical K equals focalMm ÷ pitch, shared by every film camera.
    for (const cam of out.cameras) {
      expect(cam.K.fx).toBeCloseTo(FID.focalMm / PITCH, 3)
      expect(cam.K.cx).toBeCloseTo(cK.cx, 3)
      expect(cam.K.cy).toBeCloseTo(cK.cy, 3)
    }
    // Reprojection (in the canonical frame) is sub-pixel — the scan geometry was
    // removed exactly at ingest.
    const camByUuid = new Map(out.cameras.map((c) => [c.uuid, c]))
    const residuals = []
    for (let i = 0; i < out.points.length; i++) {
      const X = out.points.xyz(i)
      out.points.forEachView(i, (uuid, kpIdx) => {
        const cam = camByUuid.get(uuid)
        const c = mv(cam.R, X).map((v, i) => v + cam.t[i])
        const u = cK.fx * (c[0] / c[2]) + cK.cx
        const v = cK.fy * (c[1] / c[2]) + cK.cy
        const kpCanon = projC(Rs[uuids.indexOf(uuid)], ts[uuids.indexOf(uuid)], world[kpIdx])
        residuals.push(Math.hypot(u - kpCanon.x, v - kpCanon.y))
      })
    }
    residuals.sort((a, b) => a - b)
    expect(residuals[residuals.length >> 1]).toBeLessThan(1.0)

    // The run records a per-image scan→canonical transform for the dense stage.
    expect(out.summary.fiducialTransforms).toHaveLength(3)
    expect(new Set(out.summary.fiducialTransforms.map((t) => t.uuid))).toEqual(new Set(uuids))
  })
})

// ── Self-calibration bookkeeping ────────────────────────────────────────────────
// Every observation of a result as { uuid, kp, x, y, X }: the keypoint index, the
// (folded) pixel the model was fitted to, and the point it belongs to.
function resultObservations(out) {
  const { pos, viewUuids, vcount, vcam, vkp, vx, vy } = out.points.columns()
  const obs = []
  let j = 0
  for (let i = 0; i < out.points.length; i++) {
    const X = { x: pos[3 * i], y: pos[3 * i + 1], z: pos[3 * i + 2] }
    for (const end = j + vcount[i]; j < end; j++) {
      obs.push({ uuid: viewUuids[vcam[j]], kp: vkp[j], x: vx[j], y: vy[j], X })
    }
  }
  return obs
}

// Reprojection residuals of the COMMITTED model: pinhole camera K against the folded
// keypoints — what every downstream consumer measures. Sorted ascending.
function committedResiduals(out, uuid = null) {
  const cams = new Map(out.cameras.map((c) => [c.uuid, c]))
  const res = []
  for (const o of resultObservations(out)) {
    if (uuid && o.uuid !== uuid) continue
    const q = projectPoint(cams.get(o.uuid), o.X.x, o.X.y, o.X.z)
    if (q) res.push(Math.hypot(q.u - o.x, q.v - o.y))
  }
  return res.sort((a, b) => a - b)
}
const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.round(q * (sorted.length - 1)))]

// What dense and the GCP tools do with the run record: undistort the pristine
// keypoint with the image's composed self-cal bag about the camera's FINAL K. It must
// land where the sparse fold put it. Returns the per-observation mismatch (px), sorted.
function recordMismatch(out, pristineByUuid) {
  const cams = new Map(out.cameras.map((c) => [c.uuid, c]))
  const rec = out.summary.selfCalDistortion
  const bagOf = (uuid, sensorId) => rec.find((d) => (d.imageUuid ? d.imageUuid === uuid : d.sensorId === sensorId))
  const err = []
  for (const o of resultObservations(out)) {
    const { kps, sensorId } = pristineByUuid.get(o.uuid)
    const bag = bagOf(o.uuid, sensorId)
    const u = undistortPixel(kps[o.kp].x, kps[o.kp].y, cams.get(o.uuid).K, bag)
    err.push(Math.hypot(u.x - o.x, u.y - o.y))
  }
  return err.sort((a, b) => a - b)
}
const pristineOf = (images) =>
  new Map(images.map((im) => [im.uuid, { kps: im.keypoints, sensorId: im.sensorId ?? null }]))

describe('reconstruct — self-calibration propagation and bookkeeping', () => {
  // A 4×6 EXIF-only block, no lens distortion, EXIF focal 6 % long. Focal-only
  // self-calibration used to reach only the cameras already registered: Kmap (what
  // every later PnP reads) kept the nominal focal, and the crate's per-group focal
  // SCALE then kept the early and late cameras apart for good (fx spread over
  // 1178.7–1265.2 px on one sensor; true 1221).
  // Brown's decentring under auto self-calibration is a measured choice
  // (bundleSession.js, selfCalDecentringMinGain): a block shot through a decentred lens
  // keeps p1, p2 and recovers them; through a centred one it drops them, and the solved
  // lens has none (they would only trade with the poses).
  for (const [what, dist, expectKept] of [
    ['a decentred lens', { k1: -0.05, k2: 0.008, p1: 0.0025, p2: -0.0015 }, true],
    ['a centred lens', { k1: -0.05, k2: 0.008 }, false],
  ]) {
    it(`auto self-calibration ${expectKept ? 'keeps' : 'drops'} p1, p2 on ${what}`, async () => {
      const sc = aerialBlock({ seed: 11, rows: 4, cols: 6, nPoints: 2500, dist })
      const logs = []
      const out = await reconstruct(
        { images: sc.images, pairs: sc.pairs, settings: { secondaryModels: false } },
        { onLog: (m) => logs.push(String(m)) },
      )
      expect(out.status).toBe('done')
      expect(out.cameras.length).toBe(24)
      expect(logs.some((m) => new RegExp(`decentring p1, p2 ${expectKept ? 'kept' : 'dropped'}`).test(m))).toBe(true)
      const [row] = out.summary.selfCalDistortion
      expect(row.full).toBe(true)
      if (expectKept) {
        expect(Math.abs(row.p1 - dist.p1)).toBeLessThan(5e-4)
        expect(Math.abs(row.p2 - dist.p2)).toBeLessThan(5e-4)
      } else {
        expect(row.p1).toBe(0)
        expect(row.p2).toBe(0)
      }
      expect(Math.abs(row.k1 - dist.k1)).toBeLessThan(0.01)
    }, 120_000)
  }

  // Survey-grade camera positions keep p1, p2 without the trial (tuning.js
  // selfCalDecentringHeldSigma); positions at consumer-GPS accuracy still go through it.
  // Either way the solved decentring is the lens's: recovered on a decentred one, ~0 on
  // a centred one.
  for (const [what, dist, sigma, expectLog] of [
    [
      'a decentred lens, RTK positions',
      { k1: -0.05, k2: 0.008, p1: 0.0025, p2: -0.0015 },
      0.05,
      'kept without a trial',
    ],
    ['a centred lens, RTK positions', { k1: -0.05, k2: 0.008 }, 0.05, 'kept without a trial'],
    ['a centred lens, consumer GPS', { k1: -0.05, k2: 0.008 }, 5, 'dropped'],
  ]) {
    it(`decides p1, p2 on ${what}`, async () => {
      const sc = aerialBlock({ seed: 11, rows: 4, cols: 6, nPoints: 2500, dist, priors: true })
      const cameraPriors = sc.cameraPriors.map((p) => ({ ...p, accuracyX: sigma, accuracyY: sigma, accuracyZ: sigma }))
      const logs = []
      const out = await reconstruct(
        { images: sc.images, pairs: sc.pairs, cameraPriors, settings: { secondaryModels: false } },
        { onLog: (m) => logs.push(String(m)) },
      )
      expect(out.status).toBe('done')
      expect(logs.some((m) => m.includes(`decentring p1, p2 ${expectLog}`))).toBe(true)
      const [row] = out.summary.selfCalDistortion
      expect(Math.abs(row.p1 - (dist.p1 ?? 0))).toBeLessThan(5e-4)
      expect(Math.abs(row.p2 - (dist.p2 ?? 0))).toBeLessThan(5e-4)
    }, 120_000)
  }

  for (const mode of ['f', 'f,cxcy']) {
    it(`propagates a '${mode}' self-calibration to every image of the sensor`, async () => {
      const sc = aerialBlock({ seed: 3, rows: 4, cols: 6, nPoints: 2500, dist: { k1: 0, k2: 0 }, focalError: 1.06 })
      const out = await reconstruct(
        { images: sc.images, pairs: sc.pairs, settings: { refineIntrinsics: mode, secondaryModels: false } },
        { onLog: () => {} },
      )
      expect(out.status).toBe('done')
      expect(out.cameras.length).toBe(24)
      const spread = (key) =>
        Math.max(...out.cameras.map((c) => c.K[key])) - Math.min(...out.cameras.map((c) => c.K[key]))
      expect(spread('fx')).toBeLessThan(0.01)
      expect(spread('fy')).toBeLessThan(0.01)
      if (mode.includes('cxcy')) {
        expect(spread('cx')).toBeLessThan(0.01)
        expect(spread('cy')).toBeLessThan(0.01)
      }
      const [rec] = out.summary.intrinsics
      expect(rec.fxFinal).toBeCloseTo(out.cameras[0].K.fx, 3)
      expect(Math.abs(rec.fxFinal - sc.truth.Ktrue.fx) / sc.truth.Ktrue.fx).toBeLessThan(0.02)
      // Each solved term's σ is kept, and only those: the focal's is the run's focal σ,
      // the principal point has one only when it was solved, the held lens none.
      expect(rec.lensSigma.fx).toBe(rec.fxSigma)
      expect(Object.keys(rec.lensSigma).sort()).toEqual(mode.includes('cxcy') ? ['cx', 'cy', 'fx'] : ['fx'])
    }, 120_000)
  }

  // Images without a sensor are each their own intrinsics group in the crate, so BA
  // estimated a k1 per camera — which the fold then skipped (`g < 0`) while zeroing it
  // on K: the jointly refined focal was kept, the distortion it was fitted with thrown
  // away (BA 0.03 → 0.00 px, committed pinhole model median 0.12 / p95 0.61 / max 1.50).
  it('folds and records the self-calibrated distortion of cameras without a sensor', async () => {
    const { images, pairs, uuids } = k1Scene(null)
    const logs = []
    const out = await reconstruct(
      { images, pairs, settings: { baIterations: 40, refineIntrinsics: 'f,k1', filterMaxReprojPx: 30 } },
      { onLog: (m) => logs.push(m) },
    )
    expect(out.status).toBe('done')
    expect(out.cameras).toHaveLength(3)
    for (const c of out.cameras) expect(c.K.k1 || 0).toBe(0)
    const res = committedResiduals(out)
    expect(quantile(res, 0.5)).toBeLessThan(0.05)
    expect(quantile(res, 0.95)).toBeLessThan(0.15)
    expect(res.at(-1)).toBeLessThan(0.4)
    expect(logs.some((m) => /re-derived \d+ images?. keypoints from the recorded pixels/.test(m))).toBe(true)
    // One record per sensorless image, keyed by the image.
    const recs = out.summary.selfCalDistortion
    expect(recs.map((d) => d.imageUuid).sort()).toEqual([...uuids].sort())
    for (const d of recs) {
      expect(d.sensorId).toBeNull()
      expect(Math.abs(d.k1 - -0.05)).toBeLessThan(0.02)
    }
    expect(quantile(recordMismatch(out, pristineOf(images)), 0.95)).toBeLessThan(0.05)
  })

  // The fold used the FIRST camera's refined K for every image of the group, though the
  // crate keeps each camera's own focal (a group scale × its seed focal). A sensor whose
  // images resolve different nominal focals (EXIF per image) had the others' keypoints
  // undistorted about the wrong K, and the record dense reads matched only the first.
  it('folds each camera about its own refined K', async () => {
    const { images, pairs } = k1Scene('sensorA', { focal35: [35, 35, 37] })
    const out = await reconstruct(
      { images, pairs, settings: { baIterations: 40, refineIntrinsics: 'f,k1', filterMaxReprojPx: 30 } },
      { onLog: () => {} },
    )
    expect(out.status).toBe('done')
    const fx = new Map(out.cameras.map((c) => [c.uuid, c.K.fx]))
    expect(fx.get('c2') / fx.get('c0')).toBeCloseTo(37 / 35, 3)
    // Every image was folded with the same bag about its own K, so one record about
    // each camera's final K reproduces every fold (was p95 0.039 / max 0.169 px).
    const err = recordMismatch(out, pristineOf(images))
    expect(quantile(err, 0.95)).toBeLessThan(0.005)
    expect(err.at(-1)).toBeLessThan(0.02)
  })

  // The composed record was refitted only in passes that refined k1, about THAT pass's
  // K. A later accepted BA that moves the focal without k1 (here the camera-prior BA
  // re-estimating 'f') left it normalised by a K the cameras no longer have, so dense
  // (final K + record) no longer reproduced the sparse fold.
  it('keeps the composed distortion record consistent with the final K', async () => {
    const sc = aerialBlock({ seed: 7, rows: 4, cols: 6, priors: true, focalError: 1.04 })
    const logs = []
    const out = await reconstruct(
      {
        images: sc.images,
        pairs: sc.pairs,
        cameraPriors: sc.cameraPriors,
        settings: { refineIntrinsics: 'f,k1', cameraPriorRefineIntrinsics: 'f', secondaryModels: false },
      },
      { onLog: (m) => logs.push(m) },
    )
    expect(out.status).toBe('done')
    // The camera-prior pass did move the focal after the last fold.
    expect(
      logs.some((m) => /camera-prior bundle adjustment \(round 1, calibration 'f'\) self-calibration/i.test(m)),
    ).toBe(true)
    expect(out.summary.selfCalDistortion).toHaveLength(1)
    const err = recordMismatch(out, pristineOf(sc.images))
    expect(quantile(err, 0.95)).toBeLessThan(0.01)
  }, 120_000)

  // Film: K lives in the fiducial canonical frame, but the guard measured the principal
  // point against the scan's pixel size. A scan with a generous border (4000×3000 px
  // around a ~1580×1180 px canonical frame) had every self-calibration rejected.
  it('judges film self-calibration in the canonical frame, not the scan', async () => {
    const sc = aerialBlock({ seed: 45, rows: 3, cols: 4, nPoints: 2000, film: true, prefix: 'fm' })
    for (const im of sc.images) im.meta = { width: 4000, height: 3000 }
    const out = await reconstruct(
      { images: sc.images, pairs: sc.pairs, settings: { refineIntrinsics: 'f', secondaryModels: false } },
      { onLog: () => {} },
    )
    expect(out.status).toBe('done')
    const adj = out.summary.selfCal.adjustments
    expect(adj.length).toBeGreaterThan(0)
    for (const a of adj) expect(a.sensors.map((x) => x.rejectionCode)).not.toContain('principal-point')
  }, 120_000)
})

describe('reconstruct — focal pre-solve', () => {
  // No focal anywhere ⇒ resolveK's default-FOV guess (fx = max(w, h)).
  const guessScene = (o = {}) => {
    const sc = aerialBlock({ seed: 3, rows: 3, cols: 5, nPoints: 2000, dist: { k1: 0, k2: 0 }, ...o })
    for (const im of sc.images) im.meta = { width: im.meta.width, height: im.meta.height }
    return sc
  }

  it("leaves the intrinsics alone under refineIntrinsics 'none'", async () => {
    const sc = guessScene()
    const logs = []
    const out = await reconstruct(
      { images: sc.images, pairs: sc.pairs, settings: { refineIntrinsics: 'none', secondaryModels: false } },
      { onLog: (m) => logs.push(m) },
    )
    expect(out.status).toBe('done')
    expect(logs.some((m) => /focal pre-solve/.test(m))).toBe(false)
    for (const c of out.cameras) expect(c.K.fx).toBe(1600)
    expect(out.summary.selfCal.adjustments).toHaveLength(0)
  }, 120_000)

  // Half the block on a calibrated sensor (focal in px — authoritative), half on a
  // sensor with no focal at all. The pre-solve exists for the guess; it must not refit
  // the calibration.
  it('refines only the default-FOV groups', async () => {
    const sc = aerialBlock({ seed: 3, rows: 4, cols: 6, nPoints: 2500, dist: { k1: 0, k2: 0 }, focalError: 1 })
    const { Ktrue } = sc.truth
    sc.images.forEach((im, i) => {
      if (Math.floor(i / 6) % 2 === 0) {
        im.sensorId = 'cal'
        im.sensor = {
          kind: 'digital',
          focal: Ktrue.fx,
          focalUnit: 'px',
          cx: Ktrue.cx,
          cy: Ktrue.cy,
          width: im.meta.width,
          height: im.meta.height,
        }
      } else {
        im.sensorId = 'guess'
        im.meta = { width: im.meta.width, height: im.meta.height }
      }
    })
    const logs = []
    const out = await reconstruct(
      { images: sc.images, pairs: sc.pairs, settings: { refineIntrinsics: 'f', secondaryModels: false } },
      { onLog: (m) => logs.push(m) },
    )
    expect(out.status).toBe('done')
    const pre = out.summary.selfCal.adjustments.filter((a) => /^focal pre-solve/.test(a.label))
    expect(pre.length).toBeGreaterThan(0)
    for (const a of pre) expect(a.sensors.map((x) => x.sensorId)).toEqual(['guess'])
    // The calibrated K was restored, so the poses are re-settled around it.
    expect(logs.some((m) => /^Focal pre-solve re-settle .* RMS/.test(m))).toBe(true)
  }, 120_000)
})

describe('reconstruct — alternate-seed retries', () => {
  // A retry that fails after choosing its seed returns no summary, so its seed never
  // entered the exclusion set and every later retry deterministically repeated it.
  it('excludes the seed of a failed retry from the next one', async () => {
    const { images, pairs } = k1Scene('sensorA')
    const seeds = []
    const out = await reconstruct(
      {
        images,
        pairs,
        settings: { baIterations: 10, refineIntrinsics: 'none', seedRetryMax: 3, seedRetryMinFraction: 2 },
      },
      {
        onLog: (m) => {
          const hit = /^Seed retry (\d+): initial pair (\S+) ↔ (\S+)/i.exec(m)
          if (!hit) return
          seeds.push([hit[2], hit[3]].sort().join('--'))
          throw new Error('injected failure after seed selection')
        },
      },
    )
    expect(out.status).toBe('done')
    expect(seeds.length).toBeGreaterThan(1)
    expect(new Set(seeds).size).toBe(seeds.length)
    const failed = out.summary.attempts.seeds.filter((s) => s.attempt > 0 && s.pair)
    expect(failed.length).toBe(seeds.length)
  })

  // Excluding only the previous seed PAIR let retries re-seed next door, in the part of
  // the match graph already reconstructed (a PUTI sample spent three of four retries in
  // one 5-image group). A retry's seed must bring an image no earlier attempt registered.
  it('seeds a retry outside what earlier attempts registered', async () => {
    const sc = aerialBlock({
      seed: 5,
      rows: 2,
      cols: 4,
      nPoints: 1500,
      blocks: [{ rows: 2, cols: 4, offsetX: 900, offsetY: 0 }],
    })
    const blockOf = (name) => (Number(name.match(/(\d+)/)[1]) < 8 ? 'A' : 'B')
    const out = await reconstruct(
      {
        images: sc.images,
        pairs: sc.pairs,
        settings: { baIterations: 5, refineIntrinsics: 'none', seedRetryMax: 1, seedRetryMinFraction: 2 },
      },
      { onLog: () => {} },
    )
    const [first, retry] = out.summary.attempts.seeds
    expect(retry?.pair).toBeTruthy()
    const blocks = (pair) => new Set(pair.split(' ↔ ').map(blockOf))
    expect(blocks(first.pair).size).toBe(1)
    expect([...blocks(retry.pair)]).not.toEqual([...blocks(first.pair)])
  }, 120_000)
})
