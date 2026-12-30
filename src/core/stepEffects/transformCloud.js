// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Transform Cloud does (TransformCloudModal.vue): rotate and scale
// about the pivot, then move (core/products/rigidTransform.js `transformFromEuler`); or
// the pasted matrix as given. Messages from core/i18n/<lang>/transformCloud.js.

import { msg } from '../i18n/msg.js'

const num = (v) => (Number.isFinite(v) ? v : 0)

// p: { tx, ty, tz, rx, ry, rz, scale, pivot }; parsed: { error, note } of the matrix,
// each a message (or, for an error the parser did not word, a string).
export function transformCloudEffects(p, { mode = 'params', parsed = {} } = {}) {
  if (mode === 'matrix') {
    const matrix = parsed.error
      ? msg('transformCloud.effect.notApplied', { reason: parsed.error })
      : parsed.note || msg('transformCloud.effect.asGiven')
    return { matrix }
  }
  const [rx, ry, rz] = [p.rx, p.ry, p.rz].map(num)
  const turned = rx !== 0 || ry !== 0 || rz !== 0
  const scale = num(p.scale)
  const scaled = scale !== 1
  const pivot = p.pivot === 'origin' ? 'origin' : 'centre'
  const rotate = !turned
    ? scaled
      ? msg('transformCloud.effect.scaled', { scale, pivot })
      : msg('transformCloud.effect.unchanged')
    : scaled
      ? msg('transformCloud.effect.rotatedScaled', { rx, ry, rz, scale, pivot })
      : msg('transformCloud.effect.rotated', { rx, ry, rz, pivot })
  const [tx, ty, tz] = [p.tx, p.ty, p.tz].map(num)
  const move =
    tx === 0 && ty === 0 && tz === 0
      ? msg('transformCloud.effect.notMoved')
      : msg('transformCloud.effect.moved', { tx, ty, tz })
  return { rotate, move }
}
