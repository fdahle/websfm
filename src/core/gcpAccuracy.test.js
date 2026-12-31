// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { beforeAll, describe, expect, it } from 'vitest'
import proj4 from 'proj4'
import { ensureProjection } from './crs.js'
import {
  confidenceToSigma,
  covarianceFromGcp,
  covarianceFields,
  invert3,
  normalizedGroundResidual,
  normalizedWithCovariance,
  precisionFromGcp,
  precisionInSfmFrame,
} from './gcpAccuracy.js'
import { reprojectGcpWithAccuracy } from './gcpReproject.js'

beforeAll(() => ensureProjection('EPSG:32632'))

describe('GCP uncertainty', () => {
  it('normalizes declared confidence levels to one sigma', () => {
    expect(confidenceToSigma(2, '2sigma')).toBe(1)
    expect(confidenceToSigma(1.959963984540054, '95')).toBeCloseTo(1)
    expect(confidenceToSigma('', '1sigma')).toBeNull()
  })

  it('round-trips sigmas and correlations through covariance', () => {
    const g = { accuracyX: 1, accuracyY: 2, accuracyZ: 4, correlationXY: 0.25, correlationXZ: -0.1, correlationYZ: 0.2 }
    expect(covarianceFields(covarianceFromGcp(g))).toMatchObject(g)
  })

  // One degree of latitude, and of longitude at 60°.
  const DEG = 111_320
  it.each([
    ['metres', [0.02, 0.02, 0.05]],
    ['metres, with correlations', [0.02, 0.02, 0.05], [0.4, -0.3, 0.6]],
    ['US survey feet', [0.02, 0.02, 0.05].map((v) => v / 0.3048006)],
    ['degrees at the equator', [0.02 / DEG, 0.02 / DEG, 0.05]],
    ['degrees at 60°', [0.02 / (DEG / 2), 0.02 / DEG, 0.05]],
    ['degrees, with correlations', [0.02 / DEG, 0.02 / DEG, 0.05], [0.9, 0.9, 0.9]],
    ['degrees, total station', [0.005 / DEG, 0.005 / DEG, 0.01]],
    ['one zero accuracy', [0.02, 0, 0.05], [0, 0, 0], false],
    ['correlations no survey can have', [0.02, 0.02, 0.05], [0.999, 0.999, -0.999], false],
  ])('has a precision in %s', (_, [x, y, z], [xy, xz, yz] = [0, 0, 0], usable = true) => {
    const gcp = { accuracyX: x, accuracyY: y, accuracyZ: z, correlationXY: xy, correlationXZ: xz, correlationYZ: yz }
    const precision = precisionFromGcp(gcp)
    if (!usable) return expect(precision).toBeNull()
    // Its product with the covariance is the identity, in units of the accuracies.
    const covariance = covarianceFromGcp(gcp)
    const s = [x, y, z]
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) {
        const value = precision[i].reduce((sum, p, k) => sum + p * covariance[k][j], 0)
        expect((value * s[i]) / s[j]).toBeCloseTo(i === j ? 1 : 0, 9)
      }
  })

  it.each([1, 1e-7, 1e6])('inverts no singular matrix, whatever its unit (%d)', (unit) => {
    const rows = [
      [1, 2, 3],
      [2, 4, 6],
      [3, 6, 9.5],
    ]
    expect(invert3(rows.map((row) => row.map((v) => v * unit * unit)))).toBeNull()
  })

  it('takes an axis with nothing but rounding noise left for unknown, not for exact', () => {
    const own = [
      [4e-4, 0, 0],
      [0, 4e-4, 0],
      [0, 0, 2.5e-3],
    ]
    const left = own.map((row, i) => row.map((v) => (i === 2 ? v * 1e-16 : v / 2)))
    expect(normalizedWithCovariance([0.01, 0.01, 1e-9], left, own)).toBeNull()
    expect(normalizedWithCovariance([0.01, 0.01, 0.01], own)?.chi2).toBeCloseTo(0.54)
  })

  it('computes covariance-aware normalized residuals', () => {
    const g = { accuracyX: 1, accuracyY: 2, accuracyZ: 4, correlationXY: 0, correlationXZ: 0, correlationYZ: 0 }
    const out = normalizedGroundResidual(g, [1, 2, 4])
    expect(out.axes).toEqual([1, 1, 1])
    expect(out.chi2).toBeCloseTo(3)
  })

  it('rotates anisotropic precision into the SfM frame', () => {
    const g = { accuracyX: 1, accuracyY: 2, accuracyZ: 4, correlationXY: 0, correlationXZ: 0, correlationYZ: 0 }
    const R = [
      [0, -1, 0],
      [1, 0, 0],
      [0, 0, 1],
    ]
    const P = precisionInSfmFrame(g, { scale: 2, R })
    expect(P[0][0]).toBeCloseTo(1) // 4 × 1/σy²
    expect(P[1][1]).toBeCloseTo(4) // 4 × 1/σx²
    expect(P[2][2]).toBeCloseTo(0.25) // 4 × 1/σz²
  })

  it('propagates coordinates and covariance when CRS linear units change', () => {
    proj4.defs('TEST:UTMFT', '+proj=utm +zone=32 +datum=WGS84 +units=us-ft +no_defs')
    const out = reprojectGcpWithAccuracy(
      {
        x: 500000,
        y: 0,
        z: 10,
        accuracyX: 1,
        accuracyY: 2,
        accuracyZ: 3,
        correlationXY: 0,
        correlationXZ: 0,
        correlationYZ: 0,
      },
      'EPSG:32632',
      'TEST:UTMFT',
    )
    expect(out.x).toBeCloseTo(1640416.6667, 2)
    expect(out.z).toBeCloseTo(32.8083333, 5)
    expect(out.accuracyX).toBeCloseTo(3.2808333, 4)
    expect(out.accuracyY).toBeCloseTo(6.5616667, 4)
    expect(out.accuracyZ).toBeCloseTo(9.8425, 4)
  })
})
