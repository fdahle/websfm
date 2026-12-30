// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Depth-map normals in 4 B a pixel: the octahedral encoding (Meyer et al. 2010; Cigolle et
// al. 2014), two signed 16-bit values per unit normal, within about 0.005° of the
// original. A map's normals plane is either this (Int16Array, 2 values a pixel) or, as
// the kernels return it and as maps saved before held it, three Float32 values a pixel;
// `isOct` tells them apart, and every reader goes through normalAt / asFloatNormals.

const S = 32767

export const isOct = (normals) => normals instanceof Int16Array

// Encode `count` normals of a Float32 plane (3 a pixel) into a new Int16 plane (2 a
// pixel). A zero or non-finite normal (a pixel without depth) encodes as (0, 0, 1).
export function encodeOctNormals(f32) {
  const n = (f32.length / 3) | 0
  const out = new Int16Array(2 * n)
  for (let i = 0; i < n; i++) {
    const x = f32[3 * i],
      y = f32[3 * i + 1],
      z = f32[3 * i + 2]
    const l1 = Math.abs(x) + Math.abs(y) + Math.abs(z)
    if (!(l1 > 0)) continue // (0, 0) decodes to (0, 0, 1)
    let px = x / l1,
      py = y / l1
    if (z < 0) {
      const ax = Math.abs(px),
        ay = Math.abs(py)
      px = (1 - ay) * (px >= 0 ? 1 : -1)
      py = (1 - ax) * (py >= 0 ? 1 : -1)
    }
    out[2 * i] = Math.round(px * S)
    out[2 * i + 1] = Math.round(py * S)
  }
  return out
}

// Pixel `i`'s unit normal into `out` (length 3) from either kind of plane; returns `out`.
export function normalAt(normals, i, out) {
  if (!isOct(normals)) {
    out[0] = normals[3 * i]
    out[1] = normals[3 * i + 1]
    out[2] = normals[3 * i + 2]
    return out
  }
  let x = normals[2 * i] / S,
    y = normals[2 * i + 1] / S
  const z = 1 - Math.abs(x) - Math.abs(y)
  if (z < 0) {
    const ax = Math.abs(x),
      ay = Math.abs(y)
    x = (1 - ay) * (x >= 0 ? 1 : -1)
    y = (1 - ax) * (y >= 0 ? 1 : -1)
  }
  const len = Math.hypot(x, y, z) || 1
  out[0] = x / len
  out[1] = y / len
  out[2] = z / len
  return out
}

// A Float32 plane (3 a pixel) of either kind: the same array when it is one already.
export function asFloatNormals(normals) {
  if (!normals || !isOct(normals)) return normals
  const n = normals.length >> 1
  const out = new Float32Array(3 * n)
  const v = [0, 0, 0]
  for (let i = 0; i < n; i++) {
    normalAt(normals, i, v)
    out[3 * i] = v[0]
    out[3 * i + 1] = v[1]
    out[3 * i + 2] = v[2]
  }
  return out
}

// Values a pixel of either kind (2 or 3), for crops and pastes.
export const normalChannels = (normals) => (isOct(normals) ? 2 : 3)
