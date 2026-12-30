// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import GeoTIFF from 'ol/source/GeoTIFF.js'
import WebGLTile from 'ol/layer/WebGLTile.js'
import { gpuRasterStyle } from '../../../core/io/rasterGpuStyle.js'
import { rasterBounds } from '../../../core/io/rasterSample.js'
import { rasterProjection } from '../../../utils/olProjections.js'
export { gpuRasterStyle }

// The bounds of the file drawn: a raster read as a window of it (meta.window) is only a part.
function fileBounds(meta) {
  const w = meta.window
  if (!w) return rasterBounds(meta)
  const gt = meta.geoTransform
  const scaleX = gt.scaleX / w.factor,
    scaleY = (gt.scaleY * meta.height) / (w.y1 - w.y0)
  return rasterBounds({
    width: w.fullWidth,
    height: w.fullHeight,
    geoTransform: { originX: gt.originX - w.x0 * scaleX, originY: gt.originY - w.y0 * scaleY, scaleX, scaleY },
  })
}

export async function createGpuRasterLayer(meta, file, view = null) {
  const source = new GeoTIFF({
    sources: [{ blob: file }],
    normalize: false,
    interpolate: false,
    projection: meta.crs ? (rasterProjection(meta.crs, fileBounds(meta), view) ?? meta.crs) : undefined,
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
