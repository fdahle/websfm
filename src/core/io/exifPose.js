// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Turn normalized EXIF GPS metadata into a conservative camera-position record,
// then project it on request. Pure: persistence belongs to usePosesStore.

import { isGeographic, metresPerCrsUnit, metresToCrsUnits, transform } from '../crs.js'
import { opkMatrix, opkFromMatrix } from '../footprint.js'
import { REFERENCE_ACCURACY_DEFAULTS } from '../defaults.user.js'
import { exifLonLat } from './gpsTag.js'

export const EXIF_GPS_DEFAULT_HORIZONTAL_ACCURACY = REFERENCE_ACCURACY_DEFAULTS.exifHorizontalM
export const EXIF_GPS_DEFAULT_VERTICAL_ACCURACY = REFERENCE_ACCURACY_DEFAULTS.exifVerticalM
export const EXIF_ORIENTATION_DEFAULT_ACCURACY = REFERENCE_ACCURACY_DEFAULTS.exifOrientationDeg

const finite = (v) => v != null && v !== '' && Number.isFinite(Number(v))

// Angle from local east to the projected CRS +X axis representation. EXIF/XMP
// drone attitudes are referenced to true north; BA and footprint OPK live in the
// project's grid axes. At a UTM edge these differ by meridian convergence, so a
// raw yaw must not be treated as grid kappa unchanged.
function localGridRotation(lon, lat, projectCrs) {
  if (isGeographic(projectCrs)) return { c: 1, s: 0 }
  const dLon = 1e-5 / Math.max(Math.abs(Math.cos((lat * Math.PI) / 180)), 0.01)
  const west = transform([lon - dLon, lat], 'EPSG:4326', projectCrs)
  const east = transform([lon + dLon, lat], 'EPSG:4326', projectCrs)
  const dx = east[0] - west[0],
    dy = east[1] - west[1]
  const norm = Math.hypot(dx, dy)
  return norm > 0 && Number.isFinite(norm) ? { c: dx / norm, s: dy / norm } : { c: 1, s: 0 }
}

// An imported pose's omega/phi/kappa given against true north and the vertical at its
// place (`lon`, `lat`), in the project's grid axes: the meridian convergence turned out,
// as the photos' EXIF angles are (projectExifPose). → { omega, phi, kappa }
export function opkTrueNorthToGrid(pose, lon, lat, projectCrs) {
  return orientationInProject(pose, localGridRotation(lon, lat, projectCrs))
}

function orientationInProject(raw, grid) {
  if (![raw.omega, raw.phi, raw.kappa].every(Number.isFinite)) return { omega: null, phi: null, kappa: null }
  const [east, north, up] = opkMatrix(raw.omega, raw.phi, raw.kappa)
  // The columns are the photo axes in east/north/up components; turn each into
  // project grid components. The result is still a photo → object rotation.
  const projected = [
    east.map((e, i) => grid.c * e - grid.s * north[i]),
    east.map((e, i) => grid.s * e + grid.c * north[i]),
    up,
  ]
  return opkFromMatrix(projected) ?? { omega: null, phi: null, kappa: null }
}

export function exifPoseFromMetadata(meta = {}) {
  // An image carries `meta: null` from createImage until extraction resolves,
  // and a default parameter only fills in for `undefined` — so guard explicitly.
  const lonLat = exifLonLat(meta)
  if (!lonLat) return null
  const [lon, lat] = lonLat

  let altitude = finite(meta.gpsAlt) ? Number(meta.gpsAlt) : null
  // EXIF GPSAltitudeRef: 0 = above sea level, 1 = below. Some decoders already
  // return a negative number, so abs() makes the operation idempotent.
  if (altitude != null && Number(meta.gpsAltRef) === 1) altitude = -Math.abs(altitude)

  const declared =
    finite(meta.gpsHorizontalAccuracy) && Number(meta.gpsHorizontalAccuracy) > 0
      ? Number(meta.gpsHorizontalAccuracy)
      : null
  const positive = (v) => (finite(v) && Number(v) > 0 ? Number(v) : null)
  let accuracyX = positive(meta.gpsAccuracyX) ?? declared ?? EXIF_GPS_DEFAULT_HORIZONTAL_ACCURACY
  let accuracyY = positive(meta.gpsAccuracyY) ?? declared ?? EXIF_GPS_DEFAULT_HORIZONTAL_ACCURACY
  let accuracyZ = positive(meta.gpsAccuracyZ) ?? EXIF_GPS_DEFAULT_VERTICAL_ACCURACY
  // An RTK epoch that was not fixed: its declared σ is a fixed solution's, not this one's.
  const rtk = finite(meta.gpsRtkFlag) ? Number(meta.gpsRtkFlag) : null
  const rtkFix = rtk == null ? null : rtk === 50 ? 'fixed' : rtk === 34 ? 'float' : 'single'
  if (rtkFix === 'float' || rtkFix === 'single') {
    const D = REFERENCE_ACCURACY_DEFAULTS
    const h = rtkFix === 'float' ? D.rtkFloatHorizontalM : D.rtkSingleHorizontalM
    const v = rtkFix === 'float' ? D.rtkFloatVerticalM : D.rtkSingleVerticalM
    accuracyX = Math.max(accuracyX, h)
    accuracyY = Math.max(accuracyY, h)
    accuracyZ = Math.max(accuracyZ, v)
  }
  const hasOrientation = [meta.cameraOmega, meta.cameraPhi, meta.cameraKappa].every(finite)
  return {
    lon,
    lat,
    altitude,
    accuracyX,
    accuracyY,
    accuracyZ,
    accuracySource:
      declared || positive(meta.gpsAccuracyX) || positive(meta.gpsAccuracyY) || positive(meta.gpsAccuracyZ)
        ? 'exif'
        : 'default',
    verticalDatum: 'unknown',
    ...(rtkFix ? { rtkFix } : {}),
    direction: finite(meta.gpsDirection) ? Number(meta.gpsDirection) : null,
    directionRef: meta.gpsDirectionRef ?? null,
    omega: hasOrientation ? Number(meta.cameraOmega) : null,
    phi: hasOrientation ? Number(meta.cameraPhi) : null,
    kappa: hasOrientation ? Number(meta.cameraKappa) : null,
    accuracyOmega: hasOrientation ? (positive(meta.cameraAccuracyOmega) ?? EXIF_ORIENTATION_DEFAULT_ACCURACY) : null,
    accuracyPhi: hasOrientation ? (positive(meta.cameraAccuracyPhi) ?? EXIF_ORIENTATION_DEFAULT_ACCURACY) : null,
    accuracyKappa: hasOrientation ? (positive(meta.cameraAccuracyKappa) ?? EXIF_ORIENTATION_DEFAULT_ACCURACY) : null,
    orientationSource: hasOrientation ? (meta.cameraOrientationSource ?? 'exif') : null,
  }
}

// Photos whose GPS altitude is their height above the take-off point: some drones (DJI's
// Mavic Air 2, for one) write that in place of the height above sea level, so every height
// is off by the ground's at take-off. Told from the height above take-off they write beside
// it, on every photo that has both; a take-off at sea level looks the same and is no harm.
//   metas  the photos' metadata
// → { n: photos with both, median: their median height (m) }, or null
const TAKEOFF_MIN_PHOTOS = 3
const TAKEOFF_SAME_M = 0.05
export function takeoffHeights(metas) {
  const heights = []
  for (const meta of metas) {
    const altitude = exifPoseFromMetadata(meta)?.altitude
    if (altitude == null || !finite(meta.altAboveTakeoff)) continue
    if (Math.abs(altitude - Number(meta.altAboveTakeoff)) > TAKEOFF_SAME_M) return null
    heights.push(altitude)
  }
  if (heights.length < TAKEOFF_MIN_PHOTOS) return null
  heights.sort((a, b) => a - b)
  return { n: heights.length, median: heights[heights.length >> 1] }
}

// Convert a normalized EXIF record into the project's horizontal CRS. EXIF
// altitude and positioning errors are physical metres; projected CRSs may use
// another linear unit (notably feet), while geographic projects deliberately
// retain metres only as canonical sidecars because their XY is angular.
export function projectExifPose(raw, projectCrs) {
  if (!raw) return null
  const [x, y] = transform([raw.lon, raw.lat], 'EPSG:4326', projectCrs)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  const grid = localGridRotation(raw.lon, raw.lat, projectCrs)
  const orientation = orientationInProject(raw, grid)
  // Rotate an independent east/north covariance into grid X/Y, retaining its
  // diagonal because the current camera-prior API accepts per-axis sigmas.
  const accuracyGridX = Math.hypot(grid.c * raw.accuracyX, grid.s * raw.accuracyY)
  const accuracyGridY = Math.hypot(grid.s * raw.accuracyX, grid.c * raw.accuracyY)
  return {
    ...raw,
    ...orientation,
    x,
    y,
    z: raw.altitude == null ? null : metresToCrsUnits(raw.altitude, projectCrs),
    accuracyX: metresToCrsUnits(accuracyGridX, projectCrs),
    accuracyY: metresToCrsUnits(accuracyGridY, projectCrs),
    accuracyZ: metresToCrsUnits(raw.accuracyZ, projectCrs),
    altitudeMeters: raw.altitude,
    accuracyMetersX: accuracyGridX,
    accuracyMetersY: accuracyGridY,
    accuracyMetersZ: raw.accuracyZ,
    accuracyMetersEast: raw.accuracyX,
    accuracyMetersNorth: raw.accuracyY,
    accuracyMetersUp: raw.accuracyZ,
    omegaEnu: raw.omega,
    phiEnu: raw.phi,
    kappaEnu: raw.kappa,
  }
}

// The values of an EXIF record that do not depend on the project CRS.
const EXIF_SOURCE_FIELDS = [
  'lon',
  'lat',
  'altitudeMeters',
  'accuracyMetersEast',
  'accuracyMetersNorth',
  'accuracyMetersUp',
  'omegaEnu',
  'phiEnu',
  'kappaEnu',
]

// Two projections of one longitude and latitude closer than this are the same result.
// Browsers round sin, cos and pow differently in the last digits, which moves a UTM
// coordinate by nanometres; a datum grid loaded since moves it by centimetres or more.
const SAME_PLACE_M = 1e-4
const METRES_PER_DEGREE = 111320

/**
 * Whether a stored pose already holds this EXIF record in this CRS, so that its
 * coordinates, angles and accuracies stand as they were saved.
 * @param {object} pose a stored pose, in `projectCrs`
 * @param {object} projected projectExifPose of the photo's metadata now
 * @param {string} projectCrs
 */
export function holdsExifPose(pose, projected, projectCrs) {
  if (!EXIF_SOURCE_FIELDS.every((field) => Object.is(pose[field], projected[field]))) return false
  const tolerance = SAME_PLACE_M / (metresPerCrsUnit(projectCrs) ?? METRES_PER_DEGREE)
  return Math.abs(pose.x - projected.x) <= tolerance && Math.abs(pose.y - projected.y) <= tolerance
}
