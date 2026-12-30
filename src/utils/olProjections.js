// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Mirror every CRS that core/crs.js defines into OpenLayers, so the map's View, its
// transforms and the graticule know each code. core/ stays free of OpenLayers (the
// purity rule in eslint.config.js): it only reports each definition, and the map code
// imports this module for its effect.
import proj4 from 'proj4'
import { register } from 'ol/proj/proj4'
import Projection from 'ol/proj/Projection'
import { addCoordinateTransforms, get as getOlProjection, getTransform } from 'ol/proj'
import { get as heldTransform, remove as removeTransform } from 'ol/proj/transforms'
import { onProjectionDefined, projectionExtents, xTurn } from '../core/crs.js'
import { nextTo } from '../core/longitude.js'

const mirrored = new Set()
// Projections for rasters over the 180° meridian, by code (rasterProjection). OpenLayers
// clips a raster in degrees or Web Mercator at ±180° and looks for what lies past it at the
// other end of the map, where such a raster has nothing.
const beside = new Map()
const drop = (a, b) => {
  const pa = getOlProjection(a),
    pb = getOlProjection(b)
  if (pa && pb && heldTransform(a, b)) removeTransform(pa, pb)
}
onProjectionDefined((code, def, opts) => {
  // Defined again (a datum grid loaded or removed): register keeps a pair's transform
  // once made (it walks every proj4 code), so the old ones go first and are made again
  // from the new definition.
  if (mirrored.has(code))
    for (const other of Object.keys(proj4.defs)) {
      drop(code, other)
      drop(other, code)
    }
  mirrored.add(code)
  register(proj4)
  // The graticule needs both a projected extent and a geographic world extent; without
  // them it throws on every render.
  const proj = getOlProjection(code)
  if (!proj) return
  const { world, extent } = projectionExtents(code, def, opts)
  proj.setWorldExtent(world)
  if (extent) proj.setExtent(extent)
  let again = false
  for (const b of beside.values())
    if (b.crs === code || !b.joined.has(code)) {
      joinBeside(b, code)
      again ||= b.crs === code
    }
  // Those between two of them go through the CRS that changed.
  if (again) for (const b of beside.values()) for (const other of beside.keys()) joinBeside(b, other)
})

// The transforms between a projection of `beside` and `code`: those of its CRS, with x
// counted next to the raster.
function joinBeside(b, code) {
  const from = beside.get(code)?.projection ?? getOlProjection(code),
    base = getOlProjection(b.crs)
  if (!from || !base || from === b.projection) return
  const same = (xy) => [xy[0], xy[1]]
  const into = code === b.crs ? same : getTransform(from, base),
    back = code === b.crs ? same : getTransform(base, from)
  if (!into || !back) return
  b.joined.add(code)
  // Off it, x is back within the other CRS's own world: OpenLayers finds no basemap tile
  // for one past it. Only longitudes go on past ±180°, which the graticule needs.
  const turn = beside.has(code) ? null : xTurn(code),
    around = code === 'EPSG:4326' ? (b.centre / b.turn) * 360 : 0
  addCoordinateTransforms(
    from,
    b.projection,
    (xy) => {
      const [x, y] = into([xy[0], xy[1]], undefined, 2)
      return [nextTo(x, b.centre, b.turn), y]
    },
    (xy) => {
      const [x, y] = back([xy[0], xy[1]], undefined, 2)
      return [turn ? nextTo(x, around, turn) : x, y]
    },
  )
}

/**
 * The OpenLayers projection to draw a raster in: its CRS's, or, for one whose bounds
 * ([minX, minY, maxX, maxY]) reach over the 180° meridian, the same with x counted around
 * the raster. A raster of the whole globe gets one of its own on a map that begins elsewhere
 * (`view`, the map's projection), whose places past the raster's end are found at its other
 * one. Null when the CRS is not defined.
 */
export function rasterProjection(crs, bounds, view = null) {
  const base = getOlProjection(crs)
  const turn = xTurn(crs)
  if (!base || !turn || !bounds) return base
  const globe = bounds[2] - bounds[0] >= turn * 0.99 && beside.has(view?.getCode())
  if (!globe && bounds[0] >= -turn / 2 && bounds[2] <= turn / 2) return base
  const centre = globe ? 0 : (bounds[0] + bounds[2]) / 2
  const code = `${crs}@${globe ? 'globe' : centre}`
  if (!beside.has(code)) {
    const e = base.getExtent(),
      world = base.getWorldExtent()
    const projection = new Projection({
      code,
      units: base.getUnits(),
      extent: [centre - turn / 2, e?.[1] ?? -turn / 4, centre + turn / 2, e?.[3] ?? turn / 4],
      global: globe,
      // The graticule of a map in it.
      worldExtent: [(centre / turn) * 360 - 180, world?.[1] ?? -90, (centre / turn) * 360 + 180, world?.[3] ?? 90],
    })
    const b = { crs, projection, centre, turn, joined: new Set() }
    beside.set(code, b)
    for (const other of new Set([...mirrored, 'EPSG:4326', 'EPSG:3857', crs, ...beside.keys()])) joinBeside(b, other)
  }
  return beside.get(code).projection
}

/**
 * The projection of a map in `crs` whose content lies over the 180° meridian: the CRS with
 * the meridian in the middle, x from 0 to a whole turn. Null where x does not repeat.
 */
export function meridianProjection(crs) {
  const turn = xTurn(crs)
  return turn ? rasterProjection(crs, [0, 0, turn, 0]) : null
}
