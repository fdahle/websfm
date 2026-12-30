// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What Export writes, per kind: the formats in the order the dialog offers them, and what
// the dialog hands its exporter when nothing in it is changed (for a script, which has no
// dialog). Their words are in core/i18n/en/export.js ▸ format.<kind>.<id>.
import { EXPORT_DEFAULTS } from './defaults.user.js'

export const EXPORT_FORMATS = {
  cloud: ['ply-binary', 'ply-ascii', 'las', 'las14', 'laz', 'copc', 'e57', 'xyz'],
  mesh: ['ply-binary', 'ply-ascii', 'glb', 'obj', 'stl'],
  model: ['json', 'transforms'],
  colmap: ['workspace', 'database', 'txt', 'bin', 'transforms', 'openmvg', 'nvm', 'metashape'],
  tiles3d: ['tileset'],
  undistorted: ['jpeg', 'png'],
  dem: ['geotiff', 'cog', 'asc', 'png', 'support'],
  measurements: ['csv', 'geojson'],
  ortho: ['geotiff', 'cog', 'png', 'jpeg', 'mbtiles', 'xyz', 'seamlines'],
  poses: ['csv', 'txt', 'geojson'],
  sensors: ['csv', 'txt'],
  cameraFiducials: ['csv', 'txt'],
  imageFiducials: ['csv', 'txt'],
  keypoints: ['json', 'csv'],
  matches: ['json', 'csv'],
  vectors: ['geojson', 'kml', 'gpkg', 'shp', 'dxf'],
  allmaps: ['annotations'],
}

/** The kinds a script exports: the results of the steps it can run. */
export const SCRIPT_EXPORTS = ['cloud', 'mesh', 'dem', 'ortho', 'poses', 'sensors', 'colmap', 'undistorted', 'model']

/**
 * What an exporter gets for `kind` at the dialog's defaults.
 * → { settings, formats } | { error }: an unknown kind or format, in English as the console answers.
 */
export function scriptExportSettings(kind, format = null) {
  if (!SCRIPT_EXPORTS.includes(kind))
    return { error: `Unknown export "${kind}". Exports: ${SCRIPT_EXPORTS.join(', ')}` }
  const formats = EXPORT_FORMATS[kind]
  const chosen = format ?? formats[0]
  if (!formats.includes(chosen)) return { error: `${kind} has no format "${format}". Formats: ${formats.join(', ')}` }
  const d = EXPORT_DEFAULTS
  const own = {
    poses: {
      source: 'estimated',
      orientation: d.poseOrientation,
      accuracy: d.poseAccuracy,
      applyGeoref: d.applyGeoref,
      coords: d.geoJsonCoords,
    },
    sensors: { source: 'estimated' },
    undistorted: { mode: d.undistortMode, quality: d.undistortQuality, maxDim: d.undistortMaxDim },
  }[kind]
  if (own) return { formats, settings: { format: chosen, fileName: '', ...own } }
  return {
    formats,
    settings: {
      ...d,
      format: chosen,
      fileName: '',
      includeImages: false,
      includeTexture: true,
      excludeClasses: [],
      // As built: the dialog's "another grid" choices are off.
      outputCrs: null,
      cellSize: null,
      heightDatum: null,
    },
  }
}
