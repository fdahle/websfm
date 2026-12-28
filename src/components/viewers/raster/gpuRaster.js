import GeoTIFF from 'ol/source/GeoTIFF.js'
import WebGLTile from 'ol/layer/WebGLTile.js'
import { gpuRasterStyle } from '../../../core/io/rasterGpuStyle.js'
import { rasterBounds } from '../../../core/io/rasterSample.js'
import { rasterProjection } from '../../../utils/olProjections.js'
export { gpuRasterStyle }

export async function createGpuRasterLayer(meta, file) {
  const source = new GeoTIFF({
    sources: [{ blob: file }],
    normalize: false,
    interpolate: false,
    projection: meta.crs ? (rasterProjection(meta.crs, rasterBounds(meta)) ?? meta.crs) : undefined,
    convertToRGB: 'auto',
  })
  try {
    await source.getView()
    const layer = new WebGLTile({ source, style: gpuRasterStyle(meta), opacity: meta.opacity ?? 1, cacheSize: 64 })
    layer.set('gpuRaster', true)
    return layer
  } catch (err) {
    source.dispose()
    throw err
  }
}
export function disposeRasterLayer(layer) {
  layer?.getSource()?.dispose()
  layer?.dispose()
}
