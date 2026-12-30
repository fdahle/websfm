// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The package's entry websfm-core/colmap: the solved model as COLMAP keeps one. The app
// exports straightened (undistorted) photos with PINHOLE cameras; here the photos stay as
// they are, so the default writes each lens as COLMAP's own model of it.
import {
  rotationToQuat,
  serializeColmapModelBinParts,
  serializeColmapModelParts,
  toColmapPx,
} from '../../../src/core/io/colmapModel.js'
import { makeScanCentreToPinhole } from '../../../src/core/sfm/displayFrame.js'
import { solvedCamera } from './camera.js'
import { ontoOneInstant } from './shutter.js'
import { frameSize, intoFrame } from './filmFrame.js'

// The lens as { model, params } with COLMAP's parameter order.
function colmapLens({ K, lens }) {
  const l = lens ?? {}
  const k = (name) => l[name] ?? 0
  if (l.b2) throw new Error('COLMAP has no camera with a skewed frame (b2): use toColmap(model, { undistorted: true })')
  const pinhole = [K.fx + k('b1'), K.fy, toColmapPx(K.cx), toColmapPx(K.cy)]
  if (!lens) return { model: 'PINHOLE', params: pinhole }
  if (l.model === 'fisheye')
    return { model: 'OPENCV_FISHEYE', params: [...pinhole, k('k1'), k('k2'), k('k3'), k('k4')] }
  const opencv = [...pinhole, k('k1'), k('k2'), k('p1'), k('p2')]
  if (l.model === 'brown' && !k('k3')) return { model: 'OPENCV', params: opencv }
  return { model: 'FULL_OPENCV', params: [...opencv, k('k3'), k('k4'), k('k5'), k('k6')] }
}

export function toColmap(model, { undistorted = false } = {}) {
  const { points } = model
  const obs = points.observations
  const cameras = []
  const idOf = new Map()
  const images = model.cameras.map((c, i) => {
    const { width, height } = frameSize(c)
    const lens = colmapLens(undistorted ? { K: c.K, lens: null } : c)
    const key = JSON.stringify([width, height, lens])
    if (!idOf.has(key)) {
      idOf.set(key, cameras.length + 1)
      cameras.push({ cameraId: cameras.length + 1, ...lens, width, height })
    }
    return {
      imageId: i + 1,
      q: rotationToQuat(c.R),
      t: [...c.t],
      cameraId: idOf.get(key),
      name: c.name,
      points2D: [],
    }
  })
  const straight = (c) => {
    const [toPinhole, toInstant] = [makeScanCentreToPinhole(solvedCamera(c)), ontoOneInstant(c)]
    return (x, y) => toInstant(toPinhole(x, y))
  }
  const toFrame = model.cameras.map((c) => (undistorted ? straight(c) : intoFrame(c)))
  const points3D = Array.from({ length: points.count }, (_, i) => {
    const track = []
    for (let k = obs.start[i]; k < obs.start[i + 1]; k++) {
      const cam = obs.camera[k]
      const { x, y } = toFrame[cam](obs.pixels[2 * k], obs.pixels[2 * k + 1])
      const { points2D } = images[cam]
      track.push([cam + 1, points2D.length])
      points2D.push([toColmapPx(x), toColmapPx(y), i + 1])
    }
    return {
      point3dId: i + 1,
      xyz: [...points.positions.subarray(3 * i, 3 * i + 3)],
      rgb: points.colors ? [...points.colors.subarray(3 * i, 3 * i + 3)] : [0, 0, 0],
      error: points.errors[i],
      track,
    }
  })
  return { cameras, images, points3D }
}

/** The model's three files: `{ 'cameras.bin': Uint8Array, … }`, or their text form. */
export function colmapFiles(model, { format = 'bin', undistorted = false } = {}) {
  if (format !== 'bin' && format !== 'txt') throw new RangeError("format is 'bin' or 'txt'")
  const colmap = toColmap(model, { undistorted })
  const parts = format === 'bin' ? serializeColmapModelBinParts(colmap) : serializeColmapModelParts(colmap)
  return Object.fromEntries(
    Object.entries(parts).map(([name, p]) => {
      const list = [...p]
      if (format === 'txt') return [name, list.join('')]
      const out = new Uint8Array(list.reduce((n, b) => n + b.byteLength, 0))
      let at = 0
      for (const b of list) {
        out.set(b, at)
        at += b.byteLength
      }
      return [name, out]
    }),
  )
}
