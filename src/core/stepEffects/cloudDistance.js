// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Distance to Reference does (CloudDistanceModal.vue): find each
// point's nearest reference, then sign the distance (core/products/cloudDistance.js).
// Each line is a message (core/i18n); its words are in core/i18n/<lang>/cloudDistance.js.
import { msg } from '../i18n/msg.js'

// project: { count (points measured), mesh (the reference is a mesh), signable, unit (the
// length unit's word, or a message) }
export function cloudDistanceEffects(s, { count = 0, mesh = false, signable = false, unit = null } = {}) {
  const limit =
    s.maxDistance > 0
      ? msg('cloudDistance.effect.limit', {
          d: msg('common.length', { v: s.maxDistance, unit: unit ?? msg('common.units') }),
        })
      : ''
  const nearest = msg(`cloudDistance.effect.nearest.${mesh ? 'mesh' : 'cloud'}`, { n: count, limit })
  const sign = msg(
    !signable
      ? 'cloudDistance.effect.unsignable'
      : s.signed
        ? 'cloudDistance.effect.signed'
        : 'cloudDistance.effect.unsigned',
  )
  return { nearest, sign }
}
