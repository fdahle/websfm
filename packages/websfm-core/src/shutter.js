// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A rolling shutter as the model's cameras carry it (Camera.rollingShutter), and as the
// app's code takes it (core/sfm/rollingShutter.js): `rs: { v, h, tau, axis }` where a point
// is projected, a warp where a photo's pixels are read.
import { hasMovingShutter, principalRowPixel } from '../../../src/core/sfm/rollingShutter.js'

// The way the photo as shown was read, by geometry.js readoutFraction's number for it.
const DIRECTIONS = ['down', 'up', 'right', 'left']

/** The solver's camera and its warp, if it has one, as plain data; null for a photo taken at one instant. */
export function plainShutter({ rs }, warp) {
  if (!hasMovingShutter({ rs })) return null
  return {
    readout: rs.tau,
    velocity: [...rs.v],
    direction: DIRECTIONS[rs.axis ?? 0],
    surface: warp ? { depth: warp.depth, plane: warp.plane && { n: [...warp.plane.n], d: warp.plane.d } } : null,
  }
}

/** For projectPoint and triangulateGcp. */
export function shutterOf({ rollingShutter: s, width, height }) {
  if (!s) return undefined
  const axis = DIRECTIONS.indexOf(s.direction)
  if (axis < 0) throw new RangeError(`camera.rollingShutter.direction is ${DIRECTIONS.join(', ')}`)
  return { v: s.velocity, h: axis >= 2 ? width : height, tau: s.readout, axis }
}

/** For makeSampleMap and the operations that read photos. */
export function warpOf(camera) {
  const surface = camera.rollingShutter?.surface
  if (!surface) return null
  const { v, h, tau, axis } = shutterOf(camera)
  const w = camera.R.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2])
  return { w, tau, h, axis, depth: surface.depth, plane: surface.plane }
}

/** Where a pixel of the photo, its lens taken out, lies in the photo undistortPhoto makes. */
export function ontoOneInstant(camera) {
  const warp = warpOf(camera)
  return warp ? ({ x, y }) => principalRowPixel(warp, camera.K, x, y) : (p) => p
}
