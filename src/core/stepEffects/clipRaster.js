// What each step of Clip to Polygon does (ClipRasterModal.vue): the polygon, then the
// clipped GeoTIFF (core/products/rasterClip.js). Messages from
// core/i18n/<lang>/clipRaster.js.
import { msg } from '../i18n/msg.js'

const E = (key, params) => msg(`clipRaster.effect.${key}`, params)

// project: { product ('dem' | 'ortho'), mode ('measurement' | 'file'), measurement
//   (its name, or null), polygons (count) }
export function clipRasterEffects(s, { product = 'dem', mode = 'measurement', measurement = null, polygons = 0 } = {}) {
  const polygon = !polygons
    ? E(mode === 'file' ? 'chooseFile' : 'noMeasurement')
    : mode === 'file'
      ? E('fromFile', { n: polygons })
      : E('fromMeasurement', { name: measurement ?? '' })
  const save = E('save', { ortho: String(product === 'ortho'), compressed: String(s.compression !== 'none') })
  return { polygon, save }
}
