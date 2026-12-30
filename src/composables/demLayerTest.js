// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { toRaw } from 'vue'
import { ensureProjection, transform } from '../core/crs.js'
import { polygonAreaTest } from '../core/products/vectorLayers.js'
import { msg, userError } from '../core/i18n/msg.js'

// A cell test for a DEM: inside every given polygon layer (useFootprintsStore sets; null
// entries skipped), as (x, y) in the DEM's CRS → bool. Layers are stored in the project
// CRS `crs`; the DEM may be in another one. null when no layer is given. Used by Quality
// Report ▸ DEM vs reference and Co-register DEM (stable ground, an area of interest).
// The polygons are read raw: through the store's reactive proxies, every vertex read
// is tracked, and Melville's rock layer (1,056 polygons, 224,000 vertices) took about
// 170 s instead of 1 s over the cells co-registration tests.
export async function demLayerTest(dem, layers, crs) {
  const tests = []
  for (const set of layers) {
    if (!set) continue
    if (!dem.crs || dem.crs === 'local') throw userError(msg('error.demLayerCrs'))
    let polygons = toRaw(set).footprints.map((f) => f.rings)
    if (crs && dem.crs !== crs) {
      await Promise.all([ensureProjection(crs), ensureProjection(dem.crs)])
      polygons = polygons.map((rings) => rings.map((ring) => ring.map((p) => transform(p, crs, dem.crs))))
    }
    tests.push(polygonAreaTest(polygons))
  }
  return tests.length ? (x, y) => tests.every((t) => t(x, y)) : null
}
