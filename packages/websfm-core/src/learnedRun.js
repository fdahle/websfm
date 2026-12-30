// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What learned.js runs with: the app's detection operation over the caller's pixels, and
// the settings Match Features gives LightGlue.
import { makeKeypointOps } from '../../../src/workers/ops/keypoints.js'
import { DETECT_DEFAULTS_BY_DETECTOR, MATCH_DEFAULTS } from '../../../src/core/defaults.user.js'
import { MATCH_TUNING } from '../../../src/core/tuning.js'
import { KP_STRIDE } from '../../../src/core/features/keypoints.js'
import { TURNS } from '../../../src/core/features/turn.js'
import { photoSource } from './photos.js'
import { opContext } from './run.js'

const m = { ...MATCH_DEFAULTS, ...MATCH_TUNING }
export const LIGHTGLUE_DEFAULTS = {
  minConf: m.lgMinConf,
  maxKeypoints: m.lgMaxKeypoints,
  coarseKeypoints: m.lgCoarseKeypoints,
  coarseGateMin: m.lgCoarseGateMin,
  tileBudget: m.lgTileBudget,
  guideMinMatches: m.lgGuideMinMatches,
  guideMinInliers: m.lgGuideMinInliers,
  guideMinInlierRatio: m.lgGuideMinInlierRatio,
  guideRelThresh: m.lgGuideRelThresh,
  tileMinKps: m.lgTileMinKps,
}

export async function runDetector(detector, photo, options, onLog) {
  const defaults = DETECT_DEFAULTS_BY_DETECTOR[detector]
  const {
    maxDim = defaults.maxDim,
    maxKeypoints = defaults.maxKeypoints,
    tileSize = 0,
    turn = 0,
    mask = null,
    model,
    modelKey,
  } = options
  if (!TURNS.includes(turn)) throw new RangeError(`turn is one of ${TURNS.join(', ')}: degrees clockwise`)
  const camera = {
    id: 'photo',
    width: photo?.nativeWidth ?? photo?.width,
    height: photo?.nativeHeight ?? photo?.height,
  }
  const source = photoSource([{ ...photo, mask, id: camera.id }], [camera])
  // A half turn is made in place, which must not turn the caller's own pixels.
  const rasterize = async (url, size) => {
    const read = await source.rasterize(url, size)
    return turn === 180 && read.data === photo.data ? { ...read, data: read.data.slice() } : read
  }
  const { result } = await makeKeypointOps({ rasterize }).detect(
    [
      source.urlOf(camera),
      {
        detector,
        maxDim,
        maxKeypoints,
        mask: source.maskOf(camera),
        tiling: tileSize > 0 ? 'manual' : 'off',
        tileSize,
        overlap: defaults.overlap,
        turn,
        model,
        modelKey,
      },
    ],
    opContext({ onLog }),
  )
  return {
    width: result.width,
    height: result.height,
    count: result.keypoints.data.length / KP_STRIDE,
    keypoints: result.keypoints.data,
    colors: result.keypoints.rgb,
    descriptors: result.descriptors,
    descriptorSize: result.descDim,
    detector,
    turn,
    detectScale: result.diag.scale,
  }
}
