// Mirror every CRS that core/crs.js defines into OpenLayers, so the map's View, its
// transforms and the graticule know each code. core/ stays free of OpenLayers (the
// purity rule in eslint.config.js): it only reports each definition, and the map code
// imports this module for its effect.
import proj4 from 'proj4'
import { register } from 'ol/proj/proj4'
import { get as getOlProjection } from 'ol/proj'
import { onProjectionDefined, projectionExtents } from '../core/crs.js'

onProjectionDefined((code, def, opts) => {
  register(proj4)
  // The graticule needs both a projected extent and a geographic world extent; without
  // them it throws on every render.
  const proj = getOlProjection(code)
  if (!proj) return
  const { world, extent } = projectionExtents(code, def, opts)
  proj.setWorldExtent(world)
  if (extent) proj.setExtent(extent)
})
