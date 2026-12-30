// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Camera positions and ground control points: what the solve is held to, and where the
// finished model lies in the world. Coordinates are Cartesian metres (localFrame makes
// them from longitude and latitude) or, with `crs`, those of a map projection.
import { buildMetricFrame, gridToLocal, NON_CONFORMAL_LIMIT } from '../../../src/core/products/localFrame.js'
import {
  applySimilarity,
  fitGeoreference,
  frameFromSimilarity,
  stripRollOpen,
  viewAxisPairs,
} from '../../../src/core/products/georef.js'
import { geodeticToEcef } from '../../../src/core/products/tiles3d.js'
import { precisionFromGcp } from '../../../src/core/gcpAccuracy.js'
import { fromSfmPacked } from '../../../src/core/products/projection.js'
import { triangulateGcp } from '../../../src/core/sfm/gcpTriangulation.js'
import { gridPlace, opkAtFrameOrigin } from '../../../src/core/sfm/cameraEstimated.js'
import { makeScanCentreToPinhole } from '../../../src/core/sfm/displayFrame.js'
import { centreToMarkPx } from '../../../src/core/sfm/pixelConvention.js'
import { geocentricToGeodetic } from '../../../src/core/ellipsoid.js'
import { opkMatrix } from '../../../src/core/footprint.js'
import { REFERENCE_ACCURACY_DEFAULTS } from '../../../src/core/defaults.user.js'
import { WGS84_A, WGS84_F } from '../../../src/core/constants.js'
import { solvedCamera } from './camera.js'
import { shutterOf } from './shutter.js'

const finite = (...v) => v.every(Number.isFinite)
const triple = (v, what, fallback) => {
  const list = Array.isArray(v) ? v : v == null ? fallback : [v, v, v]
  if (list == null) throw new TypeError(`${what} needs an accuracy (1 σ, one number or [x, y, z])`)
  if (list.length !== 3 || !list.every((s) => s > 0)) throw new RangeError(`${what}: accuracy must be positive`)
  return list
}

/**
 * A frame of metres east, north and up at a place on the Earth (WGS84, ellipsoidal
 * heights), for positions given as longitude and latitude.
 */
export function localFrame({ lon, lat, height = 0 }) {
  if (!finite(lon, lat, height) || Math.abs(lat) > 90) throw new RangeError('localFrame needs lon, lat in degrees')
  const o = geodeticToEcef(lon, lat, height)
  const [l, p] = [(lon * Math.PI) / 180, (lat * Math.PI) / 180]
  const axes = [
    [-Math.sin(l), Math.cos(l), 0],
    [-Math.sin(p) * Math.cos(l), -Math.sin(p) * Math.sin(l), Math.cos(p)],
    [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)],
  ]
  return {
    origin: { lon, lat, height },
    toLocal({ lon, lat, height = 0 }) {
      const d = geodeticToEcef(lon, lat, height).map((v, i) => v - o[i])
      const [x, y, z] = axes.map((a) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2])
      return { x, y, z }
    },
    toLonLat({ x, y, z }) {
      const X = [0, 1, 2].map((i) => o[i] + axes[0][i] * x + axes[1][i] * y + axes[2][i] * z)
      const [lon, lat, height] = geocentricToGeodetic(X, { a: WGS84_A, f: WGS84_F })
      return { lon, lat, height }
    },
  }
}

function checkedPosition(im) {
  const p = im.position
  if (p == null) return null
  if (!finite(p.x, p.y, p.z)) throw new TypeError(`The position of image "${im.id}" needs x, y and z`)
  const accuracy = triple(p.accuracy, `The position of image "${im.id}"`, Array(3).fill(5))
  const angles = [p.omega, p.phi, p.kappa]
  if (angles.some((v) => v != null) && !finite(...angles))
    throw new TypeError(`The position of image "${im.id}" needs all of omega, phi and kappa, or none`)
  return { ...p, accuracy, id: String(im.id), hasAngles: finite(...angles) }
}

function checkedGcp(g, i, ids) {
  const name = String(g.name ?? i + 1)
  if (!finite(g.x, g.y, g.z)) throw new TypeError(`GCP "${name}" needs x, y and z`)
  const accuracy = triple(g.accuracy, `GCP "${name}"`)
  const marks = (g.marks ?? []).map((m) => {
    if (!ids.has(String(m.image))) throw new Error(`GCP "${name}" is marked in "${m.image}", which is not in images`)
    if (!finite(m.x, m.y)) throw new TypeError(`A mark of GCP "${name}" needs x and y`)
    return { image: String(m.image), x: m.x, y: m.y, accuracy: m.accuracy ?? REFERENCE_ACCURACY_DEFAULTS.markerPx }
  })
  return { name, x: g.x, y: g.y, z: g.z, accuracy, check: !!g.check, marks }
}

// With a map projection, the metric frame the solve and the fit work in: its scale taken
// out and the Earth's curvature put back (core/products/localFrame.js).
function metricFrame(points, crs) {
  if (!crs || !points.length) return null
  if (typeof crs.toLonLat !== 'function') throw new TypeError('crs needs toLonLat([x, y]), which gives [lon, lat]')
  const e0 = points.reduce((s, p) => s + p.x, 0) / points.length
  const n0 = points.reduce((s, p) => s + p.y, 0) / points.length
  const radius = points.reduce((m, p) => Math.max(m, Math.hypot(p.x - e0, p.y - n0)), 0)
  const frame = buildMetricFrame(crs.toLonLat, e0, n0, { metresPerUnit: crs.metresPerUnit ?? 1, radius })
  if (!frame) throw new Error('crs.toLonLat gives no longitude and latitude for these coordinates')
  if (frame.anisotropy > NON_CONFORMAL_LIMIT)
    throw new Error(
      'The crs is not conformal here, so a model cannot be placed in it undistorted: use UTM, for instance',
    )
  return frame
}

// The Earth's mean radius (m), for coordinates of localFrame.
const EARTH_RADIUS = (3 * WGS84_A - WGS84_A * WGS84_F) / 3

/**
 * The checked positions and GCPs of a run, with the metric frame they share. `crs` is a map
 * projection, or what localFrame gave: Cartesian metres already, at a known place.
 */
export function readSurvey(images, gcps = [], crs = null) {
  const ids = new Set(images.map((im) => String(im.id)))
  const positions = images.map(checkedPosition).filter(Boolean)
  const control = gcps.map((g, i) => checkedGcp(g, i, ids))
  if (crs?.toLocal) return { positions, gcps: control, local: null, crs: null, above: crs.origin.height }
  const local = metricFrame([...positions, ...control.filter((g) => !g.check)], crs)
  return { positions, gcps: control, local, crs, above: null }
}

const inFrame = (p, local) => (local ? gridToLocal([p.x, p.y, p.z], local) : [p.x, p.y, p.z])

/** The survey as the solver takes it (core/sfm/surveyConstraints.js). */
export function solverSurvey({ positions, gcps, local, crs, above }) {
  const h = local ? 1 / local.k : 1
  // The bend of the rays in the air depends on the height above the sea, so it is corrected
  // only where that is known (core/sfm/refraction.js). The solver's z is that height.
  const lift = above ?? 0
  const refractionFrame = local
    ? { earthRadius: local.R, metresPerUnit: crs.metresPerUnit ?? 1 }
    : above != null
      ? { earthRadius: EARTH_RADIUS, metresPerUnit: 1 }
      : null
  const unitsPerMetre = 1 / (crs?.metresPerUnit ?? 1)
  let turned = (p) => p
  if (local && positions.some((p) => p.hasAngles)) {
    if (typeof crs.fromLonLat !== 'function') throw new TypeError('With omega, phi and kappa, crs needs fromLonLat')
    const place = (x, y) => gridPlace(x, y, crs.toLonLat, crs.fromLonLat)
    const origin = place(local.e0, local.n0)
    turned = (p) => (p.hasAngles ? opkAtFrameOrigin(p, place(p.x, p.y), origin) : p)
  }
  return {
    refractionFrame,
    cameraPriors: positions.map((raw) => {
      const p = turned(raw)
      const [x, y, z] = inFrame(p, local)
      const angle = triple(p.angleAccuracy, 'angleAccuracy', Array(3).fill(REFERENCE_ACCURACY_DEFAULTS.orientationDeg))
      return {
        uuid: p.id,
        x,
        y,
        z: z + lift,
        accuracyX: p.accuracy[0] * h,
        accuracyY: p.accuracy[1] * h,
        accuracyZ: p.accuracy[2],
        ...(unitsPerMetre !== 1 ? { unitsPerMetre } : {}),
        ...(p.antenna ? { leverArm: [...p.antenna] } : {}),
        ...(p.hasAngles
          ? {
              omega: p.omega,
              phi: p.phi,
              kappa: p.kappa,
              accuracyOmega: angle[0],
              accuracyPhi: angle[1],
              accuracyKappa: angle[2],
            }
          : {}),
        verticalDatum: 'unknown',
      }
    }),
    gcps: gcps
      .filter((g) => !g.check)
      .map((g) => {
        const [x, y, z] = inFrame(g, local)
        return {
          role: 'control',
          name: g.name,
          x,
          y,
          z: z + lift,
          accuracyX: g.accuracy[0] * h,
          accuracyY: g.accuracy[1] * h,
          accuracyZ: g.accuracy[2],
          verticalDatum: 'unknown',
          observations: g.marks.map((m) => ({
            uuid: m.image,
            // The solver takes marks as the app keeps them, from the picture's corner.
            px: centreToMarkPx(m.x),
            py: centreToMarkPx(m.y),
            accuracyX: m.accuracy,
            accuracyY: m.accuracy,
          })),
        }
      }),
  }
}

const diagonal = (s) => s.map((v, i) => [0, 1, 2].map((j) => (i === j ? 1 / v ** 2 : 0)))
const weightOf = (s) => 3 / s.reduce((sum, v) => sum + v * v, 0)

// The cameras by id, and a mark moved to where a lens without distortion would show it in a vacuum.
function pinholeOf(model) {
  const cameras = new Map(model.cameras.map((c) => [String(c.id), c]))
  const straight = (m) => {
    const p = makeScanCentreToPinhole(solvedCamera(cameras.get(m.image)))(m.x, m.y)
    return { imageId: m.image, px: p.x, py: p.y, accuracyX: m.accuracy, accuracyY: m.accuracy }
  }
  return { cameras, straight }
}

async function triangulated(gcps, model) {
  const { cameras, straight } = pinholeOf(model)
  const seenBy = new Map([...cameras].map(([id, c]) => [id, { ...c, rs: shutterOf(c) }]))
  return Promise.all(
    gcps.map(async (g) => {
      const marks = g.marks.filter((m) => cameras.has(m.image)).map(straight)
      const usable = marks.filter((m) => finite(m.px, m.py))
      return { g, point: usable.length >= 2 ? await triangulateGcp(usable, seenBy) : null }
    }),
  )
}

function positionPairs(positions, cameras, unitsPerMetre, scale = 0) {
  return positions.map((p) => {
    const { center: C, R } = cameras.get(p.id)
    const k = p.antenna && scale > 0 ? unitsPerMetre / scale : 0
    const a = p.antenna ?? [0, 0, 0]
    return {
      src: k ? C.map((c, i) => c + k * (R[0][i] * a[0] + R[1][i] * a[1] + R[2][i] * a[2])) : C,
      dst: [p.x, p.y, p.z],
      weight: weightOf(p.accuracy),
      precision: diagonal(p.accuracy),
    }
  })
}

// Positions on one line leave the roll about it open: the viewing directions fix it.
function fitPositions(positions, cameras, { local, crs }, scene) {
  const units = 1 / (crs?.metresPerUnit ?? 1)
  let pairs = positionPairs(positions, cameras, units)
  let fit = fitGeoreference(pairs, local)
  for (let i = 0; fit && i < 2 && positions.some((p) => p.antenna); i++) {
    pairs = positionPairs(positions, cameras, units, fit.scale)
    fit = fitGeoreference(pairs, local) ?? fit
  }
  if (!fit || !stripRollOpen(fit)) return fit
  if (!positions.every((p) => p.hasAngles) && scene !== 'aerial') return null
  const axes = positions.map((p, i) => {
    const M = p.hasAngles ? opkMatrix(p.omega, p.phi, p.kappa) : null
    return {
      src: pairs[i].src,
      srcAxis: cameras.get(p.id).R[2],
      dst: pairs[i].dst,
      dstAxis: M ? [-M[0][2], -M[1][2], -M[2][2]] : [0, 0, -1],
      weight: pairs[i].weight,
    }
  })
  return fitGeoreference([...pairs, ...viewAxisPairs(axes)], local)
}

/** Where `model` lies in the world, by its GCPs (three or more) or else its positions. */
export async function placeModel(model, survey, scene = null) {
  const cameras = new Map(model.cameras.map((c) => [String(c.id), c]))
  const found = await triangulated(survey.gcps, model)
  const control = found.filter((r) => r.point && !r.g.check)
  const positions = survey.positions.filter((p) => cameras.has(p.id))
  let fit = null,
    from = null
  if (control.length >= 3) {
    from = 'gcps'
    const pairs = control.map(({ g, point }) => ({
      src: [point.x, point.y, point.z],
      dst: [g.x, g.y, g.z],
      weight: weightOf(g.accuracy),
      precision: precisionFromGcp({ accuracyX: g.accuracy[0], accuracyY: g.accuracy[1], accuracyZ: g.accuracy[2] }),
    }))
    fit = fitGeoreference(pairs, survey.local)
  }
  if (!fit && positions.length >= 3) {
    from = 'positions'
    fit = fitPositions(positions, cameras, survey, scene)
  }
  if (!fit) return null
  const sim = { scale: fit.scale, R: fit.R, t: fit.t, local: survey.local }
  const off = (at, p) => applySimilarity(sim, at).map((v, i) => v - [p.x, p.y, p.z][i])
  return {
    ...sim,
    epsg: survey.crs?.epsg ?? null,
    metresPerUnit: survey.crs?.metresPerUnit ?? 1,
    from,
    count: fit.count,
    rms: fit.rms,
    gcps: found.map(({ g, point }) => ({
      name: g.name,
      check: g.check,
      residual: point ? off([point.x, point.y, point.z], g) : null,
      pixels: point
        ? Math.sqrt(point.perViewReprojPx.reduce((s, v) => s + v.reprojPx ** 2, 0) / point.perViewReprojPx.length)
        : null,
    })),
    positions: positions.map((p) => ({ id: cameras.get(p.id).id, residual: off(cameras.get(p.id).center, p) })),
  }
}

const frameOf = (g) => frameFromSimilarity(g, g.epsg ? `EPSG:${g.epsg}` : 'local', { metresPerUnit: g.metresPerUnit })

/** Model coordinates (x, y, z of each point) in the world, by a model's `georeference`. */
export function toWorld(georeference, positions) {
  return fromSfmPacked(frameOf(georeference), positions, new Float64Array(positions.length))
}

/** World coordinates in the model. */
export function fromWorld(georeference, positions) {
  const frame = frameOf(georeference)
  const out = new Float64Array(positions.length)
  for (let i = 0; i < positions.length; i += 3) out.set(frame.toSfm(positions.slice(i, i + 3)), i)
  return out
}
