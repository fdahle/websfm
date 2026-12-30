// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Decide whether a delimited camera file is intrinsics ('sensor') or exterior
// orientation ('pose'), so the import modal can open in the right mode. The
// modal lets the user override, so this only needs to be a good first guess.

import { sniffDelimiter, parseRows } from './gcp.js'
import { guessMapping as guessSensors } from './sensor.js'
import { guessMapping as guessPoses } from './pose.js'

export function detectCameraMode(text) {
  const delim = sniffDelimiter(text)
  const rows = parseRows(text, delim)
  if (!rows.length) return 'pose'
  const header = rows[0]
  const columnCount = rows.reduce((m, r) => Math.max(m, r.length), 0)

  // Header-only signals — positional fallbacks would fabricate an image/
  // orientation column on every file and always look like a pose.
  const poseMap = guessPoses(header, columnCount, true, { positional: false })
  const sensorMap = guessSensors(header, columnCount, true, { positional: false })

  // A per-row image name + position is the hallmark of a pose file. Distortion /
  // focal / sensor-dimension columns mark an intrinsics file.
  const poseHit = poseMap.image != null && (poseMap.omega != null || poseMap.kappa != null || poseMap.phi != null)
  const sensorHit = ['focal', 'k1', 'k2', 'k3', 'p1', 'p2', 'b1', 'b2', 'cx', 'cy', 'ppxMm', 'ppyMm', 'pixelSize'].some(
    (k) => sensorMap[k] != null,
  )

  if (poseHit) return 'pose'
  // Intrinsics with no per-row position are a calibration file, with or without an
  // image column (one sensor per image).
  if (sensorHit && (poseMap.image == null || (poseMap.x == null && poseMap.y == null))) return 'sensor'
  return 'pose'
}
