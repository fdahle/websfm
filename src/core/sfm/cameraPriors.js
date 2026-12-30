// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { gridPlace, opkAtFrameOrigin } from './cameraEstimated.js'
import { isGeographic, localMetricFrame, transform, metresPerCrsUnit } from '../crs.js'
import { buildMetricFrame, gridToLocal } from '../products/localFrame.js'

// Marshal enabled, fully-3D camera poses into worker-safe BA priors. XY-only
// fixes remain useful to the map/matcher but cannot constrain a Euclidean 3D
// solve. A geographic working CRS is converted into one survey-centred local
// metric frame: bundle adjustment must never mix angular XY with metre Z, but it
// also must not silently discard every GPS constraint merely because the project
// is displayed/exported in longitude and latitude.
//
// Imported OPK angles and their accuracies are retained so the SfM orchestrator
// can turn them into orientation constraints after fitting the SfM↔prior frame.
// The one Cartesian survey frame bundle adjustment sees for a PROJECTED CRS
// (core/products/localFrame.js): grid scale factor divided out, curvature and the
// height lift restored, about the centroid of `points` ([x,y,z] in the CRS). GCP
// anchors and camera priors must share it — the joint pass maps both through one
// fit. Null for a geographic/local CRS (geographic priors get their own AEQD-based
// frame in buildCameraPriors; geographic GCPs never anchor).
export function surveyFrameFor(points, crs) {
  if (!crs || crs === 'local' || isGeographic(crs)) return null
  const usable = points.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))
  if (!usable.length) return null
  const e0 = usable.reduce((s, p) => s + p[0], 0) / usable.length
  const n0 = usable.reduce((s, p) => s + p[1], 0) / usable.length
  const radius = usable.reduce((m, p) => Math.max(m, Math.hypot(p[0] - e0, p[1] - n0)), 0)
  return buildMetricFrame((xy) => transform(xy, crs, 'EPSG:4326'), e0, n0, {
    metresPerUnit: metresPerCrsUnit(crs) ?? 1,
    radius,
  })
}

// A GCP (or any {x,y,z, accuracyX/Y/Z, correlation*}) moved into that frame.
// J = diag(1/k, 1/k, 1): horizontal σ scale by 1/k, correlations are invariant.
export function gcpToSurveyFrame(g, frame) {
  if (!frame) return g
  const [x, y, z] = gridToLocal([g.x, g.y, g.z ?? 0], frame)
  return {
    ...g,
    x,
    y,
    z: g.z == null ? g.z : z,
    accuracyX: Number.isFinite(g.accuracyX) ? g.accuracyX / frame.k : g.accuracyX,
    accuracyY: Number.isFinite(g.accuracyY) ? g.accuracyY / frame.k : g.accuracyY,
  }
}

/**
 * A GNSS antenna offset ("lever arm") as stored on a sensor: metres, in the OpenCV
 * camera frame (x right, y down, z along the view). Metashape's GNSS_offset is given
 * y-up / z-back, i.e. (x, −y, −z) in these axes. Returns null for absent, non-finite
 * or all-zero input, so a cleared field is indistinguishable from no field.
 */
export function normalizeLeverArm(arm) {
  if (!Array.isArray(arm) || arm.length !== 3) return null
  const v = arm.map(Number)
  if (!v.every(Number.isFinite) || v.every((x) => x === 0)) return null
  return v
}

/**
 * opts.surveyFrame  the projected-CRS survey frame (surveyFrameFor), or null
 * opts.onLeftOut    called with the number of geographic positions left out because
 *                   they do not convert to a longitude and a latitude within ±90° (only
 *                   when there are any)
 * opts.leverArmFor  imageId → the image's sensor lever arm (any shape normalizeLeverArm
 *                   accepts); each prior then carries `leverArm`, and the constraint
 *                   builder targets the antenna instead of the camera centre
 */
export function buildCameraPriors(
  poses,
  images,
  crs,
  { surveyFrame = null, leverArmFor = null, onLeftOut = null } = {},
) {
  const uuidByImageId = new Map(images.map((image) => [image.id, image.uuid]))
  let usable = poses
    .filter(
      (pose) => pose.enabled !== false && Number.isFinite(pose.x) && Number.isFinite(pose.y) && Number.isFinite(pose.z),
    )
    .map((pose) => ({ pose, uuid: uuidByImageId.get(pose.imageId) }))
    .filter(({ uuid }) => uuid != null)

  let metricPositions = null,
    geographicFrame = null
  if (isGeographic(crs) && usable.length) {
    // A position that does not convert is left out on its own; the others still hold
    // the block.
    const converted = usable.map(({ pose }) => transform([pose.x, pose.y], crs, 'EPSG:4326'))
    const ok = converted.map(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lat) <= 90)
    const leftOut = ok.filter((v) => !v).length
    if (leftOut) {
      onLeftOut?.(leftOut)
      usable = usable.filter((_, i) => ok[i])
      if (!usable.length) return []
    }
    const wgs84 = converted.filter((_, i) => ok[i])

    // Circular longitude mean keeps a survey straddling ±180° centred at the
    // antimeridian instead of placing its local frame on the opposite side of Earth.
    const lonRad = wgs84.map(([lon]) => (lon * Math.PI) / 180)
    const lon0 =
      (Math.atan2(
        lonRad.reduce((sum, lon) => sum + Math.sin(lon), 0),
        lonRad.reduce((sum, lon) => sum + Math.cos(lon), 0),
      ) *
        180) /
      Math.PI
    const lat0 = wgs84.reduce((sum, [, lat]) => sum + lat, 0) / wgs84.length
    const metric = localMetricFrame(lon0, lat0)
    metricPositions = wgs84.map((position) => transform(position, 'EPSG:4326', metric))
    // AEQD has k ≈ 1 about its centre but is still a map: restore curvature and the
    // height lift the same way a projected CRS does (localFrame.js).
    geographicFrame = buildMetricFrame((xy) => transform(xy, metric, 'EPSG:4326'), 0, 0, {
      radius: metricPositions.reduce((m, [x, y]) => Math.max(m, Math.hypot(x, y)), 0),
    })
  }

  // The priors' length unit: metres in the geographic (AEQD) frame, else the CRS's own
  // unit (a ftUS state plane keeps feet). Thresholds and defaults stated in metres, and
  // the lever arm, are converted with it (surveyGradePositions, surveyConstraints.js).
  const unitsPerMetre = metricPositions != null ? 1 : 1 / (metresPerCrsUnit(crs) ?? 1)
  // Imported and EXIF angles are against grid north and the vertical at each camera; the
  // survey frame keeps its origin's axes for the whole block (localFrame.js), so an
  // orientation prior is turned into those (the export turns them back, opkAtCameraGrid).
  // Tenths of a degree across a large block: it matters for INS-grade angles.
  let toFrameAxes = (p) => p
  if (surveyFrame && metricPositions == null && usable.some(({ pose }) => Number.isFinite(pose.omega))) {
    const toLonLat = (xy) => transform(xy, crs, 'EPSG:4326'),
      fromLonLat = (ll) => transform(ll, 'EPSG:4326', crs)
    const origin = gridPlace(surveyFrame.e0, surveyFrame.n0, toLonLat, fromLonLat)
    toFrameAxes = (p) =>
      Number.isFinite(p.omega) ? opkAtFrameOrigin(p, gridPlace(p.x, p.y, toLonLat, fromLonLat), origin) : p
  }
  return usable.map(({ pose: raw, uuid }, i) => {
    const pose = toFrameAxes(raw)
    const [gx, gy] = metricPositions?.[i] ?? [pose.x, pose.y]
    const geographic = metricPositions != null
    const gz = geographic && Number.isFinite(pose.altitudeMeters) ? pose.altitudeMeters : pose.z
    const frame = geographic ? geographicFrame : surveyFrame
    const [x, y, z] = frame ? gridToLocal([gx, gy, gz], frame) : [gx, gy, gz]
    const hScale = frame && !geographic ? 1 / frame.k : 1
    const scaled = (v) => (Number.isFinite(v) ? v * hScale : v)
    const leverArm = leverArmFor ? normalizeLeverArm(leverArmFor(pose.imageId)) : null
    return {
      uuid,
      x,
      y,
      z,
      ...(unitsPerMetre !== 1 ? { unitsPerMetre } : {}),
      ...(leverArm ? { leverArm } : {}),
      // EXIF poses retain canonical metre uncertainties. Prefer those in the
      // local metric frame; imported geographic-pose accuracies are documented
      // as physical metres and therefore pass through unchanged.
      accuracyX: geographic && Number.isFinite(pose.accuracyMetersX) ? pose.accuracyMetersX : scaled(pose.accuracyX),
      accuracyY: geographic && Number.isFinite(pose.accuracyMetersY) ? pose.accuracyMetersY : scaled(pose.accuracyY),
      accuracyZ: geographic && Number.isFinite(pose.accuracyMetersZ) ? pose.accuracyMetersZ : pose.accuracyZ,
      omega: pose.omega,
      phi: pose.phi,
      kappa: pose.kappa,
      accuracyOmega: pose.accuracyOmega,
      accuracyPhi: pose.accuracyPhi,
      accuracyKappa: pose.accuracyKappa,
      source: pose.source,
      verticalDatum: pose.verticalDatum ?? 'unknown',
      ...(geographic ? { metricFrame: 'local-geographic' } : frame ? { metricFrame: 'local-projected' } : {}),
    }
  })
}
