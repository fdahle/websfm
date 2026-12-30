// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Detect Features does (DetectFeaturesModal.vue): resize each photo to
// its detection size, cut a large one into tiles, run the detector, keep the strongest
// keypoints (core/features/detectPlan.js planDetection). Messages from
// core/i18n/<lang>/detectFeatures.js.
import { msg } from '../i18n/msg.js'

// The detection sizes of the run, and how many photos were reduced to reach them.
function resizeSizes(p) {
  const n = p.count
  const range =
    p.minDetect === p.maxDetect
      ? msg('detectFeatures.effect.range', { px: p.maxDetect })
      : msg('detectFeatures.effect.rangeSpan', { lo: p.minDetect, hi: p.maxDetect })
  if (p.downscaled === 0) return msg('detectFeatures.effect.native', { n, range })
  const L = p.largest
  return msg('detectFeatures.effect.reduced', {
    k: p.downscaled,
    n,
    range,
    nw: L.natW,
    nh: L.natH,
    w: L.width,
    h: L.height,
    pct: Math.round(L.scale * 100),
  })
}

// The band Scale with image size applies, said once after the sizes: null (none), a
// scene's band ({ scene: 'object' | 'other' }), or detectBand's answer.
function bandNote(band) {
  if (!band) return ''
  if (band.scene)
    return msg(band.scene === 'object' ? 'detectFeatures.effect.bandObject' : 'detectFeatures.effect.bandOther')
  const share = msg('detectFeatures.effect.share', {
    pct: Math.round(band.fraction * 100),
    lo: band.floorPx,
    hi: band.ceilPx,
  })
  return msg(band.closeRange ? 'detectFeatures.effect.bandClose' : 'detectFeatures.effect.bandScaled', { share })
}

const tileLimit = (plan) => {
  const ts = plan?.tileSize
  if (!ts?.size) return ''
  return msg(ts.exact ? 'detectFeatures.effect.limitExact' : 'detectFeatures.effect.limitFit', { px: ts.size })
}

// s: { tiling, faintRetry, maxKeypoints } (the active detector's settings)
// project: { plan (planDetection over the photos the run takes, or null), learned (the
//   learned detector's name, or null for SIFT), band (see bandNote) }
export function detectFeaturesEffects(s, { plan = null, learned = null, band = null } = {}) {
  const tiling = s.tiling !== 'off'
  const limit = tileLimit(plan)
  let tile
  if (!tiling) tile = msg('detectFeatures.effect.tileOff')
  else if (!plan) tile = msg('detectFeatures.effect.tileNoPlan', { limit })
  else if (plan.tiled === 0) tile = msg('detectFeatures.effect.tileIdle', { px: plan.maxDetect, limit })
  else
    tile = msg('detectFeatures.effect.tiled', {
      k: plan.tiled,
      n: plan.count,
      limit,
      largest:
        plan.largest.tiles > 1
          ? msg('detectFeatures.effect.tiledLargest', { x: plan.largest.tilesX, y: plan.largest.tilesY })
          : '',
    })
  const where = tiling && plan?.tiled ? msg('detectFeatures.effect.where') : ''
  return {
    resize: plan ? msg('detectFeatures.effect.resize', { sizes: resizeSizes(plan), band: bandNote(band) }) : '',
    tile,
    detect: learned
      ? msg('detectFeatures.effect.learned', { name: learned })
      : msg(s.faintRetry && !tiling ? 'detectFeatures.effect.siftRetry' : 'detectFeatures.effect.sift'),
    keep: msg(learned ? 'detectFeatures.effect.keepLearned' : 'detectFeatures.effect.keepSift', {
      k: s.maxKeypoints,
      where,
    }),
  }
}

// The steps' short facts, on the largest photo the run takes (the dialog's caption names it).
export function detectFeaturesShorts(s, { plan = null, learned = null } = {}) {
  const L = plan?.largest ?? null
  return {
    resize: !L
      ? msg('detectFeatures.short.resize')
      : L.scale < 1
        ? msg('detectFeatures.short.resized', { w: L.width, h: L.height })
        : msg('detectFeatures.short.notResized'),
    tile:
      L?.tiles > 1
        ? msg('detectFeatures.short.tiles', { x: L.tilesX, y: L.tilesY })
        : msg('detectFeatures.short.onePass'),
    detect: learned || 'SIFT',
    keep: msg('detectFeatures.short.keep', { k: s.maxKeypoints }),
  }
}
