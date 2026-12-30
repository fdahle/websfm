// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What a run will write to project storage, roughly, and whether the space the browser
// reports free holds it (composables/useStorageForecast.js asks before the run). The
// forecasts lean high: a run that fits by a little is let through without a question,
// and one that does not is asked about before it starts rather than failing halfway.
import { STORAGE_FORECAST_TUNING } from './tuning.js'
import { KP_STRIDE } from './features/keypoints.js'

// Per keypoint: its row (Float32 × KP_STRIDE), a 128-byte descriptor and its colour.
const KEYPOINT_BYTES = KP_STRIDE * 4 + 128 + 3
// Per depth-map pixel: depth and cost (Float32), normals (2 × Int16), colour (3 bytes),
// and about a byte for its preview PNG (core/dense/depthMapCodec.js planeBytes).
const DEPTH_PIXEL_BYTES = 4 + 4 + 4 + 3 + 1
// Per dense point: position, colour, normal and confidence, and its level-of-detail copy.
const DENSE_POINT_BYTES = 48
// Per raster cell: a DEM's heights, mask and support with its GeoTIFF and overviews; an
// orthophoto's RGBA GeoTIFF with overviews, before compression.
const RASTER_CELL_BYTES = { dem: 4 + 1 + 1 + 4 * 1.34, ortho: 4 * 1.34 }

const pixelsAt = ({ width = 0, height = 0 }, maxDim) => {
  const long = Math.max(width, height)
  if (!(long > 0)) return 0
  const f = maxDim > 0 && long > maxDim ? maxDim / long : 1
  return Math.round(width * f) * Math.round(height * f)
}

/**
 * Bytes `stage` will write:
 *   detect  { images, maxKeypoints }
 *   depth   { sizes: [{ width, height }] of the photos to map, maxDim }
 *   dense   { maps: [{ width, height, validPx? }], views } (views: maps that see a point)
 *   dem | ortho  { width, height } of the grid
 * → bytes, or 0 when the input says nothing.
 */
export function forecastRunBytes(stage, input = {}) {
  switch (stage) {
    case 'detect':
      return Math.max(0, input.images | 0) * Math.max(0, input.maxKeypoints || 0) * KEYPOINT_BYTES
    case 'depth':
      return (input.sizes ?? []).reduce((n, s) => n + pixelsAt(s, input.maxDim) * DEPTH_PIXEL_BYTES, 0)
    case 'dense': {
      const px = (input.maps ?? []).reduce((n, m) => n + (m.validPx ?? (m.width || 0) * (m.height || 0)), 0)
      return Math.round((px / Math.max(1, input.views || 1)) * DENSE_POINT_BYTES)
    }
    case 'dem':
    case 'ortho':
      return Math.round(Math.max(0, input.width || 0) * Math.max(0, input.height || 0) * RASTER_CELL_BYTES[stage])
    default:
      return 0
  }
}

/**
 * Whether `needBytes` fits in the browser's storage as `estimate` ({ usage, quota },
 * navigator.storage.estimate()) reports it. → { short, needBytes (with the margin),
 * freeBytes }. In Chromium (`chromium`), `short` only when the free space is below what
 * Chromium reports regardless of the disk (reportedFreeCapGiB), so it is a real limit;
 * Firefox's and Safari's quota is the limit itself.
 */
export function storageShortfall(
  needBytes,
  estimate,
  {
    margin = STORAGE_FORECAST_TUNING.margin,
    chromium = true,
    capBytes = chromium ? STORAGE_FORECAST_TUNING.reportedFreeCapGiB * 1024 ** 3 : Infinity,
  } = {},
) {
  const need = Math.round(Math.max(0, needBytes || 0) * margin)
  if (!estimate || !Number.isFinite(estimate.quota)) return { short: false, needBytes: need, freeBytes: null }
  const free = Math.max(0, estimate.quota - (estimate.usage || 0))
  return { short: need > free && free < capBytes, needBytes: need, freeBytes: free }
}
