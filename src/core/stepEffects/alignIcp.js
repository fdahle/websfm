// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Align to Reference does (AlignIcpModal.vue): pair points with
// their nearest reference point, then solve the motion, iterating
// (core/products/icp.js `icpAlign`). Messages from core/i18n/<lang>/alignIcp.js.
import { msg } from '../i18n/msg.js'
import { STREAMED_ICP_SAMPLE_POINTS } from '../lod/streamed.js'

const length = (v, unit) => msg('common.length', { v, unit: unit ?? msg('common.units') })

// project: { sourceName, autoRadius (the radius used when the setting is 0), unit (the
//   length unit's word, or a message), planar (the reference has normals or is a mesh),
//   streamedPoints (the source's count when it is streamed: aligned on a sample, store ▸
//   cloudEdits.js) }
export function alignIcpEffects(
  s,
  { sourceName = '', autoRadius = 0, unit = null, planar = false, streamedPoints = 0 } = {},
) {
  const auto = !(s.maxDistance > 0)
  const r = auto ? autoRadius : s.maxDistance
  const pair = msg('alignIcp.effect.pair', {
    n: s.sampleCount,
    name: sourceName,
    r: r > 0 ? length(r, unit) : msg('alignIcp.effect.tenSpacings'),
    auto: String(auto),
    streamed:
      streamedPoints > 0
        ? msg('alignIcp.effect.streamed', { sample: STREAMED_ICP_SAMPLE_POINTS, n: streamedPoints })
        : '',
  })
  const solve = msg('alignIcp.effect.solve', {
    scale: String(!!s.estimateScale),
    how: !s.pointToPlane ? 'point' : planar ? 'plane' : 'estimated',
    it: s.maxIterations,
  })
  return { pair, solve }
}

// The steps' short facts for Align to Reference's step chain (≤ SHORT_MAX characters).
export function alignIcpShorts(s, { autoRadius = 0, unit = null } = {}) {
  const r = s.maxDistance > 0 ? s.maxDistance : autoRadius
  return {
    pair:
      r > 0
        ? msg('alignIcp.short.pairWithin', { n: s.sampleCount, r: length(r, unit) })
        : msg('alignIcp.short.pair', { n: s.sampleCount }),
    solve: msg('alignIcp.short.solve', {
      plane: String(!!s.pointToPlane),
      scale: String(!!s.estimateScale),
      it: s.maxIterations,
    }),
  }
}
