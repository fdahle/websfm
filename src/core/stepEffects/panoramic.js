// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What Split Panoramic Strips does (PanoramicModal.vue): each long panoramic scan is cut
// into frame segments, each an exact pinhole of the certificate focal
// (core/sfm/panoramic.js), so the rest of the pipeline treats them as frame photos.
import { msg } from '../i18n/msg.js'

// project: { strips (scans of the chosen camera group), preview (panoramicSegments'
// layout of one scan: { n, w, h, scanDeg, segDeg, aspect }) or null }
export function panoramicEffects(s, { strips = 0, preview = null } = {}) {
  const split = !preview
    ? msg('panoramic.effect.wait')
    : msg('panoramic.effect.split', {
        strips,
        scan: Math.round(preview.scanDeg),
        n: preview.n,
        w: preview.w,
        h: preview.h,
        seg: preview.segDeg,
        overlap: s.overlapPct,
        short: preview.aspect < 3 ? 'yes' : 'no',
      })
  const remove = msg(s.removeStrips ? 'panoramic.effect.removeOn' : 'panoramic.effect.removeOff')
  return { split, remove }
}
