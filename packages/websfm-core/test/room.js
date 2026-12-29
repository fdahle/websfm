// A made-up scene with known cameras, drawn as photos: the corner of a room, two walls and
// a floor with a random pattern, seen by a lens with radial distortion. The package's tests
// detect, match and solve it from the pixels and compare with the cameras drawn from.
import { undistortPixel } from '../../../src/core/sfm/distortion.js'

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

/** `count` photos on an arc, through `lens` (core/sfm/distortion.js), its pattern by `seed`: [{ id, center, R, data, width, height }]. */
export function drawRoom(count = 7, lens = ROOM.lens, seed = 0) {
  const { width, height, focal } = ROOM
  const K = { fx: focal, fy: focal, cx: (width - 1) / 2, cy: (height - 1) / 2 }
  // Every photo has the same lens, so the rays are worked out once.
  const rays = new Float64Array(2 * width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const p = undistortPixel(x, y, K, lens)
      rays[2 * (y * width + x)] = (p.x - K.cx) / K.fx
      rays[2 * (y * width + x) + 1] = (p.y - K.cy) / K.fy
    }
  return Array.from({ length: count }, (_, i) => {
    const angle = 0.35 + (0.9 * i) / (count - 1)
    const center = [3.2 * Math.cos(angle), 3.2 * Math.sin(angle), 1.3 + 0.35 * Math.sin(2.1 * i)]
    const R = lookAt(center, [0.35, 0.35, 0.8])
    const data = new Uint8ClampedArray(4 * width * height)
    for (let k = 0; k < width * height; k++) {
      const u = rays[2 * k],
        v = rays[2 * k + 1]
      const d = [0, 1, 2].map((j) => R[0][j] * u + R[1][j] * v + R[2][j])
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
      data[4 * k] = value
      data[4 * k + 1] = 0.6 * value + 80
      data[4 * k + 2] = axis === 2 ? 40 : value
      data[4 * k + 3] = 255
    }
    return { id: `room-${i}`, center, R, data, width, height }
  })
}
