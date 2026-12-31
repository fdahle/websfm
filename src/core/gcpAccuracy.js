// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// GCP accuracies as covariances. No map projection here (the solver reads this file):
// moving a GCP to another CRS with its accuracy is gcpReproject.js.

export const GCP_ACCURACY_PRESETS = {
  'unknown': { label: 'Unknown (do not constrain)', x: null, y: null, z: null },
  'rtk-fixed': { label: 'RTK fixed', x: 0.02, y: 0.02, z: 0.05 },
  'rtk-float': { label: 'RTK float', x: 0.2, y: 0.2, z: 0.5 },
  'total-station': { label: 'Total station', x: 0.005, y: 0.005, z: 0.01 },
  'map-picked': { label: 'Map / ortho picked', x: 2.0, y: 2.0, z: 5.0 },
  'custom': { label: 'Custom', x: 1.0, y: 1.0, z: 1.0 },
}

// Convert a declared confidence convention to one-standard-deviation values.
export function confidenceToSigma(value, convention = '1sigma', axis = 'x') {
  if (!(Number.isFinite(Number(value)) && Number(value) > 0)) return null
  const divisor =
    convention === 'hrms'
      ? axis === 'z'
        ? 1
        : Math.SQRT2
      : convention === 'cep95'
        ? axis === 'z'
          ? 1.959963984540054
          : Math.sqrt(-2 * Math.log(0.05))
        : ({ '1sigma': 1, '2sigma': 2, '95': 1.959963984540054 }[convention] ?? 1)
  return Number(value) / divisor
}

const corr = (value) => (Number.isFinite(Number(value)) ? Math.max(-0.999, Math.min(0.999, Number(value))) : 0)

export function covarianceFromGcp(gcp) {
  const s = [gcp?.accuracyX, gcp?.accuracyY, gcp?.accuracyZ].map(Number)
  if (!s.every((v) => Number.isFinite(v) && v > 0)) return null
  const rxy = corr(gcp?.correlationXY),
    rxz = corr(gcp?.correlationXZ),
    ryz = corr(gcp?.correlationYZ)
  return [
    [s[0] * s[0], rxy * s[0] * s[1], rxz * s[0] * s[2]],
    [rxy * s[0] * s[1], s[1] * s[1], ryz * s[1] * s[2]],
    [rxz * s[0] * s[2], ryz * s[1] * s[2], s[2] * s[2]],
  ]
}

// Below this share of what independent axes would give, a determinant is rounding noise.
const SINGULAR = 1e-12
const sigmasOf = (covariance) => [0, 1, 2].map((i) => Math.sqrt(Math.abs(covariance[i][i])))

/**
 * The inverse of a covariance, or null when it is singular. It is judged in units of `sigmas`,
 * one per axis, so that neither the unit (degrees, feet) nor axes of different units matter.
 */
export function invert3(covariance, sigmas = sigmasOf(covariance)) {
  if (!sigmas.every((s) => s > 0)) return null
  const m = covariance.map((row, i) => row.map((value, j) => value / sigmas[i] / sigmas[j]))
  const a = m[0][0],
    b = m[0][1],
    c = m[0][2],
    d = m[1][0],
    e = m[1][1],
    f = m[1][2],
    g = m[2][0],
    h = m[2][1],
    i = m[2][2]
  const A = e * i - f * h,
    B = c * h - b * i,
    C = b * f - c * e
  const D = f * g - d * i,
    E = a * i - c * g,
    F = c * d - a * f
  const G = d * h - e * g,
    H = b * g - a * h,
    I = a * e - b * d
  const det = a * A + b * D + c * G
  if (!Number.isFinite(det) || Math.abs(det) < SINGULAR) return null
  const q = 1 / det
  return [
    [A * q, B * q, C * q],
    [D * q, E * q, F * q],
    [G * q, H * q, I * q],
  ].map((row, i) => row.map((value, j) => value / sigmas[i] / sigmas[j]))
}

export const precisionFromGcp = (gcp) => {
  const covariance = covarianceFromGcp(gcp)
  if (!covariance) return null
  const det2 = covariance[0][0] * covariance[1][1] - covariance[0][1] * covariance[1][0]
  const determinant =
    covariance[0][0] * (covariance[1][1] * covariance[2][2] - covariance[1][2] * covariance[2][1]) -
    covariance[0][1] * (covariance[1][0] * covariance[2][2] - covariance[1][2] * covariance[2][0]) +
    covariance[0][2] * (covariance[1][0] * covariance[2][1] - covariance[1][1] * covariance[2][0])
  return covariance[0][0] > 0 && det2 > 0 && determinant > 0 ? invert3(covariance) : null
}

const mul = (a, b) => a.map((row) => b[0].map((_, j) => row.reduce((sum, value, k) => sum + value * b[k][j], 0)))
const transpose = (m) => m[0].map((_, j) => m.map((row) => row[j]))

export function transformCovariance(covariance, jacobian) {
  return mul(mul(jacobian, covariance), transpose(jacobian))
}

export function covarianceFields(covariance) {
  const sigma = [0, 1, 2].map((axis) => Math.sqrt(Math.max(0, covariance[axis][axis])))
  const correlation = (a, b) =>
    sigma[a] > 0 && sigma[b] > 0 ? Math.max(-0.999, Math.min(0.999, covariance[a][b] / (sigma[a] * sigma[b]))) : 0
  return {
    accuracyX: sigma[0],
    accuracyY: sigma[1],
    accuracyZ: sigma[2],
    correlationXY: correlation(0, 1),
    correlationXZ: correlation(0, 2),
    correlationYZ: correlation(1, 2),
  }
}

export function precisionInSfmFrame(gcp, fit) {
  const precision = precisionFromGcp(gcp)
  if (!precision || !fit?.R || !(fit.scale > 0)) return null
  // e_crs = scale·R·e_sfm, so P_sfm = scale²·Rᵀ·P_crs·R.
  const rotated = mul(mul(transpose(fit.R), precision), fit.R)
  return rotated.map((row) => row.map((value) => value * fit.scale * fit.scale))
}

export function normalizedGroundResidual(gcp, residual) {
  const precision = precisionFromGcp(gcp)
  if (!precision || !residual?.every(Number.isFinite)) return null
  const pr = precision.map((row) => row.reduce((sum, value, j) => sum + value * residual[j], 0))
  const chi2 = residual.reduce((sum, value, i) => sum + value * pr[i], 0)
  return {
    chi2,
    normalized: Math.sqrt(Math.max(0, chi2)),
    axes: residual.map((value, i) => value / gcp[['accuracyX', 'accuracyY', 'accuracyZ'][i]]),
  }
}

// √(rᵀ Σ⁻¹ r) for a 3-D residual and its covariance (null when Σ is not positive
// definite) — the normalised residual, with `axes` the per-axis rᵢ / √Σᵢᵢ. For a Σ that is a
// difference, `own` is what was subtracted from: an axis with nothing left but rounding
// noise is singular beside it, not a very accurate one.
export function normalizedWithCovariance(residual, covariance, own = covariance) {
  if (!covariance || !residual?.every(Number.isFinite)) return null
  if (!(covariance[0][0] > 0 && covariance[1][1] > 0 && covariance[2][2] > 0)) return null
  const P = invert3(covariance, sigmasOf(own))
  if (!P) return null
  const chi2 = residual.reduce((s, ri, i) => s + ri * P[i].reduce((t, v, j) => t + v * residual[j], 0), 0)
  if (!(chi2 >= 0)) return null
  return { chi2, normalized: Math.sqrt(chi2), axes: residual.map((v, i) => v / Math.sqrt(covariance[i][i])) }
}

export const addCovariance = (a, b) => a.map((row, i) => row.map((v, j) => v + b[i][j]))
export const subCovariance = (a, b) => a.map((row, i) => row.map((v, j) => v - b[i][j]))
