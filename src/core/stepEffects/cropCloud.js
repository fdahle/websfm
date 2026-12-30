// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Crop Cloud / Crop Mesh does (CropCloudModal.vue): the box, then
// what is kept, with the dialog's live count (core/products/cloudEdit.js `cropCloud`,
// meshEdit.js `cropMesh`). Each line is a message (core/i18n); its words are in
// core/i18n/<lang>/cropCloud.js.
import { msg } from '../i18n/msg.js'

const side = (lo, hi) => {
  const a = Number.isFinite(lo),
    b = Number.isFinite(hi)
  return msg(`cropCloud.effect.side.${a && b ? 'both' : a ? 'from' : b ? 'upTo' : 'open'}`, { lo, hi })
}

// project: { kept (live count, or null when not counted), total, mesh (counts vertices),
//   streamed }
export function cropCloudEffects(s, { kept = null, total = 0, mesh = false, streamed = false } = {}) {
  const box = msg('cropCloud.effect.box', {
    x: side(s.minX, s.maxX),
    y: side(s.minY, s.maxY),
    z: side(s.minZ, s.maxZ),
  })
  const invert = s.invert ? 'true' : 'false',
    m = mesh ? 'true' : 'false'
  const keep = streamed
    ? msg(s.invert ? 'cropCloud.effect.streamedOutside' : 'cropCloud.effect.streamedInside')
    : kept !== null
      ? msg('cropCloud.effect.kept', { kept, total, invert, mesh: m })
      : msg('cropCloud.effect.uncounted', { total, invert, mesh: m })
  return { box, keep }
}
