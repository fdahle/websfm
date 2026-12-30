// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What Field Check does (FieldCheckModal.vue): Image Quality, a quick alignment at the
// Low presets and the Coverage map (core/fieldCheck.js). The lines are messages
// (core/i18n): fieldCheck.effect.* and fieldCheck.short.*.
import { msg } from '../i18n/msg.js'
import { withShorts } from './format.js'

// s: { imageQuality }; project: { photos, scored } (scored: photos with a sharpness
// score already, which Image Quality leaves as they are).
export function fieldCheckEffects(s, { photos = 0, scored = 0 } = {}) {
  const toScore = Math.max(0, photos - scored)
  const quality = !s.imageQuality
    ? msg('fieldCheck.effect.qualityOff')
    : toScore
      ? msg('fieldCheck.effect.quality', { n: toScore, scored })
      : msg('fieldCheck.effect.qualityDone', { photos })
  const qualityShort = !s.imageQuality
    ? msg('fieldCheck.short.off')
    : toScore
      ? msg('fieldCheck.short.quality', { n: toScore })
      : msg('fieldCheck.short.qualityDone')
  return withShorts(
    {
      quality,
      align: msg('fieldCheck.effect.align', { photos }),
      coverage: msg('fieldCheck.effect.coverage'),
    },
    {
      quality: qualityShort,
      align: msg('fieldCheck.short.align', { photos }),
      coverage: msg('fieldCheck.short.coverage'),
    },
  )
}
