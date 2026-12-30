// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A made-up scene with known cameras, drawn as photos: the corner of a room, two walls and
// a floor with a random pattern, seen by a lens with radial distortion. The package's tests
// detect, match and solve it from the pixels and compare with the cameras drawn from.
import { distortPixel, undistortPixel } from '../../../src/core/sfm/distortion.js'

const hash = (x, y, s) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1103515245)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function noise(x, y, seed) {
  const x0 = Math.floor(x),
    y0 = Math.floor(y)
  const u = x - x0,
    v = y - y0
  const a = u * u * (3 - 2 * u),
    b = v * v * (3 - 2 * v)
  const top = hash(x0, y0, seed) * (1 - a) + hash(x0 + 1, y0, seed) * a
  const low = hash(x0, y0 + 1, seed) * (1 - a) + hash(x0 + 1, y0 + 1, seed) * a
  return top * (1 - b) + low * b
}

// Cells of 20, 7 and 3 cm: the smallest covers a few pixels from every camera.
const pattern = (x, y, seed) =>
  0.4 * noise(x / 0.2, y / 0.2, seed) +
  0.35 * noise(x / 0.07, y / 0.07, seed + 1) +
  0.25 * noise(x / 0.03, y / 0.03, seed + 2)

const unit = (v) => v.map((x) => x / Math.hypot(...v))
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** World to camera for a camera at `center` looking at `target`, z up in the world. */
function lookAt(center, target) {
  const forward = unit(target.map((v, i) => v - center[i]))
  const right = unit(cross(forward, [0, 0, 1]))
  return [right, cross(forward, right), forward]
}

export const ROOM = { width: 640, height: 480, focal: 560, lens: { k1: -0.08, k2: 0.01 } }

const K = { fx: ROOM.focal, fy: ROOM.focal, cx: (ROOM.width - 1) / 2, cy: (ROOM.height - 1) / 2 }

// Where a moving camera was when it read row y: `shutter` is { velocity (units/s), readout (s) }.
const centerAt = ({ center, shutter }, y) =>
  shutter ? center.map((c, j) => c + shutter.readout * (y / ROOM.height - 0.5) * shutter.velocity[j]) : center

/** Photos from `cameras` ([{ id, center, R, shutter }]) of what `colorAt(center, direction)` sees: r, g, b. */
function draw(cameras, lens, colorAt) {
  const { width, height } = ROOM
  // Every photo has the same lens, so the rays are worked out once.
  const rays = new Float64Array(2 * width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const p = undistortPixel(x, y, K, lens)
      rays[2 * (y * width + x)] = (p.x - K.cx) / K.fx
      rays[2 * (y * width + x) + 1] = (p.y - K.cy) / K.fy
    }
  return cameras.map((camera) => {
    const { R } = camera
    const data = new Uint8ClampedArray(4 * width * height)
    for (let k = 0; k < width * height; k++) {
      const u = rays[2 * k],
        v = rays[2 * k + 1]
      const color = colorAt(
        centerAt(camera, Math.floor(k / width)),
        [0, 1, 2].map((j) => R[0][j] * u + R[1][j] * v + R[2][j]),
      )
      for (let j = 0; j < 3; j++) data[4 * k + j] = color[j]
      data[4 * k + 3] = 255
    }
    return { ...camera, data, width, height }
  })
}

/** `count` photos on an arc, through `lens` (core/sfm/distortion.js), its pattern by `seed`: [{ id, center, R, data, width, height }]. */
export function drawRoom(count = 7, lens = ROOM.lens, seed = 0) {
  const cameras = Array.from({ length: count }, (_, i) => {
    const angle = 0.35 + (0.9 * i) / (count - 1)
    const center = [3.2 * Math.cos(angle), 3.2 * Math.sin(angle), 1.3 + 0.35 * Math.sin(2.1 * i)]
    return { id: `room-${i}`, center, R: lookAt(center, [0.35, 0.35, 0.8]) }
  })
  return draw(cameras, lens, (center, d) => {
    // The first of the planes x = 0, y = 0 and z = 0 on the ray.
    let axis = 0,
      dist = Infinity
    for (let j = 0; j < 3; j++) {
      const s = -center[j] / d[j]
      if (s > 0 && s < dist) {
        dist = s
        axis = j
      }
    }
    const at = center.map((c, j) => c + dist * d[j])
    const value = 255 * pattern(at[(axis + 1) % 3], at[(axis + 2) % 3], seed + 10 * axis)
    return [value, 0.6 * value + 80, axis === 2 ? 40 : value]
  })
}

// ── Ground seen from above, with a block standing on it ────────────────────────

/** A square block from (min, min) to (max, max), its top at `height`. */
export const BLOCK = { min: -0.4, max: 0.4, height: 0.3 }
export const groundHeight = (x, y) =>
  x > BLOCK.min && x < BLOCK.max && y > BLOCK.min && y < BLOCK.max ? BLOCK.height : 0
/** The ground's and the block's top's colour at (x, y). */
export function groundColor(x, y) {
  const value = 255 * pattern(x + 50, y + 50, 90)
  return groundHeight(x, y) ? [value, 0.4 * value, 60] : [0.5 * value, value, 0.5 * value]
}

/**
 * Nine photos straight down from 3 m, 0.7 m apart. With a `readout` (s) they are taken in flight,
 * 0.35 m/s along x and a pause after each strip, and read row by row; `seconds` says when.
 */
export function drawGround(lens = ROOM.lens, { readout = 0 } = {}) {
  const cameras = Array.from({ length: 9 }, (_, i) => ({
    id: `ground-${i}`,
    ...(readout ? { seconds: 2 * i + 20 * Math.floor(i / 3), shutter: { velocity: [0.35, 0, 0], readout } } : {}),
    center: [0.7 * ((i % 3) - 1), 0.7 * (Math.floor(i / 3) - 1), 3],
    // x to the east, y to the south, z down.
    R: [
      [1, 0, 0],
      [0, -1, 0],
      [0, 0, -1],
    ],
  }))
  const { min, max, height } = BLOCK
  return draw(cameras, lens, (center, d) => {
    // The first side of the block the ray enters by, else the ground.
    let enter = 0,
      leave = Infinity,
      side = 2
    const box = [
      [min, max],
      [min, max],
      [0, height],
    ]
    box.forEach(([lo, hi], j) => {
      const a = (lo - center[j]) / d[j],
        b = (hi - center[j]) / d[j]
      if (Math.min(a, b) > enter) {
        enter = Math.min(a, b)
        side = j
      }
      leave = Math.min(leave, Math.max(a, b))
    })
    const onBlock = enter < leave
    const s = onBlock ? enter : -center[2] / d[2]
    const at = center.map((c, j) => c + s * d[j])
    if (!onBlock) return groundColor(at[0], at[1])
    if (side === 2) return groundColor(at[0], at[1])
    const value = 255 * pattern(at[1 - side], at[2], 120 + side)
    return [60, 0.4 * value, value]
  })
}

/**
 * The drawn photos' true cameras with sparse points at `at` (x, y, z each), as
 * reconstruct() returns a model.
 */
export function trueModel(photos, at, lens = ROOM.lens) {
  const cameras = photos.map(({ id, center, R, width, height }) => ({
    id,
    name: `${id}.jpg`,
    width,
    height,
    R,
    t: R.map((r) => -(r[0] * center[0] + r[1] * center[1] + r[2] * center[2])),
    center,
    K,
    lens: { model: 'brown', ...lens },
  }))
  const start = [0],
    camera = [],
    pixels = []
  for (const P of at) {
    cameras.forEach(({ R, width, height }, c) => {
      let p = { x: K.cx, y: K.cy },
        z = 0
      // The row a moving camera shows the point in says where it was, and that the row.
      for (let i = 0; i < 10; i++) {
        const from = centerAt(photos[c], p.y)
        const d = R.map((r) => r.reduce((sum, v, j) => sum + v * (P[j] - from[j]), 0))
        z = d[2]
        p = distortPixel(K.cx + (K.fx * d[0]) / z, K.cy + (K.fy * d[1]) / z, K, lens)
      }
      if (!(z > 0) || p.x < 0 || p.y < 0 || p.x > width - 1 || p.y > height - 1) return
      camera.push(c)
      pixels.push(p.x, p.y)
    })
    start.push(camera.length)
  }
  return {
    cameras,
    points: {
      count: at.length,
      positions: Float64Array.from(at.flat()),
      colors: null,
      errors: new Float32Array(at.length),
      observations: {
        start: Uint32Array.from(start),
        camera: Uint32Array.from(camera),
        keypoint: new Uint32Array(camera.length),
        pixels: Float32Array.from(pixels),
      },
    },
  }
}

/** Points of the ground and the block's top on a grid. */
export function groundPoints(half = 1.4, step = 0.2) {
  const out = []
  for (let x = -half; x <= half + 1e-9; x += step)
    for (let y = -half; y <= half + 1e-9; y += step) out.push([x, y, groundHeight(x, y)])
  return out
}
