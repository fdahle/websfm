// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The camera positions pair preselection (preselect.js) compares, in one metric frame.
// Apart from it because it needs the map projections, which the websfm-core package
// leaves out (its callers give metric positions).

import { isGeographic, localMetricFrame, transform } from '../crs.js'

// Camera proximity is horizontal overlap evidence: altitude neither establishes
// nor rules out shared ground. For a geographic working CRS, first project all
// positions into one local azimuthal-equidistant metre frame so degrees are never
// compared with metres. Returns fresh [{ uuid, pos:[x,y] }] plain data.
export function positionsForProximity(items, crs) {
  const valid = items.filter((item) => Number.isFinite(item.pos?.[0]) && Number.isFinite(item.pos?.[1]))
  if (!isGeographic(crs) || valid.length === 0)
    return valid.map((item) => ({ uuid: item.uuid, pos: [item.pos[0], item.pos[1]] }))

  const wgs = valid.map((item) => ({
    uuid: item.uuid,
    pos: transform([item.pos[0], item.pos[1]], crs, 'EPSG:4326'),
  }))
  const lonRad = wgs.map((item) => (item.pos[0] * Math.PI) / 180)
  const lon =
    (Math.atan2(
      lonRad.reduce((sum, v) => sum + Math.sin(v), 0),
      lonRad.reduce((sum, v) => sum + Math.cos(v), 0),
    ) *
      180) /
    Math.PI
  const lat = wgs.reduce((sum, item) => sum + item.pos[1], 0) / wgs.length
  const metric = localMetricFrame(lon, lat)
  return wgs.map((item) => ({ uuid: item.uuid, pos: transform(item.pos, 'EPSG:4326', metric) }))
}
