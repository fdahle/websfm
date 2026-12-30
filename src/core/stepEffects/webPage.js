// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Export ▸ Web Page does (WebPageModal.vue): what the page shows, how large
// it gets, what it tells its visitors. Messages from core/i18n/<lang>/webPage.js.
import { scoped } from '../i18n/msg.js'

const E = scoped('webPage.effect')

const pick = (a, b, one, other) => (a && b ? 'both' : a ? one : b ? other : 'none')

/**
 * s: the dialog's settings; what: { ortho, dem, compare, dod, mesh, cloud } whether each is on
 * the page; cell: the finest map pixel as text ('2 cm'), or ''; estimate: estimateSharePage's
 * answer with `size` as text, or null while it is worked out.
 */
export function webPageEffects(
  s,
  { ortho, dem, compare = false, dod = false, mesh, cloud, cell = '', estimate = null },
) {
  const hasMap = ortho || dem || compare
  const any = hasMap || mesh || cloud
  const mapKind = ortho || dem ? pick(ortho, dem, 'ortho', 'dem') : compare ? 'compareOnly' : 'none'
  const compareMode = dod ? 'dod' : compare && (ortho || dem) ? 'swipe' : 'none'
  return {
    contents: any
      ? E('contents', { map: mapKind, compare: compareMode, model: pick(mesh, cloud, 'mesh', 'cloud') })
      : E('empty'),
    detail: !any
      ? E('empty')
      : !estimate
        ? E('measuring')
        : cell
          ? E('detailMap', { cell, files: estimate.files, size: estimate.size })
          : E('detail', { files: estimate.files, size: estimate.size }),
    text: E('text'),
    extras: E('extras', {
      cameras: String(!!s.cameras && hasMap),
      background: String(!!s.background && hasMap),
    }),
  }
}
