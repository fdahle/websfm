// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Build Depth Maps does to this project (DepthMapsModal.vue): the
// one-line effects under its numbered steps, from the same rules the run applies
// (stores/reconstruction/depthRun.js resolves Quality with qualityToMaxDim over the
// largest original image). Each line is a message (core/i18n); its words are in
// core/i18n/<lang>/depthMaps.js.
import { qualityToMaxDim, resolveDepthMethod } from '../dense/depthMap.js'
import { autoMinConsistent } from '../dense/geomFilter.js'
import { DENSE_TUNING } from '../tuning.js'
import { msg, scoped } from '../i18n/msg.js'

const D = scoped('depthMaps')

// Each step's effect comes in two lengths (dev/planning/plan-dialog-layout.md): `short`,
// the fact the dialog's step chain shows ("1,500 px · 8 views"), and `long`, the
// sentence an open step shows.
// project: { registered (images with a pose), nativeLong (largest original long side, px),
//            sceneType (what a blank "Consistent views" resolves to), gpu (Settings ▸ Compute
//            asks for the GPU: what "auto" view selection resolves to) }
// What Keep valid depth maps does here. kept: the saved maps a run with these settings
// keeps (core/dense/depthReuse.js reusableDepthMaps).
export function keepMapsEffect(s, { registered = 0, kept = 0 } = {}) {
  if (s.keepMaps === false) return D('keep.off')
  if (!kept) return D('keep.none', { n: registered })
  if (kept >= registered) return D('keep.all', { n: kept })
  return D('keep.some', { kept, n: registered, computed: registered - kept })
}

const QUALITIES = ['low', 'medium', 'high', 'ultra']

export function depthMapEffects(s, { registered = 0, nativeLong = 0, sceneType = null, gpu = false } = {}) {
  const override = s.maxDim > 0
  const maxDim = override ? s.maxDim : qualityToMaxDim(s.quality, nativeLong)
  const label = QUALITIES.includes(s.quality) ? D(`quality.${s.quality}.label`) : String(s.quality)
  const how = override
    ? D('effect.how.fixed')
    : s.quality === 'ultra'
      ? D('effect.how.ultra', { label })
      : D('effect.how.fraction', {
          label,
          fraction: D(`effect.fraction.${['low', 'high'].includes(s.quality) ? s.quality : 'medium'}`),
          px: nativeLong,
        })
  const k = s.bestK > 0 ? D('effect.bestK', { k: Math.min(s.bestK, s.maxSources) }) : D('effect.betterHalf')
  const resolution = !registered
    ? D('effect.noModel')
    : D('effect.resolution', { n: registered, px: maxDim, how, sources: s.maxSources, k })

  const d = 2 * s.window + 1
  const full = resolveDepthMethod(s.method, gpu) === 'full'
  const autoM = (s.method ?? 'auto') === 'auto' ? 'yes' : 'no'
  const patchMatch = D('effect.patchMatch', {
    d,
    sweeps: s.iterations,
    method: D(full ? 'effect.full' : 'effect.fast', { auto: autoM }),
  })

  const speckle = s.speckleFilter ? D('effect.speckle.on', { tol: s.filterRelTol }) : D('effect.speckle.off')

  const auto = !(s.minConsistent > 0)
  const views = auto ? autoMinConsistent(sceneType) : s.minConsistent
  const crossView = s.geomConsistency
    ? D('effect.crossView.on', {
        views,
        auto: auto ? D('effect.autoViews', { scene: sceneType === 'object' ? 'object' : 'aerial' }) : '',
        cost: s.maxGeomCost,
        angle: s.minGeomAngleDeg > 0 ? D('effect.angle', { deg: s.minGeomAngleDeg }) : '',
        ncc: s.minNcc,
        twoPhoto: views > 1 && DENSE_TUNING.filterTwoPhotoStereo ? D('effect.twoPhoto') : '',
      })
    : D('effect.crossView.off')

  return {
    resolution: {
      short: registered ? D('short.resolution', { px: maxDim, sources: s.maxSources }) : D('short.noModel'),
      long: resolution,
    },
    patchMatch: {
      short: D('short.patchMatch', { d, sweeps: s.iterations, full: full ? 'yes' : 'no' }),
      long: patchMatch,
    },
    speckle: {
      short: s.speckleFilter ? D('short.speckle', { tol: s.filterRelTol }) : msg('common.off'),
      long: speckle,
    },
    crossView: { short: s.geomConsistency ? D('short.crossView', { views }) : msg('common.off'), long: crossView },
  }
}
