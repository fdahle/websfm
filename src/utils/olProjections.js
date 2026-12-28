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
  for (const b of beside.values()) if (b.crs === code || !b.joined.has(code)) joinBeside(b, code)
})

// The transforms between a projection of `beside` and `code`: those of its CRS, with x
// counted next to the raster.
function joinBeside(b, code) {
  const from = getOlProjection(code),
    base = getOlProjection(b.crs)
  if (!from || !base) return
  const same = (xy) => [xy[0], xy[1]]
  const into = code === b.crs ? same : getTransform(from, base),
    back = code === b.crs ? same : getTransform(base, from)
  if (!into || !back) return
  b.joined.add(code)
  addCoordinateTransforms(
    from,
    b.projection,
    (xy) => {
      const [x, y] = into([xy[0], xy[1]], undefined, 2)
      return [nextTo(x, b.centre, b.turn), y]
    },
    (xy) => back([xy[0], xy[1]], undefined, 2),
  )
}

/**
 * The OpenLayers projection to draw a raster in: its CRS's, or, for one whose bounds
 * ([minX, minY, maxX, maxY]) reach over the 180° meridian, the same with x counted around
 * the raster. Null when the CRS is not defined.
 */
export function rasterProjection(crs, bounds) {
  const base = getOlProjection(crs)
  const turn = xTurn(crs)
  if (!base || !turn || !bounds || (bounds[0] >= -turn / 2 && bounds[2] <= turn / 2)) return base
  const centre = (bounds[0] + bounds[2]) / 2
  const code = `${crs}@${centre}`
  if (!beside.has(code)) {
    const e = base.getExtent()
    const projection = new Projection({
      code,
      units: base.getUnits(),
      extent: [centre - turn / 2, e?.[1] ?? -turn / 4, centre + turn / 2, e?.[3] ?? turn / 4],
      global: false,
    })
    const b = { crs, projection, centre, turn, joined: new Set() }
    beside.set(code, b)
    for (const other of new Set([...mirrored, 'EPSG:4326', 'EPSG:3857', crs])) joinBeside(b, other)
  }
  return beside.get(code).projection
}
