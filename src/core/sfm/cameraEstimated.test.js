// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { estimatedIntrinsics, estimatedCenter, estimatedPose, estimatedCalibration } from './cameraEstimated.js'
import { orientationPriorInSfm } from './priorRules.js'

const mulM3 = (A, B) => A.map((row) => B[0].map((_, c) => row.reduce((s, v, k) => s + v * B[k][c], 0)))

const I3 = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
]

describe('estimatedIntrinsics', () => {
  it('pulls focal / principal point out of K', () => {
    const cam = { K: { fx: 1000, fy: 1010, cx: 320, cy: 240 } }
    expect(estimatedIntrinsics(cam)).toEqual({
      focal: 1000,
      focalY: 1010,
      cx: 320,
      cy: 240,
    })
  })

  it('returns null when the camera has no K', () => {
    expect(estimatedIntrinsics({})).toBeNull()
    expect(estimatedIntrinsics(null)).toBeNull()
  })
})

describe('estimatedCenter', () => {
  it('is -t for identity rotation', () => {
    expect(estimatedCenter({ R: I3, t: [1, 2, 3] })).toEqual([-1, -2, -3])
  })

  it('computes C = -Rᵀt', () => {
    const R = [
      [0, -1, 0],
      [1, 0, 0],
      [0, 0, 1],
    ]
    const C = estimatedCenter({ R, t: [1, 0, 0] })
    expect(C[0]).toBeCloseTo(0, 10)
    expect(C[1]).toBeCloseTo(1, 10)
    expect(C[2]).toBeCloseTo(0, 10)
  })

  it('returns null without R or t', () => {
    expect(estimatedCenter({ R: I3 })).toBeNull()
    expect(estimatedCenter(null)).toBeNull()
  })
})

describe('estimatedPose', () => {
  it('turns the solver camera into photogrammetric angles', () => {
    // Identity: the solver camera looks along +z, so a photo camera looking up.
    const p = estimatedPose({ R: I3, t: [0, 0, 0] })
    expect(p.omega).toBeCloseTo(180, 10)
    expect(p.phi).toBeCloseTo(0, 10)
    expect(p.kappa).toBeCloseTo(0, 10)
  })

  it('gives back the pose a pose import would have constrained the camera to', () => {
    const a = (30 * Math.PI) / 180
    // A similarity model → CRS with a rotation about a tilted axis.
    const fitR = mulM3(
      [
        [Math.cos(a), -Math.sin(a), 0],
        [Math.sin(a), Math.cos(a), 0],
        [0, 0, 1],
      ],
      [
        [1, 0, 0],
        [0, Math.cos(0.2), -Math.sin(0.2)],
        [0, Math.sin(0.2), Math.cos(0.2)],
      ],
    )
    const sim = { scale: 2.5, R: fitR, t: [500000, 6000000, 100] }
    const pose = { omega: 4, phi: -7, kappa: 123 }
    const R = orientationPriorInSfm(pose, fitR).targetR
    const C = [500120, 6000340, 450]
    // The model-frame centre the similarity maps onto C, and t = −R·C.
    const d = C.map((v, i) => (v - sim.t[i]) / sim.scale)
    const Cm = [0, 1, 2].map((j) => fitR[0][j] * d[0] + fitR[1][j] * d[1] + fitR[2][j] * d[2])
    const t = R.map((row) => -(row[0] * Cm[0] + row[1] * Cm[1] + row[2] * Cm[2]))

    const out = estimatedPose({ R, t }, sim)
    expect(out.x).toBeCloseTo(C[0], 6)
    expect(out.y).toBeCloseTo(C[1], 6)
    expect(out.z).toBeCloseTo(C[2], 6)
    expect(out.omega).toBeCloseTo(4, 9)
    expect(out.phi).toBeCloseTo(-7, 9)
    expect(out.kappa).toBeCloseTo(123, 9)
  })

  it('returns null without a pose', () => {
    expect(estimatedPose({})).toBeNull()
    expect(estimatedPose(null)).toBeNull()
  })
})

describe('estimatedCalibration', () => {
  const sensors = [
    { id: 's1', label: 'Body A', width: 4000, height: 3000, distortionModel: 'brown', k1: -0.1, p1: 0.001 },
  ]
  const images = [
    { uuid: 'a', name: 'a.jpg', sensorId: 's1' },
    { uuid: 'b', name: 'b.jpg', sensorId: 's1' },
    { uuid: 'c', name: 'c.jpg', sensorId: 's1' }, // not registered
    { uuid: 'd', name: 'd.jpg', sensorId: null, meta: { width: 640, height: 480 } },
  ]
  const cam = (fx, cx) => ({ R: I3, t: [0, 0, 0], K: { fx, fy: fx + 1, cx, cy: 1500 } })
  const cameras = new Map([
    ['a', cam(3000, 1990)],
    ['b', cam(3010, 2010)],
    ['d', cam(500, 320)],
  ])

  it('averages each camera group and keeps its lens model', () => {
    const rows = estimatedCalibration({ cameras, images, sensors })
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      label: 'Body A',
      width: 4000,
      focal: 3005,
      focalY: 3006,
      focalUnit: 'px',
      cx: 2000,
      distortionModel: 'brown',
      k1: -0.1,
      p1: 0.001,
      cameras: 2,
      source: 'estimated',
    })
    // A sensorless image is its own group, named by the image.
    expect(rows[1]).toMatchObject({ label: 'd.jpg', width: 640, focal: 500, cameras: 1 })
    expect(rows[0].image).toBeUndefined()
  })

  it('writes one row per registered image', () => {
    const rows = estimatedCalibration({ cameras, images, sensors, perImage: true })
    expect(rows.map((r) => [r.image, r.focal])).toEqual([
      ['a.jpg', 3000],
      ['b.jpg', 3010],
      ['d.jpg', 500],
    ])
  })

  it('writes the lens the run corrected: a self-calibrated fisheye, or radial terms on top', () => {
    const frameModel = (img) =>
      img.uuid === 'd'
        ? { dist: { fisheye: true, k1: 0.01, k2: 0.02, k3: 0, k4: 0 }, selfCal: null }
        : { dist: null, selfCal: { k1: 0.003, k2: -0.001, k3: 0 } }
    const rows = estimatedCalibration({ cameras, images, sensors, frameModel })
    expect(rows[0]).toMatchObject({ distortionModel: 'brown', k1: -0.1, selfcalK1: 0.003, selfcalK2: -0.001 })
    expect(rows[1]).toMatchObject({ distortionModel: 'fisheye', k1: 0.01, k2: 0.02, selfcalK1: null })
  })

  it('writes the whole lens a model was solved with, not the sensor table', () => {
    const solved = { k1: -0.12, k2: 0.03, k3: 0, p1: 0.0021, p2: -0.0008 }
    const frameModel = (img) => (img.uuid === 'd' ? { dist: null, selfCal: null } : { dist: solved, selfCal: null })
    const rows = estimatedCalibration({ cameras, images, sensors, frameModel })
    expect(rows[0]).toMatchObject({ distortionModel: 'brown', ...solved, k3: null, selfcalK1: null })
    // A lens solved to nothing is a pinhole one, whatever the sensor said.
    expect(rows[1]).toMatchObject({ distortionModel: 'pinhole', k1: null, p1: null })
  })

  // The model's groups as withFocalSigma leaves them: a held k3 has no σ.
  const calibration = {
    groups: [
      { sensorId: 's1', focalSigmaPx: 2.5, lensSigma: { fx: 2.5, cx: 0.8, cy: 0.9, k1: 4e-4, k2: 2e-3, p1: 1e-5 } },
      { imageUuid: 'd' },
    ],
  }

  it('writes the σ of each solved term beside the whole lens it belongs to', () => {
    const solved = { k1: -0.12, k2: 0.03, k3: 0, p1: 0.0021, p2: 0 }
    const frameModel = () => ({ dist: solved, selfCal: null })
    const rows = estimatedCalibration({ cameras, images, sensors, frameModel, calibration })
    expect(rows[0]).toMatchObject({ sigmaFocal: 2.5, sigmaCx: 0.8, sigmaCy: 0.9, sigmaK1: 4e-4, sigmaK2: 2e-3 })
    expect(rows[0]).toMatchObject({ sigmaP1: 1e-5, sigmaK3: null, sigmaK4: null, sigmaP2: null })
    // A camera without a group has no σ; per image, each row carries its group's.
    expect(rows[1]).toMatchObject({ sigmaFocal: null, sigmaK1: null })
    const perImage = estimatedCalibration({ cameras, images, sensors, frameModel, calibration, perImage: true })
    expect(perImage.map((r) => r.sigmaFocal)).toEqual([2.5, 2.5, null])
  })

  it('leaves the lens σ out where the lens written is not the one solved', () => {
    // An older model: radial terms on top of the sensor's own lens. The focal and
    // principal point's σ hold; the lens terms' σ belong to the correction, not to k1…
    const frameModel = () => ({ dist: null, selfCal: { k1: 0.003, k2: -0.001, k3: 0 } })
    const rows = estimatedCalibration({ cameras, images, sensors, frameModel, calibration })
    expect(rows[0]).toMatchObject({ sigmaFocal: 2.5, sigmaCx: 0.8, sigmaK1: null, sigmaP1: null })
    // A model saved before the lens σ were kept has the focal's alone.
    const old = { groups: [{ sensorId: 's1', focalSigmaPx: 3.1 }] }
    const before = estimatedCalibration({ cameras, images, sensors, calibration: old })
    expect(before[0]).toMatchObject({ sigmaFocal: 3.1, sigmaCx: null, sigmaK1: null })
    // Without the model's calibration, no σ at all.
    expect(estimatedCalibration({ cameras, images, sensors })[0].sigmaFocal).toBe(null)
  })
})

describe('opkAtCameraGrid', () => {
  it('keeps a camera at the origin and turns one elsewhere by the change of grid north', async () => {
    const { opkAtCameraGrid } = await import('./cameraEstimated.js')
    const pose = { x: 0, y: 0, z: 100, omega: 2, phi: -3, kappa: 40 }
    const here = { lon: 9, lat: 48, gamma: 0.01 }
    const same = opkAtCameraGrid(pose, here, here)
    for (const k of ['omega', 'phi', 'kappa']) expect(same[k]).toBeCloseTo(pose[k], 10)
    // Same place, grid north turned by 0.5°: a nadir camera's kappa follows it.
    const nadir = { ...pose, omega: 0, phi: 0 }
    const turned = opkAtCameraGrid(nadir, { ...here, gamma: here.gamma + (0.5 * Math.PI) / 180 }, here)
    expect(Math.abs(turned.kappa - nadir.kappa)).toBeCloseTo(0.5, 6)
  })
})

describe('opkAtFrameOrigin', () => {
  it("undoes opkAtCameraGrid, so a prior and the export agree on a camera's angles", async () => {
    const { opkAtCameraGrid, opkAtFrameOrigin } = await import('./cameraEstimated.js')
    const origin = { lon: 10, lat: 60, gamma: 0 }
    const at = { lon: 10.3, lat: 60.1, gamma: 0.0045 }
    const pose = { omega: 1.2, phi: -0.8, kappa: 47.5 }
    const back = opkAtCameraGrid(opkAtFrameOrigin(pose, at, origin), at, origin)
    expect(back.omega).toBeCloseTo(pose.omega, 9)
    expect(back.phi).toBeCloseTo(pose.phi, 9)
    expect(back.kappa).toBeCloseTo(pose.kappa, 9)
    // At the origin itself nothing turns.
    expect(opkAtFrameOrigin(pose, origin, origin).kappa).toBeCloseTo(pose.kappa, 9)
  })
})
