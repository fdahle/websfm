// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Where a DEM or orthophoto lies on a web map: its box in degrees and its cell in metres
// (Export ▸ Orthophoto's web map tiles, Export ▸ Web Page).
import { ensureProjection, isGeographic, metresPerCrsUnit, projDefinition, transformer, xTurn } from '../../core/crs.js'
import { METRES_PER_DEGREE } from '../../core/constants.js'
import { tilesBox } from '../../core/products/webTiles.js'

/** → { bbox: [w, s, e, n] in degrees, gsd in metres } of a raster in `crs` ('EPSG:…'). */
export async function rasterFootprint(raster, crs) {
  await ensureProjection(crs)
  const toLonLat = transformer(crs, 'EPSG:4326')
  const sx = raster.scaleX ?? raster.gsd
  const sy = raster.scaleY ?? -raster.gsd
  const cell = Math.min(Math.abs(sx), Math.abs(sy))
  const W = raster.width * sx,
    H = raster.height * sy
  // From points along its edges (a projection bends them).
  const outline = []
  for (let k = 0; k <= 16; k++) {
    for (const [fx, fy] of [
      [k / 16, 0],
      [k / 16, 1],
      [0, k / 16],
      [1, k / 16],
    ])
      outline.push(toLonLat(raster.originX + fx * W, raster.originY + fy * H))
  }
  return { bbox: tilesBox(outline), gsd: cell * metresPerCell(crs) }
}

/** Metres on the ground per horizontal unit of `crs`, about. */
export const metresPerCell = (crs) => (isGeographic(crs) ? METRES_PER_DEGREE : metresPerCrsUnit(crs) || 1)

/** The tile worker's `from`: the CRS as it can use it. */
export const tileSourceCrs = (crs) => ({ def: projDefinition(crs), turn: xTurn(crs) })
