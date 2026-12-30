// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Mask groups: the image list split by resolution, as the Mask Manager and Auto
// Mask dialogs show it. A mask is a raster at the image's own pixel size, so one
// mask (an imported file, a border in px) can only be shared by images of the
// same width × height. Images without known dimensions fall into one 'unknown'
// group, which the dialogs list but cannot bulk-apply to.
//
// Pure: takes the image list, returns plain data (the texts as messages). Groups keep
// first-seen order and images keep list order within a group.
import { msg } from '../core/i18n/msg.js'

export function maskGroups(images) {
  const map = new Map()
  for (const img of images) {
    const w = img.meta?.width,
      h = img.meta?.height
    const key = w && h ? `${w}×${h}` : 'unknown'
    if (!map.has(key))
      map.set(key, {
        key,
        w: w || null,
        h: h || null,
        label: w && h ? msg('maskManager.size', { w, h }) : msg('maskManager.unknownSize'),
        images: [],
      })
    map.get(key).images.push(img)
  }
  const groups = [...map.values()]
  const maskedCount = images.filter((i) => i.mask).length
  return {
    groups,
    // The groups a bulk action can reach (known width and height).
    sizedGroups: groups.filter((g) => g.w && g.h),
    maskedCount,
    // The dialogs' sub-bar line.
    hint: msg('maskManager.hint', { masked: maskedCount, total: images.length }),
  }
}
