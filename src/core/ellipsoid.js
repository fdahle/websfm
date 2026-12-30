// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Geocentric coordinates on an ellipsoid.

// Geocentric X/Y/Z → [lon°, lat°, h] on the ellipsoid { a, f } (Bowring's formula
// and two refinements: well under a millimetre for heights below 10,000 km).
export function geocentricToGeodetic([X, Y, Z], { a, f }) {
  const e2 = f * (2 - f),
    b = a * (1 - f),
    ep2 = (a * a - b * b) / (b * b)
  const p = Math.hypot(X, Y),
    lon = Math.atan2(Y, X)
  let lat = Math.atan2(Z * a, p * b)
  lat = Math.atan2(Z + ep2 * b * Math.sin(lat) ** 3, p - e2 * a * Math.cos(lat) ** 3)
  let N, h
  for (let i = 0; i < 3; i++) {
    const s = Math.sin(lat)
    N = a / Math.sqrt(1 - e2 * s * s)
    h = p / Math.cos(lat) - N
    lat = Math.atan2(Z, p * (1 - (e2 * N) / (N + h)))
  }
  const s = Math.sin(lat)
  N = a / Math.sqrt(1 - e2 * s * s)
  h = Math.abs(Math.cos(lat)) > 1e-12 ? p / Math.cos(lat) - N : Math.abs(Z) - b
  return [(lon * 180) / Math.PI, (lat * 180) / Math.PI, h]
}
