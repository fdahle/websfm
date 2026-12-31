// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, it, expect } from 'vitest'

import initRecon from '../../wasm/reconstruction/reconstruction.js'
import {
  makeP34flat,
  triangulateDlt,
  recoverPose,
  fundamentalToEssential,
  solvePnp,
  pnpSamplesFor,
  bundleAdjust,
  resolveK,
  refineModeMask,
  baSolverFlat,
  lensGroupOfCamera,
  undistortBrownPixels,
  loadReconstructionWasm,
} from './reconstruction.js'
import { undistortPixel, distortPixel } from './distortion.js'

// The wasm glue defaults to fetch()ing its .wasm via a URL, which Node can't do.
// Load the bytes ourselves and hand them to init(); the module-level `wasm` is a
// singleton, so the core module's own init() call then resolves immediately.
beforeAll(async () => {
  const wasmUrl = new URL('../../wasm/reconstruction/reconstruction_bg.wasm', import.meta.url)
  const bytes = await readFile(fileURLToPath(wasmUrl))
  await initRecon({ module_or_path: bytes })
})

const I3 = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
]

// Project a world point into a camera given pose [R|t], to NORMALISED coords
// (no K). x_cam = R·X + t, then divide by depth.
function projectNorm(R, t, X) {
  const xc = R[0][0] * X.x + R[0][1] * X.y + R[0][2] * X.z + t[0]
  const yc = R[1][0] * X.x + R[1][1] * X.y + R[1][2] * X.z + t[1]
  const zc = R[2][0] * X.x + R[2][1] * X.y + R[2][2] * X.z + t[2]
  return { x: xc / zc, y: yc / zc }
}

function matMul3(A, B) {
  const C = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ]
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) C[i][j] += A[i][k] * B[k][j]
  return C
}

// Skew-symmetric [t]_x such that [t]_x · v = t × v.
function crossMat(t) {
  return [
    [0, -t[2], t[1]],
    [t[2], 0, -t[0]],
    [-t[1], t[0], 0],
  ]
}

describe('resolveK (intrinsics resolution)', () => {
  const meta = { width: 10137, height: 9600 }

  it('uses a focal in px directly', () => {
    const K = resolveK(meta, { width: 10137, height: 9600, focal: 6758, focalUnit: 'px' })
    expect(K.fx).toBeCloseTo(6758, 6)
    expect(K.fy).toBeCloseTo(6758, 6)
    expect(K.cx).toBeCloseTo((10137 - 1) / 2, 6) // pixel centres are whole numbers
  })

  it('converts an mm focal via pixel size', () => {
    const K = resolveK(meta, { width: 10137, focal: 152, focalUnit: 'mm', pixelSize: 152 / 6758 })
    expect(K.fx).toBeCloseTo(6758, 3)
  })

  it('reports the implied film width and flags off-standard pitch (Q4)', () => {
    // 0.025mm/px × 10137px = 253mm — wider than standard 230/240mm film.
    const bad = resolveK(meta, { width: 10137, focal: 154, focalUnit: 'mm', pixelSize: 0.025 })
    expect(bad.impliedFilmWidthMm).toBeCloseTo(253.4, 1)
    expect(bad.filmWidthOk).toBe(false)
    // A pitch giving a ~230mm frame is accepted.
    const good = resolveK(meta, { width: 10137, focal: 152, focalUnit: 'mm', pixelSize: 230 / 10137 })
    expect(good.impliedFilmWidthMm).toBeCloseTo(230, 3)
    expect(good.filmWidthOk).toBe(true)
  })

  // A 4 mm wide sensor over 800 px with an 8 mm lens: fx = 1600 px, unlike the default guess.
  // The unit is a number or the text the EXIF reader writes for it.
  it.each([
    ['inches', 2, 5080],
    ['inches in words', 'Inch', 5080],
    ['centimetres', 3, 2000],
    ['centimetres in words', 'Centimeter', 2000],
    ['millimetres', 4, 200],
    ['micrometres', 5, 0.2],
    ['no absolute unit (taken as inches)', 'No absolute unit of measurement', 5080],
    ['an unknown unit (taken as inches)', 99, 5080],
    ['no unit (inches by default)', null, 5080],
  ])('reads the sensor width from a focal-plane resolution in %s', (_name, unit, res) => {
    const exif = { width: 800, height: 600, focalLength: 8, focalPlaneXRes: res, focalPlaneResUnit: unit }
    expect(resolveK(exif).fx).toBeCloseTo(1600, 6)
  })

  it('converts an mm focal via film/sensor format width (film camera)', () => {
    // 152mm focal on a 228mm (9") format, scanned to 10137px wide.
    const K = resolveK(meta, { width: 10137, focal: 152, focalUnit: 'mm', sensorWidthMm: 228 })
    expect(K.fx).toBeCloseTo((152 / 228) * 10137, 3)
    expect(K.source).toMatch(/format/)
  })

  // WS-C2: a declared format comes off a calibration certificate; a scan pitch is
  // typically inferred from the scanner setting and is the value that goes wrong (a
  // 0.025mm/px pitch implies a 253mm frame — no such aerial film exists). So when the
  // sensor table carries both, the format wins and the pitch is ignored.
  it('prefers an explicit film format over the scan pixel pitch when both are set', () => {
    const K = resolveK(meta, {
      width: 10137,
      focal: 152,
      focalUnit: 'mm',
      sensorWidthMm: 230,
      pixelSize: 0.025, // implies a bogus 253mm frame
    })
    expect(K.fx).toBeCloseTo((152 / 230) * 10137, 3)
    expect(K.source).toMatch(/format/)
  })

  it('converts 35mm-equivalent focal by diagonal FOV for portrait 4:3 images', () => {
    const portrait = { width: 3072, height: 4080, focalLength35: 49 }
    const landscape = { width: 4080, height: 3072, focalLength35: 49 }
    const expected = (49 / Math.hypot(36, 24)) * Math.hypot(3072, 4080)

    const portraitK = resolveK(portrait)
    const landscapeK = resolveK(landscape)
    expect(portraitK.fx).toBeCloseTo(expected, 6)
    expect(portraitK.fx).toBeCloseTo(5783.9801, 3)
    expect(landscapeK.fx).toBeCloseTo(portraitK.fx, 6)
  })

  it('preserves the horizontal conversion for landscape 3:2 images', () => {
    const K = resolveK({ width: 6000, height: 4000, focalLength35: 50 })
    expect(K.fx).toBeCloseTo((50 / 36) * 6000, 6)
  })

  it('falls back to a default FOV with no calibration', () => {
    const K = resolveK(meta, null)
    expect(K.fx).toBe(10137) // max(w, h)
    expect(K.source).toMatch(/default FOV/)
  })

  it("guesses a film scan's focal from a 6-inch lens on 9-inch film", () => {
    // Rachel's rolls against their certificates (153.46 mm at 25 µm ≈ 6138 px): a
    // vertical 10141 × 9872 (−3.5 %) and a right oblique 10200 × 10772 scan (−0.3 %).
    const truth = 153.46 / 0.025
    for (const [w, h] of [
      [10141, 9872],
      [10200, 10772],
    ]) {
      const K = resolveK({ width: w, height: h }, { kind: 'film' })
      expect(Math.abs(K.fx / truth - 1)).toBeLessThan(0.04)
      expect(K.source).toMatch(/^default FOV \(film scan/) // still a guess for self-calibration
    }
    // A focal entered without a format or pixel size scales the same scan.
    const K = resolveK({ width: 10141, height: 9872 }, { kind: 'film', focal: 304.8, focalUnit: 'mm' })
    expect(K.fx).toBeCloseTo(2 * resolveK({ width: 10141, height: 9872 }, { kind: 'film' }).fx, 6)
  })
})

describe('triangulateDlt', () => {
  it('recovers known 3D points from two views (no rotation, lateral baseline)', async () => {
    // Camera A at the origin, camera B shifted +1 along world-X (t = -baseline).
    const PA = makeP34flat(I3, [0, 0, 0])
    const PB = makeP34flat(I3, [-1, 0, 0])

    const worldPts = [
      { x: 0.1, y: 0.2, z: 5 },
      { x: -0.3, y: 0.15, z: 6 },
      { x: 0.4, y: -0.2, z: 4 },
      { x: -0.05, y: -0.35, z: 7 },
    ]
    const ptsA = worldPts.map((X) => projectNorm(I3, [0, 0, 0], X))
    const ptsB = worldPts.map((X) => projectNorm(I3, [-1, 0, 0], X))

    const out = await triangulateDlt(ptsA, ptsB, PA, PB)
    expect(out).toHaveLength(worldPts.length)

    out.forEach((p, i) => {
      expect(p.x).toBeCloseTo(worldPts[i].x, 3)
      expect(p.y).toBeCloseTo(worldPts[i].y, 3)
      expect(p.z).toBeCloseTo(worldPts[i].z, 3)
      expect(p.srcIdx).toBe(i)
    })
  })

  it('returns an empty array when given no points', async () => {
    const P = makeP34flat(I3, [0, 0, 0])
    expect(await triangulateDlt([], [], P, P)).toEqual([])
  })
})

// Rotation about the Y axis by `a` radians.
function rotY(a) {
  const c = Math.cos(a),
    s = Math.sin(a)
  return [
    [c, 0, s],
    [0, 1, 0],
    [-s, 0, c],
  ]
}

// A synthetic two-view setup with a known essential matrix. Camera A = [I|0],
// camera B = [Rtrue | ttrue]; a generic rotation + off-axis baseline keeps it
// well away from the degenerate (axis-aligned, no-rotation) case. With identity
// intrinsics, pixel coords equal normalised coords. The data is verified valid:
// epipolar residuals bᵀEa ≈ 1e-16 and trace(EᵀE) = 2|t|² (essential-matrix form).
function syntheticTwoView() {
  const Rtrue = rotY(0.2)
  const ttrue = [1, 0.3, 0.2]
  const E = matMul3(crossMat(ttrue), Rtrue) // E = [t]_x · R
  const Eflat = new Float32Array([E[0][0], E[0][1], E[0][2], E[1][0], E[1][1], E[1][2], E[2][0], E[2][1], E[2][2]])
  const Ka = { fx: 1, fy: 1, cx: 0, cy: 0 }
  const worldPts = [
    { x: 0.2, y: 0.1, z: 5 },
    { x: -0.3, y: 0.2, z: 6 },
    { x: 0.4, y: -0.1, z: 4 },
    { x: -0.2, y: -0.3, z: 7 },
    { x: 0.1, y: 0.35, z: 5.5 },
    { x: -0.4, y: 0.05, z: 4.5 },
    { x: 0.25, y: -0.25, z: 6.5 },
    { x: 0.05, y: 0.15, z: 5 },
  ]
  const ptsA = worldPts.map((X) => projectNorm(I3, [0, 0, 0], X))
  const ptsB = worldPts.map((X) => projectNorm(Rtrue, ttrue, X))
  return { Rtrue, ttrue, Eflat, Ka, ptsA, ptsB }
}

describe('recoverPose', () => {
  it('recovers the ground-truth rotation and translation direction', async () => {
    const { Rtrue, ttrue, Eflat, Ka, ptsA, ptsB } = syntheticTwoView()
    const pose = await recoverPose(ptsA, ptsB, Eflat, Ka)
    expect(pose).not.toBeNull()
    const { R, t } = pose

    // Rotation matches ground truth (cheirality selects the correct candidate).
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) expect(R[i][j]).toBeCloseTo(Rtrue[i][j], 3)

    // R is a proper rotation: orthonormal (R·Rᵀ = I) with det ≈ +1.
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) {
        const d = R[i][0] * R[j][0] + R[i][1] * R[j][1] + R[i][2] * R[j][2]
        expect(d).toBeCloseTo(i === j ? 1 : 0, 4)
      }
    const det =
      R[0][0] * (R[1][1] * R[2][2] - R[1][2] * R[2][1]) -
      R[0][1] * (R[1][0] * R[2][2] - R[1][2] * R[2][0]) +
      R[0][2] * (R[1][0] * R[2][1] - R[1][1] * R[2][0])
    expect(det).toBeCloseTo(1, 4)

    // Translation is recovered only up to scale: a unit vector parallel to ttrue.
    const tn = Math.hypot(...t)
    expect(tn).toBeCloseTo(1, 4)
    const gn = Math.hypot(...ttrue)
    const dot = (t[0] * ttrue[0] + t[1] * ttrue[1] + t[2] * ttrue[2]) / (tn * gn)
    expect(Math.abs(dot)).toBeCloseTo(1, 3)
  })

  it('returns null with fewer than 5 correspondences', async () => {
    const Ka = { fx: 1, fy: 1, cx: 0, cy: 0 }
    const E = new Float32Array(9)
    const pts = [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 0 },
      { x: 0, y: 2 },
    ]
    expect(await recoverPose(pts, pts, E, Ka)).toBeNull()
  })
})

describe('fundamentalToEssential', () => {
  it('reduces to F when both intrinsics are identity', () => {
    // With Ka = Kb = I, E = Kb^T F Ka = F.
    const F = [
      [0, -0.2, 0.1],
      [0.2, 0, -0.3],
      [-0.1, 0.3, 0],
    ]
    const Kid = { fx: 1, fy: 1, cx: 0, cy: 0 }
    const E = fundamentalToEssential(F, Kid, Kid)
    const expected = [0, -0.2, 0.1, 0.2, 0, -0.3, -0.1, 0.3, 0]
    expected.forEach((v, i) => expect(E[i]).toBeCloseTo(v, 5))
  })

  it('applies E = Kb^T · F · Ka', () => {
    const F = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ]
    const Ka = { fx: 2, fy: 3, cx: 5, cy: 7 }
    const Kb = { fx: 11, fy: 13, cx: 17, cy: 19 }
    // Reference multiply in plain JS.
    const Kmat = (K) => [
      [K.fx, 0, K.cx],
      [0, K.fy, K.cy],
      [0, 0, 1],
    ]
    const mul = (A, B) => {
      const C = [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ]
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) C[i][j] += A[i][k] * B[k][j]
      return C
    }
    const kb = Kmat(Kb)
    const kbT = [
      [kb[0][0], kb[1][0], kb[2][0]],
      [kb[0][1], kb[1][1], kb[2][1]],
      [kb[0][2], kb[1][2], kb[2][2]],
    ]
    const ref = mul(kbT, mul(F, Kmat(Ka)))
    const E = fundamentalToEssential(F, Ka, Kb)
    const flat = [ref[0][0], ref[0][1], ref[0][2], ref[1][0], ref[1][1], ref[1][2], ref[2][0], ref[2][1], ref[2][2]]
    flat.forEach((v, i) => expect(E[i]).toBeCloseTo(v, 3))
  })
})

// Deterministic PRNG so the synthetic scenes below are fixed across runs.
function mulberry32(seed) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Realistic-ish intrinsics (≈ a 6000×4000 frame) so coordinate-layout bugs that
// only bite with a non-trivial principal point and focal length get exercised.
const KPIX = { fx: 5833.3, fy: 5833.3, cx: 3000, cy: 2000 }

// Project a world point through pose [R|t] to PIXEL coords (K applied).
function projectPix(R, t, X) {
  const xc = R[0][0] * X[0] + R[0][1] * X[1] + R[0][2] * X[2] + t[0]
  const yc = R[1][0] * X[0] + R[1][1] * X[1] + R[1][2] * X[2] + t[1]
  const zc = R[2][0] * X[0] + R[2][1] * X[1] + R[2][2] * X[2] + t[2]
  return { x: KPIX.fx * (xc / zc) + KPIX.cx, y: KPIX.fy * (yc / zc) + KPIX.cy, z: zc }
}

// Camera centre C → translation t = -R·C, the convention used throughout SfM.
function poseFromCenter(R, C) {
  return [
    -(R[0][0] * C[0] + R[0][1] * C[1] + R[0][2] * C[2]),
    -(R[1][0] * C[0] + R[1][1] * C[1] + R[1][2] * C[2]),
    -(R[2][0] * C[0] + R[2][1] * C[1] + R[2][2] * C[2]),
  ]
}

describe('solvePnp', () => {
  it('recovers a known pose from 3D-2D pixel correspondences', async () => {
    const rng = mulberry32(7)
    const world = Array.from({ length: 40 }, () => [(rng() - 0.5) * 4, (rng() - 0.5) * 3, 8 + rng() * 4])
    const Rtrue = rotY(0.2)
    const ttrue = poseFromCenter(Rtrue, [1.5, 0.3, 0])
    const pts3 = world.map(([x, y, z]) => ({ x, y, z }))
    const pts2 = world.map((X) => projectPix(Rtrue, ttrue, X))

    const pnp = await solvePnp(pts3, pts2, KPIX, { ransacThreshPx: 4.0, maxIters: 200 })
    expect(pnp).not.toBeNull()

    // Rotation and translation recovered (absolute scale, unlike two-view pose).
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) expect(pnp.R[i][j]).toBeCloseTo(Rtrue[i][j], 2)
    pnp.t.forEach((v, i) => expect(v).toBeCloseTo(ttrue[i], 1))

    // Nearly all points are inliers and reproject tightly.
    const inliers = pnp.inlierMask.filter((v) => v > 0.5).length
    expect(inliers).toBeGreaterThanOrEqual(world.length - 2)
    const resid = pts3
      .map((P, i) => {
        const p = projectPix(pnp.R, pnp.t, [P.x, P.y, P.z])
        return Math.hypot(p.x - pts2[i].x, p.y - pts2[i].y)
      })
      .sort((a, b) => a - b)
    expect(resid[resid.length >> 1]).toBeLessThan(2.0)
  })

  it('draws other samples under another seed, and seed 0 is the default draw', async () => {
    // 12 true correspondences among 60 (20 %) and only 15 samples: an all-inlier
    // triple turns up in about one draw of nine (1 − (1 − 0.2³)^15), so the outcome
    // must depend on the seed. A fixed seed would fail the same way on every retry.
    const rng = mulberry32(11)
    const world = Array.from({ length: 60 }, () => [(rng() - 0.5) * 4, (rng() - 0.5) * 3, 8 + rng() * 4])
    const R = rotY(0.1)
    const t = poseFromCenter(R, [0.5, 0, 0])
    const pts3 = world.map(([x, y, z]) => ({ x, y, z }))
    const pts2 = world.map((X, i) =>
      i % 5 === 0 ? projectPix(R, t, X) : { x: 100 + 1800 * rng(), y: 100 + 1300 * rng() },
    )
    const truePose = (p) => p && p.inlierMask.filter((v, i) => v > 0.5 && i % 5 === 0).length >= 10
    const opts = { ransacThreshPx: 2, maxIters: 15 }
    const outcomes = []
    for (let seed = 0; seed < 40; seed++) outcomes.push(truePose(await solvePnp(pts3, pts2, KPIX, { ...opts, seed })))
    expect(outcomes.some(Boolean)).toBe(true)
    expect(outcomes.every(Boolean)).toBe(false)
    const a = await solvePnp(pts3, pts2, KPIX, opts)
    const b = await solvePnp(pts3, pts2, KPIX, { ...opts, seed: 0 })
    expect(a?.R ?? null).toEqual(b?.R ?? null)
  })

  it('returns null with fewer than 6 correspondences', async () => {
    const pts3 = Array.from({ length: 5 }, (_, i) => ({ x: i, y: 0, z: 5 }))
    const pts2 = pts3.map(() => ({ x: 0, y: 0 }))
    expect(await solvePnp(pts3, pts2, KPIX)).toBeNull()
  })
})

describe('pnpSamplesFor', () => {
  it('needs log(1 − c) / log(1 − r³) samples, never fewer than the floor', () => {
    // r = 0.15: r³ = 0.003375, log(0.01) / log(0.996625) = 1362.3
    expect(pnpSamplesFor(0.15)).toBe(1363)
    // r = 0.3 needs 169, below the floor
    expect(pnpSamplesFor(0.3)).toBe(200)
    expect(pnpSamplesFor(0.3, { floor: 1 })).toBe(169)
    expect(pnpSamplesFor(1)).toBe(200)
    expect(pnpSamplesFor(0.01)).toBe(5000)
  })
})

describe('refineModeMask', () => {
  it('maps refine terms to the crate bitmask (1=f,2=cxcy,4=k1,8=k2,16=k3)', () => {
    expect(refineModeMask('none')).toBe(0)
    expect(refineModeMask('')).toBe(0)
    expect(refineModeMask(undefined)).toBe(0)
    expect(refineModeMask('f')).toBe(1)
    expect(refineModeMask('f,k1')).toBe(1 | 4)
    expect(refineModeMask('f,cxcy,k1,k2,k3')).toBe(1 | 2 | 4 | 8 | 16)
    expect(refineModeMask('f, k1 , k2')).toBe(1 | 4 | 8) // tolerant of whitespace
    expect(refineModeMask('f,bogus,k1')).toBe(1 | 4) // unknown tokens ignored
  })
})

describe('bundleAdjust', () => {
  // Two cameras with a real rotation + off-origin baseline and a cloud of points,
  // all consistent to machine precision. This is the case that exposed the
  // camera-packing layout bug: the wrapper must write [R(9)|t(3)] blocks, not the
  // interleaved P34 layout — otherwise any non-identity camera is read as garbage.
  function exactScene(seed = 11, n = 50) {
    const rng = mulberry32(seed)
    const world = Array.from({ length: n }, () => [(rng() - 0.5) * 4, (rng() - 0.5) * 3, 8 + rng() * 4])
    const poses = [
      { R: I3, t: [0, 0, 0] },
      { R: rotY(0.15), t: poseFromCenter(rotY(0.15), [2, 0, 0]) },
    ]
    const cameras = poses.map(({ R, t }) => ({ R, t }))
    const intrinsics = poses.map(() => KPIX)
    const points3d = world.map(([x, y, z]) => ({ x, y, z }))
    const observations = []
    points3d.forEach((P, ptIdx) =>
      poses.forEach((p, camIdx) => {
        const o = projectPix(p.R, p.t, [P.x, P.y, P.z])
        observations.push({ camIdx, ptIdx, x: o.x, y: o.y })
      }),
    )
    return { poses, cameras, intrinsics, points3d, observations }
  }

  it('reports ~zero cost on an already-optimal reconstruction', async () => {
    const { cameras, intrinsics, points3d, observations } = exactScene()
    const res = await bundleAdjust(cameras, intrinsics, points3d, observations, { maxIters: 30 })
    expect(res).not.toBeNull()
    // The input IS the optimum; a correct cost evaluation must be sub-pixel and
    // BA must not move away from it. (Pre-fix this read ~53900px.)
    expect(res.costBefore).toBeLessThan(1.0)
    expect(res.costAfter).toBeLessThan(1.0)
  })

  it('drives a perturbed camera back down toward zero reprojection error', async () => {
    const { cameras, intrinsics, points3d, observations } = exactScene(23, 60)
    // Nudge camera B's translation off the truth; BA should recover.
    const perturbed = cameras.map((c, i) => (i === 1 ? { R: c.R, t: [c.t[0] + 0.3, c.t[1] - 0.2, c.t[2] + 0.15] } : c))
    const res = await bundleAdjust(perturbed, intrinsics, points3d, observations, { maxIters: 50 })
    expect(res).not.toBeNull()
    expect(res.costBefore).toBeGreaterThan(10) // the perturbation really hurt
    expect(res.costAfter).toBeLessThan(res.costBefore) // and BA improved it
  })

  it('reports what its linear solves did, and honours a solver policy', async () => {
    const { cameras, intrinsics, points3d, observations } = exactScene(23, 60)
    const perturbed = cameras.map((c, i) => (i === 1 ? { R: c.R, t: [c.t[0] + 0.3, c.t[1], c.t[2]] } : c))
    // n = 12 is far below the PCG threshold: every solve is a Cholesky.
    const chol = await bundleAdjust(perturbed, intrinsics, points3d, observations, { maxIters: 30 })
    expect(chol.solver.n).toBe(12)
    expect(chol.solver.solves).toBeGreaterThan(0)
    expect(chol.solver.cholesky).toBe(chol.solver.solves)
    expect(chol.solver.pcgIters).toBe(0)
    expect(chol.ms).toBeGreaterThanOrEqual(0)
    // The trace still starts after the stats block (its tail is the final RMS).
    expect(chol.costTrace.at(-1)).toBeCloseTo(chol.costAfter, 3)
    // Forcing PCG on the same system reaches the same optimum.
    const pcg = await bundleAdjust(perturbed, intrinsics, points3d, observations, {
      maxIters: 30,
      solver: { pcgMinN: 0 },
    })
    expect(pcg.solver.cholesky).toBe(0)
    expect(pcg.solver.pcgConverged + pcg.solver.pcgFallback + pcg.solver.pcgNotPd).toBe(pcg.solver.solves)
    expect(pcg.solver.pcgIters).toBeGreaterThan(0)
    expect(pcg.costAfter).toBeCloseTo(chol.costAfter, 2)
    // The implicit solve (past the memory budget; forced here) reaches it too, through
    // the WebAssembly build, and says so in its own stat.
    const implicit = await bundleAdjust(perturbed, intrinsics, points3d, observations, {
      maxIters: 30,
      solver: { pcgMinN: 0, direct: 'implicit' },
    })
    expect(implicit.solver.cholesky).toBe(0)
    expect(implicit.solver.implicit).toBe(implicit.solver.solves)
    expect(implicit.solver.pcgIters).toBeGreaterThan(0)
    expect(implicit.costAfter).toBeCloseTo(chol.costAfter, 2)
    expect(chol.solver.implicit).toBe(0)
  })

  it('packs a solver policy with NaN for every unset slot', () => {
    expect(Array.from(baSolverFlat({})).every(Number.isNaN)).toBe(true)
    expect(Array.from(baSolverFlat(null)).every(Number.isNaN)).toBe(true)
    const f = baSolverFlat({ pcgMinN: 1e9, pcgRelTol: 1e-6, pcgMaxIter: 200, pcgAcceptPartial: true })
    expect(f[0]).toBe(1e9)
    expect(f[1]).toBeCloseTo(1e-6, 12)
    expect(f[2]).toBe(200)
    expect(f[3]).toBe(1)
    expect(baSolverFlat({ pcgAcceptPartial: false })[3]).toBe(0)
    // Slot 4: the LM function-tolerance stop (bundle/solve.rs SolverOpts::function_tol).
    expect(baSolverFlat({ functionTolerance: 1e-6 })[4]).toBeCloseTo(1e-6, 12)
    expect(baSolverFlat({})[4]).toBeNaN()
    // Slot 5: the preconditioner (SolverOpts::precond); only 'ic0' sets it.
    expect(baSolverFlat({ pcgPreconditioner: 'ic0' })[5]).toBe(1)
    expect(baSolverFlat({ pcgPreconditioner: 'jacobi' })[5]).toBeNaN()
    // Slot 6: the sparse direct solve (SolverOpts::direct).
    expect(baSolverFlat({ direct: true })[6]).toBe(1)
    expect(baSolverFlat({ direct: false })[6]).toBe(0)
    expect(baSolverFlat({ direct: 'implicit' })[6]).toBe(2)
    expect(baSolverFlat({})[6]).toBeNaN()
    // Slot 7: a re-solve of a converged model (SolverOpts::warm).
    expect(baSolverFlat({ warm: true })[7]).toBe(1)
    expect(baSolverFlat({ warm: false })[7]).toBeNaN()
    // Slot 10: the memory budget in MiB (SolverOpts::memory).
    expect(baSolverFlat({ memoryMb: 512 })[10]).toBe(512)
    expect(baSolverFlat({})[10]).toBeNaN()
    // Slot 11: the robust loss in σ units (SolverOpts::sigma_units), off unless true.
    expect(baSolverFlat({ sigmaUnits: true })[11]).toBe(1)
    expect(baSolverFlat({ sigmaUnits: false })[11]).toBe(0)
    expect(baSolverFlat({})[11]).toBeNaN()
    // Slot 12: the robust loss (SolverOpts::loss), Huber unless named.
    expect(baSolverFlat({ loss: 'huber' })[12]).toBe(0)
    expect(baSolverFlat({ loss: 'cauchy' })[12]).toBe(1)
    expect(baSolverFlat({ loss: 'geman-mcclure' })[12]).toBe(2)
    expect(baSolverFlat({})[12]).toBeNaN()
  })

  it('returns null when there are no observations', async () => {
    const { cameras, intrinsics, points3d } = exactScene()
    expect(await bundleAdjust(cameras, intrinsics, points3d, [])).toBeNull()
  })

  // GCP anchor marshalling through the JS↔WASM boundary: nudge one point away
  // from its optimum and anchor it back toward the original (true) position
  // with a heavy weight — it should end up much closer to the target than
  // without the anchor, and anchorRmsAfter should reflect a small residual.
  it('pulls an anchored point toward its target (gcpAnchors)', async () => {
    const { cameras, intrinsics, points3d, observations } = exactScene(7, 40)
    const target = [points3d[0].x, points3d[0].y, points3d[0].z]
    const nudged = points3d.map((p, i) => (i === 0 ? { x: p.x + 0.5, y: p.y - 0.3, z: p.z + 0.2 } : p))

    const noAnchor = await bundleAdjust(cameras, intrinsics, nudged, observations, { maxIters: 40 })
    const withAnchor = await bundleAdjust(cameras, intrinsics, nudged, observations, {
      maxIters: 40,
      gcpAnchors: [{ ptIdx: 0, target, weights: [1e4, 1e4, 1e4] }],
    })
    expect(noAnchor).not.toBeNull()
    expect(withAnchor).not.toBeNull()
    expect(noAnchor.anchorRmsAfter).toBe(0)

    const dist = (p) => Math.hypot(p.x - target[0], p.y - target[1], p.z - target[2])
    expect(dist(withAnchor.points3d[0])).toBeLessThan(dist(noAnchor.points3d[0]) * 0.1)
    expect(withAnchor.anchorRmsAfter).toBeLessThan(0.05)
  })

  it('applies GCP anchor weights independently per axis', async () => {
    const { cameras, intrinsics, points3d, observations } = exactScene(9, 40)
    const p = points3d[0]
    const target = [p.x + 0.5, p.y - 0.4, p.z + 0.6]
    const result = await bundleAdjust(cameras, intrinsics, points3d, observations, {
      maxIters: 40,
      gcpAnchors: [{ ptIdx: 0, target, weights: [1e5, 1e5, 1e-6] }],
    })
    expect(result).not.toBeNull()
    const fitted = result.points3d[0]
    expect(Math.abs(fitted.x - target[0])).toBeLessThan(0.1)
    expect(Math.abs(fitted.y - target[1])).toBeLessThan(0.1)
    // The deliberately weak Z prior must not inherit the strong horizontal weight.
    expect(Math.abs(fitted.z - target[2])).toBeGreaterThan(0.2)
  })

  it('applies per-axis observation weights in bundle adjustment', async () => {
    const { cameras, intrinsics, points3d, observations } = exactScene(13, 40)
    const target = { ...points3d[0] }
    const corrupted = observations.map((o) =>
      o.ptIdx === 0 && o.camIdx === 0 ? { ...o, x: o.x + 5, y: o.y - 4 } : { ...o },
    )
    const equal = await bundleAdjust(cameras, intrinsics, points3d, corrupted, { maxIters: 40 })
    const weighted = await bundleAdjust(
      cameras,
      intrinsics,
      points3d,
      corrupted.map((o) =>
        o.ptIdx === 0 && o.camIdx === 0
          ? { ...o, weightX: 1e-6, weightY: 1e-6 }
          : o.ptIdx === 0
            ? { ...o, weightX: 100, weightY: 100 }
            : o,
      ),
      { maxIters: 40 },
    )
    const error = (p) => Math.hypot(p.x - target.x, p.y - target.y, p.z - target.z)
    expect(error(weighted.points3d[0])).toBeLessThan(error(equal.points3d[0]))
  })

  it('marshals camera-centre priors into bundle adjustment', async () => {
    const { poses, intrinsics, points3d, observations } = exactScene(17, 50)
    const shift = [1.2, -0.7, 0.4]
    const cameras = poses.map(({ R, t }) => {
      const rs = R.map((row) => row[0] * shift[0] + row[1] * shift[1] + row[2] * shift[2])
      return { R, t: [t[0] - rs[0], t[1] - rs[1], t[2] - rs[2]] }
    })
    const shiftedPoints = points3d.map((p) => ({
      x: p.x + shift[0],
      y: p.y + shift[1],
      z: p.z + shift[2],
    }))
    const result = await bundleAdjust(cameras, intrinsics, shiftedPoints, observations, {
      maxIters: 60,
      cameraPriors: [
        { camIdx: 0, target: [0, 0, 0], weights: [1e4, 1e4, 1e4] },
        { camIdx: 1, target: [2, 0, 0], weights: [1e4, 1e4, 1e4] },
      ],
    })
    expect(result).not.toBeNull()
    expect(result.cameraPriorRmsAfter).toBeLessThan(1e-3)
    expect(result.costAfter).toBeLessThan(1e-3)
  })

  it('marshals camera-orientation priors into bundle adjustment', async () => {
    const { cameras, intrinsics, points3d, observations } = exactScene(19, 50)
    const targetR = rotY(0.12)
    const result = await bundleAdjust(cameras, intrinsics, points3d, observations, {
      maxIters: 80,
      cameraPriors: [
        {
          camIdx: 0,
          target: [0, 0, 0],
          weights: [1e-9, 1e-9, 1e-9],
          targetR,
          orientationPrecision: [
            [1e6, 0, 0],
            [0, 1e6, 0],
            [0, 0, 1e6],
          ],
        },
      ],
    })
    expect(result).not.toBeNull()
    const relative = matMul3(result.cameras[0].R, [
      [targetR[0][0], targetR[1][0], targetR[2][0]],
      [targetR[0][1], targetR[1][1], targetR[2][1]],
      [targetR[0][2], targetR[1][2], targetR[2][2]],
    ])
    const angularError = Math.acos(
      Math.max(-1, Math.min(1, (relative[0][0] + relative[1][1] + relative[2][2] - 1) / 2)),
    )
    expect(angularError).toBeLessThan(1e-3)
    expect(result.costAfter).toBeLessThan(1e-3)
  })

  // A2 self-calibration through the JS↔WASM boundary: a scene rendered with a focal
  // 10% higher than the seed K, refined with one shared focal. Validates the new
  // marshalling (sensorOfCam + refineIntrinsics in, refined intrinsics out).
  it('refines a shared focal toward the true value', async () => {
    const rng = mulberry32(31)
    const fTrue = KPIX.fx * 1.1
    const projTrue = (R, t, X) => {
      const xc = R[0][0] * X[0] + R[0][1] * X[1] + R[0][2] * X[2] + t[0]
      const yc = R[1][0] * X[0] + R[1][1] * X[1] + R[1][2] * X[2] + t[1]
      const zc = R[2][0] * X[0] + R[2][1] * X[1] + R[2][2] * X[2] + t[2]
      return { x: fTrue * (xc / zc) + KPIX.cx, y: fTrue * (yc / zc) + KPIX.cy }
    }
    // Four genuinely different viewpoints so the shared focal is observable.
    const centers = [
      [0, 0, 0],
      [2, 0.3, 0],
      [-1.5, 0.5, 0.4],
      [0.6, -0.8, 0.3],
    ]
    const rots = [rotY(0), rotY(0.2), rotY(-0.18), rotY(0.1)]
    const poses = rots.map((R, i) => ({ R, t: poseFromCenter(R, centers[i]) }))
    const world = Array.from({ length: 60 }, () => [(rng() - 0.5) * 4, (rng() - 0.5) * 3, 8 + rng() * 4])
    const cameras = poses.map(({ R, t }) => ({ R, t }))
    const intrinsics = poses.map(() => ({ ...KPIX })) // seed with the WRONG focal
    const points3d = world.map(([x, y, z]) => ({ x, y, z }))
    const observations = []
    points3d.forEach((P, ptIdx) =>
      poses.forEach((p, camIdx) => {
        const o = projTrue(p.R, p.t, [P.x, P.y, P.z])
        observations.push({ camIdx, ptIdx, x: o.x, y: o.y })
      }),
    )

    const res = await bundleAdjust(cameras, intrinsics, points3d, observations, {
      maxIters: 80,
      refineIntrinsics: 'f',
      sensorOfCam: [0, 0, 0, 0],
    })
    expect(res).not.toBeNull()
    expect(res.intrinsics).toHaveLength(4)
    // Every camera's refined focal is pulled from the 5833 seed toward ~6417 (1.1×).
    for (const k of res.intrinsics) {
      expect(Math.abs(k.fx - fTrue) / fTrue).toBeLessThan(0.02)
      expect(Math.abs(k.fy - k.fx)).toBeLessThan(1)
    }
  })

  // The lens σ (bundle.rs ▸ lens σ) through the JS↔WASM boundary: asking for it changes
  // nothing about the solve, and each camera gets its own group's σ.
  it("reports each camera group's lens σ without changing the solve", async () => {
    const rng = mulberry32(37)
    const centers = [
      [0, 0, 0],
      [2, 0.3, 0],
      [-1.5, 0.5, 0.4],
      [0.6, -0.8, 0.3],
    ]
    const rots = [rotY(0), rotY(0.2), rotY(-0.18), rotY(0.1)]
    const poses = rots.map((R, i) => ({ R, t: poseFromCenter(R, centers[i]) }))
    const world = Array.from({ length: 80 }, () => [(rng() - 0.5) * 4, (rng() - 0.5) * 3, 8 + rng() * 4])
    const cameras = poses.map(({ R, t }) => ({ R, t }))
    const intrinsics = poses.map(() => ({ ...KPIX }))
    const points3d = world.map(([x, y, z]) => ({ x, y, z }))
    const observations = []
    points3d.forEach((P, ptIdx) =>
      poses.forEach((p, camIdx) => {
        const o = projectPix(p.R, p.t, [P.x, P.y, P.z])
        observations.push({ camIdx, ptIdx, x: o.x + (rng() - 0.5), y: o.y + (rng() - 0.5) })
      }),
    )
    const opts = { maxIters: 40, refineIntrinsics: 'f', sensorOfCam: [3, 3, 7, 7] }
    const plain = await bundleAdjust(cameras, intrinsics, points3d, observations, opts)
    const withSigma = await bundleAdjust(cameras, intrinsics, points3d, observations, { ...opts, lensSigma: true })
    expect(plain.lensSigma).toBeNull()
    expect(withSigma.cameras).toEqual(plain.cameras)
    expect(withSigma.intrinsics).toEqual(plain.intrinsics)
    expect(withSigma.costTrace).toEqual(plain.costTrace)
    const sig = withSigma.lensSigma
    expect(sig).toHaveLength(4)
    for (const s of sig) {
      expect(s.fx).toBeGreaterThan(0)
      expect(s.fx).toBeLessThan(0.05 * KPIX.fx)
      expect(s.cx).toBeUndefined() // not refined
    }
    expect(sig[0]).toEqual(sig[1]) // one sensor, one σ
    expect(sig[2]).toEqual(sig[3])
    expect(sig[0].fx).not.toBe(sig[2].fx)
    // One solved term has no pair to correlate with; two have one, in the crate's order.
    expect(sig[0].correlations).toEqual([])
    const both = await bundleAdjust(cameras, intrinsics, points3d, observations, {
      ...opts,
      refineIntrinsics: 'f,k1',
      lensSigma: true,
    })
    const pairs = both.lensSigma[0].correlations
    expect(pairs.map(([a, b]) => `${a}-${b}`)).toEqual(['fx-k1'])
    expect(Math.abs(pairs[0][2])).toBeGreaterThan(0)
    expect(Math.abs(pairs[0][2])).toBeLessThanOrEqual(1)
    expect(both.lensSigma[0].k1).toBeGreaterThan(0)
  })

  it('reports the precision and tests the control without changing the solve', async () => {
    const rng = mulberry32(53)
    const centers = [
      [0, 0, 0],
      [2, 0.3, 0],
      [-1.5, 0.5, 0.4],
      [0.6, -0.8, 0.3],
      [1.2, 1.1, -0.2],
      [-0.8, -1.2, 0.1],
    ]
    const rots = [rotY(0), rotY(0.2), rotY(-0.18), rotY(0.1), rotY(0.05), rotY(-0.08)]
    const poses = rots.map((R, i) => ({ R, t: poseFromCenter(R, centers[i]) }))
    const world = Array.from({ length: 80 }, () => [(rng() - 0.5) * 4, (rng() - 0.5) * 3, 8 + rng() * 4])
    const cameras = poses.map(({ R, t }) => ({ R, t }))
    const intrinsics = poses.map(() => ({ ...KPIX }))
    const points3d = world.map(([x, y, z]) => ({ x, y, z }))
    const observations = []
    points3d.forEach((P, ptIdx) =>
      poses.forEach((p, camIdx) => {
        const o = projectPix(p.R, p.t, [P.x, P.y, P.z])
        observations.push({ camIdx, ptIdx, x: o.x + (rng() - 0.5), y: o.y + (rng() - 0.5) })
      }),
    )
    // Camera 4's position is 0.5 off: 25 σ of its 2 cm prior.
    const cameraPriors = centers.map((c, camIdx) => ({
      camIdx,
      target: camIdx === 4 ? [c[0] + 0.5, c[1], c[2]] : c,
      weights: [2500, 2500, 2500],
    }))
    const opts = { maxIters: 40, refineIntrinsics: 'f', sensorOfCam: [3, 3, 3, 3, 3, 3], cameraPriors, lensSigma: true }
    const plain = await bundleAdjust(cameras, intrinsics, points3d, observations, opts)
    const res = await bundleAdjust(cameras, intrinsics, points3d, observations, {
      ...opts,
      precision: true,
      precisionUp: [0, -1, 0],
    })
    expect(plain.precision).toBeUndefined()
    expect(res.cameras).toEqual(plain.cameras)
    expect(res.costTrace).toEqual(plain.costTrace)
    expect(res.lensSigma).toEqual(plain.lensSigma)
    const p = res.precision
    expect(p.status).toBe('ok')
    expect(p.cameras).toHaveLength(6 * 12)
    expect(p.points).toHaveLength(80 * 2)
    expect(p.anchors).toEqual([])
    expect(p.priors.map((q) => q.index)).toEqual([0, 1, 2, 3, 4, 5])
    // Every camera's centre variance is positive and below its prior's.
    for (let c = 0; c < 6; c++) {
      for (const k of [0, 3, 5]) {
        expect(p.cameras[c * 12 + k]).toBeGreaterThan(0)
        expect(p.cameras[c * 12 + k]).toBeLessThan(1 / 2500)
      }
    }
    // A point's vertical variance is a part of its trace.
    for (let i = 0; i < 80; i++) expect(p.points[i * 2 + 1]).toBeLessThan(p.points[i * 2])
    // The wrong position fails its test, the others pass, and the offset finds it.
    const worst = p.priors.reduce((a, b) => (b.T > a.T ? b : a))
    expect(worst.index).toBe(4)
    expect(worst.T).toBeGreaterThan(16.27)
    expect(worst.d[0]).toBeLessThan(-0.3)
    const groups = Object.values(p.groups)
    expect(groups.reduce((a, g) => a + g.r, 0)).toBeCloseTo(p.redundancy, 6)
    expect(p.groups.positions.n).toBe(6)
    // Past the memory budget (the implicit solve): σ0 and the tests only, the same position found.
    const big = await bundleAdjust(cameras, intrinsics, points3d, observations, {
      ...opts,
      solver: { pcgMinN: 0, direct: 'implicit', functionTolerance: 1e-12 },
      precision: true,
      precisionUp: [0, -1, 0],
    })
    const q = big.precision
    expect(q.status).toBe('approximate')
    expect(q.cameras).toHaveLength(0)
    expect(q.points).toHaveLength(0)
    expect(q.sigma0Sq).toBeCloseTo(p.sigma0Sq, 2)
    expect(q.priors.reduce((a, b) => (b.T > a.T ? b : a)).index).toBe(4)
  })

  it('numbers the lens groups as the crate does', () => {
    expect(lensGroupOfCamera([-1, 5, 5, -1, 2, 5])).toEqual([0, 1, 1, 2, 3, 1])
  })

  // WS2 full-bag self-cal: a scene rendered with k1,k2 radial distortion AND a shifted
  // principal point, refined with 'f,cxcy,k1,k2'. Validates the bitmask refine modes,
  // the k2 Jacobian, and the nCam×7 intrinsics unpack across the JS↔WASM boundary.
  it('refines a full radial bag + principal point (f,cxcy,k1,k2)', async () => {
    const rng = mulberry32(41)
    const kTrue = { k1: -0.15, k2: 0.08 }
    const cxTrue = KPIX.cx + 30,
      cyTrue = KPIX.cy - 20 // shifted principal point
    const projDist = (R, t, X) => {
      const xc = R[0][0] * X[0] + R[0][1] * X[1] + R[0][2] * X[2] + t[0]
      const yc = R[1][0] * X[0] + R[1][1] * X[1] + R[1][2] * X[2] + t[1]
      const zc = R[2][0] * X[0] + R[2][1] * X[1] + R[2][2] * X[2] + t[2]
      const a = xc / zc,
        b = yc / zc
      const r2 = a * a + b * b
      const d = 1 + kTrue.k1 * r2 + kTrue.k2 * r2 * r2
      return { x: KPIX.fx * a * d + cxTrue, y: KPIX.fy * b * d + cyTrue }
    }
    const centers = [
      [0, 0, 0],
      [2, 0.3, 0],
      [-1.5, 0.5, 0.4],
      [0.6, -0.8, 0.3],
      [-0.4, -0.6, 0.2],
    ]
    const rots = [rotY(0), rotY(0.2), rotY(-0.18), rotY(0.1), rotY(-0.08)]
    const poses = rots.map((R, i) => ({ R, t: poseFromCenter(R, centers[i]) }))
    const world = Array.from({ length: 80 }, () => [(rng() - 0.5) * 4, (rng() - 0.5) * 3, 8 + rng() * 4])
    const cameras = poses.map(({ R, t }) => ({ R, t }))
    const intrinsics = poses.map(() => ({ ...KPIX })) // seed pinhole at the true focal, centre unshifted
    const points3d = world.map(([x, y, z]) => ({ x, y, z }))
    const observations = []
    points3d.forEach((P, ptIdx) =>
      poses.forEach((p, camIdx) => {
        const o = projDist(p.R, p.t, [P.x, P.y, P.z])
        observations.push({ camIdx, ptIdx, x: o.x, y: o.y })
      }),
    )
    const res = await bundleAdjust(cameras, intrinsics, points3d, observations, {
      maxIters: 120,
      refineIntrinsics: 'f,cxcy,k1,k2',
      sensorOfCam: [0, 0, 0, 0, 0],
    })
    expect(res).not.toBeNull()
    for (const k of res.intrinsics) {
      expect(Math.abs(k.k1 - kTrue.k1)).toBeLessThan(0.04)
      expect(Math.abs(k.k2 - kTrue.k2)).toBeLessThan(0.04)
      expect(Math.abs(k.cx - cxTrue)).toBeLessThan(3)
      expect(Math.abs(k.cy - cyTrue)).toBeLessThan(3)
      expect(k.k3).toBe(0) // k3 bit not set → stays exactly 0
    }
    expect(res.costAfter).toBeLessThan(0.5)
  })

  it('leaves intrinsics unchanged when refineIntrinsics is off', async () => {
    const { cameras, intrinsics, points3d, observations } = exactScene()
    const res = await bundleAdjust(cameras, intrinsics, points3d, observations, { maxIters: 20 })
    expect(res.intrinsics[0].fx).toBeCloseTo(KPIX.fx, 3)
    expect(res.intrinsics[0].k1).toBeCloseTo(0, 6) // pinhole: no radial term
  })

  // fullLens: observations in the pixels the lens recorded, rendered with the app's own
  // lens model (distortion.js distortPixel), so the crate and the JS lens must agree on
  // the Brown convention, decentring terms included.
  describe('a Brown lens with decentring terms, on recorded pixels (fullLens)', () => {
    const lens = { k1: -0.12, k2: 0.03, k3: 0, p1: 0.0021, p2: -0.0008 }
    const scene = () => {
      const rng = mulberry32(53)
      const centers = [
        [0, 0, 0],
        [2, 0.3, 0],
        [-1.5, 0.5, 0.4],
        [0.6, -0.8, 0.3],
        [-0.4, -0.6, 0.2],
        [1.1, 0.9, -0.2],
      ]
      const rots = [rotY(0), rotY(0.2), rotY(-0.18), rotY(0.1), rotY(-0.08), rotY(0.15)]
      const poses = rots.map((R, i) => ({ R, t: poseFromCenter(R, centers[i]) }))
      const world = Array.from({ length: 120 }, () => [(rng() - 0.5) * 5, (rng() - 0.5) * 4, 7 + rng() * 4])
      const points3d = world.map(([x, y, z]) => ({ x, y, z }))
      const observations = []
      points3d.forEach((P, ptIdx) =>
        poses.forEach(({ R, t }, camIdx) => {
          const X = [P.x, P.y, P.z]
          const c = [0, 1, 2].map((i) => R[i][0] * X[0] + R[i][1] * X[1] + R[i][2] * X[2] + t[i])
          const ideal = { x: KPIX.fx * (c[0] / c[2]) + KPIX.cx, y: KPIX.fy * (c[1] / c[2]) + KPIX.cy }
          const o = distortPixel(ideal.x, ideal.y, KPIX, lens)
          observations.push({ camIdx, ptIdx, x: o.x, y: o.y })
        }),
      )
      return { cameras: poses.map(({ R, t }) => ({ R, t })), points3d, observations, n: poses.length }
    }

    it('fits exactly with the true lens as the seed', async () => {
      const { cameras, points3d, observations, n } = scene()
      const intrinsics = cameras.map(() => ({ ...KPIX, ...lens }))
      const res = await bundleAdjust(cameras, intrinsics, points3d, observations, { maxIters: 5, fullLens: true })
      expect(res.costBefore).toBeLessThan(1e-3)
      expect(res.intrinsics).toHaveLength(n)
      expect(res.intrinsics[0].p1).toBeCloseTo(lens.p1, 7)
      expect(res.intrinsics[0].p2).toBeCloseTo(lens.p2, 7)
    })

    it('recovers k1, k2, p1 and p2 from a pinhole seed', async () => {
      const { cameras, points3d, observations, n } = scene()
      const intrinsics = cameras.map(() => ({ ...KPIX }))
      const res = await bundleAdjust(cameras, intrinsics, points3d, observations, {
        maxIters: 150,
        fullLens: true,
        refineIntrinsics: 'f,k1,k2,p',
        sensorOfCam: Array(n).fill(0),
      })
      expect(res.costBefore).toBeGreaterThan(0.5)
      expect(res.costAfter).toBeLessThan(0.05)
      for (const k of res.intrinsics) {
        expect(Math.abs(k.k1 - lens.k1)).toBeLessThan(0.01)
        expect(Math.abs(k.k2 - lens.k2)).toBeLessThan(0.02)
        expect(Math.abs(k.p1 - lens.p1)).toBeLessThan(2e-4)
        expect(Math.abs(k.p2 - lens.p2)).toBeLessThan(2e-4)
      }
    })

    // The frame's affinity b1 and non-orthogonality b2 (px), Metashape's convention:
    // u = (fx + b1)·xd + b2·yd + cx. Rendered by distortPixel, fitted by the crate.
    const framed = { ...lens, b1: 20, b2: -15 }
    const framedScene = () => {
      const { cameras, points3d, observations, n } = scene()
      for (const o of observations) {
        const ideal = undistortPixel(o.x, o.y, KPIX, lens)
        const f = distortPixel(ideal.x, ideal.y, KPIX, framed)
        o.x = f.x
        o.y = f.y
      }
      return { cameras, points3d, observations, n }
    }

    it('projects the frame terms b1, b2 as distortPixel does', async () => {
      const { cameras, points3d, observations, n } = framedScene()
      const intrinsics = cameras.map(() => ({ ...KPIX, ...framed }))
      const res = await bundleAdjust(cameras, intrinsics, points3d, observations, { maxIters: 5, fullLens: true })
      expect(res.costBefore).toBeLessThan(1e-3)
      expect(res.intrinsics).toHaveLength(n)
      expect(res.intrinsics[0].b1).toBe(framed.b1)
      expect(res.intrinsics[0].b2).toBe(framed.b2)
      // Without them the same seed misses by pixels: they are part of the projection.
      const plain = await bundleAdjust(
        cameras,
        cameras.map(() => ({ ...KPIX, ...lens })),
        points3d,
        observations,
        { maxIters: 0, fullLens: true },
      )
      expect(plain.costBefore).toBeGreaterThan(1)
    })

    it('recovers b1 and b2 with the lens from a pinhole seed', async () => {
      const { cameras, points3d, observations, n } = framedScene()
      const res = await bundleAdjust(
        cameras,
        cameras.map(() => ({ ...KPIX })),
        points3d,
        observations,
        { maxIters: 200, fullLens: true, refineIntrinsics: 'f,k1,k2,p,b1,b2', sensorOfCam: Array(n).fill(0) },
      )
      expect(res.costAfter).toBeLessThan(0.05)
      for (const k of res.intrinsics) {
        expect(Math.abs(k.b1 - framed.b1)).toBeLessThan(1)
        expect(Math.abs(k.b2 - framed.b2)).toBeLessThan(1)
      }
    })

    it('without fullLens ignores Brown coefficients in the intrinsics, as before', async () => {
      const { cameras, intrinsics, points3d, observations } = exactScene()
      const withK = intrinsics.map((k) => ({ ...k, k1: 0.3, p1: 0.01 }))
      const a = await bundleAdjust(cameras, intrinsics, points3d, observations, { maxIters: 10 })
      const b = await bundleAdjust(cameras, withK, points3d, observations, { maxIters: 10 })
      expect(b.costAfter).toBe(a.costAfter)
      expect(b.intrinsics[0].p1).toBeUndefined()
    })
  })

  // R6 self-calibration through the JS↔WASM boundary: a scene rendered with a known
  // radial distortion, seeded pinhole, refined with one shared k1 ('f,k1'). Validates
  // the widened (5-per-camera) intrinsics marshalling carries k1 back out.
  it('refines a shared radial k1 toward the true value', async () => {
    const rng = mulberry32(37)
    const k1True = -0.15
    const projDist = (R, t, X) => {
      const xc = R[0][0] * X[0] + R[0][1] * X[1] + R[0][2] * X[2] + t[0]
      const yc = R[1][0] * X[0] + R[1][1] * X[1] + R[1][2] * X[2] + t[1]
      const zc = R[2][0] * X[0] + R[2][1] * X[1] + R[2][2] * X[2] + t[2]
      const a = xc / zc,
        b = yc / zc
      const d = 1 + k1True * (a * a + b * b)
      return { x: KPIX.fx * a * d + KPIX.cx, y: KPIX.fy * b * d + KPIX.cy }
    }
    const centers = [
      [0, 0, 0],
      [2, 0.3, 0],
      [-1.5, 0.5, 0.4],
      [0.6, -0.8, 0.3],
    ]
    const rots = [rotY(0), rotY(0.2), rotY(-0.18), rotY(0.1)]
    const poses = rots.map((R, i) => ({ R, t: poseFromCenter(R, centers[i]) }))
    const world = Array.from({ length: 60 }, () => [(rng() - 0.5) * 4, (rng() - 0.5) * 3, 8 + rng() * 4])
    const cameras = poses.map(({ R, t }) => ({ R, t }))
    const intrinsics = poses.map(() => ({ ...KPIX })) // seed pinhole (k1 = 0)
    const points3d = world.map(([x, y, z]) => ({ x, y, z }))
    const observations = []
    points3d.forEach((P, ptIdx) =>
      poses.forEach((p, camIdx) => {
        const o = projDist(p.R, p.t, [P.x, P.y, P.z])
        observations.push({ camIdx, ptIdx, x: o.x, y: o.y })
      }),
    )

    const res = await bundleAdjust(cameras, intrinsics, points3d, observations, {
      maxIters: 100,
      refineIntrinsics: 'f,k1',
      sensorOfCam: [0, 0, 0, 0],
    })
    expect(res).not.toBeNull()
    expect(res.costBefore).toBeGreaterThan(1) // the unmodelled distortion really hurt
    for (const k of res.intrinsics) expect(Math.abs(k.k1 - k1True)).toBeLessThan(0.02)
    expect(res.costAfter).toBeLessThan(0.5)
  })
})

describe('undistortBrownPixels', () => {
  // The self-calibration fold takes either path (selfCalFold.js): the crate's result
  // must be the JS undistortPixel's, bit for bit, or the run would depend on load order.
  it('gives the bits of undistortPixel, image by image, and keeps missing points', async () => {
    await loadReconstructionWasm()
    const Ks = [
      { fx: 3000, fy: 3010, cx: 2000, cy: 1500 },
      { fx: 2400, fy: 2400, cx: 1990.5, cy: 1503.25 },
    ]
    const bags = [
      { k1: -0.2, k2: 0.05, k3: -0.01 },
      { k1: 0.12, k2: -0.03, k3: 0.004, p1: 1e-3, p2: -5e-4 },
      { k1: -0.05, k2: 0.01, k3: 0, k4: 0.02, k5: -0.003, k6: 1e-4, p1: 0, p2: 2e-4 },
      // The frame's b1, b2 (px), inverted before the lens.
      { k1: -0.08, k2: 0.02, k3: 0, p1: 2e-4, p2: 0, b1: 12.5, b2: -7.25 },
    ]
    let seed = 7
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
    const counts = [500, 0, 333]
    const total = counts.reduce((a, b) => a + b, 0)
    const xy = new Float64Array(2 * total)
    for (let i = 0; i < total; i++) {
      xy[2 * i] = rnd() * 4000
      xy[2 * i + 1] = rnd() * 3000
    }
    xy[2 * 10] = NaN
    xy[2 * 10 + 1] = NaN
    const starts = Uint32Array.of(0, counts[0], counts[0] + counts[1], total)
    const imgK = [Ks[0], Ks[1], Ks[1]]
    const k = Float64Array.from(imgK.flatMap(({ fx, fy, cx, cy }) => [fx, fy, cx, cy]))
    for (const bag of bags) {
      const out = undistortBrownPixels(xy, starts, k, bag)
      expect(out).toBeInstanceOf(Float64Array)
      expect(out.length).toBe(xy.length)
      for (let im = 0; im < 3; im++) {
        for (let i = starts[im]; i < starts[im + 1]; i++) {
          if (Number.isNaN(xy[2 * i])) {
            expect(Number.isNaN(out[2 * i]) && Number.isNaN(out[2 * i + 1])).toBe(true)
            continue
          }
          const u = undistortPixel(xy[2 * i], xy[2 * i + 1], imgK[im], bag)
          expect(Object.is(out[2 * i], u.x) && Object.is(out[2 * i + 1], u.y), `point ${i}`).toBe(true)
        }
      }
    }
  })
})

describe('bundleAdjust far from the frame origin', () => {
  // A perfect nadir strip 3,000 seed baselines from the SfM origin: the Float32 hand-off
  // to WASM rounded it to a 0.09 px noise floor before the solve was centred on the
  // cameras; a translation changes no residual, so it must stay at the data's own.
  it('keeps a perfect model perfect', async () => {
    let seed = 7
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0), seed / 2 ** 32)
    const K = { fx: 4400, fy: 4400, cx: 2736, cy: 1824 }
    const H = 1 / 0.3,
      offset = 3000
    const nadir = [
      [1, 0, 0],
      [0, -1, 0],
      [0, 0, -1],
    ]
    const cams = Array.from({ length: 12 }, (_, i) => {
      const C = [offset + i, 0.02 * Math.sin(i), H]
      return { R: nadir, t: [-C[0], C[1], C[2]] }
    })
    const pts = [],
      obs = []
    for (let j = 0; j < 600; j++) {
      const X = [offset - 1 + rnd() * 13, (rnd() - 0.5) * 1.6, (rnd() - 0.5) * 0.1]
      const mine = []
      cams.forEach((c, ci) => {
        const xc = X[0] + c.t[0],
          yc = -X[1] + c.t[1],
          zc = -X[2] + c.t[2]
        const u = (K.fx * xc) / zc + K.cx,
          v = (K.fy * yc) / zc + K.cy
        if (u >= 0 && u <= 5472 && v >= 0 && v <= 3648) mine.push({ camIdx: ci, ptIdx: pts.length, x: u, y: v })
      })
      if (mine.length >= 2) {
        pts.push({ x: X[0], y: X[1], z: X[2] })
        obs.push(...mine)
      }
    }
    const r = await bundleAdjust(
      cams,
      cams.map(() => K),
      pts,
      obs,
      { maxIters: 30, refineIntrinsics: 'none', solver: { threads: 0 } },
    )
    expect(r.costBefore).toBeLessThan(0.002)
    expect(r.costAfter).toBeLessThan(0.002)
    // The cameras come back in the caller's frame, where they started.
    expect(Math.abs(-r.cameras[0].t[0] - offset)).toBeLessThan(1e-3)
  })
})

describe('controlOutliers', () => {
  it('names the control past max(3, 3 × median) σ, as the crate weighs it', async () => {
    const { controlOutliers } = await import('./reconstruction.js')
    // Three cameras at the origin (R = I, t = 0); priors at 1 cm σ, one 1 m off.
    const camFlat = new Float64Array(36)
    for (let c = 0; c < 3; c++) camFlat.set([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 12 * c)
    const W = [1e4, 0, 0, 0, 1e4, 0, 0, 0, 1e4]
    const prior = (ci, x) => [ci, x, 0, 0, ...W, ...[1, 0, 0, 0, 1, 0, 0, 0, 1], ...Array(9).fill(0)]
    const priorFlat = Float64Array.from([...prior(0, 0.01), ...prior(1, -0.01), ...prior(2, 1)])
    const out = controlOutliers(camFlat, new Float64Array(0), new Float64Array(0), new Float32Array(0), priorFlat)
    expect(out.delta.positions).toBe(3)
    expect(out.delta.gcps).toBe(Infinity)
    expect(out.priors).toEqual([2])
    expect(
      controlOutliers(camFlat, new Float64Array(0), new Float64Array(0), new Float32Array(0), priorFlat, 0).priors,
    ).toEqual([])
  })

  it('takes each kind against its own median, as the crate does', async () => {
    const { controlOutliers } = await import('./reconstruction.js')
    // Twenty GPS positions at 20 m σ, all 40 m off (2 σ: a datum), and four GCPs at 1 cm σ,
    // all 10 cm off (10 σ), with one 1 m off: pooled, the positions' median would set
    // 6 σ and cut every GCP. A tie point held to a DEM (rank one) is a kind of its own.
    const nCam = 20
    const camFlat = new Float64Array(12 * nCam)
    for (let c = 0; c < nCam; c++) camFlat.set([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 12 * c)
    const wPos = 1 / 400
    const prior = (ci) => [
      ci,
      0,
      0,
      40,
      wPos,
      0,
      0,
      0,
      wPos,
      0,
      0,
      0,
      wPos,
      1,
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      1,
      ...Array(9).fill(0),
    ]
    const priorFlat = Float64Array.from(Array.from({ length: nCam }, (_, ci) => prior(ci)).flat())
    const ptsFlat = new Float64Array(3 * 5)
    const anchors = [],
      weights = []
    const gcpW = [1e4, 0, 0, 0, 1e4, 0, 0, 0, 1e4]
    ;[0.1, 0.1, -0.1, 1].forEach((z, i) => {
      anchors.push(i, 0, 0, z)
      weights.push(...gcpW)
    })
    anchors.push(4, 0, 0, 0.5) // the DEM-held tie point, 50 cm off at 1 m σ vertically
    weights.push(0, 0, 0, 0, 0, 0, 0, 0, 1)
    const out = controlOutliers(camFlat, ptsFlat, Float64Array.from(anchors), Float32Array.from(weights), priorFlat)
    expect(out.delta.positions).toBeCloseTo(6, 6)
    expect(out.delta.gcps).toBeCloseTo(30, 6)
    expect(out.delta.dem).toBe(3)
    expect(out.anchors).toEqual([3])
    expect(out.priors).toEqual([])
  })
})

describe('resolveK for a photo turned by its EXIF orientation', () => {
  it('measures the sensor width along the displayed height of a portrait photo', async () => {
    const { resolveK } = await import('./reconstruction.js')
    const sensor = { focal: 24, focalUnit: 'mm', sensorWidthMm: 36, width: 4000, height: 6000 }
    // Landscape: 24 mm on 36 mm over 6,000 px across.
    const land = resolveK({ width: 6000, height: 4000, orientation: 1 }, { ...sensor, width: 6000, height: 4000 })
    expect(land.fx).toBeCloseTo(4000, 6)
    // The same camera held upright: 4,000 px across, the sensor's 36 mm along the 6,000.
    const port = resolveK({ width: 4000, height: 6000, orientation: 6 }, sensor)
    expect(port.fx).toBeCloseTo(4000, 6)
  })
})
