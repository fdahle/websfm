// Mirror every CRS that core/crs.js defines into OpenLayers, so the map's View, its
// transforms and the graticule know each code. core/ stays free of OpenLayers (the
// purity rule in eslint.config.js): it only reports each definition, and the map code
// imports this module for its effect.
import proj4 from 'proj4'
import { register } from 'ol/proj/proj4'
import { get as getOlProjection } from 'ol/proj'
import { get as getTransform, remove as removeTransform } from 'ol/proj/transforms'
import { onProjectionDefined, projectionExtents } from '../core/crs.js'

const mirrored = new Set()
const drop = (a, b) => {
  const pa = getOlProjection(a),
    pb = getOlProjection(b)
  if (pa && pb && getTransform(a, b)) removeTransform(pa, pb)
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
})
