// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { heightShifter } from '../core/verticalDatum.js'
import { ensureProjection, transform } from '../core/crs.js'

/**
 * The geoid undulation N (EGM2008, metres) at the middle of `points` ([{ x, y }] in
 * `crs`), or null: no points, a local frame, or a CRS or grid that does not load.
 */
export async function geoidUndulationAt(points, crs) {
  const pts = points.filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y))
  if (!pts.length || !crs || crs === 'local') return null
  const x = pts.reduce((a, p) => a + p.x, 0) / pts.length
  const y = pts.reduce((a, p) => a + p.y, 0) / pts.length
  try {
    if (crs !== 'EPSG:4326') await ensureProjection(crs)
    const [lon, lat] = crs === 'EPSG:4326' ? [x, y] : transform([x, y], crs, 'EPSG:4326')
    const shift = await heightShifter('geoid:EGM2008', 'ellipsoidal')
    const n = shift?.(lon, lat)
    return Number.isFinite(n) ? n : null
  } catch {
    return null
  }
}
