// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { reconstruct as solve } from '../../../src/core/sfm/sfm.js'
import { inNameOrder, wrapPackedMatches } from '../../../src/core/sfm/matchCodec.js'
import { makeFrameModelResolver, makeSampleMap } from '../../../src/core/sfm/displayFrame.js'
import { hasDistortion } from '../../../src/core/sfm/distortion.js'
import { projectPoint } from '../../../src/core/sfm/geometry.js'
import { rollingShutterWarps } from '../../../src/core/sfm/rollingShutter.js'
import { KP_STRIDE } from '../../../src/core/features/keypoints.js'
import { SIFT_DESC_LEN } from '../../../src/core/features/siftFeatures.js'
import { cameraInput, exposureOfTags, fiducialInput, sharedCameraData, solvedCamera } from './camera.js'
import { plainShutter, shutterOf } from './shutter.js'
import { placeModel, readSurvey, solverSurvey } from './survey.js'

// The photos that share one lens: the caller's camera.id, else the same size and camera.
function groupKey(image) {
  if (image.camera?.id != null) return `id:${image.camera.id}`
  const size = image.camera?.film ? [] : [image.features.width, image.features.height]
  return `like:${JSON.stringify([...size, sharedCameraData(image.camera ?? {})])}`
}

function solverImages(images) {
  const ids = new Set()
  const groups = new Map()
  return images.map((im, i) => {
    if (im?.id == null) throw new TypeError(`Image ${i} has no id`)
    const uuid = String(im.id)
    if (ids.has(uuid)) throw new Error(`Two images have the id "${uuid}"`)
    ids.add(uuid)
    const f = im.features
    if (!(f?.keypoints instanceof Float32Array) || !(f.width > 0 && f.height > 0))
      throw new TypeError(`Image "${uuid}" has no features: pass what detect() returned`)
    const count = f.keypoints.length / KP_STRIDE
    const key = groupKey(im)
    const { meta, sensor } = cameraInput(im.camera, f.width, f.height)
    if (!groups.has(key)) groups.set(key, { id: `camera-${groups.size + 1}`, sensor })
    return {
      uuid,
      name: im.name ?? uuid,
      kpStatus: 'done',
      detectScale: f.detectScale ?? 1,
      sensorId: groups.get(key).id,
      keypoints: { data: f.keypoints, rgb: f.colors ?? null },
      // Guided track extension reads the descriptors; without them it is skipped.
      ...(f.descriptors instanceof Uint8Array && f.descriptors.length === count * SIFT_DESC_LEN
        ? { descU8: f.descriptors }
        : {}),
      meta,
      sensor: { ...sensor, id: groups.get(key).id },
      ...(im.camera?.film ? { fiducialDetections: fiducialInput(im) } : {}),
    }
  })
}

function solverPairs(pairs, images) {
  const byId = new Map(images.map((im) => [im.uuid, im]))
  const seen = new Set()
  const used = []
  for (const p of pairs) {
    const idA = String(p.a),
      idB = String(p.b)
    for (const id of [idA, idB])
      if (!byId.has(id)) throw new Error(`A pair names the image "${id}", which is not in images`)
    if (idA === idB) throw new Error(`A pair names the image "${idA}" twice`)
    if (p.status === 'rejected' || !p.matches?.length) continue
    const key = JSON.stringify([idA, idB].sort())
    if (seen.has(key)) throw new Error(`The images "${idA}" and "${idB}" are paired twice`)
    seen.add(key)
    if (!p.F) throw new TypeError(`The pair "${idA}", "${idB}" has no F: run verify() on its matches`)
    used.push({
      idA,
      idB,
      F: p.F.map((row) => [...row]),
      matches: Uint32Array.from(p.matches),
      inlierCount: p.matches.length / 2,
      weak: p.status === 'weak',
      status: 'done',
    })
  }
  // The solve depends on the order of its pairs: by name, so the same photos give the same model.
  return wrapPackedMatches(inNameOrder(used, (id) => byId.get(id).name))
}

const LENS_TERMS = ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'p1', 'p2', 'b1', 'b2']

function lensOf(dist) {
  if (!hasDistortion(dist)) return null
  const model = dist.fisheye ? 'fisheye' : dist.k4 || dist.k5 || dist.k6 ? 'rational' : 'brown'
  return { model, ...Object.fromEntries(LENS_TERMS.filter((k) => dist[k]).map((k) => [k, dist[k]])) }
}

const plainRefraction = ({ up, k, cameraM, groundM }) => ({ up: [...up], k, cameraM, groundM })

// One solved model as plain data, its pixels those of the photos as they were given.
function plainModel(result, images, features) {
  const byId = new Map(images.map((im) => [im.uuid, im]))
  const frameOf = makeFrameModelResolver({ summary: result.summary, sensors: images.map((im) => im.sensor) })
  const warps = rollingShutterWarps(new Map(result.cameras.map((c) => [c.uuid, c])), result.points)
  const cameras = result.cameras.map((c) => {
    const im = byId.get(c.uuid)
    const { dist, selfCal, fiducial, refraction, filmMissing } = frameOf(im)
    if (filmMissing)
      throw new Error(`The fiducial marks of the film scan "${c.uuid}" do not fit its camera: they may lie on one line`)
    // Runs before the solver took over the whole lens left a second correction; none does now.
    if (selfCal) throw new Error('The solver returned a lens in two parts')
    const R = c.R.map((row) => [...row]),
      t = [...c.t]
    const { id, camera } = features.get(c.uuid)
    const rollingShutter = plainShutter(c, warps.get(c.uuid))
    const exposure = camera?.film ? null : exposureOfTags(camera?.exif)
    return {
      id,
      name: im.name,
      width: im.meta.width,
      height: im.meta.height,
      R,
      t,
      center: [0, 1, 2].map((j) => -(R[0][j] * t[0] + R[1][j] * t[1] + R[2][j] * t[2])),
      K: { fx: c.K.fx, fy: c.K.fy, cx: c.K.cx, cy: c.K.cy },
      lens: lensOf(dist),
      ...(fiducial ? { film: structuredClone({ transform: fiducial.transform, frame: fiducial.frame }) } : {}),
      ...(refraction ? { refraction: plainRefraction(refraction) } : {}),
      ...(rollingShutter ? { rollingShutter } : {}),
      ...(exposure ? { exposure } : {}),
    }
  })

  const p = result.points
  const cameraIndex = new Map(result.cameras.map((c, i) => [c.uuid, i]))
  const toCamera = p.viewUuids.map((u) => cameraIndex.get(u))
  const total = p.viewTotal
  const observations = {
    start: Uint32Array.from(p.vstart),
    camera: Uint32Array.from({ length: total }, (_, k) => toCamera[p.vcam[k]]),
    keypoint: Uint32Array.from(p.vkp.subarray(0, total)),
    pixels: new Float32Array(2 * total),
  }
  const errors = new Float32Array(p.length)
  // A point is seen from where the camera was when it read the row, whatever the point's distance.
  const seenBy = cameras.map((c) => ({ R: c.R, t: c.t, K: c.K, rs: shutterOf(c) }))
  const toPhoto = cameras.map((c) => makeSampleMap({ ...solvedCamera(c), rs: null }) ?? ((x, y) => ({ x, y })))
  for (let i = 0; i < p.length; i++) {
    let sum = 0
    const X = p.pos[3 * i],
      Y = p.pos[3 * i + 1],
      Z = p.pos[3 * i + 2]
    for (let k = observations.start[i]; k < observations.start[i + 1]; k++) {
      const cam = cameras[observations.camera[k]]
      const kps = features.get(byId.get(String(cam.id)).uuid).features.keypoints
      const o = KP_STRIDE * observations.keypoint[k]
      observations.pixels[2 * k] = kps[o]
      observations.pixels[2 * k + 1] = kps[o + 1]
      const { u, v } = projectPoint(seenBy[observations.camera[k]], X, Y, Z)
      const px = toPhoto[observations.camera[k]](u, v)
      sum += Math.hypot(px.x - kps[o], px.y - kps[o + 1])
    }
    errors[i] = sum / Math.max(1, observations.start[i + 1] - observations.start[i])
  }
  return {
    cameras,
    points: {
      count: p.length,
      positions: Float64Array.from(p.pos),
      colors: p.col ? Uint8Array.from(p.col) : null,
      errors,
      observations,
    },
  }
}

/** Solve the cameras and the sparse cloud, as Sparse Model does. */
export async function reconstruct(
  { images, pairs, gcps = [], crs = null, scene = null },
  { onProgress, onLog, settings = {} } = {},
) {
  if (!Array.isArray(images) || images.length < 2) throw new TypeError('reconstruct needs at least two images')
  if (!Array.isArray(pairs)) throw new TypeError('reconstruct needs pairs')
  if (scene != null && scene !== 'aerial' && scene !== 'object') throw new RangeError("scene is 'aerial' or 'object'")
  const input = solverImages(images)
  const features = new Map(images.map((im) => [String(im.id), im]))
  const usable = solverPairs(pairs, input)
  if (!usable.length) throw new Error('No pair of images has matches to solve from')
  const survey = readSurvey(images, gcps, crs)

  let problem = null
  const result = await solve(
    { images: input, pairs: usable, ...solverSurvey(survey), sceneType: scene, settings },
    {
      onLog: (message, level = 'info') => {
        if (level === 'error' || (level === 'warn' && !problem)) problem = message
        onLog?.({ level, message })
      },
      onProgress: (done, total, label, fraction, phase) => {
        if (Number.isFinite(fraction)) onProgress?.({ fraction, phase })
      },
    },
  )
  if (result.status !== 'done' || !result.cameras?.length)
    throw new Error(`Reconstruction failed: ${problem ?? 'no two photos gave a starting model'}`)

  const model = plainModel(result, input, features)
  const placed = new Set(result.cameras.map((c) => c.uuid))
  return {
    ...model,
    unregistered: images.filter((im) => !placed.has(String(im.id))).map((im) => im.id),
    // Photos that form a model of their own, each in its own coordinates.
    others: (result.secondaryModels ?? []).map((m) => plainModel(m, input, features)),
    georeference: await placeModel(model, survey, scene),
  }
}
