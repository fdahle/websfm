// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What the solver itself does with a camera prior: an orientation prior turned into its
// own frame, and whether the positions hold the block. No map projection here, so the
// solver does not load one: cameraPriors.js makes the priors from a project's poses.
import { opkMatrix } from '../footprint.js'

const mulM3 = (A, B) => A.map((row) => B[0].map((_, col) => row.reduce((sum, value, k) => sum + value * B[k][col], 0)))
const transposeM3 = (A) => A[0].map((_, col) => A.map((row) => row[col]))
const inverseM3 = (m) => {
  const a = m[0][0],
    b = m[0][1],
    c = m[0][2],
    d = m[1][0],
    e = m[1][1],
    f = m[1][2]
  const g = m[2][0],
    h = m[2][1],
    i = m[2][2]
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
  if (!(Math.abs(det) > 1e-10)) return null
  return [
    [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det],
    [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det],
    [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
  ]
}

// A photo's rotation in the survey frame in the solver's convention (object → camera,
// x right, y down, axis +z), from its omega/phi/kappa: D·Mᵀ (D below).
export function surveyRotationFromOpk(omega, phi, kappa) {
  const M = opkMatrix(omega, phi, kappa)
  return mulM3(
    [
      [1, 0, 0],
      [0, -1, 0],
      [0, 0, -1],
    ],
    transposeM3(M),
  )
}

// Convert an imported photogrammetric OPK pose to the solver's camera frame.
// opkMatrix is photo → object, with photo axes (x right, y up, optical axis -z);
// BA uses object → camera with pixel axes (x right, y down, optical axis +z).
// D=diag(1,-1,-1) is that proper-rotation basis change, so the target is
// D·Rᵀ·fitRotation. `fitRotation` maps SfM vectors into project-CRS vectors.
export function orientationPriorInSfm(pose, fitRotation) {
  if (![pose.omega, pose.phi, pose.kappa].every(Number.isFinite)) return null
  const sigmasDeg = [pose.accuracyOmega, pose.accuracyPhi, pose.accuracyKappa].map((v) =>
    Number.isFinite(v) && v > 0 ? v : 2,
  )
  const M = opkMatrix(pose.omega, pose.phi, pose.kappa)
  const D = [
    [1, 0, 0],
    [0, -1, 0],
    [0, 0, -1],
  ]
  const targetR = mulM3(mulM3(D, transposeM3(M)), fitRotation)

  // Local differential from [dω,dφ,dκ] to the solver's left-multiplied
  // rotation vector. Transform diagonal OPK precision through it so each
  // imported angular accuracy retains its intended axis. With R = Rx·Ry·Rz the
  // columns are −D·Rzᵀ·Ryᵀ·ex, −D·Rzᵀ·ey and −D·ez.
  const ph = (pose.phi * Math.PI) / 180,
    ka = (pose.kappa * Math.PI) / 180
  const cp = Math.cos(ph),
    sp = Math.sin(ph),
    ck = Math.cos(ka),
    sk = Math.sin(ka)
  const J = [
    [-cp * ck, -sk, 0],
    [-cp * sk, ck, 0],
    [sp, 0, 1],
  ]
  const Ji = inverseM3(J)
  if (!Ji) return null // OPK gimbal lock: do not invent a singular prior.
  const weights = sigmasDeg.map((v) => 1 / ((v * Math.PI) / 180) ** 2)
  const precision = mulM3(
    transposeM3(Ji),
    Ji.map((row, r) => row.map((value) => weights[r] * value)),
  )
  return { targetR, orientationPrecision: precision }
}

/**
 * Whether survey-grade camera positions hold the block: at least `minCount` priors, and
 * at least half of all of them, give every axis an accuracy within `maxSigma` (metres;
 * a prior in feet carries `unitsPerMetre`, buildCameraPriors).
 * RTK and PPK positions do (a few cm); a consumer GNSS (metres) or a prior without
 * accuracies (the 5 m the solve then assumes) does not. Returns
 * `{ held, surveyGrade, total }`.
 */
export function surveyGradePositions(priors, maxSigma, minCount = 3) {
  const total = priors?.length ?? 0
  const surveyGrade = (priors ?? []).filter((p) =>
    [p.accuracyX, p.accuracyY, p.accuracyZ].every(
      (v) => Number.isFinite(v) && v > 0 && v <= maxSigma * (p.unitsPerMetre ?? 1),
    ),
  ).length
  return { held: surveyGrade >= Math.max(1, minCount) && 2 * surveyGrade >= total, surveyGrade, total }
}
