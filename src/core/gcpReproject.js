// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { isGeographic, metresPerCrsUnit, transform } from './crs.js'
import { covarianceFields, covarianceFromGcp, transformCovariance } from './gcpAccuracy.js'

// Numerical Jacobian for horizontal reprojection plus linear-unit scaling for Z.
// It propagates the full covariance, including correlations, across CRS changes.
export function reprojectGcpWithAccuracy(gcp, fromCrs, toCrs) {
  const source = [gcp.x, gcp.y, gcp.z ?? 0]
  const target = transform(source, fromCrs, toCrs)
  const stepX = isGeographic(fromCrs) ? 1e-6 : Math.max(1e-3, Math.abs(gcp.x) * 1e-8)
  const stepY = isGeographic(fromCrs) ? 1e-6 : Math.max(1e-3, Math.abs(gcp.y) * 1e-8)
  const tx = transform([gcp.x + stepX, gcp.y, source[2]], fromCrs, toCrs)
  const ty = transform([gcp.x, gcp.y + stepY, source[2]], fromCrs, toCrs)
  // Geographic horizontal axes are angular, but their Z convention remains
  // physical metres. Treat that as factor 1 when crossing to/from a linear CRS.
  const fromFactor = metresPerCrsUnit(fromCrs) ?? 1
  const toFactor = metresPerCrsUnit(toCrs) ?? 1
  const zScale = fromFactor / toFactor
  const J = [
    [(tx[0] - target[0]) / stepX, (ty[0] - target[0]) / stepY, 0],
    [(tx[1] - target[1]) / stepX, (ty[1] - target[1]) / stepY, 0],
    [0, 0, zScale],
  ]
  const covariance = covarianceFromGcp(gcp)
  return {
    ...gcp,
    x: target[0],
    y: target[1],
    z: gcp.z == null ? null : gcp.z * zScale,
    ...(covariance ? covarianceFields(transformCovariance(covariance, J)) : {}),
  }
}
