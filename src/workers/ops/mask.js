// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { rgbaToGray } from '../../core/sfm/geometry.js'
import { detectFrameMargins } from '../../core/maskFrame.js'
import { contentMask } from '../../core/maskContent.js'
import { CONTENT_MASK_TUNING, FRAME_MASK_TUNING } from '../../core/tuning.js'
import { composeMaskLayers, paintLayerFromMask } from '../../utils/maskCanvas.js'

// Masks' pixel rules, one photo per call (core/maskFrame.js, core/maskContent.js):
// the photo is read reduced (a large scan's pyramid level) and the result comes back in
// that raster's px with its scale, so the caller can make a group's frames consistent
// before scaling, or scale a content mask up to the photo.
export function makeMaskOps({ rasterize }) {
  async function detectPhotoFrame([url, options = {}]) {
    const { maxDim = FRAME_MASK_TUNING.maxDim } = options
    const r = await rasterize(url, maxDim)
    const gray = rgbaToGray(r.data, r.width, r.height)
    const m = detectFrameMargins(gray, r.width, r.height)
    const [sx, sy] = r.scaleXY ?? [r.scale, r.scale]
    return { result: { ...m, width: r.width, height: r.height, sx, sy, natW: r.natW, natH: r.natH } }
  }

  // The colour key and the flat areas on one photo: `{ colour, flat }` as contentMask
  // takes them (null for a rule that is off). → the reduced 0/1 mask, its size, the
  // native size and the share of the photo each rule masked.
  async function contentMaskPhoto([url, options = {}]) {
    const { maxDim = CONTENT_MASK_TUNING.maxDim, colour = null, flat = null } = options
    const r = await rasterize(url, maxDim)
    const [sx, sy] = r.scaleXY ?? [r.scale, r.scale]
    const m = contentMask(r.data, r.width, r.height, { colour, flat }, (sx + sy) / 2)
    return {
      result: { ...m, width: r.width, height: r.height, natW: r.natW, natH: r.natH },
      transfer: [m.mask.buffer],
    }
  }

  // A photo's mask layers (core/mask.js ▸ Layers): the painted layer from the mask the
  // editor painted and the base under it, and the mask a base and a painted layer make.
  async function maskPaintLayer([mask, base]) {
    return { result: await paintLayerFromMask(mask, base) }
  }
  async function maskCompose([base, paint]) {
    return { result: await composeMaskLayers(base, paint) }
  }

  return { detectPhotoFrame, contentMaskPhoto, maskPaintLayer, maskCompose }
}
