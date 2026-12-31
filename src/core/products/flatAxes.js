// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { shareableArray } from '../bigArray.js'

// Coordinate readers for a flat cloud { pos, origin? }. `origin` (3) is set when the
// positions are stored relative to it — prepareCloudForExport's Float32 form for a
// cloud past the 2 GiB buffer wall (core/bufferLimit.js). Without it the readers
// return the stored numbers untouched (no "+ 0", which would turn −0 into 0).
export function flatAxes({ pos, origin = null }) {
  if (!origin) return [(i) => pos[i * 3], (i) => pos[i * 3 + 1], (i) => pos[i * 3 + 2]]
  const [ox, oy, oz] = origin
  return [(i) => ox + pos[i * 3], (i) => oy + pos[i * 3 + 1], (i) => oz + pos[i * 3 + 2]]
}

/**
 * A flat cloud's positions as one Float64 xyz array of their own, absolute also
 * where the cloud has them relative to `origin`: for a reader that does not know `origin`.
 * Past one buffer's wall the array is in shared memory (bigArray.js).
 */
export function absolutePositions(cloud, count = cloud.count) {
  const [getX, getY, getZ] = flatAxes(cloud)
  const pos = shareableArray(Float64Array, 3 * count)
  for (let i = 0; i < count; i++) {
    pos[3 * i] = getX(i)
    pos[3 * i + 1] = getY(i)
    pos[3 * i + 2] = getZ(i)
  }
  return pos
}
