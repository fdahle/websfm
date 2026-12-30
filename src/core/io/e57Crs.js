// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Whether a cloud's CRS can be written as E57. Kept apart from the writer (e57.js):
// crs.js reaches the CRS registry, whose index is a Vite `?url` import, and the writer
// is also loaded by plain Node scripts (scripts/check-laz-wasm.mjs, scripts/interop/).

import { isGeographic, metresPerCrsUnit } from '../crs.js'

// Why a cloud in this CRS cannot be written as E57, or null: the standard's cartesian
// coordinates are metres, so a georeferenced cloud in degrees ('geographic') or in feet
// ('units') would be read at the wrong size. `crs`: 'EPSG:…', an EPSG number, or empty (a
// local frame, which is fine). A CRS whose unit is not known yet passes.
export function e57CrsProblem(crs) {
  if (!crs) return null
  const code = typeof crs === 'number' ? `EPSG:${crs}` : String(crs)
  if (isGeographic(code)) return 'geographic'
  const perUnit = metresPerCrsUnit(code)
  return perUnit != null && Math.abs(perUnit - 1) > 1e-9 ? 'units' : null
}
